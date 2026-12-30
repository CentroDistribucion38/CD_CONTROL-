/**
 * TRÁNSITOS · TIEMPOS T1 → LO QUE YA LLEGÓ.
 *
 * El Excel «TIEMPOS T1» (hoja Registro, títulos en la fila 2) dice qué camión entró por la Nave 1: placa (B, cabezote;
 * K, placa del documento), N° de entrega (N), hora de ingreso a N1 (P) y dónde quedó (BC, «UBICACIÓN EN BODEGA»).
 *
 * El cruce es por ENTREGA y se valida con la PLACA:
 *   · entrega + placa coinciden y BC dice ATENDIDO o NAVE (lo están descargando) → LLEGÓ: se propone «Pendiente ingreso SAP» con la observación
 *     «VH ingresó a las HH:MM»;
 *   · la entrega está pero la placa no, o BC no dice ATENDIDO → se avisa para revisar (no se asume);
 *   · la entrega se repite en el T1 → se pregunta (no debería pasar);
 *   · la entrega no está, pero hay una casi igual (1 o 2 cifras distintas) o un ingreso de la misma placa → posible
 *     error de digitación: se avisa para revisar el Excel.
 * NADA SE CAMBIA SOLO: lo que ya tiene novedad (Transporte, Facturación…) no se toca si no se marca a mano; solo lo
 * que está «En tránsito» (o sin novedad) sale marcado para pasar a «Pendiente ingreso SAP».
 *
 * ORIGEN BARRANQUILLA es gestión nuestra (traspasos internos): va en su propio grupo y no es de transporte.
 *
 * Es puro: recibe los bytes y los tránsitos y devuelve el cruce.
 */
import * as XLSX from "xlsx";
import { fecha, hora } from "./leer";

export type FilaT1 = {
  fila: number; fecha: string | null; placa: string; placaDoc: string; origen: string; estado: string;
  entrega: string; entregaTexto: string; horaN1: string | null; ubicacion: string;
};
export type LecturaT1 = { filas: FilaT1[]; hoja: string; aviso: string | null; desde: string | null; hasta: string | null };

const limpio = (v: unknown) => String(v ?? "").replace(/\u00a0/g, " ").trim();
const clave = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const placaN = (s: string | null | undefined) => clave(s ?? "");
/** La entrega como la escribe SAP: solo cifras (Excel la guarda como número). */
const entregaN = (v: unknown) => (typeof v === "number" ? String(Math.round(v)) : limpio(v).replace(/\.0+$/, "").replace(/\s/g, ""));

const COLS = {
  fecha: ["FECHA"],
  placa: ["PLACACABEZOTEDELVEHICULO", "PLACACABEZOTE", "PLACA"],
  placaDoc: ["PLACADOCUMENTO"],
  origen: ["ORIGEN"],
  estado: ["ESTADOINGRESO"],
  entrega: ["NENTREGA", "NOENTREGA", "NUMEROENTREGA", "ENTREGA"],
  horaN1: ["HORAINGRESON1"],
  ubicacion: ["UBICACIONENBODEGA"],
} as const;

