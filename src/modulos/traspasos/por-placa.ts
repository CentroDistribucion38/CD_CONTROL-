import type { Viaje } from "./datos";
import { placaClave } from "./formato";

/**
 * TRASPASOS POR PLACA. «Quiero por placa poder evaluar Traspasos.»
 *
 * Cada placa con sus viajes en ORDEN LÓGICO (día y hora), la carga movida, y los SALTOS: un viaje
 * que sale de un sitio distinto a donde llegó el anterior de esa placa (falta un viaje por
 * registrar, o la ruta quedó mal). Los anulados no entran.
 *
 * Lo usan el cierre del turno y la sección «Por placa» del tablero: una sola cuenta.
 */
export type GrupoPlaca = {
  clave: string;
  placa: string;
  vs: Viaje[];
  carga: number;
  /** Por viaje: dónde había llegado el anterior cuando no coincide con de dónde sale este; si no, null. */
  saltos: (string | null)[];
  nSaltos: number;
};

export const enOrdenLogico = (vs: Viaje[]) => [...vs].sort((a, b) =>
  a.fecha.localeCompare(b.fecha) || (a.hora ?? "").localeCompare(b.hora ?? "")
  || (a.codigo ?? "").localeCompare(b.codigo ?? "", "es", { numeric: true }));

export function armarPorPlaca(viajes: Viaje[]): GrupoPlaca[] {
  const m = new Map<string, { placa: string; vs: Viaje[] }>();
  for (const v of enOrdenLogico(viajes)) {
    if (v.estado !== "registrado") continue;
    const k = placaClave(v.placa) || "SIN PLACA";
    (m.get(k) ?? m.set(k, { placa: v.placa?.trim() || "Sin placa", vs: [] }).get(k)!).vs.push(v);
  }
  return [...m.entries()].map(([clave, g]) => {
    const saltos = g.vs.map((v, i) => {
      const prev = g.vs[i - 1];
      if (!prev) return null;
      const llego = (prev.destino_nombre ?? prev.destino ?? "").trim().toUpperCase();
      const sale = (v.origen_nombre ?? v.origen ?? "").trim().toUpperCase();
      return llego && sale && llego !== sale ? (prev.destino_nombre ?? prev.destino) : null;
    });
    return {
      clave, placa: g.placa, vs: g.vs, saltos,
      carga: g.vs.reduce((a, v) => a + (v.carga ?? 0), 0),
      nSaltos: saltos.filter(Boolean).length,
    };
  }).sort((a, b) => b.vs.length - a.vs.length || a.placa.localeCompare(b.placa, "es"));
}

/** El documento que cuenta es el de facturación (el que cruza con SAP), con la hora de salida. */
export const documentoDe = (v: Viaje) =>
  v.vacio ? { txt: "—", sin: false, hora: null as string | null }
  : v.factura_documento ? { txt: v.factura_documento, sin: false, hora: v.salida_en ?? null }
  : { txt: "sin documento", sin: v.estado === "registrado", hora: null };

/* ==================================================================
   LA MATRIZ POR PLACA: cada placa (fila) contra cada tipo de viaje (columna).
   «Añadir en el cierre la visualización por placa, podría ser en una matriz.»
   Sale de los MISMOS grupos de armarPorPlaca: la matriz y la lista de rutas no pueden contar distinto.
   Los vacíos van en su propia columna (como en el cierre: «vacíos aparte»), no dentro de un tipo.
   ================================================================== */
export type ColMatriz = { clave: string; nombre: string };
export type CeldaMatriz = { viajes: number; carga: number };
export type FilaMatriz = {
  clave: string; placa: string;
  por: Record<string, CeldaMatriz>;
  vacios: number; viajes: number; carga: number; saltos: number;
};
export type MatrizPlaca = {
  cols: ColMatriz[]; filas: FilaMatriz[];
  tot: { por: Record<string, CeldaMatriz>; vacios: number; viajes: number; carga: number; saltos: number };
  /** El mayor número de viajes de una celda: con él se gradúa el color. */
  max: number;
};

/** `orden`: los nombres de los tipos en el orden del plan (el mismo de «Por tipo de viaje»).
 *  `cuenta`: qué viajes entran en la matriz. «Ajustar el informe por placa para que excluya los de estibas que no son
 *  para Arenosa y tolvas de vidrio»: el cierre pasa los que miden en el plan. Los saltos siguen saliendo de la ruta
 *  completa (quitar un viaje de la ruta inventaría saltos), y una placa que solo hizo viajes que no cuentan no sale. */
export function armarMatrizPlaca(grupos: GrupoPlaca[], orden: string[] = [], cuenta: (v: Viaje) => boolean = () => true): MatrizPlaca {
  const cols = new Map<string, ColMatriz>();
  const tot: MatrizPlaca["tot"] = { por: {}, vacios: 0, viajes: 0, carga: 0, saltos: 0 };
  let max = 0;
  const filas = grupos.map((g) => {
    const f: FilaMatriz = { clave: g.clave, placa: g.placa, por: {}, vacios: 0, viajes: 0, carga: 0, saltos: g.nSaltos };
    for (const v of g.vs) {
      if (!cuenta(v)) continue;
      const n = Math.max(1, Number(v.viajes) || 1);
      if (v.vacio) { f.vacios += n; continue }
      const nombre = (v.tipo_nombre ?? v.tipo ?? "Sin tipo").trim() || "Sin tipo";
      const k = nombre.toUpperCase();
      if (!cols.has(k)) cols.set(k, { clave: k, nombre });
      const c = (f.por[k] ??= { viajes: 0, carga: 0 });
      c.viajes += n; c.carga += v.carga ?? 0;
      f.viajes += n; f.carga += v.carga ?? 0;
    }
    for (const [k, c] of Object.entries(f.por)) {
      const t = (tot.por[k] ??= { viajes: 0, carga: 0 });
      t.viajes += c.viajes; t.carga += c.carga;
      max = Math.max(max, c.viajes);
    }
    return f;
  }).filter((f) => f.viajes + f.vacios > 0);
  for (const f of filas) { tot.vacios += f.vacios; tot.viajes += f.viajes; tot.carga += f.carga; tot.saltos += f.saltos }
  const pos = (n: string) => { const i = orden.findIndex((o) => o.trim().toUpperCase() === n.toUpperCase()); return i < 0 ? 999 : i };
  const colsOrd = [...cols.values()].sort((a, b) => pos(a.nombre) - pos(b.nombre) || a.nombre.localeCompare(b.nombre, "es"));
  /* Primero la que más viajes hizo; si empatan, la que más carga movió. */
  filas.sort((a, b) => (b.viajes + b.vacios) - (a.viajes + a.vacios) || b.carga - a.carga || a.placa.localeCompare(b.placa, "es"));
  return { cols: colsOrd, filas, tot, max };
}
