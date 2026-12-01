"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useAvisos } from "@/components/Aviso";
import type { CargaTr, TipoNov, Transito } from "@/modulos/transitos/datos";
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
   Con los colores de la app: título en recuadro ámbar, cabecera ámbar vivo con letra negra y borde negro; la NOVEDAD en
   gris carbón con letra blanca; el estado en rojo o verde SUAVE (fondo claro, letra fuerte). Estilos en línea porque
   Outlook no lee hojas de estilo: así se pega igual a como se ve. */
const AMB = "#FFC300", NEG = "#111111", CARBON = "#3B3B3B";
const FUENTE = "font-family:Calibri,'Segoe UI',Arial,sans-serif;font-size:10.5pt";
const ESTILO_ESTADO: Record<string, string> = {
  ATRASADO: "background:#FBDDE0;color:#B0001E", "A TIEMPO": "background:#DDF2E5;color:#0B6B3A", "SIN ETA": "background:#FFF1C7;color:#7A5B00",
};
type Celda = { v: string; al?: "left" | "center" | "right"; b?: boolean; css?: string };
const C = (v: unknown, al: Celda["al"] = "center", b = false, css = ""): Celda => ({ v: String(v ?? ""), al, b, css });
const NOV = (v: string): Celda => ({ v, al: "left", b: true, css: `background:${CARBON};color:#fff` });
const EST = (e: string): Celda => ({ v: e, al: "center", b: true, css: ESTILO_ESTADO[e] ?? "" });

function tituloHtml(t: string, sub: string) {
  return `<p style="margin:18px 0 6px;${FUENTE}"><span style="background:${AMB};color:${NEG};font-weight:bold;font-size:12pt;padding:3px 10px">${esc(t)}</span>`
    + `&nbsp;&nbsp;<span style="color:#333;font-weight:bold">${esc(sub)}</span></p>`;
}
function tablaHtml(cab: [string, Celda["al"]?][], filas: Celda[][], pie?: { texto: string; valor: string; span: number }) {
  const th = ([h, al]: [string, Celda["al"]?]) =>
    `<th style="background:${AMB};color:${NEG};padding:6px 11px;${FUENTE};font-size:9.5pt;font-weight:bold;text-align:${al ?? "center"};border:1px solid ${NEG};white-space:nowrap">${esc(h)}</th>`;
  const td = (c: Celda) =>
    `<td style="padding:5px 11px;${FUENTE};text-align:${c.al ?? "center"};border:1px solid #CFCFCF;white-space:nowrap;color:${NEG}${c.b ? ";font-weight:bold" : ""};${c.css ?? ""}">${esc(c.v)}</td>`;
  const total = pie
    ? `<tr><td colspan="${pie.span}" style="padding:6px 11px;${FUENTE};font-weight:bold;background:${CARBON};color:${AMB};border:1px solid ${CARBON}">${esc(pie.texto)}</td>`
      + `<td style="padding:6px 11px;${FUENTE};font-weight:bold;text-align:right;background:${CARBON};color:${AMB};border:1px solid ${CARBON}">${esc(pie.valor)}</td></tr>`
    : "";
  return `<table style="border-collapse:collapse;border:1.5px solid ${NEG};margin:0 0 4px">`
    + `<tr>${cab.map(th).join("")}</tr>` + filas.map((f) => `<tr>${f.map(td).join("")}</tr>`).join("") + total + `</table>`;
}
const subSeccion = (s: Seccion) => s.tipo.detalle === "item"
  ? `${s.filas.length} ${s.filas.length === 1 ? "ítem" : "ítems"} · ${s.entregas.length} ${s.entregas.length === 1 ? "entrega" : "entregas"}`
  : `${s.entregas.length} ${s.entregas.length === 1 ? "entrega" : "entregas"}${s.atrasadas ? ` · ${s.atrasadas} ${s.atrasadas === 1 ? "atrasada" : "atrasadas"}` : ""}`;
