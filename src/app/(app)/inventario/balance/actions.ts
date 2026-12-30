"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { balanceDelDia, consolidadoDelDia, diasConConteo } from "@/modulos/inventario/balance";
import { balanceParaPasivos, conDescartes, leerDescartes, leerPasivos } from "@/modulos/pasivos/datos";
import { separarPendiente } from "@/modulos/inventario/libro-baja-pendiente";
import { sumarLineas, type DiaPendiente, type LineaPendiente } from "@/modulos/inventario/baja-comparativo";
import { SQL_PROYECCION, proyeccionActiva } from "@/modulos/inventario/proyeccion-baja";

const normEstado = (e: string | null | undefined) => {
  const t = (e ?? "").trim().toUpperCase();
  return t.includes("EXTRASUCIO") ? "EXTRASUCIO" : t.includes("LAVADO") ? "LAVADO" : t.includes("BAJA") ? "BAJA" : t;
};

/**
 * ALINEAR LA BASE DE PASIVOS con el Balance de ese día, después de reasignar estados.
 * La base guarda una foto de lo que el Balance dijo cuando se hizo «Traer del balance»; si luego se pasa algo de
 * OTROS a BAJA (o se quita), esa foto queda vieja. Aquí se vuelve a traer SOLO si ese día ya se había traído del
 * balance, no es un día histórico y no está cerrado. Reemplaza únicamente las filas de origen «balance»
 * (lo del archivo y lo manual no se toca). Devuelve cuántas filas quedaron, o null si no hizo nada.
 */
async function alinearPasivos(fecha: string): Promise<number | null> {
  try {
    const supabase = await createClient();
    const cuenta = (origen: string) => supabase.from("pasivos_base").select("id", { count: "exact", head: true }).eq("fecha", fecha).eq("origen", origen);
    const [{ count: hist }, { count: ya }, cierre] = await Promise.all([
      cuenta("historico"), cuenta("balance"),
      supabase.from("pasivos_cierres").select("fecha").eq("fecha", fecha).limit(1),
    ]);
    if (hist || !ya || (cierre.data ?? []).length) return null;
    const { filas, error } = await balanceParaPasivos(fecha);
    if (error && !filas.length) return null;
    const descartes = await leerDescartes([fecha]);
    const { error: eB } = await supabase.from("pasivos_base").delete().eq("fecha", fecha).eq("origen", "balance");
    if (eB) return null;
    if (filas.length) {
      const { error: eI } = await supabase.from("pasivos_base").insert(conDescartes(filas.map((f) => ({ ...f, fecha })), descartes, "balance").map((f) => ({ ...f, origen: "balance" })));
      if (eI) return null;
    }
    revalidatePath("/inventario/balance/pasivos");
    return filas.length;
  } catch { return null }
}

/**
 * DESPUÉS DE QUE EL ADMINISTRADOR CAMBIA LO CONTADO (corrige una cantidad, quita renglones o un FEFO), la base de Pasivos
 * se alinea con el balance de ese día — el mismo paso que ya hace «Reasignar». Sigue la misma regla de alinearPasivos:
 * solo si ese día ya se había traído del balance, no es histórico y no está cerrado. Devuelve, por día, cuántas filas
 * quedaron o null si no se tocó.
 */
export async function alinearPasivosDeDias(fechas: string[]) {
  const dias = [...new Set((fechas ?? []).map((f) => String(f).slice(0, 10)).filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f)))].slice(0, 10);
  const pasivos: Record<string, number | null> = {};
  for (const f of dias) pasivos[f] = await alinearPasivos(f);
  revalidatePath("/inventario/balance");
  return { ok: true as const, pasivos };
}

/** Los renglones del consolidado de ese día de ese material (con sus ids). */
async function renglones(codigo: string, fecha: string) {
  const { conteos } = await diasConConteo();
  const { vigentes } = await consolidadoDelDia(fecha, conteos);
  return vigentes.filter((r) => String(r.codigo) === codigo);
}

/**
 * RECLASIFICAR — mover un material de un estado a otro en el consolidado de ese día.
 * Se guarda por renglón del conteo (su id) en balance_reclasificaciones.
 */
