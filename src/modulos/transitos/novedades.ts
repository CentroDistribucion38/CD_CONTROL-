/**
 * TRÁNSITOS · NOVEDADES — lo pendiente de ingreso y de facturación (troque, faltante, sobrante…) con lo que EN
 * REALIDAD llegó. Qué renglones salen lo decide el maestro: los tipos marcados «en Novedades» y, dentro de ellos, las
 * causales que no se quitaron. Puro: lo usan la pantalla y el Excel.
 */
import type { CausalNov, TipoNov, Transito } from "./datos";

/** Los barriles (INOX, BBC…): «debe mostrar en Novedades lo de los barriles». */
export const esBarril = (f: Pick<Transito, "descripcion">) => /barril/i.test(f.descripcion ?? "");

/** ¿Este renglón sale en Novedades? Tipo marcado y (sin causal, o con una causal que no se quitó). Los BARRILES salen con
 *  cualquier causal de un tipo marcado (p. ej. Facturación · Origen, que para lo demás está quitada). */
export function enNovedades(f: Transito, tipos: TipoNov[], causales: CausalNov[]) {
  if (!f.tipo_id) return false;
  const t = tipos.find((x) => x.id === f.tipo_id);
  if (!t?.en_novedades) return false;
  if (!f.causal_id || esBarril(f)) return true;
  return causales.find((c) => c.id === f.causal_id)?.en_novedades !== false;
}

/** La diferencia de lo que llegó contra lo facturado (null si todavía no se puso lo real). */
export const diferenciaReal = (f: Pick<Transito, "cantidad" | "cantidad_real">) => f.cantidad_real == null ? null : f.cantidad_real - f.cantidad;

/** La hora de portería como HH:MM. */
export const horaCorta = (h: string | null | undefined) => h ? h.slice(0, 5) : "";

/* ============================== CAMIONES AGREGADOS A MANO ==============================
   «Aquí hay un VH que no va a aparecer en tránsito debido a que lo facturaron para otro destino… quiero con un ícono
   poder agregar eso en Novedades para que cuando envíe el correo explique por qué tengo el material físico y por qué no
   se ha ingresado.» Se guardan en tr_nov_manual (un `grupo` por camión) y se muestran como renglones de Novedades. */
export type NovManual = {
  id: string; grupo: string; entrega: string | null; factura: string | null; alm_origen: string | null; cd: string | null;
  material: string; descripcion: string | null; cantidad: number; cantidad_real: number | null;
  f_entrada: string | null; h_entrada: string | null; tipo_id: string | null; causal_id: string | null; observacion: string | null;
  creado_en: string;
};

/** Un renglón agregado a mano, con la forma de un renglón de tránsitos (así lo pintan la tabla, el Excel y el correo). */
export function manualAFila(m: NovManual, tipos: TipoNov[], causales: CausalNov[]): Transito {
  return {
    id: 0, material: m.material, descripcion: m.descripcion, entrega: m.entrega?.trim() || "SIN ENTREGA", pos: `M-${m.id}`,
    fecha_sm: null, factura: m.factura, destino: null, alm_origen: m.alm_origen, origen: null, lote: null, cantidad: Number(m.cantidad) || 0,
    umb: null, pedido: null, alm_destino: null, centro_destino: null, placa: null, cd: m.cd, eta_dias: null, arribo: null, dias_transito: null,
    f_entrada: m.f_entrada, h_entrada: m.h_entrada, placa_entrada: null, f_salida: null, estado: "SIN ETA", grupo: null, familia: null, estibas: null,
    tipo_id: m.tipo_id, tipo: tipos.find((t) => t.id === m.tipo_id)?.nombre ?? null,
    causal_id: m.causal_id, causal: causales.find((c) => c.id === m.causal_id)?.nombre ?? null, observacion: m.observacion,
    actualizado_por_nombre: null, actualizado_en: null, cantidad_real: m.cantidad_real == null ? null : Number(m.cantidad_real),
    manual: { id: m.id, grupo: m.grupo },
  };
}

/** El estado que se muestra: el de tránsitos; «SIN FACTURAR» si es un material agregado a mano que llegó sin estar en la
 *  factura (facturado 0, p. ej. llegó en lugar de otro); «A MANO» si el camión no viene en la ZLTIC. */
export const estadoNov = (f: Pick<Transito, "estado" | "manual" | "cantidad">) => f.manual ? (Number(f.cantidad) === 0 ? "SIN FACTURAR" : "A MANO") : f.estado;
