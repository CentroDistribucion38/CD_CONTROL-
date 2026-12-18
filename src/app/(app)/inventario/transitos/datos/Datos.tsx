"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { useAvisos } from "@/components/Aviso";
import { Agregar } from "./Agregar";
import { CopiarEntregas, IconoEntregas } from "../CopiarEntregas";
import { Selector } from "@/components/Selector";
import { leerCantidad } from "@/modulos/transitos/numero";

/**
 * INVENTARIO · TRÁNSITOS · DATOS — LAS TRES TRANSACCIONES COMO HOJAS DE EXCEL.
 *
 * «En la ZLTIC a veces hay cantidades que dan 0 y son error de SAP: yo valido y la debo poder modificar. Que muestre
 *  las 3 transacciones que montemos como tabla, así como Excel, cada una su hoja, que yo pueda editar, borrar, filtrar.»
 *
 * Una pestaña por transacción (ZLTIC, ZCR1, ZEXI) con lo que está cargado HOY, tal cual:
 *   · FILTRAR por columna (la fila de cajitas bajo los títulos): «0» o «=0» trae los ceros, «>10», «<>0», «vacío»;
 *     en texto busca lo que contenga. ORDENAR con ⇅ en el título.
 *   · EDITAR como en Excel: clic en la celda y escribir (o doble clic / F2), Enter guarda y baja, flechas para moverse,
 *     Mayús+flechas toma un rango, Ctrl+C / Ctrl+V con Excel, Supr borra, Ctrl+D rellena hacia abajo, Ctrl+Z deshace.
 *   · BORRAR filas: se escogen con la casilla (o «todas las filtradas») y se borran con confirmación.
 * Cada cambio se guarda solo (por la función tr_editar_datos, que revisa permiso, tabla y columna) y queda en la
 * bitácora con lo que decía antes; la celda corregida se ve marcada. Lo corregido se refleja de una vez en
 * Tránsitos, el Resumen y el Cruce ZEXI, porque leen de estas mismas tablas.
 */

type Tipo = "txt" | "num" | "fecha" | "hora";
type ColD = { k: string; t: string; tipo: Tipo; nn?: boolean };
type HojaId = "zltic" | "zcr1" | "zexi";
type Fila = Record<string, string | number | null> & { id: number };

