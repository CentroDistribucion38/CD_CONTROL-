import { createClient } from "@/lib/supabase/server";
import { todas } from "@/modulos/inventario/paginas";
import { REGLAS_VERT_BASE, type ProductoVert, type ReglaVert } from "./leer";

/**
 * VERTIMIENTO · LO QUE SE LEE DE LA BASE.
 * El pendiente sale de la vista v_vert_pendiente (inventario inicial + bajas que suman − lo vertido efectivo); lo vertido
 * y lo cargado, de sus tablas. Todo por páginas: PostgREST corta en 1.000 filas sin avisar.
 */

export type PendienteVert = {
  sku: string; descripcion: string; familia: string;
  inicial: number; bajas: number; vertido: number; de_mas: number; de_mas_abiertos: number; pendiente: number;
  hl_caja: number | null;
};
export type VertidoVert = {
  id: string; sku: string; descripcion: string | null; cajas: number; habia: number; de_mas: number; motivo: string | null;
  hl: number | null; turno: number; fecha: string; creado_en: string; creado_por: string | null; quien: string;
  revisado: boolean; revisado_en: string | null; nota_revision: string | null; revisor: string | null;
  unidades: number | null; isotanques: number;
};
/** Lo que hay de un SKU en una ubicación (BODEGA 38, BTS, EXPORTACIÓN, CARNAVAL…), en cajas. */
export type UbicacionVert = { sku: string; ubicacion: string; cajas: number; hl_caja: number | null };
export type TrasladoVert = {
  id: string; sku: string; descripcion: string | null; desde: string; hasta: string; cajas: number; unidades: number | null;
  nota: string | null; turno: number; fecha: string; creado_en: string; creado_por: string | null; quien: string;
};
export type CargaVert = { id: string; tipo: "inicial" | "baja"; archivo: string; fecha: string; leidas: number; creado_en: string; quien: string; filas: number; cajas: number; hl: number };
export type EntradaVert = {
  id: string; carga_id: string; tipo: "inicial" | "baja"; fecha: string; almacen: string | null; ubicacion: string | null; documento: string | null;
  sku: string; descripcion: string | null; cajas: number; texto: string | null; destino: "pendiente" | "excluida" | "registro"; regla: string | null; hl: number | null;
};

const num = (v: unknown) => (v == null ? 0 : Number(v));
const falta = (m?: string) => !!m && /does not exist|schema cache|relation .* does not exist|Could not find/i.test(m);

async function nombres(ids: string[]): Promise<Map<string, string>> {
  const u = [...new Set(ids.filter(Boolean))];
  if (!u.length) return new Map();
  const sb = await createClient();
  const { data } = await sb.from("perfiles").select("id, nombre, usuario").in("id", u);
  return new Map((data ?? []).map((p: { id: string; nombre: string | null; usuario: string | null }) => [p.id, p.nombre || p.usuario || "—"]));
}

export async function leerPendiente(): Promise<{ lista: PendienteVert[]; sinTabla: boolean; error: string | null }> {
  const sb = await createClient();
  const r = await todas<Record<string, unknown>>((d, h) => sb.from("v_vert_pendiente").select("*").order("sku").range(d, h));
  if (r.error) return { lista: [], sinTabla: falta(r.error), error: r.error };
  return {
    lista: r.data.map((x) => ({
      sku: String(x.sku), descripcion: String(x.descripcion ?? ""), familia: String(x.familia ?? "Sin familia"),
      inicial: num(x.inicial), bajas: num(x.bajas), vertido: num(x.vertido), de_mas: num(x.de_mas), de_mas_abiertos: num(x.de_mas_abiertos),
      pendiente: num(x.pendiente), hl_caja: x.hl_caja == null ? null : Number(x.hl_caja),
    })),
    sinTabla: false, error: null,
  };
}

export async function leerVertidos(desde?: string): Promise<{ lista: VertidoVert[]; error: string | null }> {
  const sb = await createClient();
  const r = await todas<Record<string, unknown>>((d, h) => {
    let q = sb.from("vert_vertidos").select("*").order("creado_en", { ascending: false });
    if (desde) q = q.gte("fecha", desde);
    return q.range(d, h);
  });
  if (r.error) return { lista: [], error: r.error };
  const n = await nombres(r.data.flatMap((x) => [String(x.creado_por ?? ""), String(x.revisado_por ?? "")]));
  return {
    lista: r.data.map((x) => ({
      id: String(x.id), sku: String(x.sku), descripcion: (x.descripcion as string) ?? null, cajas: num(x.cajas), habia: num(x.habia),
      de_mas: num(x.de_mas), motivo: (x.motivo as string) ?? null, hl: x.hl == null ? null : Number(x.hl), turno: num(x.turno),
      fecha: String(x.fecha), creado_en: String(x.creado_en), creado_por: (x.creado_por as string) ?? null,
      quien: n.get(String(x.creado_por ?? "")) ?? "—", revisado: !!x.revisado, revisado_en: (x.revisado_en as string) ?? null,
      nota_revision: (x.nota_revision as string) ?? null, revisor: x.revisado_por ? n.get(String(x.revisado_por)) ?? null : null,
      unidades: x.unidades == null ? null : Number(x.unidades), isotanques: num(x.isotanques),
    })),
    error: null,
  };
}

