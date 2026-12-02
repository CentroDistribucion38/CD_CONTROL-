"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { misPermisos } from "@/lib/permisos";
import { usuarioActual } from "@/lib/sesion";
import { PLACA_OK, deLlave, limpiarPlaca, type Familia } from "@/modulos/recibo/comun";

const SQL = "Falta correr supabase/modulos/recibo.sql en Supabase.";
const msj = (m: string) => (/does not exist|schema cache|Could not find/i.test(m) ? SQL
  : /row-level security/i.test(m) ? "No tienes permiso para guardar aquí."
  : /duplicate|unique/i.test(m) ? "Ya existe." : m);
const refrescar = (id?: string) => {
  revalidatePath("/recibo"); revalidatePath("/recibo/llegadas"); revalidatePath("/recibo/maestro");
  if (id) revalidatePath(`/recibo/${id}`);
};
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : 0 };

/* ====================================================================================================
   TORRE DE CONTROL · cargar el camión que llega
   ==================================================================================================== */
export type FormLlegada = {
  id?: string; placa: string; origen: string; documento: string; transportadora: string | null;
  tipo_vh: string; verificador: string | null; destino: string | null;
};

export async function guardarLlegada(f: FormLlegada) {
  const permisos = await misPermisos();
  if (!permisos.puedeEditar("/recibo/llegadas")) return { error: "No tienes permiso para cargar camiones (Torre de control en editar)." };
  const placa = limpiarPlaca(f.placa);
  const documento = (f.documento ?? "").replace(/\s/g, "");
  if (!PLACA_OK.test(placa)) return { error: "La placa son 3 letras y 3 números (por ejemplo XKE636)." };
  if (!f.origen) return { error: "Escoge el CD de origen." };
  if (!/^\d{6,12}$/.test(documento)) return { error: "El documento son solo números (de 6 a 12)." };
  const transportadora = (f.transportadora ?? "").trim() || null;
  const supabase = await createClient();

  const { data: tipo } = await supabase.from("recibo_tipos_vh").select("clave, columnas").eq("clave", f.tipo_vh || "sider").maybeSingle();
  if (!tipo) return { error: "Escoge el tipo de vehículo." };

  /* La placa recuerda su tipo de vehículo para la próxima vez (la transportadora ya no se pide). */
  await supabase.from("recibo_placas").upsert({ placa, tipo_vh: tipo.clave }, { onConflict: "placa" });

  const fila = { placa, origen: f.origen, documento, transportadora, tipo_vh: tipo.clave, verificador: f.verificador || null, destino: f.destino || null };
  if (f.id) {
    const { data: ya } = await supabase.from("recibo_viajes").select("estado").eq("id", f.id).maybeSingle();
    if (!ya) return { error: "Ese camión ya no existe." };
    const { error } = await supabase.from("recibo_viajes").update(ya.estado === "por_verificar" ? { ...fila, columnas: tipo.columnas } : fila).eq("id", f.id);
    if (error) return { error: msj(error.message) };
    refrescar(f.id);
    return { ok: true, id: f.id };
  }
  /* El mismo documento dos veces abierto es el mismo camión cargado dos veces. */
  const { data: doble } = await supabase.from("recibo_viajes").select("id, placa").eq("documento", documento).in("estado", ["por_verificar", "verificando"]).limit(1);
  if (doble?.length) return { error: `El documento ${documento} ya está cargado (placa ${doble[0].placa}).` };
  const { data, error } = await supabase.from("recibo_viajes").insert({ ...fila, columnas: tipo.columnas }).select("id").single();
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true, id: data.id as string };
}

/** Anular (cargado por error) o volver a abrir uno cerrado. */
export async function estadoLlegada(id: string, accion: "anular" | "reabrir" | "eliminar") {
  const permisos = await misPermisos();
  if (!permisos.puedeEditar("/recibo/llegadas")) return { error: "No tienes permiso (Torre de control en editar)." };
  const supabase = await createClient();
  if (accion === "eliminar") {
    const { count } = await supabase.from("recibo_estibas").select("id", { count: "exact", head: true }).eq("viaje_id", id);
    if (count) return { error: "Ya tiene estibas verificadas: anúlalo en vez de eliminarlo." };
    const { error } = await supabase.from("recibo_viajes").delete().eq("id", id);
    if (error) return { error: msj(error.message) };
  } else {
    const { error } = await supabase.from("recibo_viajes").update(
      accion === "anular" ? { estado: "anulado" } : { estado: "verificando", cerrado_en: null },
    ).eq("id", id);
    if (error) return { error: msj(error.message) };
  }
  refrescar(id);
  return { ok: true };
}

