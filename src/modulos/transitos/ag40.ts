/**
 * TRÁNSITOS · CUÁNTO TIEMPO LLEVA EN EL AG40.
 *
 * La MB51 que se sube en Cargar trae, por entrega (su «Referencia») y material, el día y la hora en que se le dio
 * entrada al AG40 (mov. 101). La vista v_tr_transitos lo cruza con la ZLTIC (`ag40_en`) y aquí se calcula cuánto
 * lleva desde ese momento hasta ahora, con su semáforo: verde, ámbar desde N horas y rojo desde M horas (Maestro ›
 * Correo). Es puro: lo usan Tránsitos, el Resumen, el correo y el Excel.
 */
export type Semaforo = { alerta: number; rojo: number };
export const SEMAFORO_BASE: Semaforo = { alerta: 24, rojo: 48 };
export type NivelAg40 = "bien" | "ojo" | "mal";

/** La configuración guardada, con los valores de siempre si falta algo o viene al revés. */
export function semaforoDe(c: { ag40_alerta_h?: number | null; ag40_rojo_h?: number | null } | null | undefined): Semaforo {
  const alerta = Number(c?.ag40_alerta_h) > 0 ? Number(c!.ag40_alerta_h) : SEMAFORO_BASE.alerta;
  const rojo = Number(c?.ag40_rojo_h) > alerta ? Number(c!.ag40_rojo_h) : Math.max(alerta + 1, SEMAFORO_BASE.rojo);
  return { alerta, rojo };
}

/** «2026-10-19T12:31:33» (hora de Colombia, sin zona, como lo da la base) → milisegundos. Colombia no cambia de hora. */
export function msAg40(en: string | null | undefined): number | null {
  if (!en) return null;
  const t = new Date(`${en.replace(" ", "T").slice(0, 19)}-05:00`).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Horas desde la entrada al AG40 hasta `ahora` (null si no ha entrado). */
export function horasAg40(en: string | null | undefined, ahora: number): number | null {
  const t = msAg40(en);
  return t == null ? null : Math.max(0, (ahora - t) / 3_600_000);
}

/** «3 d 4 h», «5 h 20 min», «12 min». */
export function tiempoAg40(h: number | null): string {
  if (h == null) return "";
  const min = Math.floor(h * 60);
  const d = Math.floor(min / 1440), hh = Math.floor((min % 1440) / 60), mm = min % 60;
  if (d > 0) return `${d} d ${hh} h`;
  if (hh > 0) return `${hh} h ${mm} min`;
  return `${mm} min`;
}

export const nivelAg40 = (h: number | null, s: Semaforo): NivelAg40 | null =>
  h == null ? null : h >= s.rojo ? "mal" : h >= s.alerta ? "ojo" : "bien";

/** El tramo en palabras, para el filtro de la columna. */
export function tramoAg40(h: number | null, s: Semaforo): string {
  if (h == null) return "Sin entrada al AG40";
  if (h >= s.rojo) return `Más de ${s.rojo} h`;
  if (h >= s.alerta) return `De ${s.alerta} a ${s.rojo} h`;
  return `Menos de ${s.alerta} h`;
}

/** «19 oct · 12:31». */
export function cuandoAg40(en: string | null | undefined): string {
  if (!en) return "";
  const t = en.replace(" ", "T");
  const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return `${Number(t.slice(8, 10))} ${MES[Number(t.slice(5, 7)) - 1] ?? ""} · ${t.slice(11, 16)}`;
}
/** «19/10/2026 12:31» (para copiar a Excel). */
export const dmyHoraAg40 = (en: string | null | undefined) => {
  if (!en) return "";
  const t = en.replace(" ", "T");
  return `${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)} ${t.slice(11, 16)}`;
};

/** La entrada más antigua de un grupo de renglones (una entrega): desde ahí cuenta el tiempo de la entrega. */
export function primeraAg40(fs: { ag40_en?: string | null }[]): string | null {
  let mejor: string | null = null, t0 = Infinity;
  for (const f of fs) { const t = msAg40(f.ag40_en); if (t != null && t < t0) { t0 = t; mejor = f.ag40_en! } }
  return mejor;
}

/** Los colores del semáforo en el correo y el Excel (los mismos del estado: verde, ámbar y rojo suaves). */
export const COLOR_AG40: Record<NivelAg40, { fondo: string; tinta: string }> = {
  bien: { fondo: "#DDF2E5", tinta: "#0B6B3A" },
  ojo: { fondo: "#FFF1C7", tinta: "#7A5B00" },
  mal: { fondo: "#FBDDE0", tinta: "#B0001E" },
};
