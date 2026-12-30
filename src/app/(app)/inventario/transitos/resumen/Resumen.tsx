"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import { useAvisos } from "@/components/Aviso";
import type { CargaTr, CausalNov, CorreoTr, CruceZexi, TipoNov, Transito } from "@/modulos/transitos/datos";
import { cuadranConMb51, type Ag40Entregas, type Explicacion, type MovDia } from "@/modulos/transitos/explicar";
import { seccionesCorreo, textoSeccion } from "@/modulos/transitos/secciones";
import { ordenTransito, posNum } from "@/modulos/transitos/orden";
import { COLOR_AG40, SEMAFORO_BASE, horasAg40, nivelAg40, primeraAg40, semaforoDe, tiempoAg40, type Semaforo } from "@/modulos/transitos/ag40";

/**
 * TRÁNSITOS · RESUMEN — el correo de «Tránsitos abiertos» armado solo.
 *
 * Una tabla por TIPO DE NOVEDAD (no por causal), en el orden del maestro: por entrega (S.M., factura, entrega, placa,
 * CD, días en tránsito, observación, estado) o por ítem cuando el tipo lo pide (Producto: el multiempaque). Aparte, el
 * PRODUCTO EN TRÁNSITO (PT) por llegada estimada con la suma de estibas. Cada tabla se copia sola y el correo completo
 * se copia y se pega en Outlook tal cual, con los colores de A TIEMPO / ATRASADO; «Abrir Outlook» ya trae los
 * destinatarios y el asunto.
 */

type FilaEntrega = {
  entrega: string; factura: string | null; placa: string | null; fecha_sm: string | null; cd: string | null; dias: number | null;
  observacion: string; estado: Transito["estado"]; items: number; estibas: number;
  /** La entrada más antigua de la entrega al AG40 (MB51): desde ahí cuenta su tiempo en AG40. */
  ag40: string | null;
};
type Seccion = { id: string; tipo: TipoNov; filas: Transito[]; entregas: FilaEntrega[]; atrasadas: number; fueraCorreo?: boolean };

const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (iso: string | null) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";
const cuando = (ts: string) => new Date(ts).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
const esc = (t: unknown) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const pct = (a: number, b: number) => b ? Math.round((a / b) * 100) : 0;

/** «TRANSPORTE NOVEDAD MECÁNICA · llega mañana», como en el correo de siempre. */
const textoObs = (f: Pick<Transito, "tipo" | "causal" | "observacion">) =>
  [`${f.tipo ?? ""} ${f.causal ?? ""}`.trim().toUpperCase(), f.observacion?.trim()].filter(Boolean).join(" · ");

function porEntrega(filas: Transito[]): FilaEntrega[] {
  const m = new Map<string, Transito[]>();
  for (const f of filas) { if (!m.has(f.entrega)) m.set(f.entrega, []); m.get(f.entrega)!.push(f) }
  const r: FilaEntrega[] = [];
  for (const [entrega, fs] of m) {
    const p = fs[0];
    /* La observación que más se repite en la entrega (casi siempre es una sola). */
    const cuenta = new Map<string, number>();
    for (const f of fs) { const t = textoObs(f); cuenta.set(t, (cuenta.get(t) ?? 0) + 1) }
    const obs = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    r.push({
      entrega, factura: p.factura, placa: p.placa, fecha_sm: p.fecha_sm, cd: p.cd, dias: p.dias_transito,
      observacion: obs + (cuenta.size > 1 ? ` (+${cuenta.size - 1} más)` : ""),
      estado: fs.some((f) => f.estado === "ATRASADO") ? "ATRASADO" : fs.some((f) => f.estado === "SIN ETA") ? "SIN ETA" : "A TIEMPO",
      items: fs.length, estibas: fs.reduce((a, f) => a + (f.estibas ?? 0), 0), ag40: primeraAg40(fs),
    });
  }
  return r.sort((a, b) => ordenTransito({ ...a, pos: "0" }, { ...b, pos: "0" }));
}

/* ---------- Las tablas (pantalla, correo e imagen son la MISMA tabla) ----------
   Con los colores de la app: título en recuadro ámbar, cabecera y total en ámbar vivo con letra negra y borde negro; la
   NOVEDAD en letra negra gruesa sobre blanco; el estado en rojo o verde SUAVE (fondo claro, letra fuerte). Estilos en línea porque
   Outlook no lee hojas de estilo: así se pega igual a como se ve. */
const AMB = "#FFC300", NEG = "#111111";
const FUENTE = "font-family:Calibri,'Segoe UI',Arial,sans-serif;font-size:10.5pt;line-height:1.35";
const ESTILO_ESTADO: Record<string, string> = {
  ATRASADO: "background:#FBDDE0;color:#B0001E", "A TIEMPO": "background:#DDF2E5;color:#0B6B3A", "SIN ETA": "background:#FFF1C7;color:#7A5B00",
};
type Celda = { v: string; al?: "left" | "center" | "right"; b?: boolean; css?: string; span?: number };
const C = (v: unknown, al: Celda["al"] = "center", b = false, css = "", span?: number): Celda => ({ v: String(v ?? ""), al, b, css, span });
/* SUBTOTALES: ámbar claro; el TOTAL GENERAL, ámbar vivo con borde negro (como la cabecera). */
const SUB = "background:#FFF1C2";
const TOT = `background:#FFC300;border:1px solid #111111`;
const NOV = (v: string): Celda => ({ v, al: "left", b: true });
/* EL TIEMPO EN AG40 (columna «EN AG40»): con el reloj y el semáforo de la pantalla, que los pone al día en cada render.
   Sin MB51 cargada (ninguna entrega con entrada), la columna no sale. */
const RELOJ: { ahora: number; sem: Semaforo; hay: boolean } = { ahora: Date.now(), sem: SEMAFORO_BASE, hay: false };
function AG(en: string | null | undefined): Celda {
  const h = horasAg40(en, RELOJ.ahora), nv = nivelAg40(h, RELOJ.sem);
  if (h == null || !nv) return C("—");
  const c = COLOR_AG40[nv];
  return C(tiempoAg40(h), "center", true, `background:${c.fondo};color:${c.tinta}`);
}
const EST = (e: string): Celda => ({ v: e, al: "center", b: true, css: ESTILO_ESTADO[e] ?? "" });

