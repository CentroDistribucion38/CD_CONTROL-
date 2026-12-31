import { createClient } from "@/lib/supabase/server";
import { todas } from "@/modulos/inventario/paginas";
import { SQL_PROYECCION } from "@/modulos/inventario/proyeccion-baja";
import type { MaterialProy } from "@/modulos/pasivos/proyeccion";

/**
 * PASIVOS · PROYECCIÓN DE BAJA — lo que viene de la base para un día de Pasivos:
 *   · la carga vigente (la más reciente con «desde» ≤ ese día; las mismas tablas de la proyección del Balance),
 *   · sus materiales,
 *   · las bajas reales del Casco desde ese «desde» hasta ese día, por código (solo las que van a inventario:
 *     BAJA PRESORTING / SORTING / SORTING DISTRIBUCION; lo de «solo registro» no gasta saldo).
 */
export type ProyeccionPasivos = {
  carga: { desde: string; archivo: string | null; cargado_nombre: string | null; cargado_en: string | null } | null;
  materiales: MaterialProy[];
  bajas: Record<string, number>;
  error: string | null;
};

export async function leerProyeccionPasivos(dia: string): Promise<ProyeccionPasivos> {
  const vacio: ProyeccionPasivos = { carga: null, materiales: [], bajas: {}, error: null };
  const supabase = await createClient();
  const { data: c, error } = await supabase.from("balance_proyeccion_cargas").select("desde, archivo, cargado_nombre, cargado_en")
    .lte("desde", dia).order("desde", { ascending: false }).limit(1).maybeSingle();
  if (error) return { ...vacio, error: /balance_proyeccion|does not exist|schema cache|Could not find/i.test(error.message) ? `Falta correr ${SQL_PROYECCION} en Supabase.` : error.message };
  if (!c) return vacio;
  const carga = c as NonNullable<ProyeccionPasivos["carga"]>;
  const { data: m, error: e2 } = await supabase.from("balance_proyeccion").select("codigo, unidades").eq("desde", carga.desde).limit(5000);
  if (e2) return { ...vacio, carga, error: e2.message };
  const materiales = ((m ?? []) as { codigo: string; unidades: number | string }[])
    .map((x) => ({ codigo: String(x.codigo).trim(), unidades: Number(x.unidades) || 0 })).filter((x) => x.unidades > 0);
  /* Carga vacía = se quitó desde esa fecha. */
  if (!materiales.length) return { ...vacio, carga };
  const r = await todas<{ sku: string; unidades: number | string; signo: number | null }>((d, h) => supabase.from("casco_bajas")
    .select("sku, unidades, signo").eq("destino", "inventario").gte("fecha", carga.desde).lte("fecha", dia)
    .in("sku", materiales.map((x) => x.codigo)).order("id").range(d, h));
  const bajas: Record<string, number> = {};
  for (const b of r.data) {
    const k = String(b.sku).trim();
    bajas[k] = (bajas[k] ?? 0) + (Number(b.unidades) || 0) * (b.signo ?? 1);
  }
  return { carga, materiales, bajas, error: r.error };
}
