/**
 * RECIBO — lectura (servidor).
 * Si las tablas no existen todavía (falta correr supabase/modulos/recibo.sql), se dice en vez de romper.
 */
import { createClient } from "@/lib/supabase/server";
import type { Estiba, FotoRecibo, Material, Origen, Placa, Producto, TipoVerif, TipoVh, Transportadora, Viaje } from "./comun";
import { novedadDe } from "./comun";

export * from "./comun";

const falta = (m?: string) => !!m && /does not exist|schema cache|Could not find/i.test(m);

/** Lo que se escoge al verificar: el área de trabajo (recibo) o el producto terminado (despacho), más lo compartido. */
export async function maestroRecibo(tipo: TipoVerif = "recibo") {
  const supabase = await createClient();
  const vacio = Promise.resolve({ data: [] as unknown[], error: null });
  const [m, o, t, v, p, pr] = await Promise.all([
    tipo === "recibo" ? supabase.from("recibo_materiales").select("*").order("orden").order("codigo").limit(5000) : vacio,
    supabase.from("recibo_origenes").select("*").order("orden").order("codigo"),
    supabase.from("recibo_transportadoras").select("*").order("nombre"),
    supabase.from("recibo_tipos_vh").select("*").order("orden").order("clave"),
    supabase.from("recibo_placas").select("*").order("placa").limit(5000),
    tipo === "despacho" ? supabase.from("recibo_productos").select("*").order("codigo").limit(10000) : vacio,
  ]);
  const error = m.error ?? o.error ?? t.error ?? v.error ?? p.error ?? pr.error;
  const num = (x: unknown) => (x == null ? null : Number(x));
  return {
    materiales: ((m.data ?? []) as Material[]).map((x) => ({ ...x, cajas_estiba: x.cajas_estiba == null ? null : Number(x.cajas_estiba), boom_unidades: num(x.boom_unidades) })),
    origenes: (o.data ?? []) as Origen[],
    transportadoras: (t.data ?? []) as Transportadora[],
    tipos: ((v.data ?? []) as TipoVh[]).map((x) => ({ ...x, columnas: Number(x.columnas) })),
    placas: (p.data ?? []) as Placa[],
    productos: ((pr.data ?? []) as Producto[]).map((x) => ({ ...x, unidades: num(x.unidades), plancha: num(x.plancha), alto: num(x.alto), factor: num(x.factor) })),
    falta: falta(error?.message),
    error: error?.message ?? null,
  };
}

/** Los nombres de quienes verifican (para la torre y las tarjetas). */
async function nombres(ids: string[]) {
  const lista = [...new Set(ids.filter(Boolean))];
  if (!lista.length) return new Map<string, string>();
  const supabase = await createClient();
  const { data } = await supabase.from("perfiles").select("id, nombre").in("id", lista);
  return new Map((data ?? []).map((p) => [p.id as string, (p.nombre as string) || ""]));
}

/**
 * Los camiones desde `desde` (ISO) y todos los que siguen abiertos aunque sean más viejos, con cuántas estibas
 * llevan y cuántas tienen novedad.
 */
export async function viajesRecibo(desde: string, tipo: TipoVerif = "recibo", abiertos: string[] = ["por_verificar", "verificando"]) {
  const supabase = await createClient();
  const [a, b] = await Promise.all([
    supabase.from("recibo_viajes").select("*").eq("tipo", tipo).gte("llego_en", desde).order("llego_en", { ascending: false }).limit(500),
    supabase.from("recibo_viajes").select("*").eq("tipo", tipo).in("estado", abiertos).lt("llego_en", desde).order("llego_en", { ascending: false }).limit(200),
  ]);
  /* Antes de correr el SQL de Verificación no existe la columna «tipo». */
  if (a.error && /tipo/.test(a.error.message)) return { viajes: [] as Viaje[], falta: true, error: "Falta correr en Supabase el SQL de Verificación (verificacion.sql)." };
  const error = a.error ?? b.error;
  if (error) return { viajes: [] as Viaje[], falta: falta(error.message), error: error.message };
  const viajes = [...(a.data ?? []), ...(b.data ?? [])] as Viaje[];
  const ids = viajes.map((v) => v.id);
  const cuenta = new Map<string, { e: number; n: number }>();
  for (let k = 0; k < ids.length; k += 200) {
    const { data } = await supabase.from("recibo_estibas").select("viaje_id, parte, rotura, falta, revision, sucio").in("viaje_id", ids.slice(k, k + 200)).limit(20000);
    for (const e of data ?? []) {
      const c = cuenta.get(e.viaje_id) ?? { e: 0, n: 0 };
      if ((Number(e.parte) || 1) === 1) c.e++;   // las posiciones llenas: la parte 1 de cada una
      if (novedadDe(e as Estiba) > 0) c.n++;
      cuenta.set(e.viaje_id, c);
    }
  }
  const nom = await nombres(viajes.flatMap((v) => [v.verificador ?? "", v.verificado_por ?? "", v.facturado_por ?? ""]));
  return {
    viajes: viajes.map((v) => ({
      ...v, columnas: Number(v.columnas),
      estibas: cuenta.get(v.id)?.e ?? 0, novedades: cuenta.get(v.id)?.n ?? 0,
      verificador_nombre: nom.get(v.verificado_por ?? "") || nom.get(v.verificador ?? "") || null,
      facturador_nombre: nom.get(v.facturado_por ?? "") || null,
    })),
    falta: false, error: null as string | null,
  };
}

