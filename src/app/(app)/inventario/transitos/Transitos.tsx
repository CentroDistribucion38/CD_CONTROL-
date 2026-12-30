"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { useAvisos } from "@/components/Aviso";
import { Selector, type OpcionSel } from "@/components/Selector";
import type { CargaTr, CausalNov, TipoNov, Transito } from "@/modulos/transitos/datos";
import { ordenTransito, posNum } from "@/modulos/transitos/orden";
import { FiltroExcel, type ValorFiltro } from "./FiltroExcel";
import { SEMAFORO_BASE, cuandoAg40, dmyHoraAg40, horasAg40, nivelAg40, tiempoAg40, tramoAg40, type Semaforo } from "@/modulos/transitos/ag40";

/**
 * TRÁNSITOS · LA TABLA DE LA ZLTIC Y SUS NOVEDADES, QUE SE USA COMO EXCEL.
 *
 * «Que sea super editable como Excel: bajar, subir, seleccionar, copiar, pegar.» Las columnas Tipo · Causal ·
 * Observación son celdas de verdad:
 *   · clic en una celda y flechas / Tab / Enter para moverse; Mayús (o arrastrar) para tomar un rango; clic en el
 *     título toma la columna entera;
 *   · Ctrl+C copia cualquier rango (también factura, material, cantidades) y se pega bien en Excel;
 *   · Ctrl+V pega desde Excel: una columna o el bloque Tipo/Causal/Obs, cada renglón con su valor;
 *   · se escribe encima (tipo y causal se completan con la lista del maestro), Suprimir borra, el cuadrito de la
 *     esquina o Ctrl+D rellenan hacia abajo, Ctrl+Z / Ctrl+Y deshacen y rehacen.
 * Lo que no se reconoce (un tipo que no existe, una causal de otro tipo) queda en ROJO y no se guarda hasta corregirlo.
 * Se guarda solo, en tandas, al segundo de cada cambio. La casilla de cada renglón y la barra de abajo siguen para el
 * celular, donde no hay teclado.
 */

type Estado = "todos" | "ATRASADO" | "A TIEMPO" | "SIN ETA";
type Campo = "tipo" | "causal" | "obs";
type Triple = Record<Campo, string>;
type Malo = Triple & { campo: "tipo" | "causal"; msg: string };
type Nov = Pick<Transito, "tipo_id" | "tipo" | "causal_id" | "causal" | "observacion" | "actualizado_por_nombre" | "actualizado_en">;
type Foto = { k: string; nov: Nov; malo?: Malo };
type Lote = { antes: Foto[]; despues: Foto[] };
type Pos = { r: number; c: number };
type Pago = { entrega: string; pos: string; tipo_id: string | null; causal_id: string | null; observacion: string | null };

const clave = (f: { entrega: string; pos: string }) => `${f.entrega}|${f.pos}`;
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const corto = (iso: string | null) => iso ? new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CO", { day: "2-digit", month: "short" }) : "—";
const dmy = (iso: string | null) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";
const cuando = (ts: string) => new Date(ts).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const norm = (t: string) => sinTilde(t.trim()).replace(/\s+/g, " ");
const num = (n: number | null) => n == null ? "" : String(n).replace(".", ",");
const novDe = (f: Transito): Nov => ({ tipo_id: f.tipo_id, tipo: f.tipo, causal_id: f.causal_id, causal: f.causal, observacion: f.observacion, actualizado_por_nombre: f.actualizado_por_nombre, actualizado_en: f.actualizado_en });
const PASO = 400;
/* EL TIEMPO EN AG40 corre con el reloj: el orden y el filtro de esa columna leen la hora y el semáforo de la pantalla
   (la pantalla los pone al día en cada render, y el reloj avanza cada minuto). */
let AHORA = Date.now();
let SEM: Semaforo = SEMAFORO_BASE;
const horasDe = (f: Transito) => horasAg40(f.ag40_en, AHORA);

/* LAS COLUMNAS DE LA HOJA. `copia` es lo que va al portapapeles: el dato limpio, como lo espera Excel. */
type Col = { id: string; titulo: string; n?: boolean; edita?: Campo; copia: (f: Transito) => string };
/* LA OBSERVACIÓN QUE SE VE: la que escribió la persona y, en las placas de traspaso, a dónde va (automática, de Traspasos). */
const obsVista = (f: Transito) => [f.observacion, f.obs_traspaso].filter(Boolean).join(" · ");

const COLS: Col[] = [
  { id: "pla", titulo: "Placa · salida", copia: (f) => f.placa ?? "" },
  { id: "ent", titulo: "Entrega · pos", copia: (f) => f.entrega },
  { id: "fac", titulo: "Factura", copia: (f) => f.factura ?? "" },
  { id: "mat", titulo: "Material", copia: (f) => f.material },
  { id: "can", titulo: "Cantidad", n: true, copia: (f) => num(f.cantidad) },
  { id: "est", titulo: "Estibas", n: true, copia: (f) => num(f.estibas) },
  { id: "ori", titulo: "Origen → destino", copia: (f) => f.alm_origen ?? "" },
  { id: "arr", titulo: "Arribo", copia: (f) => dmy(f.arribo) },
  { id: "eta", titulo: "Estado", copia: (f) => f.estado },
  { id: "por", titulo: "Portería", copia: (f) => dmy(f.f_entrada) },
  { id: "ag40", titulo: "En AG40", copia: (f) => dmyHoraAg40(f.ag40_en) },
  { id: "tipo", titulo: "Tipo", edita: "tipo", copia: (f) => f.tipo ?? "" },
  { id: "causal", titulo: "Causal", edita: "causal", copia: (f) => f.causal ?? "" },
  { id: "obs", titulo: "Observación", edita: "obs", copia: obsVista },
];
const PRIMERA_EDITABLE = COLS.findIndex((c) => c.edita);

/* ORDENAR COMO EN EXCEL: por cualquier columna y en varios niveles (p. ej. Arribo ↑ y luego Estado). El orden de
   siempre —día de salida, placa, entrega, posición— es el que queda cuando no se escoge nada, y desempata siempre. */
type Nivel = { col: string; dir: 1 | -1 };
const GRAVEDAD: Record<string, number> = { ATRASADO: 0, "SIN ETA": 1, "A TIEMPO": 2 };
const CLAVE: Record<string, (f: Transito) => string | number | null> = {
  pla: (f) => f.placa || null, ent: (f) => f.entrega, fac: (f) => f.factura || null, mat: (f) => f.material,
  can: (f) => f.cantidad, est: (f) => f.estibas, ori: (f) => f.alm_origen || null, arr: (f) => f.arribo,
  eta: (f) => GRAVEDAD[f.estado] ?? 9, por: (f) => f.f_entrada, ag40: horasDe,
  tipo: (f) => f.tipo || null, causal: (f) => f.causal || null, obs: (f) => obsVista(f) || null,
};
function comparar(niveles: Nivel[]) {
  return (a: Transito, b: Transito) => {
    for (const n of niveles) {
      const ka = CLAVE[n.col]?.(a), kb = CLAVE[n.col]?.(b);
      /* Lo vacío va siempre al final, se ordene hacia arriba o hacia abajo. */
      if (ka == null || kb == null) { if (ka == null && kb == null) continue; return ka == null ? 1 : -1 }
      const c = typeof ka === "number" && typeof kb === "number" ? ka - kb : String(ka).localeCompare(String(kb), "es", { numeric: true });
      if (c) return c * n.dir;
    }
    return ordenTransito(a, b);
  };
}
/* LO QUE SE VE EN CADA COLUMNA, para su filtro tipo Excel (la lista de valores con «(Vacías)»). */
const VALOR_FILTRO: Record<string, (f: Transito) => string> = {
  pla: (f) => f.placa ?? "", ent: (f) => f.entrega, fac: (f) => f.factura ?? "",
  mat: (f) => `${f.material}${f.descripcion ? ` · ${f.descripcion}` : ""}`,
  can: (f) => f.cantidad == null ? "" : String(f.cantidad), est: (f) => f.estibas == null ? "" : String(f.estibas),
  ori: (f) => `${f.alm_origen ?? ""}${f.cd ? ` · ${f.cd}` : ""}`, arr: (f) => dmy(f.arribo), eta: (f) => f.estado,
  por: (f) => dmy(f.f_entrada), ag40: (f) => tramoAg40(horasDe(f), SEM), tipo: (f) => f.tipo ?? "", causal: (f) => f.causal ?? "", obs: obsVista,
};
const NOMBRE_COL = (id: string) => COLS.find((c) => c.id === id)?.titulo.replace(" · salida", "").replace(" · pos", "") ?? id;