export function leerT1(buf: ArrayBuffer): LecturaT1 {
  const wb = XLSX.read(buf, { type: "array", sheets: ["Registro", "REGISTRO"], cellDates: false, dense: true });
  let nombre = wb.SheetNames.find((n) => clave(n) === "REGISTRO") ?? wb.SheetNames[0];
  let hoja = wb.Sheets[nombre];
  /* Si la hoja no se llama Registro, se busca la que tenga «N° ENTREGA» en sus títulos. */
  if (!hoja) {
    const todo = XLSX.read(buf, { type: "array", cellDates: false, dense: true });
    nombre = todo.SheetNames.find((n) => {
      const r = XLSX.utils.sheet_to_json<unknown[]>(todo.Sheets[n], { header: 1, range: 0, blankrows: false }).slice(0, 6);
      return r.some((f) => f.some((c) => clave(limpio(c)) === "NENTREGA"));
    }) ?? "";
    hoja = todo.Sheets[nombre];
  }
  if (!hoja) return { filas: [], hoja: "", aviso: "No encontré la hoja «Registro» del T1.", desde: null, hasta: null };
  const filas = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, raw: true, blankrows: true, defval: null });
  const iTit = filas.slice(0, 8).findIndex((f) => (f ?? []).some((c) => clave(limpio(c)) === "NENTREGA"));
  if (iTit < 0) return { filas: [], hoja: nombre, aviso: "La hoja no tiene la columna «N° ENTREGA».", desde: null, hasta: null };
  const tit = (filas[iTit] ?? []).map((c) => clave(limpio(c)));
  const col = (k: keyof typeof COLS) => { for (const n of COLS[k]) { const i = tit.indexOf(n); if (i >= 0) return i } return -1 };
  const c = Object.fromEntries((Object.keys(COLS) as (keyof typeof COLS)[]).map((k) => [k, col(k)])) as Record<keyof typeof COLS, number>;
  const faltan = (["fecha", "placa", "entrega", "horaN1", "ubicacion"] as const).filter((k) => c[k] < 0);
  if (faltan.length) return { filas: [], hoja: nombre, aviso: `Faltan columnas en el T1: ${faltan.join(", ")}.`, desde: null, hasta: null };

  const out: FilaT1[] = [];
  for (let i = iTit + 1; i < filas.length; i++) {
    const f = filas[i] ?? [];
    const raw = f[c.entrega];
    const ent = entregaN(raw);
    if (!ent) continue;
    out.push({
      fila: i + 1, fecha: fecha(f[c.fecha]), placa: placaN(limpio(f[c.placa])), placaDoc: c.placaDoc >= 0 ? placaN(limpio(f[c.placaDoc])) : "",
      origen: c.origen >= 0 ? limpio(f[c.origen]) : "", estado: c.estado >= 0 ? limpio(f[c.estado]) : "",
      entrega: /^\d+$/.test(ent) ? ent : "", entregaTexto: limpio(raw),
      horaN1: hora(f[c.horaN1])?.slice(0, 5) ?? null, ubicacion: limpio(f[c.ubicacion]).toUpperCase(),
    });
  }
  const fechas = out.map((x) => x.fecha).filter(Boolean).sort() as string[];
  return { filas: out, hoja: nombre, aviso: out.length ? null : "No hay renglones con N° de entrega.", desde: fechas[0] ?? null, hasta: fechas.at(-1) ?? null };
}

/* ---------------------------------------------------------------------------------------------------------------- */

export type TransitoT1 = { entrega: string; pos: string; placa: string | null; cd: string | null; fecha_sm: string | null;
  tipo_id: string | null; tipo: string | null; causal_id: string | null; causal: string | null; observacion: string | null;
  /** Lo facturado de la posición: al pasar a «Pendiente ingreso SAP» queda como cantidad real. */
  cantidad?: number | null };
export type PosT1 = { pos: string; tipo_id: string | null; causal_id: string | null; observacion: string | null; cantidad?: number | null };

/** Cómo queda cada entrega frente al T1:
 *   hoy          — llegó hoy (fecha del T1 = hoy) y está «En tránsito»/sin novedad → «Pendiente ingreso SAP» (marcada);
 *   otro_dia     — llegó otro día y está «En tránsito»/sin novedad → tú decides la novedad (sin marcar);
 *   con_novedad  — llegó pero ya tiene otra novedad → NO se toca; si la marcas, solo se le suma la hora a la observación;
 *   ya_pendiente — ya estaba en «Pendiente ingreso SAP» → se le puede sumar la hora a la observación;
 *   sin_arribar  — estaba en «Transporte · Sin arribar» y el T1 dice que llegó → «Pendiente ingreso SAP» (marcada);
 *   revisar      — algo no cuadra con el Excel (placa, ubicación, repetida, posible error al digitar). */
