/**
 * TIEMPOS GPS · PARADAS Y OCIO (solo geocercas, sin viajes de facturación).
 *
 * La base entrega las PARADAS (gps_paradas): el vehículo se quedó dentro de un círculo de 40 m al menos 15 min.
 * Aquí se decide qué es cada una según dónde cayó:
 *   · OCIO      — dentro de una geocerca y 40 min o más quieto (el vehículo está en la zona sin moverse).
 *   · EN VÍA    — fuera de las geocercas y 15 min o más quieto (parado en la calle).
 * Fuera de las geocercas y en movimiento el vehículo va EN TRÁNSITO y se le traza la ruta.
 */
import { puntoEnPoligono, type Punto } from "./geo";
import type { Zona } from "./motor";

export const OCIO_ZONA_S = 40 * 60;
export const PARADA_VIA_S = 15 * 60;
/** Una parada cuya última posición es de hace menos de esto sigue pasando ahora. */
export const SIGUE_S = 3 * 60;

export type ParadaBase = { placa: string; inicio: string; fin: string; segundos: number; lat: number; lng: number };
export type Parada = ParadaBase & { id: string; zonaId: string | null; zona: string | null; tipo: "ocio" | "via"; sigue: boolean };

export function clasificarParadas(filas: ParadaBase[], zonas: Zona[], ahoraMs: number): Parada[] {
  const out: Parada[] = [];
  for (const f of filas) {
    const p: Punto = [f.lat, f.lng];
    const z = zonas.find((x) => x.poligono.length >= 3 && puntoEnPoligono(p, x.poligono)) ?? null;
    const sigue = ahoraMs - Date.parse(f.fin) < SIGUE_S * 1000;
    /* la que sigue pasando cuenta hasta ahora (la última posición puede ser de hace unos segundos) */
    const segundos = sigue ? Math.max(f.segundos, Math.round((ahoraMs - Date.parse(f.inicio)) / 1000)) : f.segundos;
    const tipo = z ? (segundos >= OCIO_ZONA_S ? "ocio" : null) : segundos >= PARADA_VIA_S ? "via" : null;
    if (!tipo) continue;
    out.push({ ...f, segundos, id: `${f.placa}@${f.inicio}`, zonaId: z?.id ?? null, zona: z?.nombre ?? null, tipo, sigue });
  }
  return out.sort((a, b) => b.segundos - a.segundos);
}