/* EL TÍTULO ES UNA TABLITA DE DOS CELDAS y no texto con fondo: Outlook le quita el fondo a un texto suelto y lo parte
   en dos renglones; a una celda de tabla le respeta el color (va también como bgcolor, que Outlook lee siempre). */
function tituloHtml(t: string, sub: string) {
  return `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:16px 0 6px"><tr>`
    + `<td bgcolor="${AMB}" style="background:${AMB};color:${NEG};${FUENTE};font-size:12pt;font-weight:bold;padding:4px 12px;white-space:nowrap">${esc(t)}</td>`
    + `<td style="color:#333;${FUENTE};font-weight:bold;padding:4px 0 4px 10px;white-space:nowrap">${esc(sub)}</td>`
    + `</tr></table>`;
}
/** El fondo de una celda también como bgcolor (Outlook de escritorio lee eso aunque ignore parte del CSS). */
const bg = (css?: string) => { const m = /background:(#[0-9A-Fa-f]{6})/.exec(css ?? ""); return m ? ` bgcolor="${m[1]}"` : "" };
function tablaHtml(cab: [string, Celda["al"]?][], filas: Celda[][], pie?: { texto: string; valor: string; span: number; despues?: number }) {
  const th = ([h, al]: [string, Celda["al"]?]) =>
    `<th bgcolor="${AMB}" style="background:${AMB};color:${NEG};padding:6px 11px;${FUENTE};font-size:9.5pt;font-weight:bold;text-align:${al ?? "center"};border:1px solid ${NEG};white-space:nowrap">${esc(h)}</th>`;
  const td = (c: Celda) =>
    `<td${c.span ? ` colspan="${c.span}"` : ""}${bg(c.css)} style="padding:5px 11px;${FUENTE};text-align:${c.al ?? "center"};border:1px solid #CFCFCF;white-space:nowrap;color:${NEG}${c.b ? ";font-weight:bold" : ""};${c.css ?? ""}">${esc(c.v)}</td>`;
  const total = pie
    ? `<tr><td colspan="${pie.span}" bgcolor="${AMB}" style="padding:6px 11px;${FUENTE};font-weight:bold;background:${AMB};color:${NEG};border:1px solid ${NEG}">${esc(pie.texto)}</td>`
      + `<td bgcolor="${AMB}" style="padding:6px 11px;${FUENTE};font-weight:bold;text-align:right;background:${AMB};color:${NEG};border:1px solid ${NEG}">${esc(pie.valor)}</td>`
      + `<td bgcolor="${AMB}" style="background:${AMB};border:1px solid ${NEG}"></td>`.repeat(pie.despues ?? 0) + `</tr>`
    : "";
  return `<table style="border-collapse:collapse;border:1.5px solid ${NEG};margin:0 0 4px">`
    + `<tr>${cab.map(th).join("")}</tr>` + filas.map((f) => `<tr>${f.map(td).join("")}</tr>`).join("") + total + `</table>`;
}
/* ---------- EL 2.º CORREO: «Relación de inventario ZLTIC contra AG40» (el cruce ZEXI, un material por renglón) ---------- */
const nf3 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });
const ESTILO_CHECK: Record<string, string> = { CUADRA: "background:#DDF2E5;color:#0B6B3A" };
const MAL_CHECK = "background:#FBDDE0;color:#B0001E";
function resumenRelacion(cruce: CruceZexi[]) {
  const malos = cruce.filter((c) => c.estado !== "CUADRA").length;
  return { malos, total: cruce.length, texto: malos ? `con ${malos} ${malos === 1 ? "novedad" : "novedades"}` : "sin novedades" };
}
/* Lo que cuadra con la MB51 del día cuenta como «CUADRA»: la diferencia es un movimiento hecho mientras se bajaban. */
function conMb51(cruce: CruceZexi[], ex: Map<string, Explicacion>): CruceZexi[] {
  return ex.size ? cruce.map((c) => (ex.has(c.material) ? { ...c, estado: "CUADRA" as const } : c)) : cruce;
}
/* En el correo, lo que cuadra con la MB51 sale cuadrado del todo: la ZEXI se lleva al momento de la ZLTIC (se le quita el
 *  movimiento hecho mientras se bajaban), así ZEXI = TRÁNSITOS y la diferencia es 0. El detalle de la MB51 queda solo por dentro. */
function alMomentoZltic(cruce: CruceZexi[], ex: Map<string, Explicacion>): CruceZexi[] {
  return ex.size ? cruce.map((c) => (ex.has(String(c.material))
    ? { ...c, libre: c.libre - c.diferencia, zexi: c.zexi - c.diferencia, diferencia: 0, estado: "CUADRA" as const } : c)) : cruce;
}
function htmlRelacion(cruce0: CruceZexi[], texto: string, ex: Map<string, Explicacion> = new Map()) {
  const cruce = alMomentoZltic(cruce0, ex);
  const r = resumenRelacion(cruce);
  const dif = cruce.reduce((a, c) => a + c.diferencia, 0);
  const filas: Celda[][] = cruce.map((c) => {
    const ok = c.estado === "CUADRA";
    return [C(c.material, "right", true), C(c.descripcion, "left", true), C(c.centro), C(c.almacen),
      C(nf3.format(c.libre + (c.manual_zexi || 0)), "right"), C(nf3.format(c.control_cal), "right"), C(nf3.format(c.bloqueado), "right"),
      C(nf3.format(c.zexi), "right", true), C(c.umb), C(nf3.format(c.transitos), "right", true),
      C(nf3.format(c.diferencia), "right", true, ok ? ESTILO_CHECK.CUADRA : MAL_CHECK), C(c.estado, "center", true, ok ? ESTILO_CHECK.CUADRA : MAL_CHECK)];
  });
  const frase = (texto.trim() || "Resultado de relación de materiales en tránsito contra ZEXI AG40 del día de hoy").replace(/[.,\s]+$/, "");
  return tituloHtml("RELACIÓN ZLTIC CONTRA ZEXI AG40", `${r.total} ${r.total === 1 ? "material" : "materiales"} · ${r.texto}`)
    + textoHtml(`${frase}, ${r.texto}.`)
    + tablaHtml([["MATERIAL", "right"], ["DESCRIPCIÓN", "left"], ["CE."], ["ALM."], ["LIBRE UTILIZ.", "right"], ["CONTROL CAL.", "right"], ["BLOQUEADO", "right"],
      ["TOTAL ZEXI", "right"], ["UMB"], ["TRÁNSITOS", "right"], ["DIFERENCIA", "right"], ["CHECK"]], filas,
      { texto: `TOTAL · ${r.total} materiales · ${r.total - r.malos} cuadran · ${r.malos} con diferencia`, valor: nf3.format(dif), span: 10, despues: 1 });
}

