"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useAvisos } from "@/components/Aviso";
import type { CausalNov, CentroTr, CorreoTr, MaterialRecibo, MaterialTr, TipoNov, Transito } from "@/modulos/transitos/datos";
import { diferenciaReal, enNovedades, estadoNov, horaCorta, manualAFila, type NovManual } from "@/modulos/transitos/novedades";
import { CamionManual, type OtroMaterial } from "./CamionManual";
import { CorreoEntrega } from "./CorreoEntrega";
import { ordenTransito } from "@/modulos/transitos/orden";
import { FiltroExcel, type ValorFiltro } from "../FiltroExcel";
import { Selector, type OpcionSel } from "@/components/Selector";

/**
 * TRÁNSITOS · NOVEDADES — lo pendiente de ingreso y de facturación (troque, faltante, sobrante…) en una sola tabla,
 * con una columna para poner LO QUE EN REALIDAD LLEGÓ (se guarda al salir de la casilla). Se filtra como en Excel,
 * se baja en Excel y el correo (para Jeremy) se copia con el diseño de los correos de tránsitos.
 * Qué tipos y causales salen aquí se escoge con «Qué sale aquí» (lo guarda quien edita el maestro de Tránsitos).
 */

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });
const dmy = (iso: string | null | undefined) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";
const esc = (t: unknown) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const llave = (f: Pick<Transito, "entrega" | "pos">) => `${f.entrega}|${f.pos}`;
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** «1.234,5», «1234.5», «1.234» → número; vacío → null; otra cosa → NaN. */
function leerNumero(t: string): number | null {
  const s = t.trim().replace(/\s/g, "");
  if (!s) return null;
  if (s.includes(",")) return Number(s.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
  return Number(s);
}

type Col = { id: string; titulo: string; n?: boolean; valor: (f: Transito) => string };
const COLS: Col[] = [
  { id: "entrega", titulo: "NoENTREGA", valor: (f) => f.entrega },
  { id: "factura", titulo: "FACTURA", valor: (f) => f.factura ?? "" },
  { id: "alm", titulo: "ALM ORIGEN", valor: (f) => f.alm_origen ?? "" },
  { id: "cd", titulo: "CD", valor: (f) => f.cd ?? "" },
  { id: "material", titulo: "MATERIAL", valor: (f) => f.material },
  { id: "descripcion", titulo: "DESCRIPCIÓN", valor: (f) => f.descripcion ?? "" },
  { id: "cantidad", titulo: "CANTIDAD", n: true, valor: (f) => nf.format(f.cantidad) },
  { id: "real", titulo: "CANTIDAD REAL", n: true, valor: (f) => f.cantidad_real == null ? "" : nf.format(f.cantidad_real) },
  { id: "dif", titulo: "DIFERENCIA", n: true, valor: (f) => { const d = diferenciaReal(f); return d == null ? "" : nf.format(d) } },
  { id: "f_entrada", titulo: "FECHA ENTRADA", valor: (f) => dmy(f.f_entrada) },
  { id: "hora", titulo: "HORA", valor: (f) => horaCorta(f.h_entrada) },
  { id: "estado", titulo: "ESTADO", valor: (f) => estadoNov(f) },
  { id: "tipo", titulo: "TIPO", valor: (f) => f.tipo ?? "" },
  { id: "causal", titulo: "CAUSAL", valor: (f) => f.causal ?? "" },
  { id: "obs", titulo: "OBSERVACIÓN", valor: (f) => f.observacion ?? "" },
];

/* ---------- EL CORREO: mismo diseño que los de tránsitos (cabecera ámbar, letra negra, estilos en línea para Outlook) ---------- */
const AMB = "#FFC300", NEG = "#111111";
const FUENTE = "font-family:Calibri,'Segoe UI',Arial,sans-serif;font-size:10.5pt;line-height:1.35";
/* El estado con el rojo o verde suave del correo de tránsitos. */
const ESTILO_ESTADO: Record<string, string> = {
  ATRASADO: "background:#FBDDE0;color:#B0001E", "A TIEMPO": "background:#DDF2E5;color:#0B6B3A", "SIN ETA": "background:#FFF1C7;color:#7A5B00",
  "A MANO": "background:#FFF1C7;color:#7A5B00", "SIN FACTURAR": "background:#FFF1C7;color:#7A5B00",
};
function htmlCorreo(filas: Transito[], saludo: string, texto: string) {
  const th = (t: string, al = "center") => `<th bgcolor="${AMB}" style="background:${AMB};color:${NEG};padding:6px 11px;${FUENTE};font-size:9.5pt;font-weight:bold;text-align:${al};border:1px solid ${NEG};white-space:nowrap">${esc(t)}</th>`;
  const td = (v: unknown, al = "center", b = false, css = "") => `<td style="padding:5px 11px;${FUENTE};text-align:${al};border:1px solid #CFCFCF;white-space:nowrap;color:${NEG}${b ? ";font-weight:bold" : ""};${css}">${esc(v)}</td>`;
  const filasHtml = filas.map((f) => {
    const d = diferenciaReal(f);
    const cssDif = d == null || d === 0 ? "" : "background:#FBDDE0;color:#B0001E";
    return `<tr>${td(f.entrega, "center", true)}${td(f.factura)}${td(f.alm_origen)}${td(f.cd, "left")}${td(f.material, "center", true)}${td(f.descripcion, "left")}${td(nf.format(f.cantidad), "right", true)}`
      + `${td(f.cantidad_real == null ? "" : nf.format(f.cantidad_real), "right", true)}${td(d == null ? "" : nf.format(d), "right", true, cssDif)}`
      + `${td(dmy(f.f_entrada))}${td(horaCorta(f.h_entrada))}${td(estadoNov(f), "center", true, ESTILO_ESTADO[estadoNov(f)] ?? "")}${td((f.tipo ?? "").toUpperCase(), "left", true)}${td((f.causal ?? "").toUpperCase(), "left", true)}${td(f.observacion, "left")}</tr>`;
  }).join("");
  const titulo = `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:12px 0 6px"><tr>`
    + `<td bgcolor="${AMB}" style="background:${AMB};color:${NEG};${FUENTE};font-size:12pt;font-weight:bold;padding:4px 12px;white-space:nowrap">NOVEDADES DE RECIBO</td>`
    + `<td style="color:#333;${FUENTE};font-weight:bold;padding:4px 0 4px 10px;white-space:nowrap">${filas.length} ${filas.length === 1 ? "renglón" : "renglones"} · ${new Set(filas.map((f) => f.entrega)).size} entregas</td></tr></table>`;
  return (saludo.trim() ? `<p style="margin:0 0 6px;${FUENTE};font-size:11pt">${esc(saludo.trim())}</p>` : "")
    + titulo + (texto.trim() ? `<p style="margin:2px 0 8px;${FUENTE};font-size:11pt">${esc(texto.trim())}</p>` : "")
    + `<table style="border-collapse:collapse;border:1.5px solid ${NEG};margin:0 0 4px"><tr>${th("NoENTREGA")}${th("FACTURA")}${th("ALM ORIGEN")}${th("CD", "left")}${th("MATERIAL")}${th("DESCRIPCIÓN", "left")}${th("CANTIDAD", "right")}`
    + `${th("CANTIDAD REAL", "right")}${th("DIFERENCIA", "right")}${th("FECHA ENTRADA")}${th("HORA")}${th("ESTADO")}${th("TIPO", "left")}${th("CAUSAL", "left")}${th("OBSERVACIÓN", "left")}</tr>${filasHtml}</table>`
    + `<p style="font:11pt Calibri,Arial,sans-serif;margin:0">&nbsp;</p>`;
}
/** Copiar como tabla de verdad (Outlook y Excel la pegan con su diseño), igual que en el Resumen. */
function copiarHtml(html: string): boolean {
  const caja = document.createElement("div");
  caja.innerHTML = html;
  Object.assign(caja.style, { position: "fixed", left: "0", top: "0", opacity: "0", pointerEvents: "none", zIndex: "-1", background: "#fff", color: "#000" });
  document.body.appendChild(caja);
  const texto = caja.innerText;
  const sel = window.getSelection(), rango = document.createRange();
  rango.selectNodeContents(caja); sel?.removeAllRanges(); sel?.addRange(rango);
  let puesto = false;
  const alCopiar = (e: ClipboardEvent) => { if (!e.clipboardData) return; e.clipboardData.setData("text/html", html); e.clipboardData.setData("text/plain", texto); e.preventDefault(); puesto = true };
  document.addEventListener("copy", alCopiar, true);
  let ok = false;
  try { ok = document.execCommand("copy") } catch { ok = false }
  document.removeEventListener("copy", alCopiar, true);
  sel?.removeAllRanges(); caja.remove();
  if (ok && puesto) return true;
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    void navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([texto], { type: "text/plain" }) })]);
    return true;
  }
  return ok;
}

