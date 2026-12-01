/** TRÁNSITOS · EL ORDEN. Va aparte de datos.ts (que es de servidor) porque también lo usan las pantallas. */
type Ordenable = { fecha_sm: string | null; placa: string | null; entrega: string; pos: string };

/** POS «010» / «10» / «100» → 10 / 10 / 100, para ordenar y mostrar como en el Excel. */
export const posNum = (p: string) => { const n = Number(p); return Number.isFinite(n) ? n : 0 };

/** EL ORDEN DEL EXCEL DE SIEMPRE: por día de salida, cada placa junta, dentro de ella cada entrega junta y las
 *  posiciones en orden (10, 20 … 90, 100; no 10, 100, 20). */
export function ordenTransito(a: Ordenable, b: Ordenable) {
  return (a.fecha_sm ?? "9999").localeCompare(b.fecha_sm ?? "9999")
    || (a.placa || "~").localeCompare(b.placa || "~")
    || a.entrega.localeCompare(b.entrega)
    || posNum(a.pos) - posNum(b.pos);
}