/* ====================================================================================================
   VERIFICADOR · llenar el camión
   ==================================================================================================== */
export type FormEstiba = {
  codigo: string; boom: boolean; descripcion: string; familia: Familia | "canasta" | null; fuera_maestro: boolean;
  cajas: number; rotura: number; falta: number; revision: number; sucio: number; vence: string | null;
};

async function puedeVerificar(viajeId: string) {
  const permisos = await misPermisos();
  if (!permisos.puedeEditar("/recibo")) return { error: "No tienes permiso para verificar (Recibo › Verificar en editar)." };
  const supabase = await createClient();
  const { data: v, error } = await supabase.from("recibo_viajes").select("id, estado, columnas, verificado_por, iniciado_en").eq("id", viajeId).maybeSingle();
  if (error) return { error: msj(error.message) };
  if (!v) return { error: "Ese camión ya no existe." };
  if (v.estado === "cerrado") return { error: "Este camión ya se cerró. Pídele a la torre que lo vuelva a abrir." };
  if (v.estado === "anulado") return { error: "Este camión está anulado." };
  return { supabase, v };
}

/** Guarda una o varias estibas con lo mismo (material, cajas, novedad). */
export async function guardarEstibas(viajeId: string, lugares: string[], f: FormEstiba) {
  const p = await puedeVerificar(viajeId);
  if ("error" in p) return { error: p.error };
  const { supabase, v } = p;
  const codigo = (f.codigo ?? "").trim();
  if (!codigo) return { error: "Escoge el material." };
  if (!lugares.length) return { error: "Marca al menos una estiba." };
  const n = Number(v.columnas);
  const yo = (await usuarioActual())?.id ?? null;
  const filas = lugares.map((k) => deLlave(k)).filter((x) => x.columna >= 1 && x.columna <= n).map((x) => ({
    viaje_id: viajeId, ...x, codigo, boom: !!f.boom, descripcion: (f.descripcion ?? "").trim() || null,
    familia: f.boom ? "canasta" : f.familia, fuera_maestro: !!f.fuera_maestro,
    cajas: num(f.cajas), rotura: num(f.rotura), falta: num(f.falta), revision: num(f.revision), sucio: num(f.sucio),
    vence: f.vence && /^\d{4}-\d{2}-\d{2}$/.test(f.vence) ? f.vence : null,
    verificado_por: yo, verificado_en: new Date().toISOString(),
  }));
  if (!filas.length) return { error: "Esas estibas no están en el camión." };
  const { error } = await supabase.from("recibo_estibas").upsert(filas, { onConflict: "viaje_id,lado,nivel,columna" });
  if (error) return { error: msj(error.message) };
  await supabase.from("recibo_viajes").update({
    estado: "verificando", ...(v.verificado_por ? {} : { verificado_por: yo }), ...(v.iniciado_en ? {} : { iniciado_en: new Date().toISOString() }),
  }).eq("id", viajeId);
  refrescar(viajeId);
  return { ok: true, guardadas: filas.length };
}

export async function borrarEstibas(viajeId: string, lugares: string[]) {
  const p = await puedeVerificar(viajeId);
  if ("error" in p) return { error: p.error };
  for (const k of lugares) {
    const x = deLlave(k);
    const { error } = await p.supabase.from("recibo_estibas").delete().eq("viaje_id", viajeId).eq("lado", x.lado).eq("nivel", x.nivel).eq("columna", x.columna);
    if (error) return { error: msj(error.message) };
  }
  refrescar(viajeId);
  return { ok: true };
}

