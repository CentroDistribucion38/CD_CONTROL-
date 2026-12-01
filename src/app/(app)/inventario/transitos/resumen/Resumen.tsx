"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import { useAvisos } from "@/components/Aviso";
import type { CargaTr, CorreoTr, TipoNov, Transito } from "@/modulos/transitos/datos";
import { ordenTransito, posNum } from "@/modulos/transitos/orden";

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
};
type Seccion = { tipo: TipoNov; filas: Transito[]; entregas: FilaEntrega[]; atrasadas: number };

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
      items: fs.length, estibas: fs.reduce((a, f) => a + (f.estibas ?? 0), 0),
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
function tablaHtml(cab: [string, Celda["al"]?][], filas: Celda[][], pie?: { texto: string; valor: string; span: number }) {
  const th = ([h, al]: [string, Celda["al"]?]) =>
    `<th bgcolor="${AMB}" style="background:${AMB};color:${NEG};padding:6px 11px;${FUENTE};font-size:9.5pt;font-weight:bold;text-align:${al ?? "center"};border:1px solid ${NEG};white-space:nowrap">${esc(h)}</th>`;
  const td = (c: Celda) =>
    `<td${c.span ? ` colspan="${c.span}"` : ""}${bg(c.css)} style="padding:5px 11px;${FUENTE};text-align:${c.al ?? "center"};border:1px solid #CFCFCF;white-space:nowrap;color:${NEG}${c.b ? ";font-weight:bold" : ""};${c.css ?? ""}">${esc(c.v)}</td>`;
  const total = pie
    ? `<tr><td colspan="${pie.span}" bgcolor="${AMB}" style="padding:6px 11px;${FUENTE};font-weight:bold;background:${AMB};color:${NEG};border:1px solid ${NEG}">${esc(pie.texto)}</td>`
      + `<td bgcolor="${AMB}" style="padding:6px 11px;${FUENTE};font-weight:bold;text-align:right;background:${AMB};color:${NEG};border:1px solid ${NEG}">${esc(pie.valor)}</td></tr>`
    : "";
  return `<table style="border-collapse:collapse;border:1.5px solid ${NEG};margin:0 0 4px">`
    + `<tr>${cab.map(th).join("")}</tr>` + filas.map((f) => `<tr>${f.map(td).join("")}</tr>`).join("") + total + `</table>`;
}
const subSeccion = (s: Seccion) => s.tipo.detalle === "item"
  ? `${s.filas.length} ${s.filas.length === 1 ? "ítem" : "ítems"} · ${s.entregas.length} ${s.entregas.length === 1 ? "entrega" : "entregas"}`
  : `${s.entregas.length} ${s.entregas.length === 1 ? "entrega" : "entregas"}${s.atrasadas ? ` · ${s.atrasadas} ${s.atrasadas === 1 ? "atrasada" : "atrasadas"}` : ""}`;
function tablaSeccion(s: Seccion) {
  if (s.tipo.detalle === "item") {
    /* Subtotal de cantidad por entrega y total general al final. */
    const filas: Celda[][] = [];
    const suma = (t: string, n: number, css: string) => filas.push([C(t, "left", true, css, 7), C(nf0.format(n), "right", true, css), C("", "center", false, css, 3)]);
    let total = 0;
    for (let i = 0; i < s.filas.length;) {
      const ent = s.filas[i].entrega; let sub = 0;
      for (; i < s.filas.length && s.filas[i].entrega === ent; i++) {
        const f = s.filas[i]; sub += f.cantidad;
        filas.push([C(f.material, "center", true), C(f.descripcion, "left"), C(f.entrega, "center", true), C(posNum(f.pos)), C(f.factura), C(f.alm_origen), C(f.origen),
          C(nf0.format(f.cantidad), "right", true), C(f.pedido), NOV(textoObs(f)), EST(f.estado)]);
      }
      suma(`SUBTOTAL ENTREGA ${ent}`, sub, SUB); total += sub;
    }
    suma("TOTAL GENERAL", total, TOT);
    return tablaHtml([["MATERIAL"], ["DESCRIPCIÓN", "left"], ["NoENTREGA"], ["POS"], ["FACTURA"], ["ALM"], ["ORIGEN"], ["CANTIDAD", "right"], ["NoPEDIDO"], ["NOVEDAD", "left"], ["ESTADO"]], filas);
  }
  return tablaHtml([["S.M."], ["FACTURA"], ["NoENTREGA"], ["PLACA"], ["CD"], ["DÍAS"], ["NOVEDAD", "left"], ["ESTADO"]],
    s.entregas.map((e) => [C(dmy(e.fecha_sm), "center", true), C(e.factura), C(e.entrega, "center", true), C(e.placa || "(en blanco)"), C(e.cd, "center", true),
      C(e.dias ?? "", "center", true), NOV(e.observacion), EST(e.estado)]));
}
/** El texto de la sección en el correo (con sus @menciones), como un párrafo normal justo encima de la tabla. */
const textoHtml = (t?: string) => t?.trim() ? `<p style="margin:2px 0 8px;${FUENTE};font-size:11pt">${esc(t.trim())}</p>` : "";
/** «Janyjav.Ochoa.O@ab-inbev.com» → «Janyjav Ochoa»: las partes del usuario del correo, sin las iniciales sueltas.
 *  null si el correo no es de una persona con nombre y apellido: un buzón («EntradaInsumos.BasculaBarranquilla») o
 *  un usuario pegado («cruedapr») no se pueden nombrar con @ sin inventar el nombre. */