const HOJAS: Record<HojaId, { tabla: string; nombre: string; ayuda: string; suma?: string; cols: ColD[];
  /** Por qué se puede agrupar (segregar) la hoja; la primera es la de siempre. */
  grupos: string[] }> = {
  zltic: {
    tabla: "tr_zltic", nombre: "ZLTIC", suma: "cantidad", grupos: ["factura", "entrega", "placa", "material", "fecha_sm", "origen"],
    ayuda: "Los tránsitos abiertos del día. Se REEMPLAZA en cada carga: lo que corrijas vale hasta que vuelvas a subir la ZLTIC.",
    cols: [
      { k: "material", t: "MATERIAL", tipo: "txt", nn: true }, { k: "descripcion", t: "DESCRIPCIÓN", tipo: "txt" },
      { k: "entrega", t: "NoENTREGA", tipo: "txt", nn: true }, { k: "pos", t: "POS", tipo: "txt", nn: true },
      { k: "fecha_sm", t: "FECHA S/M", tipo: "fecha" }, { k: "factura", t: "FACTURA", tipo: "txt" },
      { k: "destino", t: "DESTINO", tipo: "txt" }, { k: "alm_origen", t: "ALM", tipo: "txt" }, { k: "origen", t: "ORIGEN", tipo: "txt" },
      { k: "lote", t: "LOTE", tipo: "txt" }, { k: "cantidad", t: "CANTIDAD", tipo: "num", nn: true }, { k: "umb", t: "UMB", tipo: "txt" },
      { k: "pedido", t: "NoPEDIDO", tipo: "txt" }, { k: "alm_destino", t: "ALM DESTINO", tipo: "txt" },
      { k: "centro_destino", t: "CE. DESTINO", tipo: "txt" }, { k: "placa", t: "PLACA", tipo: "txt" },
    ],
  },
  zcr1: {
    tabla: "tr_zcr1", nombre: "ZCR1", suma: "caj_ent", grupos: ["placa", "documento", "f_entrada", "supervisor"],
    ayuda: "Portería: se va ACUMULANDO carga tras carga. Un renglón con la misma entrada, documentos y placa que otro no se puede repetir.",
    cols: [
      { k: "placa", t: "PLACA", tipo: "txt" }, { k: "f_entrada", t: "F. ENTRADA", tipo: "fecha" }, { k: "doc_exter", t: "DOC.EXTER", tipo: "txt" },
      { k: "documento", t: "DOCUMENTO", tipo: "txt" }, { k: "caj_ent", t: "CAJ ENT", tipo: "num" }, { k: "f_salida", t: "F. SALIDA", tipo: "fecha" },
      { k: "documento2", t: "DOCUMENTO2", tipo: "txt" }, { k: "caj_sal", t: "CAJ SAL", tipo: "num" }, { k: "tv", t: "TV", tipo: "txt" },
      { k: "no_entrada", t: "NO ENTRADA", tipo: "txt" }, { k: "no_salida", t: "NO SALIDA", tipo: "txt" },
      { k: "h_llegada", t: "H. LLEGADA", tipo: "hora" }, { k: "h_entrada", t: "H. ENTRADA", tipo: "hora" }, { k: "h_salida", t: "H. SALIDA", tipo: "hora" },
      { k: "supervisor", t: "SUPERVISOR", tipo: "txt" }, { k: "supervisor2", t: "SUPERVISOR2", tipo: "txt" }, { k: "tde", t: "TDE", tipo: "txt" },
    ],
  },
  zexi: {
    tabla: "tr_zexi", nombre: "ZEXI", suma: "total", grupos: ["material", "almacen", "centro"],
    ayuda: "El stock del almacén de tránsito. Se REEMPLAZA en cada carga. El total no se recalcula solo: si corriges libre, control o bloqueado, corrige también el total.",
    cols: [
      { k: "material", t: "MATERIAL", tipo: "txt", nn: true }, { k: "descripcion", t: "DESCRIPCIÓN", tipo: "txt" },
      { k: "centro", t: "CE.", tipo: "txt" }, { k: "almacen", t: "ALM.", tipo: "txt" },
      { k: "libre", t: "LIBRE UTILIZ.", tipo: "num", nn: true }, { k: "control_cal", t: "CONTROL CAL.", tipo: "num", nn: true },
      { k: "bloqueado", t: "BLOQUEADO", tipo: "num", nn: true }, { k: "total", t: "TOTAL", tipo: "num", nn: true }, { k: "umb", t: "UMB", tipo: "txt" },
    ],
  },
};
const ORDEN_HOJAS: HojaId[] = ["zltic", "zcr1", "zexi"];
const PASO = 300;
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });
const nf0 = new Intl.NumberFormat("es-CO");
const pelar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/* ---------- valores: lo que se ve, lo que se escribe y lo que va a la base ---------- */
function ver(v: unknown, tipo: Tipo): string {
  if (v === null || v === undefined || v === "") return "";
  if (tipo === "num") return nf.format(Number(v));
  if (tipo === "fecha") { const s = String(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s }
  if (tipo === "hora") return String(v).slice(0, 8);
  return String(v);
}
/** Lo que se escribió → el valor para la base (texto) o un error. null = vacío. */
function leer(entrada: string, col: ColD): { ok: true; v: string | null } | { ok: false; msg: string } {
  const s = entrada.trim();
  if (!s) return col.nn ? (col.tipo === "num" ? { ok: true, v: "0" } : { ok: false, msg: `${col.t} no puede quedar vacío` }) : { ok: true, v: null };
  if (col.tipo === "num") {
    /* Como venga: 3,520,000 copiado de SAP, 73.872 o 1.234,5 de Excel, 1,5 a mano (ver leerCantidad). */
    const n = leerCantidad(s);
    return n != null ? { ok: true, v: String(n) } : { ok: false, msg: `«${s}» no es un número` };
  }
  if (col.tipo === "fecha") {
    let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
    if (m) { const a = m[3].length === 2 ? `20${m[3]}` : m[3]; return valida(`${a}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`, s) }
    m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (m) return valida(`${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`, s);
    return { ok: false, msg: `«${s}» no es una fecha (dd/mm/aaaa)` };
  }
  if (col.tipo === "hora") {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return { ok: false, msg: `«${s}» no es una hora (hh:mm)` };
    return { ok: true, v: `${m[1].padStart(2, "0")}:${m[2]}:${m[3] ?? "00"}` };
  }
  return { ok: true, v: s };
}
function valida(iso: string, s: string): { ok: true; v: string } | { ok: false; msg: string } {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? { ok: false, msg: `«${s}» no es una fecha válida` } : { ok: true, v: iso };
}
/** El valor de la base como queda en la fila (números como número). */
const enFila = (v: string | null, tipo: Tipo) => v === null ? null : tipo === "num" ? Number(v) : v;

/* ---------- el filtro de cada columna ---------- */
function pasaFiltro(v: unknown, filtro: string, col: ColD): boolean {
  const f = filtro.trim();
  if (!f) return true;
  const vacio = v === null || v === undefined || v === "";
  if (/^\(?vac[ií]os?\)?$/i.test(f)) return vacio;
  if (/^\(?llenos?\)?$/i.test(f)) return !vacio;
  if (col.tipo === "num") {
    const m = /^(<=|>=|<>|!=|=|<|>)?\s*(-?[\d.,]+)$/.exec(f);
    if (m) {
      if (vacio) return false;
      const x = Number(v), y = leerCantidad(m[2]) ?? NaN;
      switch (m[1] ?? "=") {
        case "<": return x < y; case ">": return x > y; case "<=": return x <= y; case ">=": return x >= y;
        case "<>": case "!=": return x !== y; default: return x === y;
      }
    }
  }
  const texto = pelar(ver(v, col.tipo));
  if (f.startsWith("=")) return texto === pelar(f.slice(1).trim());
  if (f.startsWith("<>") || f.startsWith("!=")) return texto !== pelar(f.slice(2).trim());
  return texto.includes(pelar(f));
}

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
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; fila.push(celda); filas.push(fila); fila = []; celda = "" }
    else celda += ch;
  }
  if (celda !== "" || fila.length) { fila.push(celda); filas.push(fila) }
  return filas;
}

type Pos = { r: number; c: number };
type Cambio = { id: number; col: string; antes: string | null; despues: string | null };