export async function reclasificar(fd: FormData) {
  const codigo = String(fd.get("codigo") ?? "");
  const fecha = String(fd.get("fecha") ?? "");
  const estado_original = String(fd.get("estado_original") ?? "");
  const estado_nuevo = String(fd.get("estado_nuevo") ?? "");
  const motivo = (fd.get("motivo") as string) || null;
  if (!codigo || !fecha || !estado_original || !estado_nuevo) return { error: "Faltan datos" };
  if (estado_original === estado_nuevo) return { error: "El estado nuevo es igual al actual" };

  const supabase = await createClient();
  const rs = await renglones(codigo, fecha);
  /* Los renglones que HOY están en el estado original (ya reclasificados o tal como se contaron). */
  const ids = rs.map((r) => r.id);
  const { data: ya } = ids.length
    ? await supabase.from("balance_reclasificaciones").select("conteo_envase_id, estado_nuevo, creado_en").in("conteo_envase_id", ids).order("creado_en")
    : { data: [] as { conteo_envase_id: string; estado_nuevo: string }[] };
  const actual = new Map<string, string>();
  for (const x of ya ?? []) actual.set(x.conteo_envase_id, x.estado_nuevo);
  const mover = rs.filter((r) => (actual.get(r.id) ?? normEstado(r.estado_envase)) === estado_original);
  if (!mover.length) return { error: "No se encontró ese material con ese estado en el consolidado del día" };

  const { error } = await supabase.from("balance_reclasificaciones").insert(
    mover.map((r) => ({ conteo_envase_id: r.id, estado_original, estado_nuevo, motivo })));
  if (error) return { error: error.message };
  revalidatePath("/inventario/balance");
  return { ok: true, pasivos: await alinearPasivos(fecha) };
}

/** QUITAR RECLASIFICACIÓN — el material vuelve a como se contó ese día. */
export async function quitarReclasificacion(fd: FormData) {
  const codigo = String(fd.get("codigo") ?? "");
  const fecha = String(fd.get("fecha") ?? "");
  if (!codigo || !fecha) return { error: "Faltan datos" };
  const supabase = await createClient();
  const ids = (await renglones(codigo, fecha)).map((r) => r.id);
  if (!ids.length) return { error: "No se encontró el material en el consolidado del día" };
  const { error } = await supabase.from("balance_reclasificaciones").delete().in("conteo_envase_id", ids);
  if (error) return { error: error.message };
  /* Las cajas que se habían separado de una ubicación vuelven a ella (la tabla puede no existir todavía). */
  await supabase.from("balance_divisiones").delete().in("id", ids);
  revalidatePath("/inventario/balance");
  return { ok: true, pasivos: await alinearPasivos(fecha) };
}

/**
 * REASIGNAR DESDE LA HOJA «CONSOLIDADO» — por renglones exactos del conteo (una o varias líneas
 * escogidas), no por material completo. Si el estado nuevo es el mismo con que se contó, se quita la
 * reasignación (vuelve a como se contó); si no, queda la nueva.
 */
export async function reasignarRenglones(fd: FormData) {
  const fecha = String(fd.get("fecha") ?? "");
  const estado_nuevo = String(fd.get("estado_nuevo") ?? "").trim().toUpperCase();
  const motivo = (fd.get("motivo") as string) || null;
  let pedidos: string[] = [];
  try { pedidos = JSON.parse(String(fd.get("ids") ?? "[]")) } catch { /* nada */ }
  if (!fecha || !estado_nuevo || !pedidos.length) return { error: "Faltan datos" };

  const supabase = await createClient();
  const { conteos } = await diasConConteo();
  const { vigentes } = await consolidadoDelDia(fecha, conteos);
  const pedidosSet = new Set(pedidos);
  const rs = vigentes.filter((r) => pedidosSet.has(r.id));
  if (!rs.length) return { error: "Esas líneas ya no están en el consolidado del día" };

  const ids = rs.map((r) => r.id);
  const { data: ya } = await supabase.from("balance_reclasificaciones")
    .select("conteo_envase_id, estado_nuevo, creado_en").in("conteo_envase_id", ids).order("creado_en");
  const actual = new Map<string, string>();
  for (const x of ya ?? []) actual.set(x.conteo_envase_id, x.estado_nuevo);

  const vuelven = rs.filter((r) => normEstado(r.estado_envase) === estado_nuevo).map((r) => r.id);
  const mover = rs.filter((r) => normEstado(r.estado_envase) !== estado_nuevo && (actual.get(r.id) ?? "") !== estado_nuevo);

  if (vuelven.length) {
    const { error } = await supabase.from("balance_reclasificaciones").delete().in("conteo_envase_id", vuelven);
    if (error) return { error: error.message };
  }
  if (mover.length) {
    const { error } = await supabase.from("balance_reclasificaciones").insert(mover.map((r) => ({
      conteo_envase_id: r.id, estado_original: actual.get(r.id) ?? normEstado(r.estado_envase), estado_nuevo, motivo })));
    if (error) return { error: error.message };
  }
  revalidatePath("/inventario/balance");
  return { ok: true, movidos: mover.length + vuelven.length, pasivos: await alinearPasivos(fecha) };
}

