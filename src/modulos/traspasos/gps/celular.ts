/**
 * TIEMPOS GPS SIN TRACCAR — la posición la manda el celular del conductor.
 *
 * El conductor abre «Compartir ubicación» en CONTROL, escribe la placa y deja la pantalla encendida: el
 * celular manda su posición cada pocos segundos. Aquí se hace lo mismo que con Traccar: ver si entró o salió
 * de una zona y guardarlo con gps_registrar(). Cada placa recibe un número propio NEGATIVO (los de Traccar son
 * positivos), así los dos orígenes conviven sin pisarse.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { procesarPosiciones, type EstadoVehiculo, type Zona } from "./motor";
import type { Punto } from "./geo";

/** SIN SEÑAL TANTO TIEMPO = OTRA VISITA. Si la placa llevaba más de esto sin mandar, la visita que tenía abierta se cierra
 *  en su última posición y, si ahora está en una zona, empieza una nueva. El 14/12 FSV898 volvió a mandar desde BODEGA 38
 *  después de 5 días callado y salía «118 h en BODEGA 38 · espera larga» como si nunca se hubiera ido. */
export const CORTE_SIN_SENAL_MS = 2 * 60 * 60 * 1000;

export const limpiarPlaca = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const placaValida = (p: string) => /^[A-Z0-9]{5,7}$/.test(p);
/** LA PLACA DEL USUARIO: los conductores entran con su placa como usuario (fsv898@…, nlw428@…). Si el usuario tiene forma
 *  de placa colombiana (3 letras + 2 números + número o letra), esa es la placa y no se puede cambiar; si no (sleal, un
 *  supervisor), devuelve null y la placa se escribe a mano. */
export const placaDeUsuario = (correo: string | null | undefined): string | null => {
  const u = limpiarPlaca(String(correo ?? "").split("@")[0]);
  return /^[A-Z]{3}\d{2}[A-Z0-9]$/.test(u) ? u : null;
};

/** Número fijo y negativo para una placa (hash FNV-1a). */
export function idDeCelular(placa: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < placa.length; i++) { h ^= placa.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return -((h % 2_000_000_000) + 1);
}

export type EntradaCelular = { placa: string; lat: number; lng: number; velocidad: number | null; rumbo: number | null; en: string };
export type ResultadoCelular =
  | { ok: true; zona: string | null; zonaId: string | null; entradas: number; salidas: number; zonas: Zona[];
      /** Las zonas de las que acaba de salir con esta posición (para arrancar solo el viaje que sale de ahí). */
      salioDe: string[] }
  | { ok: false; estado: number; error: string };

export async function registrarCelular(db: SupabaseClient, e: EntradaCelular): Promise<ResultadoCelular> {
  const id = idDeCelular(e.placa);
  const [zr, er] = await Promise.all([
    db.from("gps_zonas").select("id, nombre, color, poligono").eq("activa", true),
    db.from("gps_estado").select("fix_en, zona_id, gps_vehiculos!inner(traccar_id)").eq("gps_vehiculos.traccar_id", id).limit(1),
  ]);
  if (zr.error) return { ok: false, estado: /gps_zonas|schema cache|does not exist/i.test(zr.error.message) ? 409 : 500, error: /gps_zonas|schema cache|does not exist/i.test(zr.error.message) ? "Falta correr 2026-10-traspasos-gps.sql en Supabase." : zr.error.message };
  const zonas: Zona[] = (zr.data ?? []).map((z) => ({ id: z.id as string, nombre: z.nombre as string, color: z.color as string, poligono: z.poligono as Punto[] }));
  let previos: EstadoVehiculo[] = ((er.data ?? []) as { fix_en: string; zona_id: string | null }[]).map((x) => ({ vehiculo: id, zonaId: x.zona_id, fixEn: x.fix_en }));
  /* Mucho tiempo sin señal: se cierra la visita vieja en su última posición y se sigue como si viniera de afuera. */
  const cortes: { traccar_id: number; zona_id: string; tipo: "sale"; en: string }[] = [];
  const ant = previos[0];
  if (ant?.zonaId && ant.fixEn && Date.parse(e.en) - Date.parse(ant.fixEn) > CORTE_SIN_SENAL_MS) {
    cortes.push({ traccar_id: id, zona_id: ant.zonaId, tipo: "sale", en: ant.fixEn });
    previos = [{ ...ant, zonaId: null }];
  }

  const { eventos, estados } = procesarPosiciones(zonas, previos, [{ vehiculo: id, lat: e.lat, lng: e.lng, en: e.en, velocidad: e.velocidad, rumbo: e.rumbo }]);
  const est = estados.get(id);
  const { data: res, error } = await db.rpc("gps_registrar", {
    p_vehiculos: [{ traccar_id: id, nombre: e.placa, placa: e.placa }],
    p_eventos: [...cortes, ...eventos.map((v) => ({ traccar_id: v.vehiculo, zona_id: v.zonaId, tipo: v.tipo, en: v.en }))],
    p_estados: est && Number.isFinite(est.lat) && est.fixEn ? [{ traccar_id: id, lat: est.lat, lng: est.lng, velocidad: est.velocidad, rumbo: est.rumbo, fix_en: est.fixEn, zona_id: est.zonaId }] : [],
  });
  if (error) {
    const falta = /gps_registrar|schema cache|does not exist|no existe la funci/i.test(error.message);
    return { ok: false, estado: falta ? 409 : 500, error: falta ? "Falta correr 2026-10-traspasos-gps.sql en Supabase." : error.message };
  }
  const zona = est?.zonaId ? zonas.find((z) => z.id === est.zonaId)?.nombre ?? null : null;
  const r = res as { entradas?: number; salidas?: number } | null;
  return { ok: true, zona, zonaId: est?.zonaId ?? null, entradas: r?.entradas ?? 0, salidas: r?.salidas ?? 0, zonas,
    salioDe: eventos.filter((v) => v.tipo === "sale").map((v) => v.zonaId) };   /* el corte por falta de señal no cuenta como salida para los avisos */
}