/** Lo que hay de cada SKU en cada ubicación. Si falta el SQL del traslado, `falta` y la lista vacía. */
export async function leerUbicaciones(): Promise<{ lista: UbicacionVert[]; falta: boolean }> {
  const sb = await createClient();
  const r = await todas<Record<string, unknown>>((d, h) => sb.from("v_vert_ubicacion").select("sku, ubicacion, cajas, hl_caja").order("sku").range(d, h));
  if (r.error) return { lista: [], falta: true };
  return {
    lista: r.data.map((x) => ({ sku: String(x.sku), ubicacion: String(x.ubicacion), cajas: num(x.cajas), hl_caja: x.hl_caja == null ? null : Number(x.hl_caja) }))
      .filter((x) => x.cajas > 0.0005),
    falta: false,
  };
}

export async function leerTraslados(desde?: string): Promise<TrasladoVert[]> {
  const sb = await createClient();
  const r = await todas<Record<string, unknown>>((d, h) => {
    let q = sb.from("vert_traslados").select("*").order("creado_en", { ascending: false });
    if (desde) q = q.gte("fecha", desde);
    return q.range(d, h);
  });
  if (r.error) return [];
  const n = await nombres(r.data.map((x) => String(x.creado_por ?? "")));
  return r.data.map((x) => ({
    id: String(x.id), sku: String(x.sku), descripcion: (x.descripcion as string) ?? null, desde: String(x.desde), hasta: String(x.hasta),
    cajas: num(x.cajas), unidades: x.unidades == null ? null : Number(x.unidades), nota: (x.nota as string) ?? null, turno: num(x.turno),
    fecha: String(x.fecha), creado_en: String(x.creado_en), creado_por: (x.creado_por as string) ?? null, quien: n.get(String(x.creado_por ?? "")) ?? "—",
  }));
}

/** Lo que entró (inventario inicial y bajas), fila por fila. */
export async function leerEntradas(): Promise<{ lista: EntradaVert[]; error: string | null }> {
  const sb = await createClient();
  const r = await todas<Record<string, unknown>>((d, h) => sb.from("vert_entradas")
    .select("id, carga_id, tipo, fecha, almacen, ubicacion, documento, sku, descripcion, cajas, texto, destino, regla, hl")
    .order("fecha", { ascending: false }).order("id").range(d, h));
  if (r.error) return { lista: [], error: r.error };
  return { lista: r.data.map((x) => ({ ...(x as unknown as EntradaVert), cajas: num(x.cajas), hl: x.hl == null ? null : Number(x.hl) })), error: null };
}

export async function leerCargas(): Promise<{ lista: CargaVert[]; error: string | null }> {
  const sb = await createClient();
  const { data, error } = await sb.from("vert_cargas").select("*").order("creado_en", { ascending: false }).limit(500);
  if (error) return { lista: [], error: error.message };
  const ent = await leerEntradas();
  const por = new Map<string, { filas: number; cajas: number; hl: number }>();
  for (const e of ent.lista) {
    const t = por.get(e.carga_id) ?? { filas: 0, cajas: 0, hl: 0 };
    t.filas++;
    if (e.destino === "pendiente") { t.cajas += e.cajas; t.hl += e.hl ?? 0 }
    por.set(e.carga_id, t);
  }
  const n = await nombres((data ?? []).map((c: { creado_por: string | null }) => c.creado_por ?? ""));
  return {
    lista: (data ?? []).map((c: Record<string, unknown>) => ({
      id: String(c.id), tipo: c.tipo as "inicial" | "baja", archivo: String(c.archivo), fecha: String(c.fecha), leidas: num(c.leidas),
      creado_en: String(c.creado_en), quien: n.get(String(c.creado_por ?? "")) ?? "—", ...(por.get(String(c.id)) ?? { filas: 0, cajas: 0, hl: 0 }),
    })),
    error: null,
  };
}

export async function leerReglasVert(): Promise<{ lista: ReglaVert[]; falta: boolean }> {
  const sb = await createClient();
  const { data, error } = await sb.from("vert_reglas").select("*").order("orden");
  if (error) return { lista: REGLAS_VERT_BASE, falta: true };
  return { lista: (data ?? []) as ReglaVert[], falta: false };
}

/** El maestro que hace falta para pasar unidades a cajas y mostrar nombres. */
export async function productosVert(): Promise<ProductoVert[]> {
  const sb = await createClient();
  const r = await todas<{ sku: string; nombre: string; unidades_por_caja: number | null }>((d, h) =>
    sb.from("productos").select("sku, nombre, unidades_por_caja").order("sku").range(d, h));
  return r.data.map((p) => ({ sku: String(p.sku), nombre: p.nombre, unidades_por_caja: p.unidades_por_caja == null ? null : Number(p.unidades_por_caja) }));
}

export const hoyBogota = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota" }).format(new Date());