/** «+» : el vehículo es más largo. «−» solo quita la última columna si está vacía en los dos lados. */
export async function cambiarColumnas(viajeId: string, delta: 1 | -1) {
  const p = await puedeVerificar(viajeId);
  if ("error" in p) return { error: p.error };
  const n = Number(p.v.columnas) + delta;
  if (n < 1 || n > 30) return { error: delta > 0 ? "Máximo 30 estibas a lo largo." : "El camión necesita al menos una columna." };
  if (delta < 0) {
    const { count } = await p.supabase.from("recibo_estibas").select("id", { count: "exact", head: true }).eq("viaje_id", viajeId).eq("columna", n + 1);
    if (count) return { error: "La última columna tiene estibas verificadas: bórralas primero." };
  }
  const { error } = await p.supabase.from("recibo_viajes").update({ columnas: n }).eq("id", viajeId);
  if (error) return { error: msj(error.message) };
  refrescar(viajeId);
  return { ok: true, columnas: n };
}

export async function cerrarRecibo(viajeId: string, observacion: string) {
  const p = await puedeVerificar(viajeId);
  if ("error" in p) return { error: p.error };
  const { count } = await p.supabase.from("recibo_estibas").select("id", { count: "exact", head: true }).eq("viaje_id", viajeId);
  if (!count) return { error: "No hay ninguna estiba verificada." };
  /* EL SOPORTE FOTOGRÁFICO ES OBLIGATORIO: sin al menos una foto del vehículo no se cierra. */
  const fotos = await p.supabase.from("recibo_fotos").select("id", { count: "exact", head: true }).eq("viaje_id", viajeId);
  if (fotos.error && /does not exist|schema cache/i.test(fotos.error.message)) return { error: "Falta correr en Supabase el SQL de fotos de Recibo (2026-12-recibo-fotos.sql)." };
  if (!fotos.count) return { error: "Falta el soporte: toma al menos una foto del vehículo antes de cerrar." };
  const { error } = await p.supabase.from("recibo_viajes").update({
    estado: "cerrado", cerrado_en: new Date().toISOString(), observacion: (observacion ?? "").trim() || null,
  }).eq("id", viajeId);
  if (error) return { error: msj(error.message) };
  refrescar(viajeId);
  return { ok: true };
}

/* ====================================================================================================
   MAESTRO
   ==================================================================================================== */
async function puedeMaestro() {
  const permisos = await misPermisos();
  return permisos.puedeEditar("/recibo/maestro");
}
const SIN_MAESTRO = { error: "No tienes permiso para editar el Maestro de Recibo." };

export type FormMaterial = { codigo: string; boom: string | null; descripcion: string; familia: Familia; cajas_estiba: number | null; activo: boolean; orden: number; original?: string };