export type Estado = "hoy" | "otro_dia" | "sin_arribar" | "con_novedad" | "ya_pendiente" | "revisar";
export type ItemT1 = {
  entrega: string; posiciones: PosT1[]; placa: string | null; cd: string | null; fecha_sm: string | null;
  tipo: string | null; tipoId: string | null; causal: string | null; interna: boolean;
  estado: Estado; t1: FilaT1 | null; hora: string;
  motivo?: "placa" | "no_atendido" | "repetida" | "digitacion"; detalle?: string; opciones?: FilaT1[];
};
export type CruceT1 = { items: ItemT1[]; sinNoticia: number };

const norm = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
/** ORIGEN BARRANQUILLA: gestión nuestra, no de transporte. */
export const esInterna = (cd: string | null | undefined) => norm(cd) === "barranquilla";
const dm = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "");
const restar = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10) };
/** Una o dos cifras distintas (mismo largo): lo típico al digitar mal una entrega. */
function casi(a: string, b: string) {
  if (a === b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++d > 2) return false;
  return d > 0;
}
/** «VH ingresó a las 07:15» (y el día, si no fue hoy). */
export const textoHora = (f: FilaT1, hoy: string) =>
  `VH ingresó a las ${f.horaN1 ?? "—"}${f.fecha && f.fecha !== hoy ? ` del ${dm(f.fecha)}` : ""}${enNave(f.ubicacion) ? ` · descargando en ${titulo(f.ubicacion)}` : ""}`;
/** UBICACIÓN EN BODEGA que cuenta como LLEGÓ: ATENDIDO, o en una NAVE (lo están descargando: queda pendiente por ingreso). */
export const enNave = (u: string) => /^NAVE/.test(u);
export const llego = (u: string) => u === "ATENDIDO" || enNave(u);
const titulo = (u: string) => u.charAt(0) + u.slice(1).toLowerCase();
/** La observación que ya tenía + la hora del T1 (si no la tenía ya). Lo que estaba no se borra. */
export function sumarHora(obs: string | null, hora: string) {
  const o = (obs ?? "").trim();
  if (!o) return hora;
  if (/VH ingres[oó]/i.test(o)) return o;
  return `${o} · ${hora}`;
}

type Base = Omit<ItemT1, "estado" | "t1" | "hora" | "motivo" | "detalle" | "opciones">;
/** Clasifica una entrega contra UNA fila del T1 (la única, o la que escogiste entre las repetidas). */
export function clasificar(e: Base, f: FilaT1, hoy: string, pendienteId: string | null): ItemT1 {
  const p = placaN(e.placa);
  const hora = textoHora(f, hoy);
  if (!p || (f.placa !== p && f.placaDoc !== p))
    return { ...e, estado: "revisar", motivo: "placa", t1: f, hora, opciones: [f],
      detalle: `La entrega coincide pero la placa no: el T1 (fila ${f.fila}) dice ${f.placa || "—"}${f.placaDoc && f.placaDoc !== f.placa ? ` / ${f.placaDoc}` : ""}; el tránsito, ${e.placa || "sin placa"}.` };
  if (!llego(f.ubicacion))
    return { ...e, estado: "revisar", motivo: "no_atendido", t1: f, hora, opciones: [f],
      detalle: `Llegó (fila ${f.fila}${f.horaN1 ? `, ingresó ${f.horaN1}` : ""}) pero en «Ubicación en bodega» dice «${f.ubicacion || "vacío"}», no ATENDIDO ni NAVE.` };
  const libre = !e.tipoId || norm(e.tipo) === "en transito";
  /* «Transporte · Sin arribar» y el T1 dice que llegó (ATENDIDO o en una Nave): ya arribó → Pendiente ingreso SAP. */
  const sinArribar = norm(e.causal) === "sin arribar";
  const estado: Estado = pendienteId && e.tipoId === pendienteId ? "ya_pendiente" : sinArribar ? "sin_arribar"
    : !libre ? "con_novedad" : f.fecha === hoy ? "hoy" : "otro_dia";
  return { ...e, estado, t1: f, hora };
}

