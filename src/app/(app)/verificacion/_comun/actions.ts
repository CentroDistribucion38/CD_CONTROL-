"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { misPermisos } from "@/lib/permisos";
import { usuarioActual } from "@/lib/sesion";
import { PLACA_OK, RUTAS, deLlave, esTipo, limpiarPlaca, type Chequeo, type Familia, type LineaDespacho, type TipoVerif } from "@/modulos/recibo/comun";

const SQL = "Falta correr en Supabase el SQL de Verificación (verificacion.sql).";
const msj = (m: string) => (/does not exist|schema cache|Could not find/i.test(m) ? SQL
  : /row-level security/i.test(m) ? "No tienes permiso para guardar aquí."
  : /duplicate|unique/i.test(m) ? "Ya existe." : m);
/* Se refresca TODO Verificación: las dos ramas comparten maestros (centros, placas, vehículos). */
const refrescar = (_id?: string) => { revalidatePath("/verificacion", "layout") };
const NOMBRE = { recibo: "Recibo", despacho: "Despacho" } as const;
/** El tipo de un camión (y si no existe, el error). */
async function tipoDe(viajeId: string): Promise<TipoVerif | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("recibo_viajes").select("tipo").eq("id", viajeId).maybeSingle();
  return data ? (esTipo(data.tipo) ? data.tipo : "recibo") : null;
}
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : 0 };

/* ====================================================================================================
   TORRE DE CONTROL · cargar el camión que llega
   ==================================================================================================== */
export type FormLlegada = {
  id?: string; tipo: TipoVerif; placa: string; origen: string; documento: string; transportadora: string | null;
  tipo_vh: string; verificador: string | null; destino: string | null;
  /** Cuántas estibas le caben a ESTE camión (por defecto las del tipo: sider 36). Van de 4 en 4: 2 lados × 2 niveles. */
  estibas?: number;
};

export async function guardarLlegada(f: FormLlegada) {
  const tipoV: TipoVerif = esTipo(f.tipo) ? f.tipo : "recibo";
  const permisos = await misPermisos();
  if (!permisos.puedeEditar(RUTAS[tipoV].torre)) return { error: `No tienes permiso para cargar camiones (${NOMBRE[tipoV]} › Torre de control en editar).` };
  const placa = limpiarPlaca(f.placa);
  const documento = (f.documento ?? "").replace(/\s/g, "");
  if (!PLACA_OK.test(placa)) return { error: "La placa son 3 letras y 3 números (por ejemplo XKE636)." };
  if (!f.origen) return { error: "Escoge el CD de origen." };
  if (tipoV === "despacho" && !f.destino) return { error: "Escoge el CD de destino." };
  if (!/^\d{6,12}$/.test(documento)) return { error: "El documento son solo números (de 6 a 12)." };
  const transportadora = (f.transportadora ?? "").trim() || null;
  const supabase = await createClient();

  const { data: tipo } = await supabase.from("recibo_tipos_vh").select("clave, columnas").eq("clave", f.tipo_vh || "sider").maybeSingle();
  if (!tipo) return { error: "Escoge el tipo de vehículo." };
  const pedidas = Number(f.estibas);
  if (f.estibas != null && (!Number.isFinite(pedidas) || pedidas < 4 || pedidas > 120)) return { error: "Las estibas del camión van de 4 a 120." };
  const columnas = f.estibas != null ? Math.min(30, Math.max(1, Math.ceil(pedidas / 4))) : Number(tipo.columnas);

  /* La placa recuerda su tipo de vehículo y sus estibas para la próxima vez (la transportadora ya no se pide). */
  await supabase.from("recibo_placas").upsert({ placa, tipo_vh: tipo.clave, columnas: columnas === Number(tipo.columnas) ? null : columnas }, { onConflict: "placa" });

  const fila = { tipo: tipoV, placa, origen: f.origen, documento, transportadora, tipo_vh: tipo.clave, verificador: f.verificador || null, destino: f.destino || null };
  if (f.id) {
    const { data: ya } = await supabase.from("recibo_viajes").select("estado").eq("id", f.id).maybeSingle();
    if (!ya) return { error: "Ese camión ya no existe." };
    const { error } = await supabase.from("recibo_viajes").update(ya.estado === "por_verificar" ? { ...fila, columnas } : fila).eq("id", f.id);
    if (error) return { error: msj(error.message) };
    refrescar(f.id);
    return { ok: true, id: f.id };
  }
  /* El mismo documento dos veces abierto es el mismo camión cargado dos veces. */
  const { data: doble } = await supabase.from("recibo_viajes").select("id, placa").eq("tipo", tipoV).eq("documento", documento).in("estado", ["por_verificar", "verificando"]).limit(1);
  if (doble?.length) return { error: `El documento ${documento} ya está cargado (placa ${doble[0].placa}).` };
  const { data, error } = await supabase.from("recibo_viajes").insert({ ...fila, columnas }).select("id").single();
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true, id: data.id as string };
}