function tablaSeccion(s: Seccion) {
  if (s.tipo.detalle === "item") {
    return tablaHtml([["MATERIAL"], ["DESCRIPCIÓN", "left"], ["NoENTREGA"], ["POS"], ["FACTURA"], ["ALM"], ["ORIGEN"], ["CANTIDAD", "right"], ["NoPEDIDO"], ["NOVEDAD", "left"], ["ESTADO"]],
      s.filas.map((f) => [C(f.material, "center", true), C(f.descripcion, "left"), C(f.entrega, "center", true), C(posNum(f.pos)), C(f.factura), C(f.alm_origen), C(f.origen),
        C(nf0.format(f.cantidad), "right", true), C(f.pedido), NOV(textoObs(f)), EST(f.estado)]));
  }
  return tablaHtml([["S.M."], ["FACTURA"], ["NoENTREGA"], ["PLACA"], ["CD"], ["DÍAS"], ["NOVEDAD", "left"], ["ESTADO"]],
    s.entregas.map((e) => [C(dmy(e.fecha_sm), "center", true), C(e.factura), C(e.entrega, "center", true), C(e.placa || "(en blanco)"), C(e.cd, "center", true),
      C(e.dias ?? "", "center", true), NOV(e.observacion), EST(e.estado)]));
}
function htmlSeccion(s: Seccion, conTitulo = true) {
  return (conTitulo ? tituloHtml(s.tipo.nombre.toUpperCase(), subSeccion(s)) : "") + tablaSeccion(s);
}
type GrupoPT = { arribo: string | null; cd: string | null; material: string; descripcion: string | null; placa: string | null; estibas: number };
function tablaPT(pt: GrupoPT[], total: number) {
  let antes: string | null | undefined = "∅";
  return tablaHtml([["LLEGADA ESTIMADA"], ["CD", "left"], ["MATERIAL", "right"], ["DESCRIPCIÓN", "left"], ["PLACA"], ["ESTIBAS", "right"]],
    pt.map((g) => {
      const fecha = g.arribo !== antes ? dmy(g.arribo) : ""; antes = g.arribo;
      return [C(fecha, "center", true), C(g.cd, "left"), C(g.material, "right"), C(g.descripcion, "left", true), C(g.placa), C(nf2.format(g.estibas), "right", true)];
    }), { texto: "TOTAL GENERAL", valor: nf2.format(total), span: 5 });
}
function htmlPT(pt: GrupoPT[], total: number, conTitulo = true) {
  return (conTitulo ? tituloHtml("PRODUCTO EN TRÁNSITO", `${nf2.format(total)} estibas`) : "") + tablaPT(pt, total);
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

export function Resumen({ filas: crudas, tipos, hoy, ultima }: { filas: Transito[]; tipos: TipoNov[]; hoy: string; ultima: CargaTr | null }) {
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
  const correos = [...new Set(conDatos.flatMap((s) => s.tipo.correos ?? []))];

  /** Todas las tablas juntas, cada una con su título (el PT va después de la primera, como en el correo de siempre). */
  function htmlTodo(conCorreos: boolean) {
    const partes = conDatos.map((s) => htmlSeccion(conCorreos ? s : { ...s, tipo: { ...s.tipo, correos: [] } }));
    if (pt.length) partes.splice(Math.min(1, partes.length), 0, htmlPT(pt, totalPT));
    return `<div style="font:11pt Calibri,Arial,sans-serif;color:#000;background:#fff">${partes.join("")}</div>`;
  }

  /**
   * TODO COMO UNA FOTO, CON UN CLIC. Las tablas se dibujan en la página (fuera de la vista), se fotografían en alta
   * (×2) y la imagen queda en el portapapeles: en el correo se pega con Ctrl+V como una imagen limpia, igual se vea
   * en Outlook, en el celular o reenviada. El portapapeles se pide EN EL MISMO clic (con la foto «por llegar»):
   * si se esperara a terminar la foto, el navegador ya no deja copiar.
   */
  function copiarImagen() {
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) { avisar.mal("Este navegador no deja copiar imágenes. Usa «Copiar todo como tablas»."); return }
    const foto = (async () => {
      const html2canvas = (await import("html2canvas")).default;
      const caja = document.createElement("div");
      caja.innerHTML = htmlTodo(false);
      Object.assign(caja.style, { position: "fixed", left: "-20000px", top: "0", padding: "14px 18px", background: "#fff", width: "max-content" });
      document.body.appendChild(caja);
      try {
        const lienzo = await html2canvas(caja, { scale: 2, backgroundColor: "#FFFFFF", logging: false });
        const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, "image/png"));
        if (!blob) throw new Error("No salió la imagen.");
        return blob;
      } finally { caja.remove() }
    })();
    navigator.clipboard.write([new ClipboardItem({ "image/png": foto })])
      .then(() => avisar.bien("Imagen copiada. En el correo pégala con Ctrl+V."))
      .catch((e) => avisar.mal(`No se pudo copiar la imagen: ${e instanceof Error ? e.message : String(e)}`));
  }
  function copiarTablas() {
    copiarHtml(htmlTodo(false) + DESPUES) ? avisar.bien("Todas las tablas copiadas. Pégalas con Ctrl+V en el correo.") : avisar.mal("No se pudo copiar. Prueba otra vez.");
  }
  function abrirOutlook() {
    window.location.href = `mailto:${correos.map(encodeURIComponent).join(";")}?subject=${encodeURIComponent(asunto)}`;
  }
  function copiarSeccion(s: Seccion) {
    const ok = copiarHtml(htmlSeccion(s, false) + DESPUES);
    ok ? avisar.bien(`Tabla de ${s.tipo.nombre} copiada`) : avisar.mal("No se pudo copiar.");
  }
  function copiarPT() {
    const ok = copiarHtml(htmlPT(pt, totalPT, false) + DESPUES);
    ok ? avisar.bien("Producto en tránsito copiado") : avisar.mal("No se pudo copiar.");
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
          <button type="button" className="btn" onClick={copiarImagen} disabled={!conDatos.length && !pt.length}>Copiar todo como imagen</button>
          <button type="button" className="btn plano" onClick={copiarTablas} disabled={!conDatos.length && !pt.length}>Copiar todo como tablas</button>
          <button type="button" className="btn plano" onClick={abrirOutlook} title={`Para: ${correos.join("; ")}`}>Abrir Outlook ({correos.length})</button>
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
            <button type="button" className="btn plano" onClick={() => copiarSeccion(s)}>Copiar tabla</button>
          </div>
          {s.tipo.correos?.length ? <p className="tr-rs-para">Para: {s.tipo.correos.join(" · ")}</p> : null}
          <div className="tr-rs-vista" dangerouslySetInnerHTML={{ __html: tablaSeccion(s) }} />
        </section>
      ))}

      {/* ---------- Producto en tránsito (PT) ---------- */}
      <section className="tr-caja tr-rs-sec" id="pt">
        <div className="tr-rs-cab">
          <div className="tr-rs-titulo" dangerouslySetInnerHTML={{ __html: tituloHtml("PRODUCTO EN TRÁNSITO", `${nf2.format(totalPT)} estibas`) }} />
          {pt.length > 0 && <button type="button" className="btn plano" onClick={copiarPT}>Copiar tabla</button>}
        </div>
        <p className="tr-rs-para">Producto terminado (grupo PT del maestro) por llegada estimada.</p>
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