export function Datos({ hojaInicial, cuentas, puedeEditar }: {
  hojaInicial: HojaId; cuentas: Record<HojaId, number>; puedeEditar: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const [hojaId, setHojaId] = useState<HojaId>(hojaInicial);
  const H = HOJAS[hojaId];
  const COLS = H.cols;

  const [filas, setFilas] = useState<Fila[]>([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [corregidas, setCorregidas] = useState<Map<string, string | null>>(new Map());
  const [filtros, setFiltros] = useState<Record<string, string>>({});
  const [orden, setOrden] = useState<{ col: string; dir: 1 | -1 } | null>(null);
  const [cuantas, setCuantas] = useState(PASO);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [ancla, setAncla] = useState<Pos | null>(null);
  const [punta, setPunta] = useState<Pos | null>(null);
  const [editando, setEditando] = useState<{ r: number; c: number; valor: string } | null>(null);
  const [malos, setMalos] = useState<Map<string, string>>(new Map());
  const [guardado, setGuardado] = useState<"listo" | "espera" | "guardando" | "error">("listo");
  const [agregando, setAgregando] = useState(false);
  /* El toolbox con todas las NoENTREGA de la ZLTIC, para copiarlas (MB51). */
  const [verEntregas, setVerEntregas] = useState(false);
  /* SEGREGAR: agrupar la hoja por una columna (factura, entrega, placa…), con un renglón de título y subtotal por
     grupo. Se recuerda por hoja; en la ZLTIC arranca por factura. */
  const [agrupar, setAgrupar] = useState<string>("");
  useEffect(() => {
    let g = hojaId === "zltic" ? "factura" : "";
    try { const v = localStorage.getItem(`tr-dt-agrupar-${hojaId}`); if (v !== null) g = v } catch { /* nada */ }
    setAgrupar(HOJAS[hojaId].grupos.includes(g) ? g : "");
  }, [hojaId]);
  function cambiarAgrupar(g: string) {
    setAgrupar(g); setAncla(null); setPunta(null); setCuantas(PASO);
    try { localStorage.setItem(`tr-dt-agrupar-${hojaId}`, g) } catch { /* nada */ }
  }
  const hoja = useRef<HTMLDivElement>(null);
  const arrastre = useRef(false);
  const anclaFila = useRef<number | null>(null);
  const pendientes = useRef<Map<string, Cambio>>(new Map());
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deshacerPila = useRef<Cambio[][]>([]);
  const rehacerPila = useRef<Cambio[][]>([]);

  /* ---------- leer la hoja (todas las filas, de a 1.000) y lo que ya se corrigió ---------- */
  const cargar = useCallback(async (id: HojaId) => {
    setCargando(true); setErrorCarga(null);
    const h = HOJAS[id];
    const cols = ["id", ...h.cols.map((c) => c.k)].join(", ");
    const r: Fila[] = [];
    for (let d = 0; ; d += 1000) {
      const { data, error } = await supabase.from(h.tabla).select(cols).order("id").range(d, d + 999);
      if (error) { setErrorCarga(error.message); setCargando(false); return }
      r.push(...((data ?? []) as unknown as Fila[]));
      if (!data || data.length < 1000) break;
    }
    const ids = new Set(r.map((f) => f.id));
    const corr = new Map<string, string | null>();
    for (let d = 0; ; d += 1000) {
      const { data, error } = await supabase.from("tr_datos_correcciones").select("fila_id, columna, antes").eq("tabla", h.tabla).order("id").range(d, d + 999);
      if (error || !data) break;
      for (const x of data as { fila_id: number; columna: string; antes: string | null }[]) {
        const k = `${x.fila_id}|${x.columna}`;
        if (ids.has(x.fila_id) && !corr.has(k)) corr.set(k, x.antes);   // la primera corrección guarda el valor original de SAP
      }
      if (data.length < 1000) break;
    }
    setFilas(r); setCorregidas(corr); setCargando(false);
  }, [supabase]);

  useEffect(() => {
    setFiltros({}); setOrden(null); setSel(new Set()); setAncla(null); setPunta(null); setEditando(null); setMalos(new Map()); setCuantas(PASO);
    deshacerPila.current = []; rehacerPila.current = [];
    void cargar(hojaId);
    try { const u = new URL(location.href); u.searchParams.set("hoja", hojaId); history.replaceState(null, "", u) } catch { /* nada */ }
  }, [hojaId, cargar]);

  /* ---------- lo que se ve: filtrado y ordenado ---------- */
  const vista = useMemo(() => {
    const activos = COLS.filter((c) => (filtros[c.k] ?? "").trim());
    let v = activos.length ? filas.filter((f) => activos.every((c) => pasaFiltro(f[c.k], filtros[c.k], c))) : filas.slice();
    if (orden) {
      const col = COLS.find((c) => c.k === orden.col);
      v = v.sort((a, b) => {
        const x = a[orden.col], y = b[orden.col];
        if (x === null || x === "") return y === null || y === "" ? 0 : 1;
        if (y === null || y === "") return -1;
        const r = col?.tipo === "num" ? Number(x) - Number(y) : String(x).localeCompare(String(y), "es", { numeric: true });
        return r * orden.dir;
      });
    }
    /* Agrupado: primero por el grupo (los sin dato al final), y dentro del grupo el orden escogido. sort es estable. */
    if (agrupar) {
      const vacio = (x: unknown) => x === null || x === undefined || x === "";
      v = v.sort((a, b) => {
        const x = a[agrupar], y = b[agrupar];
        if (vacio(x)) return vacio(y) ? 0 : 1;
        if (vacio(y)) return -1;
        return String(x).localeCompare(String(y), "es", { numeric: true });
      });
    }
    return v;
  }, [filas, filtros, orden, COLS, agrupar]);
  /** Cuántas filas y cuánto suma cada grupo (sobre todo lo filtrado, no solo lo que se ve). */
  const grupos = useMemo(() => {
    const m = new Map<string, { n: number; suma: number }>();
    if (!agrupar) return m;
    for (const f of vista) {
      const k = String(f[agrupar] ?? "");
      const g = m.get(k) ?? { n: 0, suma: 0 };
      g.n++; g.suma += H.suma ? Number(f[H.suma]) || 0 : 0;
      m.set(k, g);
    }
    return m;
  }, [vista, agrupar, H.suma]);
  const enPantalla = vista.slice(0, cuantas);
  const nR = enPantalla.length, nC = COLS.length;
  const hayFiltro = Object.values(filtros).some((x) => x.trim());
  const suma = H.suma ? vista.reduce((a, f) => a + (Number(f[H.suma!]) || 0), 0) : null;
  const colSuma = COLS.find((c) => c.k === H.suma);

  const rango = ancla && punta ? { r1: Math.min(ancla.r, punta.r), r2: Math.max(ancla.r, punta.r), c1: Math.min(ancla.c, punta.c), c2: Math.max(ancla.c, punta.c) } : null;
  const enRango = (r: number, c: number) => !!rango && r >= rango.r1 && r <= rango.r2 && c >= rango.c1 && c <= rango.c2;

  /* ---------- guardar: los cambios se juntan y se mandan en tanda ---------- */
  const vaciar = useCallback(async () => {
    if (reloj.current) { clearTimeout(reloj.current); reloj.current = null }
    const lote = [...pendientes.current.values()];
    if (!lote.length) return;
    pendientes.current = new Map();
    setGuardado("guardando");
    const { data, error } = await supabase.rpc("tr_editar_datos", { p_tabla: H.tabla, p_cambios: lote.map((x) => ({ id: x.id, col: x.col, valor: x.despues })) });
    if (error) {
      for (const x of lote) if (!pendientes.current.has(`${x.id}|${x.col}`)) pendientes.current.set(`${x.id}|${x.col}`, x);
      setGuardado("error");
      avisar.mal(/tr_editar_datos/.test(error.message) ? "Falta correr en Supabase el SQL 2026-12-transitos-datos.sql." : `No se guardó: ${error.message}`);
      return;
    }
    const res = data as { hechos: number; errores: { id: number; col: string; error: string }[] };
    const fallaron = new Map(res.errores.map((e) => [`${e.id}|${e.col}`, e.error]));
    /* Lo que la base no aceptó vuelve a lo que decía, marcado en rojo con el motivo. */
    if (fallaron.size) {
      const porId = new Map(lote.map((x) => [`${x.id}|${x.col}`, x]));
      setFilas((fs) => fs.map((f) => {
        let g = f;
        for (const c of COLS) {
          const k = `${f.id}|${c.k}`;
          if (fallaron.has(k)) { g = g === f ? { ...f } : g; g[c.k] = enFila(porId.get(k)!.antes, c.tipo) }
        }
        return g;
      }));
      setMalos((m) => { const n = new Map(m); for (const [k, v] of fallaron) n.set(k, v); return n });
      avisar.mal(`${fallaron.size} ${fallaron.size === 1 ? "celda no se guardó" : "celdas no se guardaron"}: ${res.errores[0].error}`);
    }
    setCorregidas((c) => {
      const n = new Map(c);
      for (const x of lote) { const k = `${x.id}|${x.col}`; if (!fallaron.has(k) && !n.has(k)) n.set(k, x.antes) }
      return n;
    });
    setGuardado(pendientes.current.size ? "espera" : "listo");
  }, [supabase, H.tabla, COLS, avisar]);

  /** Aplica cambios en pantalla, los pone en la cola y los anota para deshacer. Devuelve cuántas celdas cambiaron. */
  function aplicar(lista: Cambio[], anotar = true) {
    const reales = lista.filter((x) => x.antes !== x.despues);
    if (!reales.length) return 0;
    const porFila = new Map<number, Cambio[]>();
    for (const x of reales) { if (!porFila.has(x.id)) porFila.set(x.id, []); porFila.get(x.id)!.push(x) }
    setFilas((fs) => fs.map((f) => {
      const cs = porFila.get(f.id);
      if (!cs) return f;
      const g = { ...f };
      for (const x of cs) g[x.col] = enFila(x.despues, COLS.find((c) => c.k === x.col)!.tipo);
      return g;
    }));
    setMalos((m) => { if (!m.size) return m; const n = new Map(m); for (const x of reales) n.delete(`${x.id}|${x.col}`); return n });
    for (const x of reales) {
      const k = `${x.id}|${x.col}`;
      const ya = pendientes.current.get(k);
      pendientes.current.set(k, ya ? { ...x, antes: ya.antes } : x);
    }
    if (anotar) { deshacerPila.current.push(reales); if (deshacerPila.current.length > 100) deshacerPila.current.shift(); rehacerPila.current = [] }
    setGuardado("espera");
    if (reloj.current) clearTimeout(reloj.current);
    reloj.current = setTimeout(() => void vaciar(), 700);
    return reales.length;
  }
  /* Al salir de la página o cambiar de hoja con algo pendiente, se manda ya. */
  useEffect(() => {
    const antes = (e: BeforeUnloadEvent) => { if (pendientes.current.size) { void vaciar(); e.preventDefault() } };
    window.addEventListener("beforeunload", antes);
    return () => window.removeEventListener("beforeunload", antes);
  }, [vaciar]);
  function cambiarHoja(id: HojaId) { if (id === hojaId) return; void vaciar(); setHojaId(id) }

  const textoBase = (f: Fila, col: ColD): string | null => {
    const v = f[col.k];
    if (v === null || v === undefined || v === "") return null;
    return col.tipo === "num" ? String(Number(v)) : String(v);
  };
  /** Pone en las celdas (r, c) lo escrito. Devuelve [cambios, errores]. */
  function preparar(celdas: { r: number; c: number; texto: string }[]): [Cambio[], string[]] {
    const cambios: Cambio[] = [], errores: string[] = [];
    for (const x of celdas) {
      const f = enPantalla[x.r], col = COLS[x.c];
      if (!f || !col) continue;
      const l = leer(x.texto, col);
      if (!l.ok) { errores.push(l.msg); continue }
      cambios.push({ id: f.id, col: col.k, antes: textoBase(f, col), despues: l.v });
    }
    return [cambios, errores];
  }
  function poner(celdas: { r: number; c: number; texto: string }[], que: string) {
    if (!puedeEditar) { avisar.info("Solo puedes mirar: no tienes permiso para corregir los datos."); return 0 }
    const [cambios, errores] = preparar(celdas);
    const n = aplicar(cambios);
    if (errores.length) avisar.mal(`${errores.length} ${errores.length === 1 ? "celda no se cambió" : "celdas no se cambiaron"}: ${errores[0]}`);
    else if (n > 1) avisar.bien(`${que}: ${nf0.format(n)} celdas`);
    return n;
  }

  /* ---------- editar una celda ---------- */
  function empezar(p: Pos, primera?: string) {
    if (!puedeEditar) { avisar.info("Solo puedes mirar: no tienes permiso para corregir los datos."); return }
    const f = enPantalla[p.r]; if (!f) return;
    setAncla(p); setPunta(p);
    setEditando({ ...p, valor: primera ?? ver(f[COLS[p.c].k], COLS[p.c].tipo).replace(/\./g, COLS[p.c].tipo === "num" ? "" : ".") });
  }
  function terminar(mover?: Pos) {
    if (!editando) return;
    const { r, c, valor } = editando;
    setEditando(null);
    poner([{ r, c, texto: valor }], "Cambiado");
    if (mover) ir(mover, false);
    requestAnimationFrame(() => hoja.current?.focus());
  }
  function ir(p: Pos, extender: boolean) {
    const q = { r: Math.max(0, Math.min(nR - 1, p.r)), c: Math.max(0, Math.min(nC - 1, p.c)) };
    if (!extender || !ancla) setAncla(q);
    setPunta(q);
    requestAnimationFrame(() => hoja.current?.querySelector(`[data-rc="${q.r}-${q.c}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" }));
  }
  const enfocar = () => hoja.current?.focus({ preventScroll: true });

  function borrarRango() {
    if (!rango) return;
    const celdas: { r: number; c: number; texto: string }[] = [];
    for (let r = rango.r1; r <= rango.r2; r++) for (let c = rango.c1; c <= rango.c2; c++) celdas.push({ r, c, texto: "" });
    poner(celdas, "Borrado");
  }
  function rellenarAbajo() {
    if (!rango) return;
    const desde = rango.r1 === rango.r2 ? rango.r1 - 1 : rango.r1;
    if (desde < 0) return;
    const celdas: { r: number; c: number; texto: string }[] = [];
    for (let r = desde + 1; r <= rango.r2; r++) for (let c = rango.c1; c <= rango.c2; c++)
      celdas.push({ r, c, texto: ver(enPantalla[desde][COLS[c].k], COLS[c].tipo).replace(COLS[c].tipo === "num" ? /\./g : /$^/, "") });
    poner(celdas, "Rellenado");
  }
  function deshacer(rehacer = false) {
    const pila = rehacer ? rehacerPila.current : deshacerPila.current;
    const otra = rehacer ? deshacerPila.current : rehacerPila.current;
    const lote = pila.pop();
    if (!lote) { avisar.info(rehacer ? "Nada para rehacer" : "Nada para deshacer"); return }
    const inverso = lote.map((x) => rehacer ? x : { ...x, antes: x.despues, despues: x.antes });
    /* El «antes» de lo que se deshace es lo que hay ahora en pantalla. */
    const ahora = new Map(filas.map((f) => [f.id, f]));
    const lista = inverso.map((x) => { const f = ahora.get(x.id); const col = COLS.find((c) => c.k === x.col)!; return { ...x, antes: f ? textoBase(f, col) : x.antes } });
    aplicar(lista, false);
    otra.push(lote);
    avisar.info(rehacer ? "Rehecho" : "Deshecho");
  }

  /* ---------- copiar y pegar con el portapapeles de verdad ---------- */
  function copiar(e: ClipboardEvent) {
    if (!rango || editando) return;
    const m: string[][] = [];
    for (let r = rango.r1; r <= rango.r2; r++) {
      const f = enPantalla[r]; if (!f) continue;
      const fila: string[] = [];
      for (let c = rango.c1; c <= rango.c2; c++) fila.push(ver(f[COLS[c].k], COLS[c].tipo));
      m.push(fila);
    }
    e.clipboardData?.setData("text/plain", aTSV(m));
    e.preventDefault();
    const n = m.length * (m[0]?.length ?? 0);
    avisar.info(`${nf0.format(n)} ${n === 1 ? "celda copiada" : "celdas copiadas"}`);
  }
  function pegar(e: ClipboardEvent) {
    if (!rango || editando) return;
    e.preventDefault();
    const m = deTSV(e.clipboardData?.getData("text/plain") ?? "");
    if (!m.length) return;
    /* Un solo valor sobre varias celdas llena todas, como en Excel; un bloque se pega desde la esquina. */
    const uno = m.length === 1 && m[0].length === 1;
    const alto = uno ? rango.r2 - rango.r1 + 1 : m.length;
    const ancho = uno ? rango.c2 - rango.c1 + 1 : Math.max(...m.map((x) => x.length));
    const celdas: { r: number; c: number; texto: string }[] = [];
    for (let i = 0; i < alto && rango.r1 + i < nR; i++)
      for (let j = 0; j < ancho && rango.c1 + j < nC; j++)
        celdas.push({ r: rango.r1 + i, c: rango.c1 + j, texto: uno ? m[0][0] : (m[i]?.[j] ?? "") });
    poner(celdas, "Pegado");
    setAncla({ r: rango.r1, c: rango.c1 });
    setPunta({ r: Math.min(nR - 1, rango.r1 + alto - 1), c: Math.min(nC - 1, rango.c1 + ancho - 1) });
  }
  const copiarRef = useRef(copiar); copiarRef.current = copiar;
  const pegarRef = useRef(pegar); pegarRef.current = pegar;
  useEffect(() => {
    const enHoja = () => !!hoja.current && hoja.current === document.activeElement;
    const c = (e: ClipboardEvent) => { if (enHoja()) copiarRef.current(e) };
    const p = (e: ClipboardEvent) => { if (enHoja()) pegarRef.current(e) };
    const soltar = () => { arrastre.current = false };
    document.addEventListener("copy", c); document.addEventListener("paste", p); document.addEventListener("mouseup", soltar);
    return () => { document.removeEventListener("copy", c); document.removeEventListener("paste", p); document.removeEventListener("mouseup", soltar) };
  }, []);

  function tecla(e: React.KeyboardEvent) {
    if (editando || e.target !== hoja.current) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); deshacer(); return }
    if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); deshacer(true); return }
    if (mod && k === "a") { e.preventDefault(); if (nR) { setAncla({ r: 0, c: 0 }); setPunta({ r: nR - 1, c: nC - 1 }) } return }
    if (!punta) {
      if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Tab", "Enter"].includes(e.key) && nR) { e.preventDefault(); ir({ r: 0, c: 0 }, false) }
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
    if (e.key.length === 1 && !mod && !e.altKey) { e.preventDefault(); empezar(punta, e.key) }
  }
  function bajarEnCelda(e: React.MouseEvent, r: number, c: number) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("input, button, a")) return;
    e.preventDefault();
    if (editando) terminar();
    if (e.shiftKey && ancla) setPunta({ r, c }); else { setAncla({ r, c }); setPunta({ r, c }) }
    arrastre.current = true;
    enfocar();
  }

  /* ---------- escoger y borrar filas ---------- */
  function marcar(i: number, mayus: boolean) {
    const id = enPantalla[i].id, desde = anclaFila.current;
    setSel((s) => {
      const n = new Set(s);
      if (mayus && desde != null) { const [a, b] = desde < i ? [desde, i] : [i, desde]; for (let j = a; j <= b; j++) n.add(enPantalla[j].id) }
      else if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
    anclaFila.current = i;
  }
  const todasVisibles = vista.length > 0 && vista.every((f) => sel.has(f.id));
  function todo() { setSel(todasVisibles ? new Set() : new Set(vista.map((f) => f.id))) }
  async function borrarFilas() {
    const ids = [...sel];
    if (!ids.length) return;
    const ok = await pedir({
      titulo: `¿Borrar ${nf0.format(ids.length)} ${ids.length === 1 ? "fila" : "filas"} de la ${H.nombre}?`,
      dice: <>Se quitan de lo cargado y dejan de contar en Tránsitos, el Resumen y el Cruce ZEXI. Queda anotado en la bitácora.{hojaId !== "zcr1" && <> Si vuelves a subir la {H.nombre}, volverán a entrar.</>}</>,
      confirmar: "Borrar", peligro: true,
    });
    if (!ok) return;
    await vaciar();
    const { data, error } = await supabase.rpc("tr_borrar_datos", { p_tabla: H.tabla, p_ids: ids });
    if (error) { avisar.mal(/tr_borrar_datos/.test(error.message) ? "Falta correr en Supabase el SQL 2026-12-transitos-datos.sql." : `No se borró: ${error.message}`); return }
    const fuera = new Set(ids);
    setFilas((fs) => fs.filter((f) => !fuera.has(f.id)));
    setSel(new Set()); setAncla(null); setPunta(null);
    deshacerPila.current = deshacerPila.current.map((l) => l.filter((x) => !fuera.has(x.id))).filter((l) => l.length);
    avisar.bien(`${nf0.format(Number(data) || ids.length)} ${ids.length === 1 ? "fila borrada" : "filas borradas"}`);
  }

  function exportar() {
    void import("xlsx").then((XLSX) => {
      const aoa = [COLS.map((c) => c.t), ...vista.map((f) => COLS.map((c) => {
        const v = f[c.k];
        if (v === null || v === undefined) return "";
        if (c.tipo === "num") return Number(v);
        if (c.tipo === "fecha") return ver(v, "fecha");
        return String(v);
      }))];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!cols"] = COLS.map((c) => ({ wch: Math.max(c.t.length + 2, c.k === "descripcion" ? 34 : 11) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, H.nombre);
      XLSX.writeFile(wb, `${H.nombre}${hayFiltro ? " (filtrada)" : ""}.xlsx`);
    });
  }

  /* El destino que más se repite en la ZLTIC: con él se llenan las filas que se agregan sin destino. */
  const destinoComun = useMemo(() => {
    if (hojaId !== "zltic") return "";
    const n = new Map<string, number>();
    for (const f of filas) { const d = String(f.destino ?? ""); if (d) n.set(d, (n.get(d) ?? 0) + 1) }
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  }, [filas, hojaId]);

  const ordenarPor = (k: string) => setOrden((o) => !o || o.col !== k ? { col: k, dir: 1 } : o.dir === 1 ? { col: k, dir: -1 } : null);

  return (
    <>
      {avisos}{dialogo}
      <section className="cabeza"><div>
        <p className="ojo">INVENTARIO · TRÁNSITOS · DATOS</p>
        <h1>Datos cargados</h1>
        <p className="sub">La ZLTIC, la ZCR1 y la ZEXI tal como se cargaron, cada una en su hoja, para corregir lo que vino mal de SAP:
          filtra (por ejemplo <b>0</b> en Cantidad), corrige la celda y se guarda solo. Lo corregido se ve de una vez en Tránsitos, el Resumen y el Cruce ZEXI.
          {" "}<Link href="/inventario/transitos/cargar">Cargar archivos nuevos</Link>.</p>
      </div></section>

      <div className="fe-barra">
        <div className="fe-pes" role="tablist" style={{ flexWrap: "wrap" }}>
          {ORDEN_HOJAS.map((id) => (
            <button key={id} type="button" role="tab" aria-selected={hojaId === id} className={hojaId === id ? "on" : ""} onClick={() => cambiarHoja(id)}>
              {HOJAS[id].nombre} <em>{nf0.format(id === hojaId && !cargando ? filas.length : cuentas[id])}</em>
            </button>
          ))}
        </div>
      </div>

      <div className="tr-caja">
        <div className="tr-dt-barra">
          <p className="tr-ayuda">{H.ayuda}</p>
          <div className="tr-dt-acciones">
            <span className="tr-dt-agrupar">
              <span>Agrupar por</span>
              <Selector valor={agrupar} onCambiar={cambiarAgrupar} ariaLabel="Agrupar por" buscar={false} vacio="Sin agrupar"
                        opciones={[{ valor: "", etiqueta: "Sin agrupar" }, ...H.grupos.map((k) => ({ valor: k, etiqueta: COLS.find((c) => c.k === k)?.t ?? k }))]} />
            </span>
            {hayFiltro && <button type="button" className="tr-mini" onClick={() => setFiltros({})}>Quitar filtros</button>}
            {hojaId === "zltic" && puedeEditar && (
              <button type="button" className="tr-ico" onClick={() => { void vaciar(); setAgregando(true) }} disabled={cargando || !!errorCarga}
                      title="Agregar filas pegando de Excel (material, descripción, cantidad y destino)" aria-label="Agregar filas a la ZLTIC pegando de Excel">
                <svg viewBox="0 0 24 24" aria-hidden><rect x="3" y="4" width="18" height="16" /><path d="M3 9h18M9 9v11M15 13v6M12 16h6" /></svg>
              </button>
            )}
            {hojaId === "zltic" && !cargando && !errorCarga && (
              <IconoEntregas n={new Set(filas.map((f) => String(f.entrega ?? ""))).size} onClick={() => setVerEntregas(true)} />
            )}
            <button type="button" className="btn plano" onClick={exportar} disabled={!vista.length}>Exportar Excel</button>
          </div>
        </div>

        {errorCarga ? (
          <p className="tr-ayuda tr-rojo" style={{ padding: 18 }}>No se pudo leer la {H.nombre}: {errorCarga}</p>
        ) : cargando ? (
          <p className="tr-ayuda" style={{ padding: 18 }}>Leyendo la {H.nombre}…</p>
        ) : (
          <div className="tr-tabla tr-hoja tr-dt" ref={hoja} tabIndex={0} onKeyDown={tecla}
               aria-label={`Hoja ${H.nombre}. Flechas para moverse, escribe para corregir, Ctrl+C y Ctrl+V para copiar y pegar.`}>
            <table>
              <thead>
                <tr>
                  {puedeEditar && <th className="c"><input type="checkbox" aria-label="Escoger todas las filas filtradas" checked={todasVisibles} onChange={todo} /></th>}
                  {COLS.map((col, c) => (
                    <th key={col.k} className={(col.tipo === "num" ? "n " : "") + (puedeEditar ? "ed " : "") + (rango && c >= rango.c1 && c <= rango.c2 ? "en" : "")}
                        onMouseDown={(e) => { if (e.button !== 0 || !nR) return; e.preventDefault(); if (editando) terminar(); setAncla({ r: 0, c }); setPunta({ r: nR - 1, c }); enfocar() }}>
                      {col.t}
                      <button type="button" className={"tr-ord" + (orden?.col === col.k ? " on" : "")} onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => { e.stopPropagation(); ordenarPor(col.k) }} aria-label={`Ordenar por ${col.t}`} title={`Ordenar por ${col.t}`}>
                        {orden?.col === col.k ? (orden.dir === 1 ? "▲" : "▼") : "⇅"}
                      </button>
                    </th>
                  ))}
                </tr>
                <tr className="tr-dt-filtros">
                  {puedeEditar && <th className="c" />}
                  {COLS.map((col) => (
                    <th key={col.k} className={filtros[col.k]?.trim() ? "con" : ""}>
                      <input value={filtros[col.k] ?? ""} onChange={(e) => { setFiltros((f) => ({ ...f, [col.k]: e.target.value })); setCuantas(PASO); setAncla(null); setPunta(null) }}
                             placeholder={col.tipo === "num" ? "=0, >10…" : "filtrar"} aria-label={`Filtrar ${col.t}`}
                             onMouseDown={(e) => e.stopPropagation()} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {enPantalla.length === 0 && <tr><td className="nada" colSpan={nC + (puedeEditar ? 1 : 0)}>{filas.length ? "Nada con esos filtros." : `La ${H.nombre} está vacía: súbela en Cargar.`}</td></tr>}
                {enPantalla.map((f, r) => {
                  const colG = agrupar ? COLS.find((c) => c.k === agrupar) : undefined;
                  const kG = agrupar ? String(f[agrupar] ?? "") : "";
                  const nuevoG = !!colG && (r === 0 || String(enPantalla[r - 1][agrupar] ?? "") !== kG);
                  const g = nuevoG ? grupos.get(kG) : undefined;
                  return (
                  <Fragment key={f.id}>
                  {nuevoG && colG && (
                    <tr className="tr-dt-grupo">
                      <td colSpan={nC + (puedeEditar ? 1 : 0)}>
                        <b>{colG.t}</b> {kG ? ver(f[agrupar], colG.tipo) : <em>(sin {colG.t.toLowerCase()})</em>}
                        <span>{nf0.format(g?.n ?? 0)} {g?.n === 1 ? "fila" : "filas"}{H.suma && colSuma && <> · {colSuma.t.toLowerCase()} <b>{nf.format(g?.suma ?? 0)}</b></>}</span>
                        {puedeEditar && (
                          <button type="button" className="tr-mini" onClick={() => {
                            const ids = vista.filter((x) => String(x[agrupar] ?? "") === kG).map((x) => x.id);
                            setSel((s0) => { const n = new Set(s0); const todas = ids.every((i) => n.has(i)); for (const i of ids) { if (todas) n.delete(i); else n.add(i) } return n });
                          }}>Escoger el grupo</button>
                        )}
                      </td>
                    </tr>
                  )}
                  <tr className={[sel.has(f.id) && "sel", corregidas.has(`${f.id}|(fila)`) && "agregada"].filter(Boolean).join(" ")}
                      title={corregidas.has(`${f.id}|(fila)`) ? "Fila agregada a mano" : undefined}>
                    {puedeEditar && (
                      <td className="c"><input type="checkbox" aria-label={`Escoger la fila ${r + 1}`} checked={sel.has(f.id)}
                                               onClick={(e) => { e.stopPropagation(); marcar(r, e.shiftKey) }} onChange={() => {}} /></td>
                    )}
                    {COLS.map((col, c) => {
                      const k = `${f.id}|${col.k}`;
                      const ed = editando && editando.r === r && editando.c === c;
                      const malo = malos.get(k);
                      const corr = corregidas.has(k);
                      return (
                        <td key={col.k} data-rc={`${r}-${c}`}
                            className={[col.tipo === "num" && "n", enRango(r, c) && "en", punta?.r === r && punta?.c === c && "activa", ed && "editando", malo && "malo", corr && !malo && "corr", col.k === "descripcion" && "desc-c"].filter(Boolean).join(" ")}
                            title={malo ?? (corr ? `Corregida a mano · SAP decía: ${ver(corregidas.get(k), col.tipo) || "(vacío)"}` : undefined)}
                            onMouseDown={(e) => bajarEnCelda(e, r, c)} onMouseEnter={() => { if (arrastre.current) setPunta({ r, c }) }}
                            onDoubleClick={() => empezar({ r, c })}>
                          {ed ? (
                            <input className="tr-celda-ed" autoFocus value={editando.valor} aria-label={col.t}
                                   inputMode={col.tipo === "num" ? "decimal" : undefined}
                                   onChange={(e) => setEditando((x) => x && { ...x, valor: e.target.value })}
                                   onBlur={() => terminar()}
                                   onKeyDown={(e) => {
                                     if (e.key === "Enter") { e.preventDefault(); terminar({ r: r + (e.shiftKey ? -1 : 1), c }) }
                                     else if (e.key === "Tab") { e.preventDefault(); terminar({ r, c: c + (e.shiftKey ? -1 : 1) }) }
                                     else if (e.key === "Escape") { e.preventDefault(); setEditando(null); requestAnimationFrame(() => hoja.current?.focus()) }
                                   }} />
                          ) : ver(f[col.k], col.tipo)}
                        </td>
                      );
                    })}
                  </tr>
                  </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {vista.length > cuantas && (
          <div className="tr-mas"><button type="button" className="btn plano" onClick={() => setCuantas((c) => c + PASO)}>Ver {nf0.format(Math.min(PASO, vista.length - cuantas))} más de {nf0.format(vista.length - cuantas)}</button></div>
        )}
        <div className="tr-pie-tabla">
          <span>
            <b>{nf0.format(vista.length)}</b>{hayFiltro && <> de {nf0.format(filas.length)}</>} filas
            {suma != null && colSuma && <> · {colSuma.t.toLowerCase()} <b>{nf.format(suma)}</b></>}
            {(() => {
              const agregadas = [...corregidas.keys()].filter((k) => k.endsWith("|(fila)")).length, celdas = corregidas.size - agregadas;
              return <>
                {celdas > 0 && <> · <span className="tr-dt-corr-ej" /> {nf0.format(celdas)} {celdas === 1 ? "celda corregida" : "celdas corregidas"}</>}
                {agregadas > 0 && <> · <span className="tr-dt-agr-ej" /> {nf0.format(agregadas)} {agregadas === 1 ? "fila agregada" : "filas agregadas"}</>}
              </>;
            })()}
            {puedeEditar && <> · <span className={"tr-guardado " + guardado}>
              {guardado === "listo" ? "Todo guardado" : guardado === "espera" ? "Por guardar…" : guardado === "guardando" ? "Guardando…" : "No se guardó"}
            </span>{guardado === "error" && <button type="button" className="tr-mini" onClick={() => void vaciar()} style={{ marginLeft: 6 }}>Reintentar</button>}</>}
          </span>
        </div>
      </div>

      {verEntregas && <CopiarEntregas entregas={filas.map((f) => String(f.entrega ?? ""))} cerrar={() => setVerEntregas(false)} avisar={avisar} />}
      {agregando && <Agregar destinoComun={destinoComun} cerrar={() => setAgregando(false)} avisar={avisar} listo={() => void cargar("zltic")} />}

      {puedeEditar && sel.size > 0 && (
        <div className="tr-guardar-barra">
          <span>{nf0.format(sel.size)} {sel.size === 1 ? "fila escogida" : "filas escogidas"}</span>
          <button type="button" className="btn plano" onClick={() => setSel(new Set())}>Soltar</button>
          <button type="button" className="btn-peligro" onClick={() => void borrarFilas()}>Borrar {sel.size === 1 ? "la fila" : `${nf0.format(sel.size)} filas`}</button>
        </div>
      )}
    </>
  );
}