const subSeccion = (s: Seccion) => s.tipo.detalle === "item"
  ? `${s.filas.length} ${s.filas.length === 1 ? "ítem" : "ítems"} · ${s.entregas.length} ${s.entregas.length === 1 ? "entrega" : "entregas"}`
  : `${s.entregas.length} ${s.entregas.length === 1 ? "entrega" : "entregas"}${s.atrasadas ? ` · ${s.atrasadas} ${s.atrasadas === 1 ? "atrasada" : "atrasadas"}` : ""}`;
function tablaSeccion(s: Seccion) {
  if (s.tipo.detalle === "item") {
    /* Subtotal de cantidad por entrega y total general al final. */
    const filas: Celda[][] = [];
    const suma = (t: string, n: number, css: string) => filas.push([C(t, "left", true, css, 7), C(nf0.format(n), "right", true, css), C("", "center", false, css, RELOJ.hay ? 4 : 3)]);
    let total = 0;
    for (let i = 0; i < s.filas.length;) {
      const ent = s.filas[i].entrega; let sub = 0;
      for (; i < s.filas.length && s.filas[i].entrega === ent; i++) {
        const f = s.filas[i]; sub += f.cantidad;
        filas.push([C(f.material, "center", true), C(f.descripcion, "left"), C(f.entrega, "center", true), C(posNum(f.pos)), C(f.factura), C(f.alm_origen), C(f.origen),
          C(nf0.format(f.cantidad), "right", true), C(f.pedido), ...(RELOJ.hay ? [AG(f.ag40_en)] : []), NOV(textoObs(f)), EST(f.estado)]);
      }
      suma(`SUBTOTAL ENTREGA ${ent}`, sub, SUB); total += sub;
    }
    suma("TOTAL GENERAL", total, TOT);
    return tablaHtml([["MATERIAL"], ["DESCRIPCIÓN", "left"], ["NoENTREGA"], ["POS"], ["FACTURA"], ["ALM"], ["ORIGEN"], ["CANTIDAD", "right"], ["NoPEDIDO"],
      ...(RELOJ.hay ? [["EN AG40"] as [string]] : []), ["NOVEDAD", "left"], ["ESTADO"]], filas);
  }
  return tablaHtml([["S.M."], ["FACTURA"], ["NoENTREGA"], ["PLACA"], ["CD"], ["DÍAS"], ...(RELOJ.hay ? [["EN AG40"] as [string]] : []), ["NOVEDAD", "left"], ["ESTADO"]],
    s.entregas.map((e) => [C(dmy(e.fecha_sm), "center", true), C(e.factura), C(e.entrega, "center", true), C(e.placa || "(en blanco)"), C(e.cd, "center", true),
      C(e.dias ?? "", "center", true), ...(RELOJ.hay ? [AG(e.ag40)] : []), NOV(e.observacion), EST(e.estado)]));
}
/** El texto de la sección en el correo (con sus @menciones), como un párrafo normal justo encima de la tabla. */
const textoHtml = (t?: string) => t?.trim() ? `<p style="margin:2px 0 8px;${FUENTE};font-size:11pt">${esc(t.trim())}</p>` : "";
function htmlSeccion(s: Seccion, conTitulo = true) {
  return (conTitulo ? tituloHtml(s.tipo.nombre.toUpperCase(), subSeccion(s)) + textoHtml(textoSeccion(s.tipo)) : "") + tablaSeccion(s);
}
type GrupoPT = { arribo: string | null; cd: string | null; material: string; descripcion: string | null; placa: string | null; estibas: number };
function tablaPT(pt: GrupoPT[], total: number) {
  /* Subtotal de estibas por llegada estimada y total general al final. */
  const filas: Celda[][] = [];
  for (let i = 0; i < pt.length;) {
    const dia = pt[i].arribo; let sub = 0, primera = true;
    for (; i < pt.length && pt[i].arribo === dia; i++) {
      const g = pt[i]; sub += g.estibas;
      filas.push([C(primera ? dmy(g.arribo) : "", "center", true), C(g.cd, "left"), C(g.material, "right"), C(g.descripcion, "left", true), C(g.placa), C(nf2.format(g.estibas), "right", true)]);
      primera = false;
    }
    filas.push([C(`SUBTOTAL ${dia ? dmy(dia) : "SIN FECHA"}`, "left", true, SUB, 5), C(nf2.format(sub), "right", true, SUB)]);
  }
  return tablaHtml([["LLEGADA ESTIMADA"], ["CD", "left"], ["MATERIAL", "right"], ["DESCRIPCIÓN", "left"], ["PLACA"], ["ESTIBAS", "right"]],
    filas, { texto: "TOTAL GENERAL", valor: nf2.format(total), span: 5 });
}
function htmlPT(pt: GrupoPT[], total: number, conTitulo = true, texto?: string, correos?: string[]) {
  return (conTitulo ? tituloHtml("PRODUCTO EN TRÁNSITO", `${nf2.format(total)} estibas`) + textoHtml(textoSeccion({ texto: texto ?? "", correos: correos ?? [] })) : "") + tablaPT(pt, total);
}

/** Un renglón vacío después de la tabla: al pegar, el cursor queda DEBAJO de ella y no dentro de la última celda. */
const DESPUES = `<p style="font:11pt Calibri,Arial,sans-serif;margin:0">&nbsp;</p>`;