export async function viajeConEstibas(id: string) {
  const supabase = await createClient();
  const [v, e] = await Promise.all([
    supabase.from("recibo_viajes").select("*").eq("id", id).maybeSingle(),
    supabase.from("recibo_estibas").select("*").eq("viaje_id", id),
  ]);
  const error = v.error ?? e.error;
  if (error) return { viaje: null, estibas: [] as Estiba[], falta: falta(error.message), error: error.message };
  const n = (x: unknown) => Number(x) || 0;
  return {
    viaje: v.data ? ({ ...(v.data as Viaje), columnas: Number(v.data.columnas) }) : null,
    estibas: ((e.data ?? []) as Estiba[]).map((x) => ({ ...x, columna: Number(x.columna), parte: Number(x.parte) || 1, cajas: n(x.cajas), rotura: n(x.rotura), falta: n(x.falta), revision: n(x.revision), sucio: n(x.sucio) })),
    falta: false, error: null as string | null,
  };
}

/** Quienes pueden verificar (para el desplegable de la torre): perfiles activos. */
export async function verificadores() {
  const supabase = await createClient();
  const { data } = await supabase.from("perfiles").select("id, nombre").eq("activo", true).order("nombre").limit(1000);
  return (data ?? []).filter((p) => (p.nombre as string)?.trim()).map((p) => ({ id: p.id as string, nombre: p.nombre as string }));
}

/** Las fotos del soporte de un camión, con enlaces firmados. Si falta el SQL de fotos, lista vacía (no rompe). */
export async function fotosRecibo(viajeId: string): Promise<{ fotos: FotoRecibo[]; falta: boolean }> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("recibo_fotos").select("id, ruta, etiqueta, tomada_en").eq("viaje_id", viajeId).order("creado_en");
  if (error) return { fotos: [], falta: falta(error.message) };
  const lista = data ?? [];
  if (!lista.length) return { fotos: [], falta: false };
  const { data: firmadas } = await supabase.storage.from("recibo").createSignedUrls(lista.map((f) => f.ruta as string), 3600);
  const url = new Map((firmadas ?? []).map((x) => [x.path, x.signedUrl]));
  return { fotos: lista.map((f) => ({ ...(f as Omit<FotoRecibo, "url">), url: url.get(f.ruta as string) ?? null })), falta: false };
}

/** Para facturación: lo cargado en cada despacho, sumado por SKU (estibas, cajas y la FV más próxima). */
export type LineaSku = { codigo: string; descripcion: string; estibas: number; cajas: number; vence: string | null };
export async function resumenPorSku(ids: string[]) {
  const supabase = await createClient();
  const out = new Map<string, LineaSku[]>();
  for (let k = 0; k < ids.length; k += 100) {
    const { data } = await supabase.from("recibo_estibas").select("viaje_id, codigo, descripcion, cajas, vence").in("viaje_id", ids.slice(k, k + 100)).limit(20000);
    for (const e of data ?? []) {
      const l = out.get(e.viaje_id) ?? [];
      let s = l.find((x) => x.codigo === e.codigo);
      if (!s) { s = { codigo: e.codigo, descripcion: e.descripcion ?? "", estibas: 0, cajas: 0, vence: null }; l.push(s) }
      s.estibas++; s.cajas += Number(e.cajas) || 0;
      if (e.vence && (!s.vence || e.vence < s.vence)) s.vence = e.vence;
      out.set(e.viaje_id, l);
    }
  }
  for (const l of out.values()) l.sort((a, b) => b.cajas - a.cajas);
  return out;
}
