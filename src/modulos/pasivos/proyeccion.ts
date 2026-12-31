/**
 * PASIVOS · PROYECCIÓN DE BAJA (31 dic 2026: «colocamos esa proyección en el pasivo … que nos diga qué movimientos
 * debemos hacer de acuerdo a los almacenes … así como el Cuadre SAP, que me deje copiar y pegar»).
 *
 * Se sube una vez (CODIGO + CANTIDAD en unidades, vigente desde una fecha) y se va gastando sola:
 *   SALDO = lo proyectado − las bajas reales del Casco desde esa fecha (BAJA PRESORTING, BAJA SORTING y
 *           BAJA SORTING DISTRIBUCION; la rotura de máquina y la conciliación son «solo registro» y no gastan).
 * El saldo se saca del BLOQUEADO de la Base de Pasivos del día, solo estado BAJA: primero de AG22 y, si no alcanza,
 * de AG18. Lo que ni así alcanza queda en «Falta» (alerta).
 *
 * Aquí solo está la cuenta (sin base de datos), para poder probarla.
 */

export type MaterialProy = { codigo: string; unidades: number };
/** Un renglón de la Base de Pasivos ya filtrado a lo que cuenta. */
export type RenglonBloqueado = { codigo: string; almacen: string; unidades: number; descripcion?: string | null };

export type MovimientoProy = {
  codigo: string; descripcion: string | null;
  proyectado: number; ya_de_baja: number; saldo: number;
  bloq_ag22: number; bloq_ag18: number;
  mover_ag22: number; mover_ag18: number;
  /** Saldo que no alcanza a salir del bloqueado BAJA (ni de AG22 ni de AG18). */
  falta: number;
};

const ent = (x: number) => Math.round(Number(x) || 0);

/** Lo que ya se hizo en SAP queda en la Base como renglón manual negativo con esta causal y esta nota. */
export const PROY_CAUSAL = "BAJA PROYECTADA";
export const PROY_NOTA = "Proyección de baja · hecho en SAP";
/** ¿Este renglón de la Base es un descuento de la proyección ya hecho en SAP? */
export const esHechoProyeccion = (f: { origen?: string; causal: string; nota?: string | null }) =>
  f.origen === "manual" && f.causal === PROY_CAUSAL && (f.nota ?? "").startsWith(PROY_NOTA);

/** Lo que cuenta como bloqueado para la proyección: estado BAJA, que suma (no descartado), que va al cuadre SAP. */
export function cuentaComoBloqueado(f: { estado: string; causal: string; descartada?: boolean; fueraCuadre?: boolean }) {
  return f.estado === "BAJA" && !f.descartada && !f.fueraCuadre && f.causal !== PROY_CAUSAL;
}

export function calcularProyeccion(proy: MaterialProy[], bajas: Record<string, number>, bloqueado: RenglonBloqueado[]): MovimientoProy[] {
  const bloq = new Map<string, { ag22: number; ag18: number; descripcion: string | null }>();
  for (const r of bloqueado) {
    const k = String(r.codigo).trim();
    const b = bloq.get(k) ?? { ag22: 0, ag18: 0, descripcion: null };
    if (r.almacen === "AG22") b.ag22 += Number(r.unidades) || 0;
    else if (r.almacen === "AG18") b.ag18 += Number(r.unidades) || 0;
    if (!b.descripcion && r.descripcion) b.descripcion = r.descripcion;
    bloq.set(k, b);
  }
  const suma = new Map<string, number>();
  for (const p of proy) {
    const k = String(p.codigo).trim(), u = Number(p.unidades) || 0;
    if (k && u > 0) suma.set(k, (suma.get(k) ?? 0) + u);
  }
  const filas: MovimientoProy[] = [];
  for (const [codigo, proyectado] of suma) {
    const b = bloq.get(codigo) ?? { ag22: 0, ag18: 0, descripcion: null };
    const ya = Math.max(0, ent(bajas[codigo] ?? 0));
    const saldo = Math.max(0, ent(proyectado) - ya);
    const b22 = Math.max(0, ent(b.ag22)), b18 = Math.max(0, ent(b.ag18));
    const m22 = Math.min(saldo, b22);
    const m18 = Math.min(saldo - m22, b18);
    filas.push({
      codigo, descripcion: b.descripcion, proyectado: ent(proyectado), ya_de_baja: ya, saldo,
      bloq_ag22: b22, bloq_ag18: b18, mover_ag22: m22, mover_ag18: m18, falta: saldo - m22 - m18,
    });
  }
  return filas.sort((x, y) => x.codigo.localeCompare(y.codigo, "es", { numeric: true }));
}

/** SAP deja 9 posiciones por documento: la lista se parte en documentos de a 9 (solo lo que sí se mueve). */
export const POSICIONES_SAP = 9;
export function enDocumentos<T>(xs: T[], cant: (x: T) => number): T[][] {
  const ys = xs.filter((x) => cant(x) > 0);
  return Array.from({ length: Math.ceil(ys.length / POSICIONES_SAP) }, (_, i) => ys.slice(i * POSICIONES_SAP, (i + 1) * POSICIONES_SAP));
}