/* El portapapeles de Excel: tabuladores y saltos de línea, con comillas cuando una celda los trae dentro. */
function aTSV(m: string[][]) {
  return m.map((r) => r.map((v) => /[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join("\t")).join("\r\n");
}
function deTSV(t: string): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [], celda = "", comillas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (comillas) {
      if (ch === '"' && t[i + 1] === '"') { celda += '"'; i++ }
      else if (ch === '"') comillas = false;
      else celda += ch;
    } else if (ch === '"' && celda === "") comillas = true;
    else if (ch === "\t") { fila.push(celda); celda = "" }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      fila.push(celda); filas.push(fila); fila = []; celda = "";
    } else celda += ch;
  }
  if (celda !== "" || fila.length) { fila.push(celda); filas.push(fila) }
  return filas;
}

export function Transitos({ filasIniciales, error, tipos, causales, hoy, yo, ultima, puedeEditar, puedeCargar, semaforo, ahora0 }: {
  filasIniciales: Transito[]; error: string | null; tipos: TipoNov[]; causales: CausalNov[]; hoy: string; yo: string;
  ultima: CargaTr | null; puedeEditar: boolean; puedeCargar: boolean;
  /** El semáforo del tiempo en AG40 (Maestro › Correo) y la hora del servidor al armar la página (el reloj sigue solo). */
  semaforo: Semaforo; ahora0: number;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [pedir, dialogo] = useConfirmar();
  const [avisar, avisos] = useAvisos();
  const [filas, setFilas] = useState(() => [...filasIniciales].sort(ordenTransito));
  const [malos, setMalos] = useState<Map<string, Malo>>(new Map());
  const [estado, setEstado] = useState<Estado>("todos");
  const [q, setQ] = useState("");
  const [cd, setCd] = useState("");
  const [nov, setNov] = useState("");
  const [cuantas, setCuantas] = useState(PASO);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const anclaFila = useRef<number | null>(null);
  const [tipo, setTipo] = useState("");
  const [causal, setCausal] = useState("");
  const [obs, setObs] = useState("");
  const [ahora, setAhora] = useState(ahora0);
  useEffect(() => { setAhora(Date.now()); const t = setInterval(() => setAhora(Date.now()), 60_000); return () => clearInterval(t) }, []);
  AHORA = ahora; SEM = semaforo;

  useEffect(() => { if (error) avisar.mal(error) }, [error, avisar]);

  /* ---------- Las listas del maestro, para reconocer lo que se escribe o se pega ---------- */
  const tipoPorNombre = useMemo(() => new Map(tipos.map((t) => [norm(t.nombre), t])), [tipos]);
  const causalesDe = useMemo(() => {
    const m = new Map<string, Map<string, CausalNov>>();
    for (const c of causales) { if (!m.has(c.tipo_id)) m.set(c.tipo_id, new Map()); m.get(c.tipo_id)!.set(norm(c.nombre), c) }
    return m;
  }, [causales]);

  /* ---------- Filtros ---------- */
  const cds = useMemo(() => [...new Set(filas.map((f) => f.cd ?? "Sin centro"))].sort(), [filas]);
  const porEstado = useMemo(() => {
    const c = { todos: filas.length, ATRASADO: 0, "A TIEMPO": 0, "SIN ETA": 0 } as Record<Estado, number>;
    for (const f of filas) c[f.estado]++;
    return c;
  }, [filas]);
  /* FILTROS DE COLUMNA, COMO EN EXCEL: por cada columna, los valores que se dejan ver (sin la columna = todo). */
  const [colFiltros, setColFiltros] = useState<Record<string, Set<string>>>({});
  const [filtroAbierto, setFiltroAbierto] = useState<{ col: string; ancla: HTMLElement } | null>(null);
  const pasaColumnas = (f: Transito, salvo?: string) => {
    for (const [col, ok] of Object.entries(colFiltros)) if (col !== salvo && !ok.has(VALOR_FILTRO[col](f).trim())) return false;
    return true;
  };
  const visibles = useMemo(() => {
    const t = sinTilde(q.trim());
    return filas.filter((f) => {
      if (!pasaColumnas(f)) return false;
      if (estado !== "todos" && f.estado !== estado) return false;
      if (cd && (f.cd ?? "Sin centro") !== cd) return false;
      if (nov === "sin" && f.tipo_id) return false;
      if (nov === "con" && !f.tipo_id) return false;
      if (nov && nov !== "sin" && nov !== "con" && f.tipo_id !== nov) return false;
      if (t && !sinTilde(`${f.factura ?? ""} ${f.entrega} ${f.material} ${f.descripcion ?? ""} ${f.placa ?? ""} ${f.centro_destino ?? ""} ${f.alm_origen ?? ""} ${f.pedido ?? ""} ${f.causal ?? ""} ${obsVista(f)}`).includes(t)) return false;
      return true;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filas, estado, cd, nov, q, colFiltros, ahora]);
  /** La lista del filtro de una columna: sus valores entre lo que dejan los demás filtros (como Excel), con cuántos hay. */
  const valoresDe = (col: string): ValorFiltro[] => {
    const t = sinTilde(q.trim());
    const m = new Map<string, { n: number; k: string | number | null }>();
    for (const f of filas) {
      if (estado !== "todos" && f.estado !== estado) continue;
      if (cd && (f.cd ?? "Sin centro") !== cd) continue;
      if (nov === "sin" && f.tipo_id) continue;
      if (nov === "con" && !f.tipo_id) continue;
      if (nov && nov !== "sin" && nov !== "con" && f.tipo_id !== nov) continue;
      if (t && !sinTilde(`${f.factura ?? ""} ${f.entrega} ${f.material} ${f.descripcion ?? ""} ${f.placa ?? ""} ${f.centro_destino ?? ""} ${f.alm_origen ?? ""} ${f.pedido ?? ""} ${f.causal ?? ""} ${obsVista(f)}`).includes(t)) continue;
      if (!pasaColumnas(f, col)) continue;
      const v = VALOR_FILTRO[col](f).trim();
      const x = m.get(v) ?? { n: 0, k: CLAVE[col]?.(f) ?? v };
      x.n++; m.set(v, x);
    }
    /* Los que ya estaban marcados y ahora no salen con los otros filtros, igual se listan (en 0) para poder quitarlos. */
    for (const v of colFiltros[col] ?? []) if (!m.has(v)) m.set(v, { n: 0, k: v });
    return [...m].sort(([, a], [, b]) => {
      if (a.k == null || b.k == null) return a.k == null ? 1 : -1;
      return typeof a.k === "number" && typeof b.k === "number" ? a.k - b.k : String(a.k).localeCompare(String(b.k), "es", { numeric: true });
    }).map(([v, x]) => ({ v, n: x.n }));
  };
  const nColFiltros = Object.keys(colFiltros).length;
  const [orden, setOrden] = useState<Nivel[]>([]);
  /* El orden escogido se recuerda en este navegador para la próxima vez. */
  useEffect(() => { try { const o = JSON.parse(localStorage.getItem("tr-orden") ?? "[]"); if (Array.isArray(o)) setOrden(o.filter((n: Nivel) => CLAVE[n.col])) } catch { /* sin memoria */ } }, []);
  useEffect(() => { try { localStorage.setItem("tr-orden", JSON.stringify(orden)) } catch { /* sin memoria */ } }, [orden]);
  const ordenados = useMemo(() => orden.length ? [...visibles].sort(comparar(orden)) : visibles, [visibles, orden]);
  /** Clic en la flecha de un título: ordena solo por esa columna (↑, luego ↓, luego el orden de siempre).
   *  Con Mayús: la agrega como el siguiente nivel (o le cambia la dirección si ya está). */
  function ordenarPor(col: string, agregar: boolean) {
    setOrden((o) => {
      const i = o.findIndex((n) => n.col === col);
      if (agregar) {
        if (i >= 0) return o.map((n, j) => j === i ? { ...n, dir: (n.dir === 1 ? -1 : 1) as 1 | -1 } : n);
        return [...o, { col, dir: 1 as const }].slice(0, 4);
      }
      if (o.length === 1 && i === 0) return o[0].dir === 1 ? [{ col, dir: -1 }] : [];
      return [{ col, dir: 1 }];
    });
  }
  const enPantalla = ordenados.slice(0, cuantas);

  /* =====================================================================
     GUARDAR: los cambios se juntan y salen en tanda al segundo. Si falla, quedan esperando para reintentar.
     ===================================================================== */
  const cola = useRef<Map<string, Pago>>(new Map());
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [guardado, setGuardado] = useState<"listo" | "espera" | "guardando" | "error">("listo");
  const vaciar = useCallback(async () => {
    if (reloj.current) { clearTimeout(reloj.current); reloj.current = null }
    if (!cola.current.size) return;
    const lote = new Map(cola.current);
    cola.current.clear();
    setGuardado("guardando");
    const { error } = await supabase.rpc("tr_guardar", { p_cambios: [...lote.values()] });
    if (error) {
      for (const [k, v] of lote) if (!cola.current.has(k)) cola.current.set(k, v);
      setGuardado("error");
      avisar.mal(/tr_guardar|function/i.test(error.message) ? "Falta correr en Supabase el SQL 2026-12-transitos-excel.sql. Los cambios siguen en pantalla sin guardar." : error.message);
      return;
    }
    setGuardado(cola.current.size ? "espera" : "listo");
    if (cola.current.size) reloj.current = setTimeout(vaciar, 900);
  }, [supabase, avisar]);
  const encolar = useCallback((pagos: Pago[]) => {
    if (!pagos.length) return;
    for (const p of pagos) cola.current.set(`${p.entrega}|${p.pos}`, p);
    setGuardado("espera");
    if (reloj.current) clearTimeout(reloj.current);
    reloj.current = setTimeout(vaciar, 900);
  }, [vaciar]);
  /* Al salir de la pantalla no se pierde lo que estaba por guardarse. */
  useEffect(() => () => { if (cola.current.size) void vaciar() }, [vaciar]);

  /* =====================================================================
     APLICAR CAMBIOS (escribir, pegar, rellenar, borrar, la barra): todo pasa por aquí, así se puede deshacer.
     ===================================================================== */
  const porClave = useMemo(() => new Map(filas.map((f) => [clave(f), f])), [filas]);
  /** Ítems que se llenaron solos y siguen al ítem del que salieron (copia → original). */
  const siguen = useRef<Map<string, string>>(new Map());
  const porEntrega = useMemo(() => {
    const m = new Map<string, Transito[]>();
    for (const f of filas) { if (!m.has(f.entrega)) m.set(f.entrega, []); m.get(f.entrega)!.push(f) }
    return m;
  }, [filas]);
  const deshacerPila = useRef<Lote[]>([]);
  const rehacerPila = useRef<Lote[]>([]);

  const textoDe = useCallback((f: Transito, campo: Campo): string => {
    const m = malos.get(clave(f));
    if (m) return m[campo];
    return (campo === "tipo" ? f.tipo : campo === "causal" ? f.causal : f.observacion) ?? "";
  }, [malos]);

  function resolver(t: Triple): { nov: Omit<Nov, "actualizado_por_nombre" | "actualizado_en"> } | { malo: Malo } {
    const tt = t.tipo.trim(), tc = t.causal.trim(), to = t.obs.trim();
    if (!tt) {
      if (tc || to) return { malo: { ...t, campo: "tipo", msg: "Falta el tipo de novedad" } };
      return { nov: { tipo_id: null, tipo: null, causal_id: null, causal: null, observacion: null } };
    }
    const tp = tipoPorNombre.get(norm(tt));
    if (!tp) return { malo: { ...t, campo: "tipo", msg: `«${tt}» no es un tipo de novedad del maestro` } };
    let c: CausalNov | undefined;
    if (tc) {
      c = causalesDe.get(tp.id)?.get(norm(tc));
      if (!c) return { malo: { ...t, campo: "causal", msg: `«${tc}» no es causal de ${tp.nombre}` } };
    }
    return { nov: { tipo_id: tp.id, tipo: tp.nombre, causal_id: c?.id ?? null, causal: c?.nombre ?? null, observacion: to || null } };
  }

  function restaurar(fotos: Foto[]) {
    const pagos: Pago[] = [];
    const porK = new Map(fotos.map((x) => [x.k, x]));
    setFilas((fs) => fs.map((f) => { const x = porK.get(clave(f)); return x ? { ...f, ...x.nov } : f }));
    setMalos((m) => { const n = new Map(m); for (const x of fotos) x.malo ? n.set(x.k, x.malo) : n.delete(x.k); return n });
    for (const x of fotos) {
      if (x.malo) continue;
      const f = porClave.get(x.k); if (!f) continue;
      pagos.push({ entrega: f.entrega, pos: f.pos, tipo_id: x.nov.tipo_id, causal_id: x.nov.causal_id, observacion: x.nov.observacion });
    }
    encolar(pagos);
  }

  /** cambios: por renglón, los campos que cambian. Devuelve cuántos renglones cambiaron. */
  function aplicar(cambios: { k: string; parcial: Partial<Triple> }[]): number {
    if (!puedeEditar) return 0;
    const junto = new Map<string, Partial<Triple>>();
    for (const c of cambios) junto.set(c.k, { ...(junto.get(c.k) ?? {}), ...c.parcial });
    /* LA NOVEDAD ES DE LA ENTREGA: «puse la primera, debe ponerse en el resto». Lo que se le pone a un ítem se copia
       a los ítems VACÍOS de la misma entrega, y esas copias SIGUEN al primero (tipo, luego causal, luego observación)
       hasta que a una se le cambie algo a mano: ahí queda por su cuenta. Un ítem que ya tenía novedad propia no se
       toca; para cambiar la entrega entera se escoge el rango y se pega o se rellena. */
    const tocadas = new Map<string, string>();
    const directas = new Set(junto.keys());
    const tri = (g: Transito): Triple => ({ tipo: textoDe(g, "tipo"), causal: textoDe(g, "causal"), obs: textoDe(g, "obs") });
    const vacio = (t: Triple) => !t.tipo && !t.causal && !t.obs;
    for (const k of directas) siguen.current.delete(k);
    for (const [k, parcial] of [...junto]) {
      const f = porClave.get(k); if (!f) continue;
      const queda: Triple = { ...tri(f), ...parcial };
      for (const g of porEntrega.get(f.entrega) ?? []) {
        const kg = clave(g);
        if (directas.has(kg)) continue;
        const sigue = siguen.current.get(kg) === k;
        if (!sigue && (vacio(queda) || !vacio(tri(g)))) continue;
        junto.set(kg, queda); tocadas.set(kg, f.entrega);
        if (vacio(queda)) siguen.current.delete(kg); else siguen.current.set(kg, k);
      }
    }
    const antes: Foto[] = [], despues: Foto[] = [];
    const ahora = new Date().toISOString();
    for (const [k, parcial] of junto) {
      const f = porClave.get(k); if (!f) continue;
      const actual: Triple = { tipo: textoDe(f, "tipo"), causal: textoDe(f, "causal"), obs: textoDe(f, "obs") };
      const nuevo: Triple = { ...actual, ...parcial };
      if (nuevo.tipo === actual.tipo && nuevo.causal === actual.causal && nuevo.obs === actual.obs) continue;
      const r = resolver(nuevo);
      antes.push({ k, nov: novDe(f), malo: malos.get(k) });
      if ("malo" in r) despues.push({ k, nov: novDe(f), malo: r.malo });
      else despues.push({ k, nov: { ...r.nov, actualizado_por_nombre: r.nov.tipo_id ? yo : null, actualizado_en: r.nov.tipo_id ? ahora : null } });
    }
    if (!despues.length) return 0;
    const extra = despues.filter((d) => tocadas.has(d.k));
    if (extra.length) {
      const ents = [...new Set(extra.map((d) => tocadas.get(d.k)))];
      avisar.info(`También en ${nf0.format(extra.length)} ${extra.length === 1 ? "ítem" : "ítems"} más de ${ents.length === 1 ? `la entrega ${ents[0]}` : `${ents.length} entregas`} · Ctrl+Z lo deshace`);
    }
    deshacerPila.current.push({ antes, despues });
    if (deshacerPila.current.length > 100) deshacerPila.current.shift();
    rehacerPila.current = [];
    restaurar(despues);
    return despues.length;
  }
  function deshacer() {
    const l = deshacerPila.current.pop(); if (!l) { avisar.info("No hay nada que deshacer."); return }
    rehacerPila.current.push(l); restaurar(l.antes);
  }
  function rehacer() {
    const l = rehacerPila.current.pop(); if (!l) return;
    deshacerPila.current.push(l); restaurar(l.despues);
  }

  /* =====================================================================
     LA HOJA: celda activa, rango, edición, arrastre y relleno.
     ===================================================================== */
  const hoja = useRef<HTMLDivElement>(null);
  const [ancla, setAncla] = useState<Pos | null>(null);
  const [punta, setPunta] = useState<Pos | null>(null);
  const [editando, setEditando] = useState<(Pos & { valor: string }) | null>(null);
  const arrastre = useRef<"sel" | "relleno" | null>(null);
  const [relleno, setRelleno] = useState<number | null>(null);
  const nR = enPantalla.length, nC = COLS.length;

  useEffect(() => { setCuantas(PASO); anclaFila.current = null; setAncla(null); setPunta(null); setEditando(null) }, [estado, cd, nov, q, orden]);

  const rango = ancla && punta ? {
    r1: Math.min(ancla.r, punta.r), r2: Math.max(ancla.r, punta.r), c1: Math.min(ancla.c, punta.c), c2: Math.max(ancla.c, punta.c),
  } : null;
  const enRango = (r: number, c: number) => !!rango && r >= rango.r1 && r <= rango.r2 && c >= rango.c1 && c <= rango.c2;
  const conEditables = !!rango && puedeEditar && rango.c2 >= PRIMERA_EDITABLE;

  const verCelda = (p: Pos) => requestAnimationFrame(() => document.querySelector(`[data-rc="${p.r}-${p.c}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" }));
  function ir(p: Pos, extender: boolean) {
    const q2 = { r: Math.max(0, Math.min(nR - 1, p.r)), c: Math.max(0, Math.min(nC - 1, p.c)) };
    if (!extender || !ancla) setAncla(q2);
    setPunta(q2); verCelda(q2);
  }
  const enfocar = () => hoja.current?.focus({ preventScroll: true });

  function empezar(p: Pos, valor?: string) {
    const col = COLS[p.c];
    if (!puedeEditar || !col.edita || !enPantalla[p.r]) return;
    setAncla(p); setPunta(p);
    setEditando({ ...p, valor: valor ?? textoDe(enPantalla[p.r], col.edita) });
  }
  function terminar(mover?: Pos | null) {
    if (editando) {
      const f = enPantalla[editando.r], col = COLS[editando.c];
      if (f && col.edita) {
        const parcial: Partial<Triple> = { [col.edita]: editando.valor };
        /* Si cambia el tipo y la causal que tenía no es de ese tipo, la causal se suelta (como un filtro dependiente). */
        if (col.edita === "tipo") {
          const tp = tipoPorNombre.get(norm(editando.valor));
          const cAct = textoDe(f, "causal");
          if (cAct && (!tp || !causalesDe.get(tp.id)?.has(norm(cAct)))) parcial.causal = "";
        }
        aplicar([{ k: clave(f), parcial }]);
      }
    }
    setEditando(null);
    if (mover) ir(mover, false);
    enfocar();
  }

  function borrarRango() {
    if (!rango || !conEditables) return;
    const cambios: { k: string; parcial: Partial<Triple> }[] = [];
    const tocaTipo = rango.c1 <= COLS.findIndex((c) => c.edita === "tipo") && rango.c2 >= COLS.findIndex((c) => c.edita === "tipo");
    for (let r = rango.r1; r <= rango.r2; r++) {
      const f = enPantalla[r]; if (!f) continue;
      /* Borrar el TIPO quita la novedad entera: un renglón no puede quedar con causal u observación sin tipo. */
      if (tocaTipo) { cambios.push({ k: clave(f), parcial: { tipo: "", causal: "", obs: "" } }); continue }
      const parcial: Partial<Triple> = {};
      for (let c = rango.c1; c <= rango.c2; c++) { const e = COLS[c].edita; if (e) parcial[e] = "" }
      cambios.push({ k: clave(f), parcial });
    }
    const n = aplicar(cambios);
    if (n) avisar.bien(`Borrado en ${nf0.format(n)} ${n === 1 ? "renglón" : "renglones"} · Ctrl+Z para deshacer`);
  }

  /** Repite el bloque de origen (filas o1..o2) sobre las filas d1..d2, solo en las columnas editables del rango. */
  function repetir(o1: number, o2: number, d1: number, d2: number, c1: number, c2: number) {
    const alto = o2 - o1 + 1;
    const cambios: { k: string; parcial: Partial<Triple> }[] = [];
    for (let r = d1; r <= d2; r++) {
      const f = enPantalla[r], de = enPantalla[o1 + ((r - d1) % alto)];
      if (!f || !de) continue;
      const parcial: Partial<Triple> = {};
      for (let c = c1; c <= c2; c++) { const e = COLS[c].edita; if (e) parcial[e] = textoDe(de, e) }
      if (Object.keys(parcial).length) cambios.push({ k: clave(f), parcial });
    }
    return aplicar(cambios);
  }
  function rellenarAbajo() {
    if (!rango || !conEditables) return;
    const n = rango.r1 === rango.r2
      ? (rango.r1 > 0 ? repetir(rango.r1 - 1, rango.r1 - 1, rango.r1, rango.r1, rango.c1, rango.c2) : 0)
      : repetir(rango.r1, rango.r1, rango.r1 + 1, rango.r2, rango.c1, rango.c2);
    if (n) avisar.bien(`Rellenado en ${nf0.format(n)} ${n === 1 ? "renglón" : "renglones"}`);
  }

  function copiar(e: ClipboardEvent) {
    if (!rango || editando) return;
    const m: string[][] = [];
    for (let r = rango.r1; r <= rango.r2; r++) {
      const f = enPantalla[r]; if (!f) continue;
      const fila: string[] = [];
      for (let c = rango.c1; c <= rango.c2; c++) { const col = COLS[c]; fila.push(col.edita === "obs" ? [textoDe(f, "obs"), f.obs_traspaso].filter(Boolean).join(" · ") : col.edita ? textoDe(f, col.edita) : col.copia(f)) }
      m.push(fila);
    }
    e.clipboardData?.setData("text/plain", aTSV(m));
    e.preventDefault();
    const celdas = m.length * (m[0]?.length ?? 0);
    avisar.info(`${nf0.format(celdas)} ${celdas === 1 ? "celda copiada" : "celdas copiadas"}`);
  }
  function pegar(e: ClipboardEvent) {
    if (!rango || editando) return;
    e.preventDefault();
    if (!puedeEditar) return;
    const m = deTSV(e.clipboardData?.getData("text/plain") ?? "");
    if (!m.length) return;
    const cambios: { k: string; parcial: Partial<Triple> }[] = [];
    let fuera = 0;
    /* UN SOLO VALOR SOBRE VARIAS CELDAS llena todas, como en Excel; un bloque se pega desde la esquina. */
    const uno = m.length === 1 && m[0].length === 1;
    const alto = uno ? rango.r2 - rango.r1 + 1 : m.length;
    const ancho = uno ? rango.c2 - rango.c1 + 1 : Math.max(...m.map((x) => x.length));
    for (let i = 0; i < alto; i++) {
      const f = enPantalla[rango.r1 + i]; if (!f) break;
      const parcial: Partial<Triple> = {};
      for (let j = 0; j < ancho; j++) {
        const col = COLS[rango.c1 + j];
        const v = uno ? m[0][0] : (m[i]?.[j] ?? "");
        if (!col) break;
        if (!col.edita) { if (v !== "") fuera++; continue }
        parcial[col.edita] = v;
      }
      if (Object.keys(parcial).length) cambios.push({ k: clave(f), parcial });
    }
    const n = aplicar(cambios);
    setAncla({ r: rango.r1, c: rango.c1 });
    setPunta({ r: Math.min(nR - 1, rango.r1 + alto - 1), c: Math.min(nC - 1, rango.c1 + ancho - 1) });
    if (n) avisar.bien(`Pegado en ${nf0.format(n)} ${n === 1 ? "renglón" : "renglones"}${fuera ? ` · ${nf0.format(fuera)} celdas fuera de Tipo/Causal/Observación no se tocaron` : ""}`);
    else if (fuera) avisar.info("Solo se puede pegar en Tipo, Causal y Observación.");
  }
  /* Copiar y pegar se escuchan en el documento pero solo cuando la hoja tiene el foco: así funciona Ctrl+C / Ctrl+V
     de verdad (con el portapapeles del sistema) sin estorbar el buscador ni la barra. */
  const copiarRef = useRef(copiar); copiarRef.current = copiar;
  const pegarRef = useRef(pegar); pegarRef.current = pegar;
  useEffect(() => {
    const enHoja = () => !!hoja.current && hoja.current === document.activeElement;
    const c = (e: ClipboardEvent) => { if (enHoja()) copiarRef.current(e) };
    const p = (e: ClipboardEvent) => { if (enHoja()) pegarRef.current(e) };
    document.addEventListener("copy", c); document.addEventListener("paste", p);
    return () => { document.removeEventListener("copy", c); document.removeEventListener("paste", p) };
  }, []);

  function tecla(e: React.KeyboardEvent) {
    if (editando || e.target !== hoja.current) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); deshacer(); return }
    if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); rehacer(); return }
    if (mod && k === "a") { e.preventDefault(); if (nR) { setAncla({ r: 0, c: 0 }); setPunta({ r: nR - 1, c: nC - 1 }) } return }
    if (!punta) {
      if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Tab", "Enter"].includes(e.key) && nR) { e.preventDefault(); ir({ r: 0, c: PRIMERA_EDITABLE }, false) }
      return;
    }
    if (mod && k === "d") { e.preventDefault(); rellenarAbajo(); return }
    const salto = (d: number, max: number, v: number) => mod ? (d > 0 ? max - 1 : 0) : v + d;
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); ir({ r: salto(1, nR, punta.r), c: punta.c }, e.shiftKey); return;
      case "ArrowUp": e.preventDefault(); ir({ r: salto(-1, nR, punta.r), c: punta.c }, e.shiftKey); return;
      case "ArrowRight": e.preventDefault(); ir({ r: punta.r, c: salto(1, nC, punta.c) }, e.shiftKey); return;
      case "ArrowLeft": e.preventDefault(); ir({ r: punta.r, c: salto(-1, nC, punta.c) }, e.shiftKey); return;
      case "Tab": e.preventDefault(); ir({ r: punta.r, c: punta.c + (e.shiftKey ? -1 : 1) }, false); return;
      case "Enter": e.preventDefault(); ir({ r: punta.r + (e.shiftKey ? -1 : 1), c: punta.c }, false); return;
      case "F2": e.preventDefault(); empezar(punta); return;
      case "Delete": case "Backspace": e.preventDefault(); borrarRango(); return;
      case "Escape": setAncla(null); setPunta(null); return;
    }
    if (e.key.length === 1 && !mod && !e.altKey && COLS[punta.c].edita && puedeEditar) { e.preventDefault(); empezar(punta, e.key) }
  }

  function bajarEnCelda(e: React.MouseEvent, r: number, c: number) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("input, button, a, .tr-asa")) return;
    e.preventDefault();
    if (editando) terminar();
    if (e.shiftKey && ancla) setPunta({ r, c }); else { setAncla({ r, c }); setPunta({ r, c }) }
    arrastre.current = "sel";
    enfocar();
  }
  function entrarEnCelda(r: number, c: number) {
    if (arrastre.current === "sel") setPunta({ r, c });
    else if (arrastre.current === "relleno") setRelleno(r);
  }
  function bajarEnTitulo(e: React.MouseEvent, c: number) {
    if (e.button !== 0 || !nR) return;
    e.preventDefault();
    if (editando) terminar();
    if (e.shiftKey && ancla) { setPunta({ r: nR - 1, c }) } else { setAncla({ r: 0, c }); setPunta({ r: nR - 1, c }) }
    enfocar();
  }
  const rellenoRef = useRef(relleno); rellenoRef.current = relleno;
  const rangoRef = useRef(rango); rangoRef.current = rango;
  const repetirRef = useRef(repetir); repetirRef.current = repetir;
  useEffect(() => {
    const soltar = () => {
      if (arrastre.current === "relleno") {
        const rg = rangoRef.current, hasta = rellenoRef.current;
        if (rg && hasta != null && hasta > rg.r2) {
          const n = repetirRef.current(rg.r1, rg.r2, rg.r2 + 1, hasta, rg.c1, rg.c2);
          setPunta({ r: hasta, c: rg.c2 });
          if (n) avisar.bien(`Rellenado en ${nf0.format(n)} ${n === 1 ? "renglón" : "renglones"}`);
        }
        setRelleno(null);
      }
      arrastre.current = null;
    };
    document.addEventListener("mouseup", soltar);
    return () => document.removeEventListener("mouseup", soltar);
  }, [avisar]);

  /* ---------- Escoger renglones (casilla): para la barra de abajo y para el celular ---------- */
  function marcar(i: number, mayus: boolean) {
    const k = clave(enPantalla[i]);
    const desde = anclaFila.current;
    setSel((s) => {
      const n = new Set(s);
      if (mayus && desde != null) {
        const [a, b] = desde < i ? [desde, i] : [i, desde];
        for (let j = a; j <= b; j++) n.add(clave(enPantalla[j]));
      } else if (n.has(k)) n.delete(k); else n.add(k);
      return n;
    });
    anclaFila.current = i;
  }
  function factura(fac: string | null) {
    if (!fac) return;
    const ks = filas.filter((f) => f.factura === fac).map(clave);
    setSel((s) => {
      const n = new Set(s);
      const todas = ks.every((k) => n.has(k));
      for (const k of ks) todas ? n.delete(k) : n.add(k);
      return n;
    });
  }
  const todasVisibles = visibles.length > 0 && visibles.every((f) => sel.has(clave(f)));
  function todo() {
    setSel((s) => {
      const n = new Set(s);
      for (const f of visibles) todasVisibles ? n.delete(clave(f)) : n.add(clave(f));
      return n;
    });
  }
  const escogidas = useMemo(() => filas.filter((f) => sel.has(clave(f))), [filas, sel]);
  const facturasSel = useMemo(() => new Set(escogidas.map((f) => f.factura)).size, [escogidas]);

  /* Al empezar a escoger, la barra trae lo que ya tenía el primer renglón: corregir es más común que empezar. */
  const antes = useRef(0);
  useEffect(() => {
    if (antes.current === 0 && escogidas.length > 0) {
      const f = escogidas[0];
      setTipo(f.tipo_id ?? ""); setCausal(f.causal_id ?? ""); setObs(f.observacion ?? "");
    }
    antes.current = escogidas.length;
  }, [escogidas]);

  const opTipos: OpcionSel[] = useMemo(() => tipos.filter((t) => t.activo || t.id === tipo).map((t) => ({ valor: t.id, etiqueta: t.nombre })), [tipos, tipo]);
  const opCausales: OpcionSel[] = useMemo(() => [
    { valor: "", etiqueta: "Sin causal" },
    ...causales.filter((c) => c.tipo_id === tipo && (c.activo || c.id === causal)).map((c) => ({ valor: c.id, etiqueta: c.nombre })),
  ], [causales, tipo, causal]);
  const opNov: OpcionSel[] = useMemo(() => [
    { valor: "", etiqueta: "Con y sin novedad" }, { valor: "sin", etiqueta: "Sin novedad" }, { valor: "con", etiqueta: "Con novedad" },
    ...tipos.map((t) => ({ valor: t.id, etiqueta: t.nombre, nota: "tipo" })),
  ], [tipos]);
  const opCd: OpcionSel[] = useMemo(() => [{ valor: "", etiqueta: "Todos los orígenes" }, ...cds.map((c) => ({ valor: c, etiqueta: c }))], [cds]);

  async function aplicarBarra() {
    if (!tipo) { avisar.mal("Escoge el tipo de novedad."); return }
    const conOtra = escogidas.filter((f) => f.tipo_id && (f.tipo_id !== tipo || (f.causal_id ?? "") !== causal || (f.observacion ?? "") !== obs.trim())).length;
    if (conOtra > 0) {
      const ok = await pedir({
        titulo: `Cambiar la novedad de ${nf0.format(conOtra)} ${conOtra === 1 ? "renglón" : "renglones"}`,
        dice: <>De los {nf0.format(escogidas.length)} escogidos, {nf0.format(conOtra)} ya tienen otra novedad. Quedarán todos con lo que escogiste (Ctrl+Z lo deshace).</>,
        confirmar: "Cambiar",
      });
      if (!ok) return;
    }
    const nt = tipos.find((t) => t.id === tipo)?.nombre ?? "";
    const nc = causales.find((c) => c.id === causal)?.nombre ?? "";
    const n = aplicar(escogidas.map((f) => ({ k: clave(f), parcial: { tipo: nt, causal: nc, obs: obs.trim() } })));
    avisar.bien(`${nt}${nc ? " · " + nc : ""} puesta en ${nf0.format(n || escogidas.length)} ${escogidas.length === 1 ? "renglón" : "renglones"}`);
    setSel(new Set());
  }
  async function quitarBarra() {
    const con = escogidas.filter((f) => f.tipo_id || malos.has(clave(f)));
    if (!con.length) { avisar.info("Ninguno de los escogidos tiene novedad."); return }
    const ok = await pedir({
      titulo: `Quitar la novedad de ${nf0.format(con.length)} ${con.length === 1 ? "renglón" : "renglones"}`,
      dice: "Se borran el tipo, la causal y la observación. Ctrl+Z lo deshace mientras sigas en esta pantalla.", confirmar: "Quitar", peligro: true,
    });
    if (!ok) return;
    aplicar(con.map((f) => ({ k: clave(f), parcial: { tipo: "", causal: "", obs: "" } })));
    avisar.bien(`Novedad quitada de ${nf0.format(con.length)} ${con.length === 1 ? "renglón" : "renglones"}`);
    setSel(new Set());
  }

  function exportar() {
    const datos = ordenados.map((f) => ({
      PLACA: f.placa, "FECHA S.M.": f.fecha_sm, ENTREGA: f.entrega, POS: posNum(f.pos), FACTURA: f.factura, MATERIAL: f.material, DESCRIPCION: f.descripcion, CANTIDAD: f.cantidad, UMB: f.umb,
      ESTIBAS: f.estibas, ORIGEN: f.alm_origen, "ALM DESTINO": f.alm_destino, "CENTRO DESTINO": f.centro_destino, "CIUDAD ORIGEN": f.cd, "ETA (DÍAS)": f.eta_dias,
      ARRIBO: f.arribo, "DÍAS EN TRÁNSITO": f.dias_transito, ESTADO: f.estado, PEDIDO: f.pedido, LOTE: f.lote,
      "F. ENTRADA": f.f_entrada, "H. ENTRADA": f.h_entrada, "F. SALIDA": f.f_salida,
      "ENTRADA AG40": dmyHoraAg40(f.ag40_en), "TIEMPO EN AG40": tiempoAg40(horasDe(f)),
      "HORAS EN AG40": horasDe(f) == null ? null : Math.round(horasDe(f)! * 10) / 10, "DOC. MB51": f.ag40_doc ?? "",
      GRUPO: f.grupo, FAMILIA: f.familia,
      "TIPO NOVEDAD": f.tipo, CAUSAL: f.causal, OBSERVACIONES: obsVista(f) || null, "ACTUALIZÓ": f.actualizado_por_nombre,
    }));
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(datos), "TRANSITOS");
    XLSX.writeFile(libro, `transitos-${hoy}.xlsx`);
  }

  const facturas = useMemo(() => new Set(filas.map((f) => f.factura)).size, [filas]);
  /* Las ENTREGAS que ya pasaron el rojo en AG40 (y cuántas tienen entrada): el segundo número de arriba. */
  const ag40 = useMemo(() => {
    const con = new Set<string>(), rojas = new Set<string>();
    for (const f of filas) {
      const h = horasAg40(f.ag40_en, ahora);
      if (h == null) continue;
      con.add(f.entrega);
      if (h >= semaforo.rojo) rojas.add(f.entrega);
    }
    return { con: con.size, rojas: rojas.size };
  }, [filas, ahora, semaforo]);
  const sinNovedadAtrasados = useMemo(() => filas.filter((f) => f.estado === "ATRASADO" && !f.tipo_id).length, [filas]);
  const dlTipos = useMemo(() => tipos.filter((t) => t.activo), [tipos]);

  if (!filas.length) {
    return (
      <>
        <section className="cabeza"><div>
          <p className="ojo">INVENTARIO · TRÁNSITOS</p>
          <h1>Tránsitos</h1>
          <p className="sub">Todavía no hay ZLTIC cargada. Súbela en «Cargar» junto con la ZCR1 de portería y la ZEXI.</p>
        </div></section>
        <div className="fe-vacio">
          {puedeCargar ? <Link className="btn" href="/inventario/transitos/cargar" style={{ display: "inline-flex", alignItems: "center" }}>Ir a cargar la ZLTIC</Link> : "Pide a quien carga la ZLTIC que la suba."}
        </div>
        {avisos}
      </>
    );
  }

  /* El editor de la celda: una caja que ocupa la celda, con la lista del maestro para tipo y causal. */
  function editor(f: Transito, col: Col) {
    if (!editando) return null;
    const tp = tipoPorNombre.get(norm(textoDe(f, "tipo")));
    const lista = col.edita === "tipo" ? "tr-dl-tipos" : col.edita === "causal" && tp ? `tr-dl-c-${tp.id}` : undefined;
    return (
      <input className="tr-celda-ed" autoFocus value={editando.valor} list={lista} aria-label={col.titulo}
             onChange={(e) => setEditando({ ...editando, valor: e.target.value })}
             onFocus={(e) => { const v = e.target.value; e.target.setSelectionRange(v.length, v.length) }}
             onBlur={() => terminar()}
             onKeyDown={(e) => {
               if (e.key === "Enter") { e.preventDefault(); terminar({ r: editando.r + (e.shiftKey ? -1 : 1), c: editando.c }) }
               else if (e.key === "Tab") { e.preventDefault(); terminar({ r: editando.r, c: editando.c + (e.shiftKey ? -1 : 1) }) }
               else if (e.key === "Escape") { e.preventDefault(); setEditando(null); enfocar() }
               e.stopPropagation();
             }} />
    );
  }

  function celda(f: Transito, col: Col) {
    switch (col.id) {
      case "pla": return <><b>{f.placa || "Sin placa"}</b><small>{corto(f.fecha_sm)}</small></>;
      case "ent": return <>{f.entrega}<small>Pos. {posNum(f.pos)}</small></>;
      case "fac": return puedeEditar && f.factura
        ? <button type="button" className="fac-btn" title="Escoger (casilla) todos los ítems de esta factura" onClick={() => factura(f.factura)}>{f.factura}</button>
        : <b>{f.factura ?? "—"}</b>;
      case "mat": return <><b>{f.material}</b><span className="desc">{f.descripcion}</span></>;
      case "can": return <>{nf0.format(f.cantidad)} <small>{f.umb}</small></>;
      case "est": return f.estibas == null ? "—" : nf2.format(f.estibas);
      case "ori": return <><b>{f.alm_origen ?? "—"}</b> → {f.alm_destino ?? "—"}<small>{f.cd ?? "Sin centro en el maestro"}</small></>;
      case "arr": return <>{corto(f.arribo)}<small className={f.estado === "ATRASADO" ? "tarde" : ""}>{f.dias_transito == null ? "" : `${f.dias_transito} d en tránsito`}{f.eta_dias != null ? ` · ETA ${f.eta_dias} d` : ""}</small></>;
      case "eta": return <span className={"tr-etq " + (f.estado === "ATRASADO" ? "mal" : f.estado === "A TIEMPO" ? "bien" : "ojo")}>{f.estado}</span>;
      case "por": return f.f_entrada ? <>{corto(f.f_entrada)}<small>{f.h_entrada?.slice(0, 5) ?? ""}{f.placa_entrada ? ` · ${f.placa_entrada}` : ""}</small></> : <span className="sin">Sin entrada</span>;
      case "ag40": {
        const h = horasAg40(f.ag40_en, ahora), nv = nivelAg40(h, semaforo);
        if (h == null || !nv) return <span className="sin">Sin entrada</span>;
        return (
          <span className={"tr-ag40 " + nv} title={`Entró al ${f.ag40_almacen ?? "AG40"} el ${cuandoAg40(f.ag40_en)}${f.ag40_doc ? ` · doc. ${f.ag40_doc}` : ""} · ámbar desde ${semaforo.alerta} h, rojo desde ${semaforo.rojo} h`}>
            <span className="t">{tiempoAg40(h)}</span>
            <span className="barra" aria-hidden><i style={{ width: `${Math.min(100, (h / semaforo.rojo) * 100)}%` }} /></span>
            <small>{cuandoAg40(f.ag40_en)}</small>
          </span>
        );
      }
      case "tipo": { const v = textoDe(f, "tipo"); return v ? <span className="t">{v}</span> : <span className="sin">—</span> }
      case "causal": return textoDe(f, "causal") || <span className="sin">—</span>;
      case "obs": {
        const v = textoDe(f, "obs");
        const auto = f.obs_traspaso ? <span className="tr-auto" title="Automático: placa de traspaso. Sale de Traspasos (viaje registrado con esta entrega); no se guarda como novedad.">{f.obs_traspaso}</span> : null;
        return <>{v || (auto ? null : <span className="sin">—</span>)}{auto}{!malos.has(clave(f)) && f.tipo_id && f.actualizado_por_nombre && <small>{f.actualizado_por_nombre}{f.actualizado_en ? ` · ${cuando(f.actualizado_en)}` : ""}</small>}</>;
      }
    }
    return null;
  }

  const nMalos = malos.size;

  return (
    <>
      {dialogo}{avisos}
      <datalist id="tr-dl-tipos">{dlTipos.map((t) => <option key={t.id} value={t.nombre} />)}</datalist>
      {dlTipos.map((t) => (
        <datalist key={t.id} id={`tr-dl-c-${t.id}`}>{causales.filter((c) => c.tipo_id === t.id && c.activo).map((c) => <option key={c.id} value={c.nombre} />)}</datalist>
      ))}

      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · TRÁNSITOS · ZLTIC</p>
          <h1>Tránsitos</h1>
          <p className="sub">
            {nf0.format(filas.length)} renglones · {nf0.format(facturas)} facturas
            {ultima && <> · ZLTIC cargada el {cuando(ultima.creado_en)} por {ultima.quien}</>}.
            {puedeEditar && " Tipo, Causal y Observación se escriben, copian y pegan como en Excel."}
          </p>
        </div>
        <div className="tr-kpis">
          <div className={"kpi" + (sinNovedadAtrasados ? " alarma" : "")}>
            <div className="corte" />
            <div className="rot">ATRASADOS SIN NOVEDAD</div>
            <div className="num">{nf0.format(sinNovedadAtrasados)}</div>
            <div className="pie">de {nf0.format(porEstado.ATRASADO)} atrasados</div>
          </div>
          {ag40.con > 0 && (
            <button type="button" className={"kpi" + (ag40.rojas ? " alarma" : "")} title={`Ver solo lo que lleva más de ${semaforo.rojo} h en AG40`}
                    onClick={() => setColFiltros((x) => ({ ...x, ag40: new Set([tramoAg40(semaforo.rojo, semaforo)]) }))}>
              <div className="corte" />
              <div className="rot">MÁS DE {semaforo.rojo} H EN AG40</div>
              <div className="num">{nf0.format(ag40.rojas)}</div>
              <div className="pie">de {nf0.format(ag40.con)} entregas con entrada · ver</div>
            </button>
          )}
        </div>
      </section>

      <div className="fe-barra">
        <div className="fe-pes" role="tablist">
          {(["todos", "ATRASADO", "A TIEMPO", "SIN ETA"] as Estado[]).map((e) => (
            <button key={e} type="button" role="tab" aria-selected={estado === e} className={estado === e ? "on" : ""} onClick={() => setEstado(e)}>
              {e === "todos" ? "Todos" : e === "ATRASADO" ? "Atrasados" : e === "A TIEMPO" ? "A tiempo" : "Sin ETA"} <em>{nf0.format(porEstado[e])}</em>
            </button>
          ))}
        </div>
        <label className="fe-busca">
          <span className="sr">Buscar</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Factura, entrega, material, placa, centro, observación…" />
        </label>
        <div className="tr-filtros" style={{ flex: "1 1 100%" }}>
          <Selector valor={cd} onCambiar={setCd} opciones={opCd} ariaLabel="Origen" />
          <Selector valor={nov} onCambiar={setNov} opciones={opNov} ariaLabel="Novedad" />
          <button type="button" className="btn plano" onClick={exportar}>Exportar Excel</button>
        </div>
      </div>

      <div className="tr-caja">
        <div className="tr-orden">
          <span className="rot">Orden</span>
          {orden.length === 0 && <span className="siempre">El de siempre: salida · placa · entrega · posición</span>}
          {orden.map((n, i) => (
            <span key={n.col} className="nivel">
              {i > 0 && <em>luego</em>}
              <button type="button" className="tr-chip" onClick={() => setOrden((o) => o.map((x, j) => j === i ? { ...x, dir: (x.dir === 1 ? -1 : 1) as 1 | -1 } : x))}
                      title="Cambiar dirección">{NOMBRE_COL(n.col)} {n.dir === 1 ? "▲" : "▼"}</button>
              <button type="button" className="tr-chip x" onClick={() => setOrden((o) => o.filter((_, j) => j !== i))} aria-label={`Quitar ${NOMBRE_COL(n.col)} del orden`}>×</button>
            </span>
          ))}
          {orden.length < 4 && (
            <Selector valor="" onCambiar={(v) => v && setOrden((o) => [...o, { col: v, dir: 1 }])} vacio={orden.length ? "＋ luego por…" : "＋ ordenar por…"} ariaLabel="Agregar un nivel de orden"
                      opciones={COLS.filter((c) => !orden.some((n) => n.col === c.id)).map((c) => ({ valor: c.id, etiqueta: NOMBRE_COL(c.id) }))} className="tr-orden-sel" />
          )}
          {orden.length > 0 && <button type="button" className="tr-mini" onClick={() => setOrden([])}>Volver al de siempre</button>}
          {nColFiltros > 0 && (
            <span className="tr-fx-activos">
              <span className="rot">Filtros</span>
              {Object.entries(colFiltros).map(([col, ok]) => (
                <button key={col} type="button" className="tr-chip" onClick={() => setColFiltros((x) => { const n = { ...x }; delete n[col]; return n })}
                        title="Quitar este filtro">{NOMBRE_COL(col)}: {ok.size === 1 ? ([...ok][0] || "(Vacías)") : `${ok.size} valores`} ×</button>
              ))}
              {nColFiltros > 1 && <button type="button" className="tr-mini" onClick={() => setColFiltros({})}>Quitar filtros</button>}
            </span>
          )}
        </div>
        {filtroAbierto && (
          <FiltroExcel key={filtroAbierto.col} titulo={NOMBRE_COL(filtroAbierto.col)} valores={valoresDe(filtroAbierto.col)} elegidos={colFiltros[filtroAbierto.col] ?? null}
                       ancla={filtroAbierto.ancla} cerrar={() => setFiltroAbierto(null)}
                       ordenar={(dir) => setOrden([{ col: filtroAbierto.col, dir }])}
                       aplicar={(sel2) => { const col = filtroAbierto.col; setColFiltros((x) => { const n = { ...x }; if (sel2) n[col] = sel2; else delete n[col]; return n }) }} />
        )}
        <div className="tr-tabla tr-hoja" ref={hoja} tabIndex={0} onKeyDown={tecla} aria-label="Tabla de tránsitos. Flechas para moverse, Ctrl+C y Ctrl+V para copiar y pegar.">
          <table>
            <thead>
              <tr>
                {puedeEditar && <th className="c"><input type="checkbox" aria-label="Escoger todo lo filtrado" checked={todasVisibles} onChange={todo} /></th>}
                {COLS.map((col, c) => (
                  <th key={col.id} className={(col.n ? "n " : "") + (col.edita && puedeEditar ? "ed " : "") + (rango && c >= rango.c1 && c <= rango.c2 ? "en" : "")}
                      onMouseDown={(e) => bajarEnTitulo(e, c)} title="Clic: toma la columna">
                    {col.titulo}{col.edita && puedeEditar && <i aria-hidden>✎</i>}
                    <button type="button" className={"tr-fx-bt" + (colFiltros[col.id] ? " on" : "")} onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => { e.stopPropagation(); const a = e.currentTarget; setFiltroAbierto((x) => x?.col === col.id ? null : { col: col.id, ancla: a }) }}
                            title={colFiltros[col.id] ? `Filtrado: ${colFiltros[col.id].size} ${colFiltros[col.id].size === 1 ? "valor" : "valores"}` : `Filtrar ${NOMBRE_COL(col.id)}`}
                            aria-label={`Filtrar ${NOMBRE_COL(col.id)}`} aria-expanded={filtroAbierto?.col === col.id}>
                      {colFiltros[col.id] ? <svg viewBox="0 0 12 12" aria-hidden><path d="M1 2h10L7 6.5V11L5 10V6.5z" /></svg> : "▾"}
                    </button>
                    {(() => {
                      const i = orden.findIndex((n) => n.col === col.id), n = orden[i];
                      return (
                        <button type="button" className={"tr-ord" + (n ? " on" : "")} onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => { e.stopPropagation(); ordenarPor(col.id, e.shiftKey) }}
                                title={`Ordenar por ${NOMBRE_COL(col.id)} · Mayús+clic: agregar como otro nivel`} aria-label={`Ordenar por ${NOMBRE_COL(col.id)}`}>
                          {n ? <>{n.dir === 1 ? "▲" : "▼"}{orden.length > 1 && <sub>{i + 1}</sub>}</> : "⇅"}
                        </button>
                      );
                    })()}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {enPantalla.length === 0 && <tr><td className="nada" colSpan={COLS.length + (puedeEditar ? 1 : 0)}>Nada con esos filtros.</td></tr>}
              {enPantalla.map((f, r) => {
                const k = clave(f);
                /* Raya gruesa al cambiar de placa, fina al cambiar de entrega; los ítems de una misma entrega van pegados. */
                const ant = r > 0 ? enPantalla[r - 1] : null;
                /* Las rayas de placa y entrega se ven SIEMPRE, se filtre u ordene como sea: al ordenar, los ítems de una misma
                   entrega quedan juntos (el orden de siempre desempata), así que la agrupación se sigue leyendo. */
                const grupo = !ant ? "" : (ant.placa ?? "") !== (f.placa ?? "") || ant.fecha_sm !== f.fecha_sm ? "placa" : ant.entrega !== f.entrega ? "nueva" : "rep";
                const malo = malos.get(k);
                return (
                  <tr key={f.id} className={(sel.has(k) ? "sel " : "") + grupo}>
                    {puedeEditar && (
                      <td className="c">
                        <input type="checkbox" aria-label={`Escoger ${f.factura ?? f.entrega} posición ${f.pos}`} checked={sel.has(k)}
                               onClick={(e) => { e.stopPropagation(); marcar(r, e.shiftKey) }} onChange={() => {}} />
                      </td>
                    )}
                    {COLS.map((col, c) => {
                      const dentro = enRango(r, c);
                      const activa = punta?.r === r && punta?.c === c;
                      const esMalo = !!malo && col.edita === malo.campo;
                      const rell = relleno != null && rango && r > rango.r2 && r <= relleno && c >= rango.c1 && c <= rango.c2 && !!col.edita;
                      const asa = conEditables && rango && r === rango.r2 && c === rango.c2 && relleno == null;
                      const ed = editando && editando.r === r && editando.c === c;
                      return (
                        <td key={col.id} data-rc={`${r}-${c}`}
                            className={["k-" + col.id, col.n && "n", col.id === "fac" && "fac", col.edita && "ed", col.id === "obs" && "obs", dentro && "en", activa && "activa", esMalo && "malo", rell && "rell", ed && "editando"].filter(Boolean).join(" ")}
                            title={esMalo ? malo!.msg : undefined}
                            onMouseDown={(e) => bajarEnCelda(e, r, c)} onMouseEnter={() => entrarEnCelda(r, c)}
                            onDoubleClick={() => empezar({ r, c })}>
                          {ed ? editor(f, col) : celda(f, col)}
                          {asa && <span className="tr-asa" title="Arrastra para rellenar hacia abajo"
                                         onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); arrastre.current = "relleno"; setRelleno(rango!.r2) }} />}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {visibles.length > cuantas && (
          <div className="tr-mas"><button type="button" className="btn plano" onClick={() => setCuantas((c) => c + PASO)}>Ver {nf0.format(Math.min(PASO, visibles.length - cuantas))} más de {nf0.format(visibles.length - cuantas)}</button></div>
        )}
        <div className="tr-pie-tabla">
          <span>
            <b>{nf0.format(visibles.length)}</b> renglones · <b>{nf0.format(visibles.reduce((a, f) => a + (f.estibas ?? 0), 0))}</b> estibas
            {puedeEditar && <> · <span className={"tr-guardado " + guardado}>
              {guardado === "listo" ? "Todo guardado" : guardado === "espera" ? "Por guardar…" : guardado === "guardando" ? "Guardando…" : "No se guardó"}
            </span>{guardado === "error" && <button type="button" className="tr-mini" onClick={() => void vaciar()} style={{ marginLeft: 6 }}>Reintentar</button>}</>}
            {nMalos > 0 && <> · <b className="tr-rojo">{nf0.format(nMalos)} en rojo sin guardar</b> (pasa el mouse para ver por qué)</>}
          </span>
          {puedeEditar && <p className="tr-ayuda"><kbd>↑↓←→</kbd> moverse · <kbd>Mayús</kbd> rango · <kbd>Ctrl</kbd>+<kbd>C</kbd>/<kbd>V</kbd> con Excel · escribir encima · <kbd>Supr</kbd> borra · arrastra el cuadrito o <kbd>Ctrl</kbd>+<kbd>D</kbd> rellena · <kbd>Ctrl</kbd>+<kbd>Z</kbd> deshace · <b>⇅</b> en el título ordena (<kbd>Mayús</kbd>+clic agrega otro nivel)</p>}
        </div>
      </div>

      {puedeEditar && escogidas.length > 0 && (
        <div className="tr-asignar" role="region" aria-label="Poner novedad a lo escogido">
          <div className="cuenta"><b>{nf0.format(escogidas.length)}</b> {escogidas.length === 1 ? "renglón" : "renglones"} · {nf0.format(facturasSel)} factura{facturasSel === 1 ? "" : "s"}</div>
          <Selector valor={tipo} onCambiar={(v) => { setTipo(v); setCausal("") }} opciones={opTipos} vacio="Tipo de novedad…" ariaLabel="Tipo de novedad" />
          <Selector valor={causal} onCambiar={setCausal} opciones={opCausales} vacio={tipo ? "Causal…" : "Primero el tipo"} ariaLabel="Causal" />
          <input className="obs" type="text" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Observación (la misma para todos)"
                 onKeyDown={(e) => { if (e.key === "Enter" && tipo) aplicarBarra() }} />
          <div className="acciones">
            <button type="button" className="btn" disabled={!tipo} onClick={aplicarBarra}>{`Aplicar a ${nf0.format(escogidas.length)}`}</button>
            <button type="button" className="btn plano quitar" onClick={quitarBarra}>Quitar</button>
          </div>
          <button type="button" className="tr-mini cerrar" onClick={() => setSel(new Set())}>Soltar</button>
        </div>
      )}
    </>
  );
}
