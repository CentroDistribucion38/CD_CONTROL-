/**
 * TRÁNSITOS · NOVEDADES · EL HISTORIAL Y SUS CUENTAS (para el Tablero).
 *
 * Cada novedad que sale en Novedades queda guardada en tr_nov_historial (con su origen, cantidades, causal y fechas),
 * aunque después la entrega salga de la ZLTIC. Aquí se lee y se hacen las cuentas del tablero: ranking por origen,
 * Pareto por origen, por causal y por material, tiempo para responder y la semana a semana.
 */
import { createClient } from "@/lib/supabase/server";
import type { FilaHist } from "./historial-cuentas";
export type { FilaHist };


/** Registra lo que hoy sale en Novedades (y cierra lo que ya no sale) y trae el historial. falta = no se ha corrido el SQL. */
export async function leerHistorial(): Promise<{ filas: FilaHist[]; falta: boolean }> {
  const sb = await createClient();
  await sb.rpc("tr_nov_registrar");
  const filas: FilaHist[] = [];
  for (let desde = 0; desde < 50_000; desde += 1000) {
    const { data, error } = await sb.from("tr_nov_historial").select("*").order("id").range(desde, desde + 999);
    if (error) return { filas: [], falta: /tr_nov_historial|schema cache|does not exist/i.test(error.message) };
    filas.push(...((data ?? []) as FilaHist[]).map((f) => ({ ...f,
      cantidad: f.cantidad == null ? null : Number(f.cantidad), cantidad_real: f.cantidad_real == null ? null : Number(f.cantidad_real),
      diferencia: f.diferencia == null ? null : Number(f.diferencia) })));
    if (!data || data.length < 1000) break;
  }
  /* «Pendiente ingreso SAP» no es una novedad: el camión ya llegó y solo falta el ingreso en SAP. No entra al tablero. */
  return { filas: filas.filter((f) => !/pendiente\s+ingreso/i.test(f.tipo ?? "")), falta: false };
}

/** Solo registra (lo usa Novedades al abrir): no trae nada. Si falta el SQL, no pasa nada. */
export async function registrarNovedades() {
  const sb = await createClient();
  await sb.rpc("tr_nov_registrar");
}