/**
 * REASIGNAR VARIAS UBICACIONES DE UNA VEZ, cada grupo a su estado (desde el modal del Balance).
 * Igual que `reasignarRenglones`, pero en UNA sola pasada: el consolidado del día se calcula una vez y la
 * Base de pasivos se alinea una vez (antes eran dos llamadas seguidas y pesaban el doble).
 * `grupos`: [{ estado_nuevo, ids, partes? }] — `partes` {id: cajas} pasa SOLO esas cajas de la ubicación (si son menos
 * que las que tiene): la ubicación se parte en dos renglones y solo la parte nueva cambia de estado.
 */
export async function reasignarPorDestino(fd: FormData) {
  try {
    const fecha = String(fd.get("fecha") ?? "");
    const motivo = (fd.get("motivo") as string) || null;
    let grupos: { estado_nuevo: string; ids: string[]; partes?: Record<string, number> }[] = [];
    try { grupos = JSON.parse(String(fd.get("grupos") ?? "[]")) } catch { /* nada */ }
    grupos = grupos.map((g) => ({ estado_nuevo: String(g.estado_nuevo ?? "").trim().toUpperCase(), ids: (g.ids ?? []).map(String), partes: g.partes ?? {} })).filter((g) => g.estado_nuevo && g.ids.length);
    if (!fecha || !grupos.length) return { error: "Faltan datos" };

    const supabase = await createClient();
    const { conteos } = await diasConConteo();
    const { vigentes } = await consolidadoDelDia(fecha, conteos);
    const porId = new Map(vigentes.map((r) => [r.id, r]));
    const todos = grupos.flatMap((g) => g.ids).filter((id) => porId.has(id));
    if (!todos.length) return { error: "Esas líneas ya no están en el consolidado del día" };

    const { data: ya } = await supabase.from("balance_reclasificaciones")
      .select("conteo_envase_id, estado_nuevo, creado_en").in("conteo_envase_id", todos).order("creado_en");
    const actual = new Map<string, string>();
    for (const x of ya ?? []) actual.set(x.conteo_envase_id, x.estado_nuevo);

    const vuelven: string[] = [];
    const filas: { conteo_envase_id: string; estado_original: string; estado_nuevo: string; motivo: string | null }[] = [];
    /* Las que pasan solo una parte: [renglón, cajas, estado nuevo]. */
    const partidas: { id: string; cajas: number; estado_nuevo: string; efectivo: string; contado: string }[] = [];
    for (const g of grupos) {
      for (const id of g.ids) {
        const r = porId.get(id); if (!r) continue;
        const total = Number(r.total_cajas) || 0;
        const x = Math.round(Number(g.partes?.[id]) || 0);
        const efectivo = actual.get(id) ?? normEstado(r.estado_envase);
        if (x > 0 && x < total) {
          if (efectivo !== g.estado_nuevo) partidas.push({ id, cajas: x, estado_nuevo: g.estado_nuevo, efectivo, contado: normEstado(r.estado_envase) });
          continue;
        }
        if (normEstado(r.estado_envase) === g.estado_nuevo) vuelven.push(id);
        else if ((actual.get(id) ?? "") !== g.estado_nuevo) filas.push({ conteo_envase_id: id, estado_original: actual.get(id) ?? normEstado(r.estado_envase), estado_nuevo: g.estado_nuevo, motivo });
      }
    }
    /* Lo que ya tenía una reasignación se reemplaza por la nueva (si no, quedarían dos para el mismo renglón). */
    const reemplazar = [...vuelven, ...filas.map((f) => f.conteo_envase_id)];
    if (reemplazar.length) {
      const { error } = await supabase.from("balance_reclasificaciones").delete().in("conteo_envase_id", reemplazar);
      if (error) return { error: error.message };
    }
    if (filas.length) {
      const { error } = await supabase.from("balance_reclasificaciones").insert(filas);
      if (error) return { error: error.message };
    }
    /* Las partes: primero se separan las cajas del renglón, luego esa parte nueva cambia de estado. */
    let partidasHechas = 0;
    for (const p of partidas) {
      const { data: d, error: eD } = await supabase.from("balance_divisiones").insert({ conteo_envase_id: p.id, cajas: p.cajas }).select("id").single();
      if (eD || !d) {
        return { error: /balance_divisiones|relation|schema cache/i.test(eD?.message ?? "")
          ? "Para pasar solo una parte de las cajas falta correr el SQL «2026-10-balance-divisiones.sql» en Supabase."
          : (eD?.message ?? "No se pudo separar esa parte") };
      }
      /* La parte nace con el estado con que se contó; si el que se quiere es ese, no necesita reasignación. */
      if (p.estado_nuevo !== p.contado) {
        const { error } = await supabase.from("balance_reclasificaciones").insert({ conteo_envase_id: d.id, estado_original: p.efectivo, estado_nuevo: p.estado_nuevo, motivo });
        if (error) return { error: error.message };
      }
      partidasHechas++;
    }
    revalidatePath("/inventario/balance");
    return { ok: true, movidos: filas.length + vuelven.length + partidasHechas, pasivos: await alinearPasivos(fecha) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo reasignar" };
  }
}

/**
 * LO PENDIENTE POR DARLE DE BAJA DE UN DÍA, para el comparativo por días: la misma cuenta del Excel «Exportar pendiente
 * de baja» (SORTING y PRESORTING del Balance + la rotura de línea del pasivo de ese día), sumado por SKU.
 * Un día por llamada: así cada día se lee aparte y uno lento no tumba a los demás.
 * `casco`: el día del casco que se cruza (el que está escogido en pantalla); sin él, el último casco hasta ese día.
 */
export async function pendienteBajaDia(fecha: string, casco?: string | null): Promise<DiaPendiente> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { fecha, filas: [], error: "Fecha no válida" };
  try {
    const b = await balanceDelDia(fecha, casco ?? null);
    if (b.fecha !== fecha) return { fecha, filas: [], error: "Ese día no tiene conteo enviado" };
    if (b.error && !b.detalle.length) return { fecha, filas: [], error: b.error };
    const filas: LineaPendiente[] = separarPendiente(b.detalle).lineas
      .map((l) => ({ desc: l.zona.desc, codigo: l.f.codigo, material: l.f.material ?? "", un: l.un }));
    try {
      const pas = await leerPasivos(fecha, fecha);
      for (const f of pas.data) if (/ROTURA\s+DE\s+L[IÍ]NEA/i.test(f.causal) && (Number(f.unidades) || 0) > 0)
        filas.push({ desc: "ROTURA DE LINEA", codigo: f.codigo, material: f.descripcion, un: Number(f.unidades) || 0 });
    } catch { /* sin Pasivos: sin rotura de línea */ }
    return { fecha, filas: sumarLineas(filas), error: null };
  } catch (e) {
    return { fecha, filas: [], error: e instanceof Error ? e.message : "No se pudo leer ese día" };
  }
}