export function Novedades({ filas: crudas, manuales, centros, materiales, recibo = null, tipos, causales, correo, hoy, puedeEditar, puedeConfigurar }: {
  filas: Transito[];
  /** El maestro de Verificación con los booms (null = no se pudo leer). */
  recibo?: MaterialRecibo[] | null;
  /** Los camiones agregados a mano (no salen en la ZLTIC). null = falta correr TR-novedades-a-mano.sql. */
  manuales: NovManual[] | null; centros: CentroTr[]; materiales: MaterialTr[];
  tipos: TipoNov[]; causales: CausalNov[]; correo: CorreoTr; hoy: string; puedeEditar: boolean; puedeConfigurar: boolean;
}) {
  const [avisar, avisos] = useAvisos();
  const router = useRouter();
  /* Lo real que se va poniendo en esta pantalla (encima de lo que vino de la base). */
  const [reales, setReales] = useState<Map<string, number | null>>(new Map());
  /* Lo de la ZLTIC (en su orden de siempre). Lo agregado a mano con la MISMA entrega («llegó otro material») va justo
     debajo de su entrega; los camiones que no salen en tránsitos, al final (en el orden en que se agregaron). */
  const deZltic = useMemo(() => crudas.filter((f) => enNovedades(f, tipos, causales)).sort(ordenTransito), [crudas, tipos, causales]);
  const filas = useMemo(() => {
    const entregas = new Set(deZltic.map((f) => f.entrega));
    const debajo = new Map<string, Transito[]>(), sueltos: Transito[] = [];
    for (const m of manuales ?? []) {
      const f = manualAFila(m, tipos, causales);
      if (entregas.has(f.entrega)) debajo.set(f.entrega, [...(debajo.get(f.entrega) ?? []), f]); else sueltos.push(f);
    }
    const out: Transito[] = [];
    deZltic.forEach((f, i) => {
      out.push(f);
      if (deZltic[i + 1]?.entrega !== f.entrega) out.push(...(debajo.get(f.entrega) ?? []));
    });
    return [...out, ...sueltos].map((f) => reales.has(llave(f)) ? { ...f, cantidad_real: reales.get(llave(f)) ?? null } : f);
  }, [deZltic, manuales, tipos, causales, reales]);
  /* EL CORREO DE UNA ENTREGA: de TODO tránsitos (no solo lo que sale aquí) y lo agregado a mano, con lo real puesto. */
  const [correoEnt, setCorreoEnt] = useState<{ entrega: string | null } | null>(null);
  const fuenteCorreo = useMemo(() => [
    ...[...crudas].sort(ordenTransito),
    ...(manuales ?? []).map((m) => manualAFila(m, tipos, causales)),
  ].map((f) => reales.has(llave(f)) ? { ...f, cantidad_real: reales.get(llave(f)) ?? null } : f), [crudas, manuales, tipos, causales, reales]);
  /* La ventana: camión a mano nuevo (grupo null), el grupo que se corrige, o «llegó otro material» de una entrega. */
  const [camion, setCamion] = useState<{ grupo: string | null; otro?: OtroMaterial } | null>(null);
  /** La cabecera y lo facturado de una entrega de tránsitos (para «llegó otro material»). */
  function otroDe(entrega: string): OtroMaterial | undefined {
    const fs = filas.filter((x) => x.entrega === entrega && !x.manual);
    const f = fs[0];
    if (!f) return undefined;
    return { entrega, factura: f.factura, alm_origen: f.alm_origen, cd: f.cd, f_entrada: f.f_entrada, h_entrada: f.h_entrada, tipo_id: f.tipo_id, causal_id: f.causal_id,
      facturados: fs.map((x) => ({ entrega: x.entrega, pos: x.pos, material: x.material, descripcion: x.descripcion, cantidad: x.cantidad, cantidad_real: x.cantidad_real ?? null })) };
  }
  function abrirCamion(grupo: string | null, entregaOtro?: string) {
    if (manuales === null) { avisar.mal("Falta correr en Supabase el SQL TR-novedades-a-mano.sql para agregar a mano."); return }
    /* Un grupo con la misma entrega de tránsitos y todo en facturado 0 es un «llegó otro material»: abre así para corregirlo. */
    const g = grupo ? (manuales ?? []).filter((m) => m.grupo === grupo) : [];
    const e = entregaOtro ?? (g.length && g.every((m) => Number(m.cantidad) === 0) ? (g[0].entrega ?? "").trim() : "");
    setCamion({ grupo, otro: e ? otroDe(e) : undefined });
  }

  /* FILTROS COMO EN EXCEL (por columna), una búsqueda y, ARRIBA, EL ORIGEN: «que mejor el filtro esté arriba». Con un origen
     puesto, la tabla, las cuentas, el Excel y el correo son solo de ese origen. */
  const [q, setQ] = useState("");
  const [fOrigen, setFOrigen] = useState("");
  const origenFila = (f: Transito) => (f.cd ?? f.alm_origen ?? "").trim();
  const opOrigen: OpcionSel[] = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const f of filas) { const o = origenFila(f); if (o) m.set(o, (m.get(o) ?? new Set()).add(f.entrega)) }
    return [{ valor: "", etiqueta: "Todos los orígenes" },
      ...[...m].sort((a, b) => a[0].localeCompare(b[0], "es")).map(([o, s]) => ({ valor: o, etiqueta: o, nota: `${s.size} entrega${s.size === 1 ? "" : "s"}` }))];
  }, [filas]);
  const [colFiltros, setColFiltros] = useState<Record<string, Set<string>>>({});
  const [filtroAbierto, setFiltroAbierto] = useState<{ col: string; ancla: HTMLElement } | null>(null);
  const pasaBusqueda = (f: Transito) => {
    if (fOrigen && origenFila(f) !== fOrigen) return false;
    const t = sinTilde(q.trim());
    return !t || sinTilde(`${f.entrega} ${f.factura ?? ""} ${f.alm_origen ?? ""} ${f.cd ?? ""} ${f.material} ${f.descripcion ?? ""} ${f.tipo ?? ""} ${f.causal ?? ""} ${f.observacion ?? ""}`).includes(t);
  };
  const pasaColumnas = (f: Transito, menos?: string) =>
    Object.entries(colFiltros).every(([c, s]) => c === menos || s.has(COLS.find((x) => x.id === c)!.valor(f).trim()));
  /* «FALTAN POR REVISAR»: los renglones a los que todavía no se les puso lo que en realidad llegó (los nuevos). */
  const [soloFaltan, setSoloFaltan] = useState(false);
  const filtradas = useMemo(() => filas.filter((f) => pasaBusqueda(f) && pasaColumnas(f)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [filas, q, colFiltros, fOrigen]);
  const porRevisar = useMemo(() => filtradas.filter((f) => f.cantidad_real == null), [filtradas]);
  const visibles = soloFaltan && porRevisar.length ? porRevisar : filtradas;
  useEffect(() => { if (!porRevisar.length) setSoloFaltan(false) }, [porRevisar.length]);
  /* La ventana que avisa, antes de copiar o abrir el correo, qué falta por revisar. No deja enviar hasta revisarlos. */
  const [avisoFaltan, setAvisoFaltan] = useState(false);
  const valoresDe = (col: string): ValorFiltro[] => {
    const c = COLS.find((x) => x.id === col)!;
    const m = new Map<string, number>();
    for (const f of filas) if (pasaBusqueda(f) && pasaColumnas(f, col)) { const v = c.valor(f).trim(); m.set(v, (m.get(v) ?? 0) + 1) }
    for (const v of colFiltros[col] ?? []) if (!m.has(v)) m.set(v, 0);
    return [...m].sort(([a], [b]) => a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "es", { numeric: true })).map(([v, n]) => ({ v, n }));
  };
  const nFiltros = Object.keys(colFiltros).length;

  /* GUARDAR LO REAL: al salir de la casilla (o con Enter). Vacía = se borra. */
  async function guardarReal(f: Transito, texto: string) {
    const v = leerNumero(texto);
    if (v !== null && (!Number.isFinite(v) || v < 0)) { avisar.mal(`«${texto}» no es una cantidad. Escribe solo el número (p. ej. 1.200).`); return }
    if (v === (f.cantidad_real ?? null)) return;
    const k = llave(f), antes = f.cantidad_real ?? null;
    setReales((m) => new Map(m).set(k, v));
    const { error } = f.manual
      ? await createClient().from("tr_nov_manual").update({ cantidad_real: v, actualizado_en: new Date().toISOString() }).eq("id", f.manual.id)
      : await createClient().rpc("tr_poner_real", { p_entrega: f.entrega, p_pos: f.pos, p_cantidad: v });
    if (error) {
      setReales((m) => new Map(m).set(k, antes));
      avisar.mal(/tr_poner_real|schema cache/i.test(error.message) ? "Falta correr TR-novedades.sql en Supabase para guardar lo real." : `No se guardó: ${error.message}`);
    }
  }

  /* «PENDIENTE INGRESO SAP» = YA LLEGÓ: la cantidad real es lo facturado. Al abrir, los renglones así que no tienen
     real la reciben solos (una vez), para no ponerla una por una. Si después cuentan otra cosa, se corrige en la casilla. */
  const autoReal = useRef(false);
  useEffect(() => {
    if (!puedeEditar || autoReal.current) return;
    const lista = deZltic.filter((f) => !f.manual && /pendiente\s+ingreso/i.test(f.tipo ?? "") && f.cantidad_real == null && f.cantidad != null && Number(f.cantidad) >= 0);
    if (!lista.length) return;
    autoReal.current = true;
    (async () => {
      const sb = createClient();
      let n = 0;
      for (const f of lista) {
        const { error } = await sb.rpc("tr_poner_real", { p_entrega: f.entrega, p_pos: f.pos, p_cantidad: Number(f.cantidad) });
        if (!error) { n++; setReales((m) => new Map(m).set(llave(f), Number(f.cantidad))) }
      }
      if (n) avisar.bien(`${nf.format(n)} renglones de «Pendiente ingreso SAP» quedaron con la cantidad real igual a lo facturado.`);
    })();
  }, [deZltic, puedeEditar, avisar]);

  /* LAS CUENTAS de arriba (de lo que se ve con los filtros). */
  const conReal = visibles.filter((f) => f.cantidad_real != null);
  const conDif = conReal.filter((f) => (diferenciaReal(f) ?? 0) !== 0);
  const entregas = new Set(visibles.map((f) => f.entrega)).size;

  /* EL CORREO (solo lo que se ve) y EL EXCEL. */
  const para = correo.para_nov ?? [], cc = (correo.cc_nov ?? []).filter((x) => !para.some((y) => y.toLowerCase() === x.toLowerCase()));
  const asunto = `Novedades de recibo - ${dmy(hoy).slice(0, 5)}`;
  const [copiado, setCopiado] = useState(false);
  function copiar() {
    if (!visibles.length) return;
    if (porRevisar.length) { setAvisoFaltan(true); return }
    if (copiarHtml(htmlCorreo(visibles, correo.saludo ?? "", correo.texto_nov ?? ""))) {
      setCopiado(true); setTimeout(() => setCopiado(false), 1600);
      avisar.bien(`Tabla copiada (${visibles.length} renglones): pégala con Ctrl+V en el correo.`);
    } else avisar.mal("No se pudo copiar. Intenta de nuevo.");
  }
  /* LA TABLA COMO FOTO (para WhatsApp): lo que se ve con los filtros, dibujado limpio y dividido por entrega. */
  const [fotografiando, setFotografiando] = useState(false);
  async function copiarFoto() {
    if (!visibles.length) return;
    setFotografiando(true);
    try {
      const { fotoNovedades } = await import("@/modulos/transitos/foto-tabla");
      const nEnt = new Set(visibles.map((f) => f.entrega)).size;
      const blob = await fotoNovedades(visibles, `NOVEDADES DE RECIBO${fOrigen ? ` · ${fOrigen.toUpperCase()}` : ""}`, `${dmy(hoy)} · ${nEnt} entrega${nEnt === 1 ? "" : "s"}`);
      let copio = false;
      try {
        if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); copio = true }
      } catch { copio = false }
      if (copio) avisar.bien("Foto de la tabla copiada: pégala con Ctrl+V en WhatsApp.");
      else {
        /* Si el navegador no deja copiar imágenes, se baja la foto para adjuntarla. */
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `NOVEDADES${fOrigen ? ` ${fOrigen.toUpperCase()}` : ""} ${dmy(hoy).replace(/\//g, "-")}.png`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        avisar.bien("Este navegador no deja copiar imágenes: la foto se descargó para adjuntarla en WhatsApp.");
      }
    } catch (e) { avisar.mal(`No se pudo armar la foto: ${e instanceof Error ? e.message : String(e)}`) }
    finally { setFotografiando(false) }
  }
  const [armando, setArmando] = useState(false);
  async function bajarExcel(listo = "Excel de novedades descargado") {
    setArmando(true);
    try {
      const { armarLibroNovedades } = await import("@/modulos/transitos/libroNovedades");
      const buf = await armarLibroNovedades(visibles);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `NOVEDADES TRANSITOS ${dmy(hoy).replace(/\//g, "-")}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      avisar.bien(listo);
    } catch (e) { avisar.mal(`No se pudo armar el Excel: ${e instanceof Error ? e.message : String(e)}`) }
    finally { setArmando(false) }
  }
  /** Un clic: copia la tabla, abre el correo (Para, CC y asunto) y baja el Excel para adjuntarlo. */
  function abrirOutlook() {
    if (!visibles.length) return;
    if (porRevisar.length) { setAvisoFaltan(true); return }
    const copio = copiarHtml(`<div style="font-family:Calibri,'Segoe UI',Arial,sans-serif;color:#111">${htmlCorreo(visibles, correo.saludo ?? "", correo.texto_nov ?? "")}</div>`);
    const qs = [cc.length ? `cc=${cc.map(encodeURIComponent).join(";")}` : "", `subject=${encodeURIComponent(asunto)}`].filter(Boolean).join("&");
    window.location.href = `mailto:${para.map(encodeURIComponent).join(";")}?${qs}`;
    void bajarExcel(copio ? "Listo: correo abierto, la tabla copiada y el Excel descargado. En el correo: Ctrl+V y adjunta el Excel."
      : "Correo abierto y Excel descargado. No se pudo copiar la tabla: usa el ícono de copiar y pega con Ctrl+V.");
  }

  const [config, setConfig] = useState(false);

  return (
    <>
      {avisos}
      <nav className="nv-pestanas" aria-label="Novedades">
        <Link href="/inventario/transitos/novedades" aria-current="page" className="on">Novedades</Link>
        <Link href="/inventario/transitos/novedades/tablero">Tablero</Link>
      </nav>
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · TRÁNSITOS · NOVEDADES</p>
          <h1>Novedades {dmy(hoy)}</h1>
          <p className="sub">Lo pendiente de ingreso y de facturación con lo que en realidad llegó. Filtra como en Excel, baja el Excel o copia el correo.</p>
        </div>
        <div className="tr-rs-acciones">
          {puedeEditar && (
            <button type="button" className="tr-ico" onClick={() => abrirCamion(null)}
                    title="Agregar a mano un camión que no sale en tránsitos (p. ej. facturado para otro destino)" aria-label="Agregar a mano un camión que no sale en tránsitos">
              <svg viewBox="0 0 24 24" aria-hidden><path d="M2 7h11v9H2zM13 10h4l3 3v3h-7" /><circle cx="6" cy="17.5" r="1.6" /><circle cx="16.5" cy="17.5" r="1.6" /><path d="M19 2v6M16 5h6" /></svg>
            </button>
          )}
          <button type="button" className="tr-ico" onClick={() => setCorreoEnt({ entrega: null })}
                  title="Correo de novedades por origen: escoges el origen (o filtra la columna CD), sus entregas y el verificador, y se arma la tabla" aria-label="Correo de novedades por origen">
            <svg viewBox="0 0 24 24" aria-hidden><rect x="3" y="5" width="13" height="10" /><path d="M3 6l6.5 5L16 6" /><path d="M14 19h7M17.5 15.5v7" /></svg>
          </button>
          <button type="button" className="tr-ico" onClick={() => setConfig(true)} title="Qué sale aquí: tipos, causales y el correo" aria-label="Qué sale aquí: tipos, causales y el correo">
            <svg viewBox="0 0 24 24" aria-hidden><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><rect x="14" y="4" width="4" height="4" /><rect x="8" y="10" width="4" height="4" /><rect x="16" y="16" width="4" height="4" /></svg>
          </button>
          <button type="button" className={"tr-ico fuerte" + (copiado ? " hecho" : "")} onClick={copiar} disabled={!visibles.length} title="Copiar la tabla con su diseño (para pegar en el correo)" aria-label="Copiar la tabla">
            {copiado ? <svg viewBox="0 0 24 24" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : <svg viewBox="0 0 24 24" aria-hidden><rect x="8" y="8" width="13" height="13" /><path d="M16 8V3H3v13h5" /></svg>}
          </button>
          <button type="button" className="tr-ico" onClick={copiarFoto} disabled={!visibles.length || fotografiando}
                  title="Copiar la tabla como foto (lo que se ve con los filtros) para pegarla en WhatsApp" aria-label="Copiar la tabla como foto">
            <svg viewBox="0 0 24 24" aria-hidden><path d="M3 8h4l2-3h6l2 3h4v11H3z" /><circle cx="12" cy="13" r="3.6" /></svg>
          </button>
          <button type="button" className="tr-ico" onClick={() => bajarExcel()} disabled={!visibles.length || armando} title="Bajar el Excel de lo que se ve" aria-label="Bajar el Excel">
            <svg viewBox="0 0 24 24" aria-hidden><rect x="4" y="3" width="16" height="18" /><path d="M8 8l4 5M12 8l-4 5M14 9h3M14 13h3M8 17h9" /></svg>
          </button>
          <button type="button" className="tr-ico" onClick={abrirOutlook} disabled={!visibles.length}
                  title={`Abrir el correo, copiar la tabla y bajar el Excel · Para: ${para.join("; ") || "— (ponlo en «Qué sale aquí»)"}${cc.length ? ` · CC: ${cc.join("; ")}` : ""}`} aria-label="Abrir el correo de novedades">
            <svg viewBox="0 0 24 24" aria-hidden><rect x="3" y="5" width="18" height="14" /><path d="M3 6l9 7 9-7" /></svg>
          </button>
        </div>
      </section>

      <div className="tr-rs-kpis nv-kpis">
        <div className="tr-rs-kpi"><span>Renglones</span><b>{nf.format(visibles.length)}</b><em>{nf.format(entregas)} entregas</em></div>
        <div className="tr-rs-kpi"><span>Con lo real puesto</span><b>{nf.format(conReal.length)}</b><em>{visibles.length ? `faltan ${nf.format(visibles.length - conReal.length)}` : "—"}</em></div>
        <div className={"tr-rs-kpi" + (conDif.length ? " mal" : "")}><span>Con diferencia</span><b>{nf.format(conDif.length)}</b><em>lo que llegó no es lo facturado</em></div>
      </div>

      <section className="tr-caja nv-caja">
        <div className="nv-barra">
          <div className={"nv-origen" + (fOrigen ? " on" : "")}>
            <Selector valor={fOrigen} onCambiar={setFOrigen} opciones={opOrigen} vacio="Todos los orígenes" ariaLabel="Filtrar por origen" buscar />
          </div>
          <input type="search" className="nv-buscar" placeholder="Buscar entrega, factura, material, observación…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
          {fOrigen && (
            <button type="button" className="tr-mini nv-origen-correo" onClick={() => setCorreoEnt({ entrega: null })}
                    title={`Armar el correo con las entregas de ${fOrigen}`}>✉ Correo de {fOrigen}</button>
          )}
          {nFiltros > 0 && <button type="button" className="tr-mini" onClick={() => setColFiltros({})}>Quitar filtros ({nFiltros})</button>}
          {porRevisar.length > 0 && (
            <button type="button" className={"tr-mini nv-faltan-bt" + (soloFaltan ? " on" : "")} aria-pressed={soloFaltan} onClick={() => setSoloFaltan((x) => !x)}
                    title="Los renglones que todavía no tienen la cantidad real (los nuevos)">
              {soloFaltan ? "Ver todo" : `Faltan por revisar (${nf.format(porRevisar.length)})`}
            </button>
          )}
          <span className="nv-cuenta">{visibles.length === filas.length ? `${nf.format(filas.length)} renglones` : `${nf.format(visibles.length)} de ${nf.format(filas.length)} renglones`}</span>
        </div>
        {filtroAbierto && (
          <FiltroExcel key={filtroAbierto.col} titulo={COLS.find((c) => c.id === filtroAbierto.col)!.titulo} valores={valoresDe(filtroAbierto.col)}
                       elegidos={colFiltros[filtroAbierto.col] ?? null} ancla={filtroAbierto.ancla} cerrar={() => setFiltroAbierto(null)} ordenar={() => { /* el orden es el de siempre: entrega y posición */ }}
                       aplicar={(s) => { const col = filtroAbierto.col; setColFiltros((x) => { const n = { ...x }; if (s) n[col] = s; else delete n[col]; return n }) }} />
        )}
        {filas.length === 0 ? (
          <p className="fe-vacio">No hay renglones con estas novedades. Pon la novedad en <Link href="/inventario/transitos">Tránsitos</Link>, cambia lo que sale aquí con el ícono de ajustes o agrega a mano un camión que no sale en tránsitos.</p>
        ) : (
          <div className="tr-tabla nv-tabla">
            <table>
              <thead>
                <tr>
                  {COLS.map((c) => (
                    <th key={c.id} className={(c.n ? "n " : "") + (c.id === "real" ? "nv-real" : "")}>
                      {c.titulo}
                      <button type="button" className={"tr-fx-bt" + (colFiltros[c.id] ? " on" : "")}
                              onClick={(e) => { const a = e.currentTarget; setFiltroAbierto((x) => x?.col === c.id ? null : { col: c.id, ancla: a }) }}
                              aria-label={`Filtrar ${c.titulo}`} aria-expanded={filtroAbierto?.col === c.id}>
                        {colFiltros[c.id] ? <svg viewBox="0 0 12 12" aria-hidden><path d="M1 2h10L7 6.5V11L5 10V6.5z" /></svg> : "▾"}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && <tr><td className="nada" colSpan={COLS.length}>Nada con esos filtros.</td></tr>}
                {visibles.map((f, i) => {
                  const d = diferenciaReal(f);
                  const nueva = i === 0 || visibles[i - 1].entrega !== f.entrega;
                  return (
                    <tr key={llave(f)} className={(nueva && i > 0 ? "nueva " : "") + (f.manual ? "nv-mano" + (f.cantidad === 0 ? " nv-sinfac" : "") : "") + (f.cantidad_real == null ? " nv-falta" : "")}>
                      <td>
                        {f.manual && puedeEditar ? (
                          <button type="button" className="nv-mano-bt" onClick={() => abrirCamion(f.manual!.grupo)}
                                  title={f.cantidad === 0 ? "Corregir o quitar este material que llegó sin estar facturado" : "Corregir o quitar este camión agregado a mano"}>
                            <b>{f.entrega}</b><small>{f.cantidad === 0 ? "LLEGÓ · CORREGIR" : "A MANO · CORREGIR"}</small>
                          </button>
                        ) : <b>{f.entrega}</b>}
                        {/* EN LA PRIMERA FILA DE CADA ENTREGA DE TRÁNSITOS: «llegaron otros SKU por otras cantidades». */}
                        {!f.manual && nueva && puedeEditar && (
                          <button type="button" className="nv-otro-bt" onClick={() => abrirCamion(null, f.entrega)}
                                  title="Llegaron otros materiales en lugar de lo facturado: agrégalos con la cantidad que llegó">＋ Llegó otro material</button>
                        )}
                        {!f.manual && nueva && (
                          <button type="button" className="nv-otro-bt" onClick={() => setCorreoEnt({ entrega: f.entrega })}
                                  title="Armar el correo de la novedad de esta entrega (con el verificador)">✉ Correo de la entrega</button>
                        )}
                      </td>
                      <td>{f.factura}</td>
                      <td>{f.alm_origen}</td>
                      <td>{f.cd}</td>
                      <td><b>{f.material}</b></td>
                      <td className="nv-desc">{f.descripcion}</td>
                      <td className="n"><b>{nf.format(f.cantidad)}</b></td>
                      <td className="n nv-real">
                        {puedeEditar ? (
                          <input key={`${llave(f)}-${f.cantidad_real ?? ""}`} className="nv-in" inputMode="decimal" data-fila={i} defaultValue={f.cantidad_real == null ? "" : nf.format(f.cantidad_real)}
                                 placeholder="—" aria-label={`Cantidad real de la entrega ${f.entrega}, material ${f.material}`}
                                 onBlur={(e) => guardarReal(f, e.currentTarget.value)}
                                 onKeyDown={(e) => {
                                   /* Como en Excel: Enter o ↓ guarda y baja a la siguiente; Mayús+Enter o ↑ sube. */
                                   const paso = e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey) ? 1 : e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey) ? -1 : 0;
                                   if (paso) {
                                     e.preventDefault();
                                     const sig = document.querySelector<HTMLInputElement>(`input.nv-in[data-fila="${i + paso}"]`);
                                     if (sig) { sig.focus(); sig.select() } else e.currentTarget.blur();
                                     return;
                                   }
                                   if (e.key === "Escape") { e.currentTarget.value = f.cantidad_real == null ? "" : nf.format(f.cantidad_real); e.currentTarget.blur() } }} />
                        ) : f.cantidad_real == null ? "" : <b>{nf.format(f.cantidad_real)}</b>}
                      </td>
                      <td className={"n" + (d ? " nv-mal" : d === 0 ? " nv-ok" : "")}>{d == null ? "" : <b>{d > 0 ? "+" : ""}{nf.format(d)}</b>}</td>
                      <td>{dmy(f.f_entrada)}</td>
                      <td>{horaCorta(f.h_entrada)}</td>
                      <td><span className={"tr-etq " + (f.manual ? "ojo" : f.estado === "ATRASADO" ? "mal" : f.estado === "A TIEMPO" ? "bien" : "ojo")}>{estadoNov(f)}</span></td>
                      <td><b>{f.tipo}</b></td>
                      <td>{f.causal}</td>
                      <td className="nv-obs">{f.observacion}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {camion && <CamionManual tipos={tipos} causales={causales} centros={centros} materiales={materiales} recibo={recibo} hoy={hoy} avisar={avisar}
                                inicial={camion.grupo ? (manuales ?? []).filter((m) => m.grupo === camion.grupo) : undefined} otro={camion.otro}
                                cerrar={(cambio) => { setCamion(null); if (cambio) router.refresh() }} />}
      {avisoFaltan && (
        <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="nv-fa-t" onClick={(e) => { if (e.target === e.currentTarget) setAvisoFaltan(false) }}>
          <div className="cf-caja nv-faltan">
            <h2 id="nv-fa-t">Te faltan {nf.format(porRevisar.length)} {porRevisar.length === 1 ? "renglón" : "renglones"} por revisar</h2>
            <div className="cf-dice">Antes de enviar el correo ponle a cada uno lo que en realidad llegó (0 si no llegó). Son los nuevos, sin cantidad real:</div>
            <div className="nv-faltan-lista">
              <table>
                <thead><tr><th>NoENTREGA</th><th>Material</th><th>Descripción</th><th className="n">Facturado</th><th>Tipo · causal</th></tr></thead>
                <tbody>
                  {porRevisar.map((f) => (
                    <tr key={llave(f)}><td><b>{f.entrega}</b></td><td><b>{f.material}</b></td><td>{f.descripcion}</td><td className="n">{nf.format(f.cantidad)}</td>
                      <td>{[f.tipo, f.causal].filter(Boolean).join(" · ")}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="cf-botones">
              <button type="button" className="cf-btn plano" onClick={() => setAvisoFaltan(false)}>Cerrar</button>
              <button type="button" className="cf-btn" onClick={() => {
                setAvisoFaltan(false); setSoloFaltan(true);
                setTimeout(() => { const el = document.querySelector<HTMLInputElement>('input.nv-in[data-fila="0"]'); el?.focus(); el?.select() }, 60);
              }}>Revisarlos ahora</button>
            </div>
          </div>
        </div>
      )}
      {correoEnt && <CorreoEntrega fuente={fuenteCorreo} enNovedades={new Set(filas.map((f) => f.entrega))} entregaInicial={correoEnt.entrega}
                                   origenInicial={fOrigen || (colFiltros.cd?.size === 1 ? [...colFiltros.cd][0] || null : null)} correo={correo} hoy={hoy} puedeEditar={puedeEditar}
                                   copiar={copiarHtml} guardarReal={guardarReal} cerrar={() => setCorreoEnt(null)} avisar={avisar} />}
      {config && <Config tipos={tipos} causales={causales} correo={correo} puedeConfigurar={puedeConfigurar}
                         cerrar={(cambio) => { setConfig(false); if (cambio) router.refresh() }} avisar={avisar} />}
    </>
  );
}

/** QUÉ SALE AQUÍ: los tipos y causales de Novedades, y el Para / CC / texto del correo. Ventana propia de la app. */
function Config({ tipos, causales, correo, puedeConfigurar, cerrar, avisar }: {
  tipos: TipoNov[]; causales: CausalNov[]; correo: CorreoTr; puedeConfigurar: boolean;
  cerrar: (cambio: boolean) => void; avisar: ReturnType<typeof useAvisos>[0];
}) {
  const [t, setT] = useState(() => new Map(tipos.map((x) => [x.id, !!x.en_novedades])));
  const [c, setC] = useState(() => new Map(causales.map((x) => [x.id, x.en_novedades !== false])));
  const [para, setPara] = useState((correo.para_nov ?? []).join("; "));
  const [cc, setCc] = useState((correo.cc_nov ?? []).join("; "));
  const [texto, setTexto] = useState(correo.texto_nov ?? "");
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !guardando) cerrar(false) };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [guardando, cerrar]);
  const lista = (s: string) => s.split(/[;,\s]+/).map((x) => x.trim()).filter(Boolean);

  async function guardar() {
    setGuardando(true);
    const sb = createClient();
    try {
      for (const x of tipos) if (!!x.en_novedades !== t.get(x.id)) {
        const { error } = await sb.from("tr_tipos").update({ en_novedades: t.get(x.id) }).eq("id", x.id);
        if (error) throw error;
      }
      for (const x of causales) if ((x.en_novedades !== false) !== c.get(x.id)) {
        const { error } = await sb.from("tr_causales").update({ en_novedades: c.get(x.id) }).eq("id", x.id);
        if (error) throw error;
      }
      const { error } = await sb.from("tr_correo").update({ para_nov: lista(para), cc_nov: lista(cc), texto_nov: texto.trim() }).eq("id", 1);
      if (error) throw error;
      avisar.bien("Guardado: así sale Novedades y su correo.");
      cerrar(true);
    } catch (e) {
      const m = e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e);
      avisar.mal(/en_novedades|para_nov|schema cache/i.test(m) ? "Falta correr TR-novedades.sql en Supabase." : `No se guardó: ${m}`);
    } finally { setGuardando(false) }
  }

  const activos = tipos.filter((x) => x.activo !== false);
  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="nv-cfg-t" onClick={(e) => { if (e.target === e.currentTarget && !guardando) cerrar(false) }}>
      <div className="cf-caja nv-cfg">
        <h2 id="nv-cfg-t">Qué sale en Novedades</h2>
        <div className="cf-dice">Marca los tipos de novedad que salen aquí y, dentro de cada uno, las causales. Los barriles salen con cualquier causal de un tipo marcado.{!puedeConfigurar && " Solo lo cambia quien edita el Maestro de Tránsitos."}</div>
        <div className="nv-cfg-tipos">
          {activos.map((x) => {
            const cs = causales.filter((k) => k.tipo_id === x.id && k.activo !== false);
            const on = !!t.get(x.id);
            return (
              <div key={x.id} className={"nv-cfg-tipo" + (on ? " on" : "")}>
                <label><input type="checkbox" checked={on} disabled={!puedeConfigurar || guardando} onChange={(e) => setT((m) => new Map(m).set(x.id, e.target.checked))} /> <b>{x.nombre}</b></label>
                {cs.length > 0 && (
                  <div className="nv-cfg-causales">
                    {cs.map((k) => (
                      <label key={k.id} className={on ? "" : "apagada"}>
                        <input type="checkbox" checked={!!c.get(k.id)} disabled={!puedeConfigurar || guardando || !on} onChange={(e) => setC((m) => new Map(m).set(k.id, e.target.checked))} /> {k.nombre}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="nv-cfg-correo">
          <label>Para<input value={para} onChange={(e) => setPara(e.target.value)} disabled={!puedeConfigurar || guardando} placeholder="correo@ab-inbev.com" /></label>
          <label>CC<input value={cc} onChange={(e) => setCc(e.target.value)} disabled={!puedeConfigurar || guardando} placeholder="(opcional)" /></label>
          <label>Texto del correo<textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} disabled={!puedeConfigurar || guardando} /></label>
        </div>
        <div className="cf-botones">
          <button type="button" className="cf-btn plano" onClick={() => cerrar(false)} disabled={guardando}>{puedeConfigurar ? "Cancelar" : "Cerrar"}</button>
          {puedeConfigurar && <button type="button" className="cf-btn" onClick={guardar} disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>}
        </div>
      </div>
    </div>
  );
}