/**
 * COPIAR COMO TABLA DE VERDAD. Se hace igual que cuando se selecciona una tabla con el mouse y se da Ctrl+C: la tabla
 * se pone en la página (invisible), se selecciona y se copia, y en ese momento se dejan en el portapapeles el HTML
 * (Outlook y Excel lo pegan como tabla, con bordes y colores) y el texto con tabulaciones (por si algo solo pega texto,
 * igual cae en columnas). Antes se dejaba como texto solo el nombre de la tabla, y eso era lo que pegaba Outlook.
 */
function copiarHtml(html: string): boolean {
  const caja = document.createElement("div");
  caja.innerHTML = html;
  Object.assign(caja.style, { position: "fixed", left: "0", top: "0", opacity: "0", pointerEvents: "none", zIndex: "-1", background: "#fff", color: "#000" });
  document.body.appendChild(caja);
  const texto = caja.innerText;
  const sel = window.getSelection();
  const rango = document.createRange();
  rango.selectNodeContents(caja);
  sel?.removeAllRanges(); sel?.addRange(rango);
  let puesto = false;
  const alCopiar = (e: ClipboardEvent) => {
    if (!e.clipboardData) return;
    e.clipboardData.setData("text/html", html);
    e.clipboardData.setData("text/plain", texto);
    e.preventDefault(); puesto = true;
  };
  document.addEventListener("copy", alCopiar, true);
  let ok = false;
  try { ok = document.execCommand("copy") } catch { ok = false }
  document.removeEventListener("copy", alCopiar, true);
  sel?.removeAllRanges(); caja.remove();
  if (ok && puesto) return true;
  /* Si el navegador no dejó copiar así, se intenta con el portapapeles nuevo (también con el HTML y el texto en columnas). */
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    void navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([texto], { type: "text/plain" }) })]);
    return true;
  }
  return ok;
}