/* =====================================================================
   PROYECCIÓN DE BAJA (30 dic 2026): se carga desde una fecha y el Balance la descuenta del pendiente por baja.
   Cada carga queda guardada con su fecha; «quitar» es una carga vacía desde un día (así el historial no se pierde).
   ===================================================================== */
type RespProy = { ok?: boolean; error?: string };
const faltaProy = (m: string) => /balance_proyeccion|does not exist|schema cache|Could not find/i.test(m);
const msjProy = (m: string) => faltaProy(m) ? `Falta correr ${SQL_PROYECCION} en Supabase.` : /row-level security|permission/i.test(m) ? "No tienes permiso de editar en Balance." : m;

async function quienSoy(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: p } = await supabase.from("perfiles").select("nombre, usuario").eq("id", user.id).maybeSingle();
  return { id: user.id, nombre: ((p as { nombre?: string; usuario?: string } | null)?.nombre || (p as { usuario?: string } | null)?.usuario || "").trim() };
}

export async function cargarProyeccion(f: { desde: string; archivo: string; materiales: { codigo: string; unidades: number }[] }): Promise<RespProy> {
  if (!proyeccionActiva()) return { error: "La proyección de baja está en prueba: se carga en el link de pruebas." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.desde)) return { error: "Escoge desde qué día queda vigente." };
  const suma = new Map<string, number>();
  for (const m of Array.isArray(f.materiales) ? f.materiales : []) {
    const codigo = String(m.codigo ?? "").trim(), u = Number(m.unidades);
    if (codigo && Number.isFinite(u) && u > 0) suma.set(codigo, (suma.get(codigo) ?? 0) + u);
  }
  if (!suma.size) return { error: "El archivo no trae materiales con cantidad." };
  if (suma.size > 5000) return { error: "Son demasiados materiales (más de 5.000)." };
  const supabase = await createClient();
  const yo = await quienSoy(supabase);
  if (!yo) return { error: "Tu sesión se cerró. Vuelve a entrar." };
  const { error: e1 } = await supabase.from("balance_proyeccion_cargas").upsert({
    desde: f.desde, archivo: String(f.archivo ?? "").slice(0, 200) || null, materiales: suma.size,
    cargado_por: yo.id, cargado_nombre: yo.nombre || null, cargado_en: new Date().toISOString(),
  });
  if (e1) return { error: msjProy(e1.message) };
  const { error: e2 } = await supabase.from("balance_proyeccion").delete().eq("desde", f.desde);
  if (e2) return { error: msjProy(e2.message) };
  const filas = [...suma].map(([codigo, unidades]) => ({ desde: f.desde, codigo, unidades }));
  for (let i = 0; i < filas.length; i += 500) {
    const { error } = await supabase.from("balance_proyeccion").insert(filas.slice(i, i + 500));
    if (error) return { error: msjProy(error.message) };
  }
  revalidatePath("/inventario/balance", "layout");
  return { ok: true };
}