function nombreDeCorreo(correo: string): string | null {
  const partes = correo.split("@")[0].split(/[._-]+/).filter((p) => p.length > 1);
  if (partes.length < 2 || partes.some((p) => !/^[A-Za-zÁÉÍÓÚÑáéíóúñ][a-záéíóúñ]+$/.test(p))) return null;
  return partes.map((p) => p[0].toUpperCase() + p.slice(1).toLowerCase()).join(" ");
}
/**
 * EL TEXTO DE CADA TABLA CON SU PERSONA. Lo que se escribió en «Texto en el correo» manda tal cual. Las personas de
 * «Avisar a» que el texto todavía no nombra se ponen adelante con su @ («@Jessica Prada @Laura Gonzalez …»), así cada
 * tabla sale dirigida a quien le toca aunque el tipo no tenga texto escrito.
 */
function textoSeccion(t: Pick<TipoNov, "texto" | "correos">) {
  const texto = (t.texto ?? "").trim();
  const sinVocales = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const yaDice = sinVocales(texto);
  const faltan = [...new Set((t.correos ?? []).map(nombreDeCorreo).filter((n): n is string => !!n))]
    .filter((n) => !yaDice.includes(sinVocales(n.split(" ")[0])));
  return [faltan.map((n) => `@${n}`).join(" "), texto].filter(Boolean).join(" ");
}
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
function htmlPT(pt: GrupoPT[], total: number, conTitulo = true, texto?: string) {
  return (conTitulo ? tituloHtml("PRODUCTO EN TRÁNSITO", `${nf2.format(total)} estibas`) + textoHtml(texto) : "") + tablaPT(pt, total);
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

export function Resumen({ filas: crudas, tipos, hoy, ultima, correo }: { filas: Transito[]; tipos: TipoNov[]; hoy: string; ultima: CargaTr | null; correo: CorreoTr }) {
  const [avisar, avisos] = useAvisos();
  const filas = useMemo(() => [...crudas].sort(ordenTransito), [crudas]);

  const secciones: Seccion[] = useMemo(() => tipos.map((t) => {
    const fs = filas.filter((f) => f.tipo_id === t.id);
    const entregas = porEntrega(fs);
    return { tipo: { ...t, correos: t.correos ?? [], detalle: t.detalle ?? "entrega" }, filas: fs, entregas, atrasadas: entregas.filter((e) => e.estado === "ATRASADO").length };
  }), [filas, tipos]);
  const conDatos = secciones.filter((s) => s.filas.length);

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
  const para = [...new Map([...correo.para, ...conDatos.flatMap((s) => s.tipo.correos ?? [])].map((x) => [mismo(x), x.trim()])).values()];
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
    const partes = conDatos.map((s) => htmlSeccion(s, true));
    if (pt.length) partes.splice(Math.min(1, partes.length), 0, htmlPT(pt, totalPT, true, correo.texto_pt));
    if (!partes.length) return null;
    const saludo = correo.saludo?.trim() ? `<p style="margin:0 0 6px;${FUENTE};font-size:11pt">${esc(correo.saludo.trim())}</p>` : "";
    return { html: saludo + partes.join(DESPUES), tablas: partes.length };
  }
  function copiarTodo() {
    const c = correoEntero();
    if (c) copiar(c.html, "todo", `Correo copiado: ${c.tablas} tablas, cada una con su texto`);
  }
  const copiarSeccion = (s: Seccion) => copiar(htmlSeccion(s, true), s.tipo.id, `Tabla de ${s.tipo.nombre} copiada`);
  const copiarPT = () => copiar(htmlPT(pt, totalPT, true, correo.texto_pt), "pt", "Tabla de producto en tránsito copiada");
  /**
   * EL EXCEL DE TRÁNSITOS (el TRANSITOS.xlsm de siempre, ya cruzado): RESUMEN y PT como el correo, el cruce completo,
   * la ZEXI, las dos transacciones, lo agregado a mano y los maestros. Lo que no está en esta pantalla se lee al pedirlo.
   */
  const [armandoLibro, setArmandoLibro] = useState(false);
  async function bajarExcel() {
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
        hoy, transitos: filas, tipos, correo,
        cruce: cruce.map((c) => ({ ...c, libre: N(c.libre), control_cal: N(c.control_cal), bloqueado: N(c.bloqueado), zexi: N(c.zexi), transitos: N(c.transitos), diferencia: N(c.diferencia),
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
      avisar.bien("Excel de tránsitos descargado");
    } catch (e) {
      avisar.mal(`No se pudo armar el Excel: ${e instanceof Error ? e.message : String(e)}`);
    } finally { setArmandoLibro(false) }
  }

  /**
   * EL CORREO YA ARMADO, SIN PEGAR NADA. Un enlace mailto: solo lleva Para, CC y asunto en texto plano —ningún programa
   * de correo acepta tablas por ahí—. Por eso se baja un archivo de correo (.eml) con TODO adentro: Para, CC, asunto, el
   * saludo, los textos con @menciones y las tablas con su diseño. La primera línea «X-Unsent: 1» hace que Outlook (el
   * nuevo y el clásico) lo abra como CORREO NUEVO, listo para revisar y Enviar —no como un correo ya recibido—.
   * Además queda copiado, por si el archivo no abre en Outlook: Ctrl+V en un correo nuevo.
   */
  function abrirOutlook() {
    const c = correoEntero();
    if (!c) {
      const q = [cc.length ? `cc=${cc.map(encodeURIComponent).join(";")}` : "", `subject=${encodeURIComponent(asunto)}`].filter(Boolean).join("&");
      window.location.href = `mailto:${para.map(encodeURIComponent).join(";")}?${q}`;
      return;
    }
    const cuerpo = `<div style="font-family:Calibri,'Segoe UI',Arial,sans-serif;color:#111">${c.html}</div>`;
    copiarHtml(cuerpo + DESPUES);
    const b64 = (t: string) => { const by = new TextEncoder().encode(t); let bin = ""; for (let i = 0; i < by.length; i += 0x8000) bin += String.fromCharCode(...by.subarray(i, i + 0x8000)); return btoa(bin) };
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:Calibri,'Segoe UI',Arial,sans-serif;font-size:11pt;color:#111">${cuerpo}<p>&nbsp;</p></body></html>`;
    const eml = [
      "X-Unsent: 1",
      `To: ${para.join(", ")}`,
      ...(cc.length ? [`Cc: ${cc.join(", ")}`] : []),
      `Subject: =?UTF-8?B?${b64(asunto)}?=`,
      "MIME-Version: 1.0",
      'Content-Type: text/html; charset="utf-8"',
      "Content-Transfer-Encoding: base64",
      "",
      (b64(html).match(/.{1,76}/g) ?? []).join("\r\n"),
      "",
    ].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([eml], { type: "message/rfc822" }));
    a.download = `${asunto.replace(/\//g, "-")}.eml`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
    marcar("todo");
    avisar.bien(`Correo listo con las ${c.tablas} tablas: abre el archivo «${a.download}» que se acaba de bajar y Outlook lo abre como correo nuevo, con Para, CC y todo adentro. Solo revisa y Enviar.`);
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
          <BotonCopiar todas hecho={copiado === "todo"} onClick={copiarTodo} disabled={!conDatos.length && !pt.length} titulo="Copiar todas las tablas (al pegar, cada una queda aparte)" />
          <button type="button" className="tr-ico" onClick={bajarExcel} disabled={armandoLibro} title="Descargar el Excel de tránsitos (resumen, PT, cruce, ZEXI, ZLTIC, ZCR1 y maestros)" aria-label="Descargar el Excel de tránsitos">
            {armandoLibro ? <span className="tr-ico-cargando" aria-hidden /> : <svg viewBox="0 0 24 24" aria-hidden><rect x="4" y="3" width="16" height="18" /><path d="M8 8l4 6M12 8l-4 6" /><path d="M14 9h3M14 13h3M8 17h9" /></svg>}
          </button>
          <button type="button" className="tr-ico" onClick={abrirOutlook} title={`Bajar el correo armado para Outlook (Para, CC, asunto y todas las tablas) · Para: ${para.join("; ")}${cc.length ? ` · CC: ${cc.join("; ")}` : ""}`} aria-label="Bajar el correo armado para Outlook">
            <svg viewBox="0 0 24 24" aria-hidden><rect x="3" y="5" width="18" height="14" /><path d="M3 6l9 7 9-7" /></svg>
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
      {conDatos.map((s) => (
        <section key={s.tipo.id} id={`tipo-${s.tipo.id}`} className="tr-caja tr-rs-sec">
          <div className="tr-rs-cab">
            <div className="tr-rs-titulo" dangerouslySetInnerHTML={{ __html: tituloHtml(s.tipo.nombre.toUpperCase(), subSeccion(s)) }} />
            <BotonCopiar hecho={copiado === s.tipo.id} onClick={() => copiarSeccion(s)} titulo={`Copiar la tabla de ${s.tipo.nombre}`} />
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
        {correo.texto_pt?.trim() ? <p className="tr-rs-texto">{correo.texto_pt}</p> : null}
        {pt.length === 0
          ? <p className="fe-vacio" style={{ margin: "0 18px 16px" }}>No hay producto terminado en tránsito.</p>
          : <div className="tr-rs-vista" dangerouslySetInnerHTML={{ __html: tablaPT(pt, totalPT) }} />}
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