/** Anular (cargado por error) o volver a abrir uno cerrado. */
export async function estadoLlegada(id: string, accion: "anular" | "reabrir" | "eliminar") {
  const tipoV = await tipoDe(id);
  if (!tipoV) return { error: "Ese camión ya no existe." };
  const permisos = await misPermisos();
  if (!permisos.puedeEditar(RUTAS[tipoV].torre)) return { error: `No tienes permiso (${NOMBRE[tipoV]} › Torre de control en editar).` };
  const supabase = await createClient();
  if (accion === "eliminar") {
    const { count } = await supabase.from("recibo_estibas").select("id", { count: "exact", head: true }).eq("viaje_id", id);
    if (count) return { error: "Ya tiene estibas verificadas: anúlalo en vez de eliminarlo." };
    const { error } = await supabase.from("recibo_viajes").delete().eq("id", id);
    if (error) return { error: msj(error.message) };
  } else {
    const { error } = await supabase.from("recibo_viajes").update(
      accion === "anular" ? { estado: "anulado" } : { estado: "verificando", cerrado_en: null, facturado_en: null, facturado_por: null },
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
  codigo: string; boom: boolean; descripcion: string; familia: string | null; fuera_maestro: boolean;
  cajas: number; rotura: number; falta: number; revision: number; sucio: number; vence: string | null;
};

async function puedeVerificar(viajeId: string) {
  const supabase = await createClient();
  const { data: v, error } = await supabase.from("recibo_viajes").select("id, tipo, estado, columnas, verificado_por, iniciado_en").eq("id", viajeId).maybeSingle();
  if (error) return { error: msj(error.message) };
  if (!v) return { error: "Ese camión ya no existe." };
  const tipoV: TipoVerif = esTipo(v.tipo) ? v.tipo : "recibo";
  const permisos = await misPermisos();
  if (!permisos.puedeEditar(RUTAS[tipoV].base)) return { error: `No tienes permiso para verificar (${NOMBRE[tipoV]} › Verificar en editar).` };
  if (v.estado === "cerrado" || v.estado === "facturado") return { error: "Este camión ya se cerró. Pídele a la torre que lo vuelva a abrir." };
  if (v.estado === "anulado") return { error: "Este camión está anulado." };
  return { supabase, v };
}

/** Guarda una o varias estibas con lo mismo (material, cajas, novedad). */
/** Guarda lo que trae cada posición. ESTIBA MIXTA: si se mandan varios SKU, cada uno es una parte de la misma estiba. */
export async function guardarEstibas(viajeId: string, lugares: string[], f: FormEstiba | FormEstiba[]) {
  const p = await puedeVerificar(viajeId);
  if ("error" in p) return { error: p.error };
  const { supabase, v } = p;
  const partes = (Array.isArray(f) ? f : [f]).slice(0, 9);
  if (!partes.length || partes.some((x) => !(x.codigo ?? "").trim())) return { error: "Escoge el material." };
  const vistos = new Set<string>();
  for (const x of partes) { const k = `${x.codigo.trim()}|${!!x.boom}`; if (vistos.has(k)) return { error: `El ${x.codigo} está dos veces en la misma estiba: súmalo en una sola línea.` }; vistos.add(k) }
  if (!lugares.length) return { error: "Marca al menos una estiba." };
  const n = Number(v.columnas);
  const yo = (await usuarioActual())?.id ?? null;
  const sitios = lugares.map((k) => deLlave(k)).filter((x) => x.columna >= 1 && x.columna <= n);
  const filas = sitios.flatMap((x) => partes.map((g, i) => ({
    viaje_id: viajeId, ...x, parte: i + 1, codigo: g.codigo.trim(), boom: !!g.boom, descripcion: (g.descripcion ?? "").trim() || null,
    familia: g.boom ? "canasta" : g.familia, fuera_maestro: !!g.fuera_maestro,
    cajas: num(g.cajas), rotura: num(g.rotura), falta: num(g.falta), revision: num(g.revision), sucio: num(g.sucio),
    vence: g.vence && /^\d{4}-\d{2}-\d{2}$/.test(g.vence) ? g.vence : null,
    verificado_por: yo, verificado_en: new Date().toISOString(),
  })));
  if (!filas.length) return { error: "Esas estibas no están en el camión." };
  const { error } = await supabase.from("recibo_estibas").upsert(filas, { onConflict: "viaje_id,lado,nivel,columna,parte" });
  if (error) return { error: msj(error.message) };
  /* Si antes la posición traía más SKU que ahora, las partes que sobran se borran. */
  const sobra = await Promise.all(sitios.map((x) => supabase.from("recibo_estibas").delete()
    .eq("viaje_id", viajeId).eq("lado", x.lado).eq("nivel", x.nivel).eq("columna", x.columna).gt("parte", partes.length)));
  const e2 = sobra.find((r) => r.error)?.error;
  if (e2) return { error: msj(e2.message) };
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

export async function cerrarRecibo(viajeId: string, observacion: string, estibasTipo?: { madera: number; pt: number }) {
  const p = await puedeVerificar(viajeId);
  if ("error" in p) return { error: p.error };
  const { count } = await p.supabase.from("recibo_estibas").select("id", { count: "exact", head: true }).eq("viaje_id", viajeId);
  if (!count) return { error: "No hay ninguna estiba verificada." };
  /* EL SOPORTE FOTOGRÁFICO ES OBLIGATORIO: sin al menos una foto del vehículo no se cierra. */
  const fotos = await p.supabase.from("recibo_fotos").select("id", { count: "exact", head: true }).eq("viaje_id", viajeId);
  if (fotos.error && /does not exist|schema cache/i.test(fotos.error.message)) return { error: SQL };
  if (!fotos.count) return { error: "Falta el soporte: toma al menos una foto del vehículo antes de cerrar." };
  const { error } = await p.supabase.from("recibo_viajes").update({
    estado: "cerrado", cerrado_en: new Date().toISOString(), observacion: (observacion ?? "").trim() || null,
    ...(estibasTipo ? { estibas_madera: Math.max(0, Math.round(num(estibasTipo.madera))), estibas_pt: Math.max(0, Math.round(num(estibasTipo.pt))) } : {}),
  }).eq("id", viajeId);
  if (error) return { error: msj(error.message) };
  refrescar(viajeId);
  return { ok: true };
}

/* ====================================================================================================
   MAESTRO
   ==================================================================================================== */
/* El área de trabajo es de Recibo, el producto terminado de Despacho; centros, placas y vehículos, de cualquiera. */
async function puedeMaestro(tipo?: TipoVerif) {
  const permisos = await misPermisos();
  return tipo ? permisos.puedeEditar(RUTAS[tipo].maestro) : permisos.puedeEditar(RUTAS.recibo.maestro) || permisos.puedeEditar(RUTAS.despacho.maestro);
}
const SIN_MAESTRO = { error: "No tienes permiso para editar este Maestro." };

export type FormMaterial = { codigo: string; boom: string | null; descripcion: string; familia: Familia; cajas_estiba: number | null; activo: boolean; orden: number; boom_caja?: string | null; boom_envase?: string | null; boom_unidades?: number | null; original?: string };

export async function guardarMaterial(f: FormMaterial) {
  if (!(await puedeMaestro("recibo"))) return SIN_MAESTRO;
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
  /* Lo que amarra el boom: la caja y el envase de la canasta, y cuántos envases lleva cada caja. */
  const bCaja = (f.boom_caja ?? "").trim() || null, bEnv = (f.boom_envase ?? "").trim() || null;
  const bUn = f.boom_unidades == null || !(Number(f.boom_unidades) > 0) ? null : Number(f.boom_unidades);
  if ((bCaja && !/^\d{1,12}$/.test(bCaja)) || (bEnv && !/^\d{1,12}$/.test(bEnv))) return { error: "La caja y el envase del boom son códigos (solo números)." };
  if ((bEnv || f.familia === "envase") && boom && !bUn) return { error: "Escribe cuántos envases lleva cada caja del boom (por ejemplo 30)." };
  const fila = { codigo, boom, descripcion, familia: f.familia, cajas_estiba: f.cajas_estiba == null || !Number.isFinite(Number(f.cajas_estiba)) ? null : Number(f.cajas_estiba), activo: !!f.activo, orden: Number(f.orden) || 0,
    boom_caja: boom ? bCaja : null, boom_envase: boom ? bEnv : null, boom_unidades: boom ? bUn : null };
  const { error } = f.original
    ? await supabase.from("recibo_materiales").update(fila).eq("codigo", f.original)
    : await supabase.from("recibo_materiales").insert(fila);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

export async function borrarMaterial(codigo: string) {
  if (!(await puedeMaestro("recibo"))) return SIN_MAESTRO;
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
  const tipoV = await tipoDe(viajeId);
  const permisos = await misPermisos();
  if (!tipoV || !permisos.puedeEditar(RUTAS[tipoV].base)) return { error: "No tienes permiso para verificar este camión." };
  if (!ruta.startsWith(`${viajeId}/`)) return { error: "Ruta de foto inválida." };
  const supabase = await createClient();
  const { error } = await supabase.from("recibo_fotos").insert({ viaje_id: viajeId, ruta, etiqueta: etiqueta || "Vehículo", bytes, tomada_en: tomada || null });
  if (error) { await supabase.storage.from("recibo").remove([ruta]); return { error: /recibo_fotos/.test(error.message) ? SQL : msj(error.message) } }
  refrescar(viajeId);
  return { ok: true };
}

export async function borrarFoto(id: string) {
  const supabase = await createClient();
  const { data: f } = await supabase.from("recibo_fotos").select("ruta, viaje_id").eq("id", id).maybeSingle();
  if (!f) return { ok: true };
  const { data: v } = await supabase.from("recibo_viajes").select("estado, tipo").eq("id", f.viaje_id).maybeSingle();
  const tipoV: TipoVerif = esTipo(v?.tipo) ? v!.tipo : "recibo";
  const permisos = await misPermisos();
  const torre = permisos.puedeEditar(RUTAS[tipoV].torre);
  if (!permisos.puedeEditar(RUTAS[tipoV].base) && !torre) return { error: "No tienes permiso para borrar fotos." };
  if ((v?.estado === "cerrado" || v?.estado === "facturado") && !torre) return { error: "El camión está cerrado: pídele a la torre que lo vuelva a abrir." };
  await supabase.storage.from("recibo").remove([f.ruta as string]);
  const { error } = await supabase.from("recibo_fotos").delete().eq("id", id);
  if (error) return { error: msj(error.message) };
  refrescar(f.viaje_id as string);
  return { ok: true };
}

/* ====================================================================================================
   DESPACHO · el FACTURADOR coteja lo verificado con la factura
   ==================================================================================================== */
export async function facturar(viajeId: string, f: { factura: string; chequeo: Chequeo; obs: string }) {
  const permisos = await misPermisos();
  if (!permisos.puedeEditar(RUTAS.despacho.factura!)) return { error: "No tienes permiso (Despacho › Facturación en editar)." };
  const factura = (f.factura ?? "").replace(/\s/g, "");
  if (!/^[A-Za-z0-9-]{4,20}$/.test(factura)) return { error: "Escribe el número de la factura." };
  const ch: Chequeo = { cajas: !!f.chequeo?.cajas, destino: !!f.chequeo?.destino, cnt: !!f.chequeo?.cnt, sku: !!f.chequeo?.sku };
  const obs = (f.obs ?? "").trim();
  if (!(ch.cajas && ch.destino && ch.cnt && ch.sku) && !obs) return { error: "Lo que no coincide con la factura va explicado en la observación." };
  const supabase = await createClient();
  const { data: v } = await supabase.from("recibo_viajes").select("tipo, estado").eq("id", viajeId).maybeSingle();
  if (!v || v.tipo !== "despacho") return { error: "Ese despacho ya no existe." };
  if (v.estado !== "cerrado" && v.estado !== "facturado") return { error: "El verificador todavía no ha cerrado este camión." };
  const yo = (await usuarioActual())?.id ?? null;
  const { error } = await supabase.from("recibo_viajes").update({
    estado: "facturado", factura, factura_chequeo: ch, factura_obs: obs || null, facturado_por: yo, facturado_en: new Date().toISOString(),
  }).eq("id", viajeId);
  if (error) return { error: msj(error.message) };
  refrescar(viajeId);
  return { ok: true };
}

/* ====================================================================================================
   MAESTRO DE DESPACHO · el producto terminado (con su factor de estiba)
   ==================================================================================================== */
export type FormProducto = { codigo: string; descripcion: string; familia: string; unidades: number | null; plancha: number | null; alto: number | null; factor: number | null; tipo: string; activo: boolean; original?: string };

export async function guardarProducto(f: FormProducto) {
  if (!(await puedeMaestro("despacho"))) return SIN_MAESTRO;
  const codigo = (f.codigo ?? "").trim(), descripcion = (f.descripcion ?? "").trim();
  if (!/^\d{1,12}$/.test(codigo)) return { error: "El código son solo números." };
  if (!descripcion) return { error: "Escribe la descripción." };
  const n = (x: number | null) => (x == null || !Number.isFinite(Number(x)) || Number(x) <= 0 ? null : Number(x));
  const plancha = n(f.plancha), alto = n(f.alto);
  const fila = { codigo, descripcion, familia: (f.familia ?? "").trim() || null, unidades: n(f.unidades), plancha, alto,
    factor: n(f.factor) ?? (plancha && alto ? plancha * alto : null), tipo: (f.tipo ?? "").trim().toUpperCase() || null, activo: !!f.activo };
  const supabase = await createClient();
  const { error } = f.original
    ? await supabase.from("recibo_productos").update(fila).eq("codigo", f.original)
    : await supabase.from("recibo_productos").insert(fila);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

export async function borrarProducto(codigo: string) {
  if (!(await puedeMaestro("despacho"))) return SIN_MAESTRO;
  const supabase = await createClient();
  const { error } = await supabase.from("recibo_productos").delete().eq("codigo", codigo);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/* ====================================================================================================
   DESPACHO COMO EL FORMATO DE PAPEL: el verificador abre el camión con la placa y llena las líneas
   (SKU, estibas, factor, cajas cubicadas, FV); el destino lo escoge, el origen es el CD (Barranquilla por defecto).
   ==================================================================================================== */
export async function crearDespacho(f: { placa: string; origen: string; destino: string; documento?: string }) {
  const permisos = await misPermisos();
  if (!permisos.puedeEditar(RUTAS.despacho.base)) return { error: "No tienes permiso para verificar despachos (Despacho › Verificar en editar)." };
  const placa = limpiarPlaca(f.placa);
  if (!PLACA_OK.test(placa)) return { error: "La placa son 3 letras y 3 números (por ejemplo XKE636)." };
  if (!f.origen) return { error: "Escoge el CD de origen." };
  if (!f.destino) return { error: "Escoge el destino." };
  const supabase = await createClient();
  /* La misma placa abierta dos veces es el mismo camión: se sigue el que ya está. */
  const { data: ya } = await supabase.from("recibo_viajes").select("id").eq("tipo", "despacho").eq("placa", placa).in("estado", ["por_verificar", "verificando"]).limit(1);
  if (ya?.length) return { ok: true, id: ya[0].id as string, seguia: true };
  const yo = await usuarioActual();
  await supabase.from("recibo_placas").upsert({ placa }, { onConflict: "placa", ignoreDuplicates: true });
  const { data, error } = await supabase.from("recibo_viajes").insert({
    tipo: "despacho", placa, origen: f.origen, destino: f.destino, documento: (f.documento ?? "").replace(/\s/g, ""),
    tipo_vh: "sider", estado: "verificando", verificado_por: yo?.id ?? null, iniciado_en: new Date().toISOString(), lineas: [],
  }).select("id").single();
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true, id: data.id as string };
}

function limpiarLineas(lineas: LineaDespacho[]) {
  return (lineas ?? []).map((l) => ({
    sku: String(l.sku ?? "").trim(), descripcion: String(l.descripcion ?? "").trim().slice(0, 120),
    estibas: num(l.estibas), factor: l.factor == null ? null : num(l.factor), cajas: num(l.cajas),
    vence: /^\d{4}-\d{2}-\d{2}$/.test(String(l.vence ?? "")) ? String(l.vence) : null,
  })).filter((l) => l.sku || l.estibas || l.cajas);
}

export async function guardarDespacho(viajeId: string, d: { lineas: LineaDespacho[]; madera: number; pt: number; destino?: string }) {
  const p = await puedeVerificar(viajeId);
  if ("error" in p) return { error: p.error };
  const lineas = limpiarLineas(d.lineas);
  const yo = await usuarioActual();
  const { error } = await p.supabase.from("recibo_viajes").update({
    lineas, estibas_madera: Math.round(num(d.madera)), estibas_pt: Math.round(num(d.pt)),
    ...(d.destino ? { destino: d.destino } : {}),
    ...(p.v.estado === "por_verificar" ? { estado: "verificando", iniciado_en: new Date().toISOString(), verificado_por: yo?.id ?? null } : {}),
  }).eq("id", viajeId);
  if (error) return { error: msj(error.message) };
  return { ok: true };
}

export async function cerrarDespacho(viajeId: string, d: { lineas: LineaDespacho[]; madera: number; pt: number; obs: string }) {
  const p = await puedeVerificar(viajeId);
  if ("error" in p) return { error: p.error };
  const lineas = limpiarLineas(d.lineas);
  if (!lineas.length) return { error: "Agrega al menos un SKU." };
  const mala = lineas.findIndex((l) => !l.sku || !(l.estibas > 0) || !(l.cajas > 0));
  if (mala >= 0) return { error: `Línea ${mala + 1}: falta el SKU, las estibas o las cajas.` };
  const fotos = await p.supabase.from("recibo_fotos").select("id", { count: "exact", head: true }).eq("viaje_id", viajeId);
  if (fotos.error && /does not exist|schema cache/i.test(fotos.error.message)) return { error: SQL };
  if (!fotos.count) return { error: "Falta el soporte: toma al menos una foto del vehículo (360°) antes de cerrar." };
  const yo = await usuarioActual();
  const { error } = await p.supabase.from("recibo_viajes").update({
    lineas, estibas_madera: Math.round(num(d.madera)), estibas_pt: Math.round(num(d.pt)),
    estado: "cerrado", cerrado_en: new Date().toISOString(), observacion: (d.obs ?? "").trim() || null,
    verificado_por: p.v.verificado_por ?? yo?.id ?? null,
  }).eq("id", viajeId);
  if (error) return { error: msj(error.message) };
  refrescar(viajeId);
  return { ok: true };
}
