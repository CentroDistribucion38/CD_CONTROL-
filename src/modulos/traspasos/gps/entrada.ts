/**
 * TIEMPOS GPS · LO QUE PASA CON CADA POSICIÓN QUE LLEGA (servidor), venga de la página «Compartir ubicación» o de la
 * app Traccar Client. SOLO GEOCERCAS (sin los viajes de facturación): (1) se registra (zonas, entradas y salidas),
 * (2) se guarda la posición para trazar la ruta y medir paradas, (3) se revisa qué avisar al celular.
 * El tiempo se mide por entrar y salir de cada geocerca; nada se amarra a un viaje.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarCelular } from "./celular";
import { revisarAvisos } from "./avisos";
import { placaClave } from "./plan";

export type Fix = { lat: number; lng: number; en: string; precision: number | null; velocidad: number | null; rumbo: number | null };
export type Procesado =
  | { ok: true; zona: string | null; entradas: number; salidas: number; recorrido: null; arranco: false }
  | { ok: false; estado: number; error: string };

export async function procesarPosicion(db: SupabaseClient, placa: string, fix: Fix): Promise<Procesado> {
  const r = await registrarCelular(db, { placa, ...fix });
  if (!r.ok) return r;
  await db.from("gps_posiciones").insert({
    placa: placaClave(placa), recorrido: null, lat: fix.lat, lng: fix.lng, precision: fix.precision, velocidad: fix.velocidad, rumbo: fix.rumbo, en: fix.en,
  });
  /* una placa que se había quitado de la lista vuelve a salir si un celular manda con ella */
  await db.from("gps_vehiculos").update({ activo: true }).eq("placa", placaClave(placa)).eq("activo", false);
  const nombre = (id: string) => r.zonas.find((z) => z.id === id)?.nombre ?? "una zona";
  await revisarAvisos(db, {
    placa, en: fix.en, zonaId: r.zonaId, zonaNombre: r.zona,
    entro: r.entradas > 0 && r.zonaId ? { id: r.zonaId, nombre: r.zona ?? nombre(r.zonaId) } : null,
    salio: r.salioDe.map((id) => ({ id, nombre: nombre(id) })),
  });
  return { ok: true, zona: r.zona, entradas: r.entradas, salidas: r.salidas, recorrido: null, arranco: false };
}