export function cruzarT1(transitos: TransitoT1[], t1: FilaT1[], hoy: string, pendienteId: string | null): CruceT1 {
  /* Una por entrega (las posiciones van juntas). */
  const ents = new Map<string, Base>();
  for (const t of transitos) {
    const e = ents.get(t.entrega) ?? { entrega: t.entrega, posiciones: [], placa: t.placa, cd: t.cd, fecha_sm: t.fecha_sm,
      tipo: t.tipo, tipoId: t.tipo_id, causal: t.causal, interna: esInterna(t.cd) };
    e.posiciones.push({ pos: t.pos, tipo_id: t.tipo_id, causal_id: t.causal_id, observacion: t.observacion, cantidad: t.cantidad ?? null });
    if (!e.placa && t.placa) e.placa = t.placa;
    ents.set(t.entrega, e);
  }
  const porEntrega = new Map<string, FilaT1[]>();
  for (const f of t1) if (f.entrega) { const l = porEntrega.get(f.entrega); if (l) l.push(f); else porEntrega.set(f.entrega, [f]) }
  const enTransito = new Set(ents.keys());
  const desde = [...ents.values()].map((e) => e.fecha_sm).filter(Boolean).sort()[0] ?? hoy;
  const recientes = t1.filter((f) => !f.fecha || f.fecha >= restar(desde, 2));

  const items: ItemT1[] = [];
  let sinNoticia = 0;
  for (const e of ents.values()) {
    const fs = porEntrega.get(e.entrega) ?? [];
    if (fs.length > 1) {
      items.push({ ...e, estado: "revisar", motivo: "repetida", t1: null, hora: "", opciones: fs,
        detalle: `La entrega está ${fs.length} veces en el T1 (filas ${fs.map((x) => x.fila).join(", ")}). No se asume: escoge cuál es o corrige el Excel.` });
      continue;
    }
    if (fs.length === 1) { items.push(clasificar(e, fs[0], hoy, pendienteId)); continue }
    /* No está: ¿hay una casi igual, o un ingreso de la misma placa con una entrega que no está en tránsito? */
    const p = placaN(e.placa);
    const parecidas = recientes.filter((f) => f.entrega && !enTransito.has(f.entrega) && casi(f.entrega, e.entrega));
    const mismaPlaca = p ? recientes.filter((f) => (f.placa === p || f.placaDoc === p) && !!f.entrega && !enTransito.has(f.entrega)
      && (!f.fecha || !e.fecha_sm || f.fecha >= e.fecha_sm)) : [];
    const cands = [...new Map([...parecidas, ...mismaPlaca].map((f) => [f.fila, f])).values()];
    if (cands.length) {
      items.push({ ...e, estado: "revisar", motivo: "digitacion", t1: null, hora: "", opciones: cands,
        detalle: `No está en el T1, pero hay ${cands.length === 1 ? "un ingreso parecido" : `${cands.length} ingresos parecidos`}: `
          + cands.map((f) => `fila ${f.fila}: ${f.entregaTexto || "sin entrega"} · ${f.placa}${f.horaN1 ? ` · ${f.horaN1}` : ""}${f.fecha ? ` · ${dm(f.fecha)}` : ""}`).join("; ")
          + ". Puede ser un error al digitar la entrega en el T1." });
      continue;
    }
    sinNoticia++;
  }
  items.sort((a, b) => (a.fecha_sm ?? "").localeCompare(b.fecha_sm ?? "") || (a.placa ?? "").localeCompare(b.placa ?? "") || a.entrega.localeCompare(b.entrega));
  return { items, sinNoticia };
}