/** Quita la proyección desde un día: el Balance de ese día en adelante queda como era antes de la proyección. */
export async function quitarProyeccion(desde: string): Promise<RespProy> {
  if (!proyeccionActiva()) return { error: "La proyección de baja está en prueba: se maneja en el link de pruebas." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) return { error: "Escoge desde qué día se quita." };
  const supabase = await createClient();
  const yo = await quienSoy(supabase);
  if (!yo) return { error: "Tu sesión se cerró. Vuelve a entrar." };
  const { error: e1 } = await supabase.from("balance_proyeccion_cargas").upsert({
    desde, archivo: "Proyección quitada", materiales: 0, cargado_por: yo.id, cargado_nombre: yo.nombre || null, cargado_en: new Date().toISOString(),
  });
  if (e1) return { error: msjProy(e1.message) };
  const { error: e2 } = await supabase.from("balance_proyeccion").delete().eq("desde", desde);
  if (e2) return { error: msjProy(e2.message) };
  revalidatePath("/inventario/balance", "layout");
  return { ok: true };
}

export type CargaProyeccion = { desde: string; archivo: string | null; materiales: number; cargado_nombre: string | null; cargado_en: string };

/** El historial de cargas (las más nuevas primero). */
export async function cargasProyeccion(): Promise<{ cargas: CargaProyeccion[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("balance_proyeccion_cargas").select("desde, archivo, materiales, cargado_nombre, cargado_en")
    .order("desde", { ascending: false }).limit(60);
  if (error) return { cargas: [], error: msjProy(error.message) };
  return { cargas: (data ?? []) as CargaProyeccion[], error: null };
}
