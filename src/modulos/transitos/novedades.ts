/**
 * TRÁNSITOS · NOVEDADES — lo pendiente de ingreso y de facturación (troque, faltante, sobrante…) con lo que EN
 * REALIDAD llegó. Qué renglones salen lo decide el maestro: los tipos marcados «en Novedades» y, dentro de ellos, las
 * causales que no se quitaron. Puro: lo usan la pantalla y el Excel.
 */
import type { CausalNov, TipoNov, Transito } from "./datos";

/** ¿Este renglón sale en Novedades? Tipo marcado y (sin causal, o con una causal que no se quitó). */
export function enNovedades(f: Transito, tipos: TipoNov[], causales: CausalNov[]) {
  if (!f.tipo_id) return false;
  const t = tipos.find((x) => x.id === f.tipo_id);
  if (!t?.en_novedades) return false;
  if (!f.causal_id) return true;
  return causales.find((c) => c.id === f.causal_id)?.en_novedades !== false;
}

/** La diferencia de lo que llegó contra lo facturado (null si todavía no se puso lo real). */
export const diferenciaReal = (f: Pick<Transito, "cantidad" | "cantidad_real">) => f.cantidad_real == null ? null : f.cantidad_real - f.cantidad;

/** La hora de portería como HH:MM. */
export const horaCorta = (h: string | null | undefined) => h ? h.slice(0, 5) : "";