export function Resumen({ filas: crudas, tipos, causales, cruce: cruceBase, hoy, ultima, correo, ahora0, zexiCarga, mb51 }: { filas: Transito[]; tipos: TipoNov[]; causales: CausalNov[]; cruce: CruceZexi[]; hoy: string; ultima: CargaTr | null; correo: CorreoTr;
  zexiCarga: CargaTr | null; mb51: { movs: MovDia[]; rango: { desde: string; hasta: string } | null; ag40?: Ag40Entregas | null };
  /** La hora del servidor al armar la página: el tiempo en AG40 parte de ahí y el reloj sigue solo cada minuto. */
  ahora0: number }) {
  const [avisar, avisos] = useAvisos();
  const filas = useMemo(() => [...crudas].sort(ordenTransito), [crudas]);
  /* LA MB51 DEL DÍA: lo que explica la diferencia cuenta como «CUADRA» en el correo y en el Excel. */
  const exMb51 = useMemo(() => cuadranConMb51(cruceBase, mb51, zexiCarga?.creado_en, ultima?.creado_en), [cruceBase, mb51, zexiCarga, ultima]);
  const cruce = useMemo(() => conMb51(cruceBase, exMb51), [cruceBase, exMb51]);
  const [ahora, setAhora] = useState(ahora0);
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 60_000); return () => clearInterval(t) }, []);
  RELOJ.ahora = ahora; RELOJ.sem = semaforoDe(correo); RELOJ.hay = filas.some((f) => f.ag40_en);

  const secciones: Seccion[] = useMemo(() => tipos.map((t) => {
    const fs = filas.filter((f) => f.tipo_id === t.id);
    const entregas = porEntrega(fs);
    return { id: t.id, tipo: { ...t, correos: t.correos ?? [], detalle: t.detalle ?? "entrega" }, filas: fs, entregas, atrasadas: entregas.filter((e) => e.estado === "ATRASADO").length };
  }), [filas, tipos]);
  /* Las tablas del correo: una por tipo, y aparte las causales que tienen su propio «Avisar a» (Revisión › Maquila → Frideth). */
  /* Con el ojo abierto también salen las tablas que no van en el correo (CERRADO, San Andrés…), al final de su orden. */
  const conTodo: Seccion[] = useMemo(() => seccionesCorreo(tipos, causales, filas, true).map((s) => {
    const entregas = porEntrega(s.filas);
    return { ...s, entregas, atrasadas: entregas.filter((e) => e.estado === "ATRASADO").length };
  }), [tipos, causales, filas]);
  const conDatos: Seccion[] = useMemo(() => conTodo.filter((s) => !s.fueraCorreo), [conTodo]);

  /* LO QUE VA A TIEMPO NO SE MUESTRA NI SE COPIA, salvo que se prenda el ícono del ojo: el correo es para lo atrasado.
     Una tabla que queda sin nada atrasado tampoco sale. */
  const [verATiempo, setVerATiempo] = useState(false);
  const vista: Seccion[] = useMemo(() => verATiempo ? conTodo : conDatos.map((s) => {
    const entregas = s.entregas.filter((e) => e.estado !== "A TIEMPO");
    const quedan = new Set(entregas.map((e) => e.entrega));
    return { ...s, entregas, filas: s.filas.filter((f) => quedan.has(f.entrega)) };
  }).filter((s) => s.entregas.length > 0), [conTodo, conDatos, verATiempo]);
  const ocultas = useMemo(() => conDatos.reduce((a, s) => a + s.entregas.filter((e) => e.estado === "A TIEMPO").length, 0)
    + conTodo.filter((s) => s.fueraCorreo).reduce((a, s) => a + s.entregas.length, 0), [conDatos, conTodo]);

  const todas = useMemo(() => porEntrega(filas), [filas]);
  const atrasadas = todas.filter((e) => e.estado === "ATRASADO").length;
  const conNov = useMemo(() => new Set(filas.filter((f) => f.tipo_id).map((f) => f.entrega)).size, [filas]);
  const sinNovAtr = useMemo(() => porEntrega(filas.filter((f) => !f.tipo_id && f.estado === "ATRASADO")), [filas]);
  const placas = useMemo(() => new Set(filas.map((f) => f.placa).filter(Boolean)).size, [filas]);

  /* PT: lo que es producto terminado en el maestro, por llegada estimada → CD → material → placa. */
  const pt: GrupoPT[] = useMemo(() => {
    const m = new Map<string, GrupoPT>();
    for (const f of filas) {
      if ((f.grupo ?? "").toUpperCase() !== "PT") continue;
      const k = `${f.arribo}|${f.cd}|${f.material}|${f.placa}`;
      const g = m.get(k) ?? { arribo: f.arribo, cd: f.cd, material: f.material, descripcion: f.descripcion, placa: f.placa, estibas: 0 };
      g.estibas += f.estibas ?? 0; m.set(k, g);
    }
    return [...m.values()].sort((a, b) => (a.arribo ?? "9").localeCompare(b.arribo ?? "9") || (a.cd ?? "").localeCompare(b.cd ?? "") || a.material.localeCompare(b.material, "es", { numeric: true }) || (a.placa ?? "").localeCompare(b.placa ?? ""));
  }, [filas]);
  const totalPT = pt.reduce((a, g) => a + g.estibas, 0);

  const asunto = `TRANSITOS ABIERTOS ${dmy(hoy)}`;
  /* LOS DESTINATARIOS: el Para de siempre («Maestro → Correo») MÁS las personas de «Avisar a» de cada tabla que sale
     en el correo —a quien se le asigna una tabla se le manda—, sin repetir a nadie (ni entre Para y CC). */
  const mismo = (x: string) => x.trim().toLowerCase();
  const para = [...new Map([...correo.para, ...vista.flatMap((s) => s.tipo.correos ?? []), ...(pt.length ? correo.correos_pt ?? [] : [])]
    .map((x) => [mismo(x), x.trim()])).values()];
  const enPara = new Set(para.map(mismo));
  const cc = correo.cc.filter((x) => !enPara.has(mismo(x)));


  /**
   * COPIAR COMO IMAGEN — una tabla (el ícono de cada una) o todas juntas en una sola imagen (el ícono de arriba). Se
   * dibuja la tabla con su título fuera de la vista, se fotografía en alta (×2) y la imagen queda en el portapapeles:
   * se pega con Ctrl+V en Outlook, WhatsApp o Teams y se ve igual que aquí. El portapapeles se pide EN EL MISMO clic
   * (con la foto «por llegar»): si se esperara a terminar la foto, el navegador ya no deja copiar. Si el navegador no
   * deja copiar imágenes, se copia como tabla.
   */
  /**
   * COPIAR COMO TABLA, CON EL DISEÑO DE LA PANTALLA. El ícono de cada tabla copia esa tabla con su título; el ícono
   * ámbar de arriba copia TODAS, cada una con su título y un renglón vacío entre ellas: al pegar en el correo quedan
   * como tablas de verdad, separadas, con los mismos colores (ámbar, estado en rojo o verde suave). Solo va el HTML de
   * las tablas en el portapapeles —sin imagen—, porque cuando también hay imagen el correo prefiere la imagen y pega
   * una sola foto.
   */
  const [copiado, setCopiado] = useState<string | null>(null);
  const marcar = (clave: string) => { setCopiado(clave); setTimeout(() => setCopiado((c) => (c === clave ? null : c)), 1800) };
  function copiar(html: string, clave: string, que: string) {
    if (copiarHtml(`<div style="font-family:Calibri,'Segoe UI',Arial,sans-serif;color:#111">${html}</div>` + DESPUES)) {
      avisar.bien(`${que}. Pega con Ctrl+V en el correo.`); marcar(clave);
    } else avisar.mal("No se pudo copiar. Prueba otra vez.");
  }
  /** EL CORREO ENTERO: el saludo y, por cada sección, su título, su texto con @menciones y su tabla, en el orden del
   *  maestro (el producto en tránsito después de la primera), como el correo de siempre. */
  function correoEntero(): { html: string; tablas: number } | null {
    const partes = vista.map((s) => htmlSeccion(s, true));
    if (pt.length) partes.splice(Math.min(1, partes.length), 0, htmlPT(pt, totalPT, true, correo.texto_pt, correo.correos_pt));
    if (!partes.length) return null;
    const saludo = correo.saludo?.trim() ? `<p style="margin:0 0 6px;${FUENTE};font-size:11pt">${esc(correo.saludo.trim())}</p>` : "";
    return { html: saludo + partes.join(DESPUES), tablas: partes.length };
  }
  function copiarTodo() {
    const c = correoEntero();
    if (c) copiar(c.html, "todo", `Correo copiado: ${c.tablas} tablas, cada una con su texto`);
  }
  const copiarSeccion = (s: Seccion) => copiar(htmlSeccion(s, true), s.id, `Tabla de ${s.tipo.nombre} copiada`);
  const copiarPT = () => copiar(htmlPT(pt, totalPT, true, correo.texto_pt, correo.correos_pt), "pt", "Tabla de producto en tránsito copiada");
  /**
   * EL EXCEL DE TRÁNSITOS (el TRANSITOS.xlsm de siempre, ya cruzado): RESUMEN y PT como el correo, el cruce completo,
   * la ZEXI, las dos transacciones, lo agregado a mano y los maestros. Lo que no está en esta pantalla se lee al pedirlo.
   */
  const [armandoLibro, setArmandoLibro] = useState(false);
  async function bajarExcel(listo = "Excel de tránsitos descargado") {
    setArmandoLibro(true);
    try {
      const sb = createClient();
      const todas = async <T,>(tabla: string, orden: string): Promise<T[]> => {
        const r: T[] = [];
        for (let d = 0; ; d += 1000) {
          const { data, error } = await sb.from(tabla).select("*").order(orden).range(d, d + 999);
          if (error) throw new Error(error.message);
          r.push(...((data ?? []) as T[]));
          if (!data || data.length < 1000) return r;
        }
      };
      const N = (v: unknown) => Number(v ?? 0);
      const [cruce, zcr1, zexi, centros, materiales, manual, { armarLibroTransitos }] = await Promise.all([
        todas<Record<string, unknown>>("v_tr_zexi", "material"), todas<Record<string, unknown>>("tr_zcr1", "id"), todas<Record<string, unknown>>("tr_zexi", "material"),
        todas<Record<string, unknown>>("tr_centros", "centro"), todas<Record<string, unknown>>("tr_materiales", "material"),
        todas<Record<string, unknown>>("tr_manual", "creado_en").catch(() => []), import("@/modulos/transitos/libro"),
      ]);
      const buf = await armarLibroTransitos({
        hoy, transitos: filas, tipos, causales, correo,
        /* Lo que la MB51 explica sale CUADRA y SIN diferencia (tránsitos = ZEXI), igual que en el correo: este archivo se
           envía. Las razones (qué movimiento lo explica) se quedan en el Cruce ZEXI de la app. */
        cruce: cruce.map((c) => ({ ...c, libre: N(c.libre), control_cal: N(c.control_cal), bloqueado: N(c.bloqueado), zexi: N(c.zexi), transitos: N(c.transitos), diferencia: N(c.diferencia),
          ...(exMb51.has(String(c.material)) ? { estado: "CUADRA", transitos: N(c.zexi), diferencia: 0 } : {}),
          manual_zexi: N(c.manual_zexi), manual_zltic: N(c.manual_zltic), manuales: N(c.manuales), renglones: N(c.renglones), facturas: N(c.facturas) })) as never,
        zcr1: zcr1.map((z) => ({ ...z, caj_ent: z.caj_ent == null ? null : N(z.caj_ent), caj_sal: z.caj_sal == null ? null : N(z.caj_sal) })) as never,
        zexi: zexi.map((z) => ({ ...z, libre: N(z.libre), control_cal: N(z.control_cal), bloqueado: N(z.bloqueado), total: N(z.total) })) as never,
        centros: centros.map((c) => ({ ...c, eta_dias: N(c.eta_dias) })) as never,
        materiales: materiales.map((m) => ({ ...m, unidades_estiba: m.unidades_estiba == null ? null : N(m.unidades_estiba) })) as never,
        manual: manual.map((m) => ({ ...m, cantidad: N(m.cantidad) })) as never,
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `TRANSITOS ${dmy(hoy).replace(/\//g, "-")}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      avisar.bien(listo);
    } catch (e) {
      avisar.mal(`No se pudo armar el Excel: ${e instanceof Error ? e.message : String(e)}`);
    } finally { setArmandoLibro(false) }
  }

  /**
   * UN CLIC Y EL CORREO QUEDA LISTO PARA PEGAR. Un enlace mailto: solo lleva Para, CC y asunto en texto plano —ningún
   * programa de correo acepta tablas ni adjuntos por ahí, y ninguna página puede pegar dentro de Outlook—, así que el
   * mismo clic hace las tres cosas que sí se pueden:
   *   1. deja copiado EL CORREO ENTERO (saludo, textos con @menciones y todas las tablas con su diseño);
   *   2. abre el correo nuevo con Para, CC y asunto;
   *   3. baja el Excel de tránsitos del día.
   * En el correo queda: Ctrl+V en el cuerpo y adjuntar el Excel que se acaba de bajar.
   */
  function abrirOutlook() {
    const c = correoEntero();
    const copio = c ? copiarHtml(`<div style="font-family:Calibri,'Segoe UI',Arial,sans-serif;color:#111">${c.html}</div>` + DESPUES) : false;
    const q = [cc.length ? `cc=${cc.map(encodeURIComponent).join(";")}` : "", `subject=${encodeURIComponent(asunto)}`].filter(Boolean).join("&");
    window.location.href = `mailto:${para.map(encodeURIComponent).join(";")}?${q}`;
    if (copio && c) marcar("todo");
    void bajarExcel(copio && c
      ? `Listo: correo abierto, las ${c.tablas} tablas copiadas y el Excel descargado. En el correo: clic en el cuerpo, Ctrl+V y adjunta el Excel.`
      : "Correo abierto y Excel descargado. No se pudieron copiar las tablas: usa el ícono de copiar todo y pega con Ctrl+V.");
  }

  /* EL 2.º CORREO: la relación ZLTIC contra ZEXI AG40. Mismo truco: copia el correo entero y abre Outlook con sus Para/CC. */
  const para2 = correo.para_zexi ?? [], cc2 = (correo.cc_zexi ?? []).filter((x) => !para2.some((y) => y.toLowerCase() === x.toLowerCase()));
  const asunto2 = `Relación de inventario ZLTIC contra AG40 - ${dmy(hoy).slice(0, 5)}`;
  const correo2Html = () => {
    const saludo = correo.saludo?.trim() ? `<p style="margin:0 0 6px;${FUENTE};font-size:11pt">${esc(correo.saludo.trim())}</p>` : "";
    return saludo + htmlRelacion(cruce, correo.texto_zexi ?? "", exMb51);
  };
  function copiarRelacion() { copiar(correo2Html(), "relacion", "Relación ZLTIC contra ZEXI AG40 copiada") }
  function abrirCorreo2() {
    if (!cruce.length) { avisar.mal("No hay cruce ZEXI: sube la ZEXI y la ZLTIC en Cargar."); return }
    const copio = copiarHtml(`<div style="font-family:Calibri,'Segoe UI',Arial,sans-serif;color:#111">${correo2Html()}</div>` + DESPUES);
    const q = [cc2.length ? `cc=${cc2.map(encodeURIComponent).join(";")}` : "", `subject=${encodeURIComponent(asunto2)}`].filter(Boolean).join("&");
    window.location.href = `mailto:${para2.map(encodeURIComponent).join(";")}?${q}`;
    if (copio) { marcar("relacion"); avisar.bien(`Correo de la relación abierto y la tabla copiada (${cruce.length} materiales): clic en el cuerpo y Ctrl+V.`) }
    else avisar.mal("Se abrió el correo pero no se pudo copiar la relación: usa el ícono de copiar de la relación, abajo.");
  }

  const maxTipo = Math.max(1, ...secciones.map((s) => s.entregas.length));

  if (!filas.length) {
    return (
      <section className="cabeza"><div>
        <p className="ojo">INVENTARIO · TRÁNSITOS · RESUMEN</p>
        <h1>Resumen</h1>
        <p className="sub">No hay ZLTIC cargada. Súbela en <Link href="/inventario/transitos/cargar">Cargar</Link>.</p>
      </div></section>
    );
  }

  return (
    <>
      {avisos}
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · TRÁNSITOS · RESUMEN</p>
          <h1>Tránsitos abiertos {dmy(hoy)}</h1>
          <p className="sub">Una tabla por tipo de novedad y el producto en tránsito, listos para el correo.
            {ultima && <> ZLTIC del {cuando(ultima.creado_en).replace(/\.$/, "")}.</>}</p>
        </div>
        <div className="tr-rs-acciones">
          <button type="button" className={"tr-ico" + (verATiempo ? " hecho" : "")} aria-pressed={verATiempo} onClick={() => setVerATiempo((v) => !v)}
                  title={verATiempo ? "Esconder lo que va a tiempo y lo cerrado (no salen en las tablas ni en el correo)" : `Ver también lo que va a tiempo y lo cerrado${ocultas ? ` (${ocultas} escondidas)` : ""}`}
                  aria-label={verATiempo ? "Esconder lo que va a tiempo y lo cerrado" : "Ver lo que va a tiempo y lo cerrado"}>
            {verATiempo
              ? <svg viewBox="0 0 24 24" aria-hidden><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
              : <svg viewBox="0 0 24 24" aria-hidden><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /><path d="M3 3l18 18" /></svg>}
          </button>
          <BotonCopiar todas hecho={copiado === "todo"} onClick={copiarTodo} disabled={!vista.length && !pt.length} titulo="Copiar todas las tablas (al pegar, cada una queda aparte)" />
          <button type="button" className="tr-ico" onClick={() => void bajarExcel()} disabled={armandoLibro} title="Descargar el Excel de tránsitos (resumen, PT, cruce, ZEXI, ZLTIC, ZCR1 y maestros)" aria-label="Descargar el Excel de tránsitos">
            {armandoLibro ? <span className="tr-ico-cargando" aria-hidden /> : <svg viewBox="0 0 24 24" aria-hidden><rect x="4" y="3" width="16" height="18" /><path d="M8 8l4 6M12 8l-4 6" /><path d="M14 9h3M14 13h3M8 17h9" /></svg>}
          </button>
          <button type="button" className="tr-ico" onClick={abrirOutlook} title={`Abrir el correo (Para, CC y asunto), copiar todas las tablas y bajar el Excel: en el correo, Ctrl+V y adjuntar · Para: ${para.join("; ")}${cc.length ? ` · CC: ${cc.join("; ")}` : ""}`} aria-label="Abrir el correo con las tablas copiadas y el Excel descargado">
            <svg viewBox="0 0 24 24" aria-hidden><rect x="3" y="5" width="18" height="14" /><path d="M3 6l9 7 9-7" /></svg>
          </button>
          <button type="button" className={"tr-ico tr-ico-2" + (copiado === "relacion" ? " hecho" : "")} onClick={abrirCorreo2} disabled={!cruce.length}
                  title={`2.º correo · Relación ZLTIC contra ZEXI AG40: abre el correo y copia la relación (Ctrl+V) · Para: ${para2.join("; ") || "— (ponlo en Maestro › Correo)"}${cc2.length ? ` · CC: ${cc2.join("; ")}` : ""}`}
                  aria-label="Abrir el 2.º correo: relación ZLTIC contra ZEXI AG40, con la tabla copiada">
            <svg viewBox="0 0 24 24" aria-hidden><rect x="3" y="5" width="18" height="14" /><path d="M3 6l9 7 9-7" /></svg><b aria-hidden>2</b>
          </button>
        </div>
      </section>

      {/* ---------- El tablero ---------- */}
      <div className="tr-rs-kpis">
        <div className="tr-rs-kpi"><span>Entregas en tránsito</span><b>{nf0.format(todas.length)}</b><em>{nf0.format(filas.length)} ítems · {nf0.format(placas)} placas</em></div>
        <div className={"tr-rs-kpi" + (atrasadas ? " mal" : "")}><span>Atrasadas</span><b>{nf0.format(atrasadas)}</b><em>{pct(atrasadas, todas.length)} % de las entregas</em></div>
        <div className="tr-rs-kpi"><span>Con novedad</span><b>{nf0.format(conNov)}</b><em>{pct(conNov, todas.length)} % de las entregas</em></div>
        <div className={"tr-rs-kpi" + (sinNovAtr.length ? " ojo" : "")}><span>Atrasadas sin novedad</span><b>{nf0.format(sinNovAtr.length)}</b><em>{sinNovAtr.length ? "ponles novedad antes de enviar" : "todas explicadas"}</em></div>
        <div className="tr-rs-kpi"><span>PT en tránsito</span><b>{nf2.format(totalPT)}</b><em>estibas · {nf0.format(new Set(pt.map((g) => g.placa)).size)} placas</em></div>
      </div>

      <section className="tr-caja tr-rs-barras" aria-label="Entregas por tipo de novedad">
        <h2>Entregas por tipo de novedad</h2>
        {secciones.map((s) => (
          <a key={s.tipo.id} href={s.filas.length ? `#tipo-${s.tipo.id}` : undefined} className={"tr-rs-barra" + (s.filas.length ? "" : " cero")}>
            <span className="nom">{s.tipo.nombre}</span>
            <span className="pista"><i style={{ width: `${(s.entregas.length / maxTipo) * 100}%` }} /></span>
            <span className="val"><b>{nf0.format(s.entregas.length)}</b> {pct(s.entregas.length, conNov)} %{s.atrasadas ? <em> · {nf0.format(s.atrasadas)} {s.atrasadas === 1 ? "atrasada" : "atrasadas"}</em> : null}</span>
          </a>
        ))}
      </section>

      {/* ---------- Una tabla por tipo de novedad: lo que se ve es exactamente lo que se copia ---------- */}
      {conDatos.length === 0 && <p className="fe-vacio">Todavía no hay novedades puestas. Ponlas en <Link href="/inventario/transitos">Tránsitos</Link>.</p>}
      {conDatos.length > 0 && vista.length === 0 && <p className="fe-vacio">Todo va a tiempo: no hay nada atrasado para el correo. Toca el ojo para ver las {ocultas} entregas a tiempo.</p>}
      {vista.map((s) => (
        <section key={s.id} id={`tipo-${s.id}`} className="tr-caja tr-rs-sec">
          <div className="tr-rs-cab">
            <div className="tr-rs-titulo" dangerouslySetInnerHTML={{ __html: tituloHtml(s.tipo.nombre.toUpperCase(), subSeccion(s) + (s.fueraCorreo ? " · no sale en el correo" : "")) }} />
            <BotonCopiar hecho={copiado === s.id} onClick={() => copiarSeccion(s)} titulo={`Copiar la tabla de ${s.tipo.nombre}`} />
          </div>
          {textoSeccion(s.tipo) ? <p className="tr-rs-texto">{textoSeccion(s.tipo)}</p> : null}
          <div className="tr-rs-vista" dangerouslySetInnerHTML={{ __html: tablaSeccion(s) }} />
        </section>
      ))}

      {/* ---------- Producto en tránsito (PT) ---------- */}
      <section className="tr-caja tr-rs-sec" id="pt">
        <div className="tr-rs-cab">
          <div className="tr-rs-titulo" dangerouslySetInnerHTML={{ __html: tituloHtml("PRODUCTO EN TRÁNSITO", `${nf2.format(totalPT)} estibas`) }} />
          {pt.length > 0 && <BotonCopiar hecho={copiado === "pt"} onClick={copiarPT} titulo="Copiar la tabla de producto en tránsito" />}
        </div>
        {textoSeccion({ texto: correo.texto_pt, correos: correo.correos_pt }) ? <p className="tr-rs-texto">{textoSeccion({ texto: correo.texto_pt, correos: correo.correos_pt })}</p> : null}
        {pt.length === 0
          ? <p className="fe-vacio" style={{ margin: "0 18px 16px" }}>No hay producto terminado en tránsito.</p>
          : <div className="tr-rs-vista" dangerouslySetInnerHTML={{ __html: tablaPT(pt, totalPT) }} />}
      </section>

      {/* ---------- El 2.º correo: relación ZLTIC contra ZEXI AG40 (su tabla, plegada: es larga) ---------- */}
      <section className="tr-caja tr-rs-sec" id="relacion">
        <div className="tr-rs-cab">
          <div className="tr-rs-titulo" dangerouslySetInnerHTML={{ __html: tituloHtml("2.º CORREO · RELACIÓN ZLTIC CONTRA ZEXI AG40", cruce.length ? `${cruce.length} materiales · ${resumenRelacion(cruce).texto}` : "sin cruce") }} />
          {cruce.length > 0 && <BotonCopiar hecho={copiado === "relacion"} onClick={copiarRelacion} titulo="Copiar el 2.º correo (relación ZLTIC contra ZEXI AG40)" />}
        </div>
        <p className="tr-rs-texto">Para: {para2.length ? para2.join("; ") : <em>nadie (ponlo en Maestro › Correo)</em>}{cc2.length > 0 && <> · CC: {cc2.join("; ")}</>} · Asunto: {asunto2}</p>
        {cruce.length === 0
          ? <p className="fe-vacio" style={{ margin: "0 18px 16px" }}>No hay cruce: sube la ZEXI y la ZLTIC en Cargar.</p>
          : (
            <details className="tr-plegable" style={{ margin: "0 18px 16px" }}>
              <summary>Ver la relación <em>{nf0.format(cruce.length)} materiales · {resumenRelacion(cruce).texto}</em></summary>
              <div className="tr-rs-vista" dangerouslySetInnerHTML={{ __html: htmlRelacion(cruce, correo.texto_zexi ?? "", exMb51) }} />
            </details>
          )}
      </section>

      {/* ---------- Lo que falta antes de enviar (al final y cerrado) ---------- */}
      {sinNovAtr.length > 0 && (
        <details className="tr-plegable">
          <summary>Atrasadas sin novedad <em>{nf0.format(sinNovAtr.length)} entregas · no salen en el correo</em></summary>
          <div className="dentro fe-tabla">
            <table style={{ minWidth: 760 }}>
              <thead><tr><th>S.M.</th><th>Factura</th><th>Entrega</th><th>Placa</th><th>CD</th><th className="n">Días</th><th>Estado</th></tr></thead>
              <tbody>{sinNovAtr.map((e) => (
                <tr key={e.entrega}><td>{dmy(e.fecha_sm)}</td><td>{e.factura}</td><td><b>{e.entrega}</b><small>{e.items} ítems</small></td><td>{e.placa || "(en blanco)"}</td><td>{e.cd}</td><td className="n">{e.dias}</td><td><Estado e={e.estado} /></td></tr>
              ))}</tbody>
            </table>
            <p className="tr-ayuda" style={{ padding: "10px 14px" }}>Ponles la novedad en <Link href="/inventario/transitos">Tránsitos</Link> (pestaña Atrasados) y vuelven a salir aquí.</p>
          </div>
        </details>
      )}
    </>
  );
}

function Estado({ e }: { e: Transito["estado"] }) {
  return <span className={"tr-etq " + (e === "ATRASADO" ? "mal" : e === "A TIEMPO" ? "bien" : "ojo")}>{e}</span>;
}

/** El ícono de copiar: una hoja (una tabla) o varias apiladas (todas). Al copiar, un momento en verde con el chulito. */
function BotonCopiar({ todas, hecho, onClick, disabled, titulo }: { todas?: boolean; hecho: boolean; onClick: () => void; disabled?: boolean; titulo: string }) {
  return (
    <button type="button" className={"tr-ico" + (todas ? " fuerte" : "") + (hecho ? " hecho" : "")} onClick={onClick} disabled={disabled} title={titulo} aria-label={titulo}>
      {hecho
        ? <svg viewBox="0 0 24 24" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        : todas
          ? <svg viewBox="0 0 24 24" aria-hidden><rect x="10" y="10" width="11" height="11" /><path d="M7 17V7h10" /><path d="M4 14V4h10" /></svg>
          : <svg viewBox="0 0 24 24" aria-hidden><rect x="8" y="8" width="13" height="13" /><path d="M16 8V3H3v13h5" /></svg>}
    </button>
  );
}