export async function guardarMaterial(f: FormMaterial) {
  if (!(await puedeMaestro())) return SIN_MAESTRO;
  const codigo = (f.codigo ?? "").trim(), boom = (f.boom ?? "").trim() || null, descripcion = (f.descripcion ?? "").trim();
  if (!/^\d{1,12}$/.test(codigo)) return { error: "El código son solo números." };
  if (boom && !/^\d{1,12}$/.test(boom)) return { error: "El boom son solo números." };
  if (boom && boom === codigo) return { error: "El boom no puede ser el mismo código." };
  if (!descripcion) return { error: "Escribe la descripción." };
  if (!["envase", "cajas", "retornable", "lata", "pet"].includes(f.familia)) return { error: "Escoge la familia." };
  const supabase = await createClient();
  /* Un código no puede ser a la vez código de uno y boom de otro: el verificador no sabría cuál es. */
  const { data: choque } = await supabase.from("recibo_materiales").select("codigo, boom")
    .or(`boom.eq.${codigo}${boom ? `,codigo.eq.${boom},boom.eq.${boom}` : ""}`).limit(5);
  const otro = (choque ?? []).find((x) => x.codigo !== (f.original ?? codigo));
  if (otro) return { error: `Choca con ${otro.codigo}${otro.boom ? ` (boom ${otro.boom})` : ""}.` };
  const fila = { codigo, boom, descripcion, familia: f.familia, cajas_estiba: f.cajas_estiba == null || !Number.isFinite(Number(f.cajas_estiba)) ? null : Number(f.cajas_estiba), activo: !!f.activo, orden: Number(f.orden) || 0 };
  const { error } = f.original
    ? await supabase.from("recibo_materiales").update(fila).eq("codigo", f.original)
    : await supabase.from("recibo_materiales").insert(fila);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

export async function borrarMaterial(codigo: string) {
  if (!(await puedeMaestro())) return SIN_MAESTRO;
  const supabase = await createClient();
  const { error } = await supabase.from("recibo_materiales").delete().eq("codigo", codigo);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

type Lista = "origenes" | "transportadoras" | "tipos" | "placas";
const TABLA: Record<Lista, string> = { origenes: "recibo_origenes", transportadoras: "recibo_transportadoras", tipos: "recibo_tipos_vh", placas: "recibo_placas" };
const LLAVE: Record<Lista, string> = { origenes: "codigo", transportadoras: "nombre", tipos: "clave", placas: "placa" };

/** Guarda una fila de las listas cortas del maestro (orígenes, transportadoras, tipos de vehículo, placas). */
export async function guardarFila(lista: Lista, fila: Record<string, string | number | boolean | null>, original?: string) {
  if (!(await puedeMaestro())) return SIN_MAESTRO;
  const k = LLAVE[lista];
  const limpia: Record<string, string | number | boolean | null> = {};
  for (const [c, v] of Object.entries(fila)) limpia[c] = typeof v === "string" ? v.trim() : v;
  if (lista === "placas") {
    limpia.placa = limpiarPlaca(String(limpia.placa ?? ""));
    if (!PLACA_OK.test(String(limpia.placa))) return { error: "La placa son 3 letras y 3 números (por ejemplo XKE636)." };
  }
  if (lista === "tipos") {
    limpia.clave = String(limpia.clave ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "");
    const c = Number(limpia.columnas);
    if (!Number.isInteger(c) || c < 1 || c > 30) return { error: "Las estibas a lo largo van de 1 a 30." };
  }
  if (!limpia[k]) return { error: "Falta el dato principal." };
  for (const c of ["transportadora", "tipo_vh"]) if (c in limpia && !limpia[c]) limpia[c] = null;
  const supabase = await createClient();
  const { error } = original
    ? await supabase.from(TABLA[lista]).update(limpia).eq(k, original)
    : await supabase.from(TABLA[lista]).insert(limpia);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

export async function borrarFila(lista: Lista, valor: string) {
  if (!(await puedeMaestro())) return SIN_MAESTRO;
  const supabase = await createClient();
  const { error } = await supabase.from(TABLA[lista]).delete().eq(LLAVE[lista], valor);
  if (error) return { error: /foreign key|violates/i.test(error.message) ? "Está en uso: desactívalo en vez de borrarlo." : msj(error.message) };
  refrescar();
  return { ok: true };
}

/** Registra una foto ya subida al bucket «recibo» (la sube el celular, sellada con placa y hora). */
export async function registrarFoto(viajeId: string, ruta: string, etiqueta: string, bytes: number, tomada: string) {
  const permisos = await misPermisos();
  if (!permisos.puedeEditar("/recibo")) return { error: "No tienes permiso para verificar (Recibo › Verificar en editar)." };
  if (!ruta.startsWith(`${viajeId}/`)) return { error: "Ruta de foto inválida." };
  const supabase = await createClient();
  const { error } = await supabase.from("recibo_fotos").insert({ viaje_id: viajeId, ruta, etiqueta: etiqueta || "Vehículo", bytes, tomada_en: tomada || null });
  if (error) { await supabase.storage.from("recibo").remove([ruta]); return { error: /recibo_fotos/.test(error.message) ? "Falta correr en Supabase el SQL de fotos de Recibo (2026-12-recibo-fotos.sql)." : msj(error.message) } }
  refrescar(viajeId);
  return { ok: true };
}

export async function borrarFoto(id: string) {
  const permisos = await misPermisos();
  if (!permisos.puedeEditar("/recibo") && !permisos.puedeEditar("/recibo/llegadas")) return { error: "No tienes permiso para borrar fotos." };
  const supabase = await createClient();
  const { data: f } = await supabase.from("recibo_fotos").select("ruta, viaje_id").eq("id", id).maybeSingle();
  if (!f) return { ok: true };
  const { data: v } = await supabase.from("recibo_viajes").select("estado").eq("id", f.viaje_id).maybeSingle();
  if (v?.estado === "cerrado" && !permisos.puedeEditar("/recibo/llegadas")) return { error: "El recibo está cerrado: pídele a la torre que lo vuelva a abrir." };
  await supabase.storage.from("recibo").remove([f.ruta as string]);
  const { error } = await supabase.from("recibo_fotos").delete().eq("id", id);
  if (error) return { error: msj(error.message) };
  refrescar(f.viaje_id as string);
  return { ok: true };
}
