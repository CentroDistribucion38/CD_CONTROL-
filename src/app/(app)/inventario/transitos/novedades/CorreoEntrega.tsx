"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Selector, type OpcionSel } from "@/components/Selector";
import type { CorreoTr, Transito } from "@/modulos/transitos/datos";

/**
 * NOVEDADES · EL CORREO POR ORIGEN (una o varias entregas).
 *
 * «Me toca enviar correo: que pueda seleccionar la entrega, me arme la tablita en un toolbox y me pida lo que falte,
 *  el verificador, para llevar el ranking. El origen y la placa los puedes obtener tú mismo de los tránsitos.»
 * «Que yo pueda filtrar por el origen para enviar, como la tabla espectacular del consolidado.»
 *
 * Se escoge el ORIGEN y salen sus entregas con novedad (se marcan las que van). Cada entrega es un bloque de la tabla
 * del correo de siempre: Fecha · Verificador · Placa · Origen · No. Entrega a la izquierda (combinadas) y COD ·
 * Descripción · Cant. facturación · Cant. físico · Diferencia por material. Fecha, placa, origen y lo facturado vienen de
 * tránsitos; lo físico, de la cantidad real (aquí se completa lo que falte y queda guardado en la tabla). Solo se pide el
 * verificador de cada entrega. Al copiar, cada entrega queda registrada con su verificador (ranking).
 */

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });
const dmy = (iso: string | null | undefined) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";
const esc = (t: unknown) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function leerNumero(t: string): number | null {
  const s = t.trim().replace(/\s/g, "");
  if (!s) return null;
  if (s.includes(",")) return Number(s.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
  return Number(s);
}
const llave = (f: Pick<Transito, "entrega" | "pos">) => `${f.entrega}|${f.pos}`;
const OTRO = "__otro__";
const origenDe = (f: Transito) => (f.cd ?? f.alm_origen ?? "").trim();
const mayus = (t: string) => t.trim().replace(/\s+/g, " ").toUpperCase();

type Registro = { entrega: string; verificador: string; creado_en: string };
type Renglon = { f: Transito; fisico: string; va: boolean };
type Bloque = { entrega: string; va: boolean; fecha: string; placa: string; verSel: string; verNuevo: string; factura: string | null; renglones: Renglon[] };

/* ---------- LA TABLA DEL CORREO (estilos en línea para Outlook; cabecera ámbar y letra negra como los de tránsitos) ---------- */
const AMB = "#FFC300", NEG = "#111111";
const FUENTE = "font-family:Calibri,'Segoe UI',Arial,sans-serif;font-size:10.5pt;line-height:1.35";
type BloqueHtml = { fecha: string; verificador: string; placa: string; origen: string; entrega: string; filas: { cod: string; desc: string; fac: number; fis: number }[] };
function htmlCorreo(c: { saludo: string; texto: string; pie: string; bloques: BloqueHtml[] }) {
  const th = (t: string) => `<th bgcolor="${AMB}" style="background:${AMB};color:${NEG};padding:6px 11px;${FUENTE};font-size:9.5pt;font-weight:bold;text-align:center;border:1px solid ${NEG};white-space:nowrap">${esc(t)}</th>`;
  const td = (v: unknown, al = "center", b = false, css = "", extra = "") => `<td${extra} style="padding:5px 11px;${FUENTE};text-align:${al};vertical-align:middle;border:1px solid #9A9A9A;white-space:nowrap;color:${NEG}${b ? ";font-weight:bold" : ""};${css}">${esc(v)}</td>`;
  const cuerpo = c.bloques.map((b, k) => {
    const rs = ` rowspan="${Math.max(1, b.filas.length)}"`;
    /* Una raya más gruesa entre entregas, para que se lea cada camión por aparte. */
    const sep = k > 0 ? "border-top:2px solid #111" : "";
    return b.filas.map((r, i) => {
      const d = r.fis - r.fac, s = i === 0 ? sep : "";
      const izq = i === 0 ? td(b.fecha, "center", false, s, rs) + td(b.verificador, "center", true, s, rs) + td(b.placa, "center", false, s, rs)
        + td(b.origen, "center", true, s, rs) + td(b.entrega, "center", true, s, rs) : "";
      return `<tr>${izq}${td(r.cod, "center", true, s)}${td(r.desc, "left", false, s)}${td(nf.format(r.fac), "right", false, s)}${td(nf.format(r.fis), "right", false, s)}`
        + `${td(nf.format(d), "right", true, `${s};${d ? "background:#FBDDE0;color:#B0001E" : "background:#DDF2E5;color:#0B6B3A"}`)}</tr>`;
    }).join("");
  }).join("");
  return (c.saludo.trim() ? `<p style="margin:0 0 8px;${FUENTE};font-size:11pt">${esc(c.saludo.trim())}</p>` : "")
    + (c.texto.trim() ? `<p style="margin:0 0 8px;${FUENTE};font-size:11pt">${esc(c.texto.trim())}</p>` : "")
    + `<table style="border-collapse:collapse;border:1.5px solid ${NEG};margin:0 0 10px"><tr>${th("Fecha")}${th("Verificador")}${th("Placa")}${th("Origen")}${th("No. Entrega")}`
    + `${th("COD")}${th("Descripción")}${th("Cant. Facturación")}${th("Cant. Físico")}${th("Diferencia")}</tr>${cuerpo}</table>`
    + (c.pie.trim() ? `<p style="margin:6px 0 0;${FUENTE};font-size:11pt;font-weight:bold">${esc(c.pie.trim())}</p>` : "")
    + `<p style="font:11pt Calibri,Arial,sans-serif;margin:0">&nbsp;</p>`;
}

export function CorreoEntrega({ fuente, enNovedades, entregaInicial, origenInicial, correo, hoy, puedeEditar, copiar, guardarReal, cerrar, avisar }: {
  /** Todos los renglones (tránsitos y lo agregado a mano), con lo real que ya se puso. */
  fuente: Transito[];
  /** Las entregas que salen en Novedades: de ellas salen los orígenes y las entregas que se proponen. */
  enNovedades: Set<string>;
  /** Abrir con esta entrega (y solo ella marcada). */
  entregaInicial: string | null;
  /** Abrir con este origen (todas sus entregas marcadas), p. ej. el que está filtrado en la tabla. */
  origenInicial: string | null;
  correo: CorreoTr; hoy: string; puedeEditar: boolean;
  copiar: (html: string) => boolean;
  /** Guarda la cantidad real de un renglón (la misma casilla de la tabla). */
  guardarReal: (f: Transito, texto: string) => Promise<void>;
  cerrar: () => void;
  avisar: { bien: (t: string) => void; mal: (t: string) => void };
}) {
  /* LAS ENTREGAS (todos sus materiales, no solo los que salen en Novedades) y su origen. */
  const porEntrega = useMemo(() => {
    const m = new Map<string, Transito[]>();
    for (const f of fuente) if (f.entrega && f.entrega !== "SIN ENTREGA") m.set(f.entrega, [...(m.get(f.entrega) ?? []), f]);
    return m;
  }, [fuente]);
  const origenDeEntrega = (e: string) => { const fs = porEntrega.get(e) ?? []; return origenDe(fs.find((x) => !x.manual) ?? fs[0] ?? ({} as Transito)) };
  /* LOS ORÍGENES con novedad, con cuántas entregas tiene cada uno. */
  const opOrigen: OpcionSel[] = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of enNovedades) { const o = origenDeEntrega(e); if (o) m.set(o, (m.get(o) ?? 0) + 1) }
    return [...m].sort((a, b) => a[0].localeCompare(b[0], "es")).map(([o, n]) => ({ valor: o, etiqueta: o, nota: `${n} entrega${n === 1 ? "" : "s"}` }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enNovedades, porEntrega]);

  const inicio = entregaInicial ? origenDeEntrega(entregaInicial) : origenInicial ?? "";
  const [origen, setOrigen] = useState(inicio);
  const [origenTxt, setOrigenTxt] = useState(mayus(inicio));

  /* LOS VERIFICADORES: los que ya han salido en correos (el más usado primero) y su ranking. */
  const [registros, setRegistros] = useState<Registro[] | null>(null);
  const [falta, setFalta] = useState(false);
  useEffect(() => {
    void createClient().from("tr_nov_correos").select("entrega, verificador, creado_en").order("creado_en", { ascending: false }).limit(5000)
      .then(({ data, error }) => {
        if (error) { setFalta(/tr_nov_correos|schema cache|does not exist/i.test(error.message)); setRegistros([]); return }
        setRegistros((data ?? []) as Registro[]);
      });
  }, []);
  const ranking = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of registros ?? []) m.set(r.verificador, (m.get(r.verificador) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"));
  }, [registros]);
  const opVer: OpcionSel[] = useMemo(() => [...ranking.map(([v, n]) => ({ valor: v, etiqueta: v, nota: `${n} correo${n === 1 ? "" : "s"}` })),
    { valor: OTRO, etiqueta: "＋ Otro verificador…" }], [ranking]);
  const previo = (e: string) => registros?.find((r) => r.entrega === e)?.verificador ?? "";

  /* AL ESCOGER EL ORIGEN se arman sus bloques: una entrega por bloque, con fecha, placa y materiales (van los que tienen
     diferencia o les falta lo físico; los que cuadran quedan sin marcar). Abierta desde una entrega, solo esa va marcada. */
  const [bloques, setBloques] = useState<Bloque[]>([]);
  useEffect(() => {
    const es = [...enNovedades].filter((e) => origenDeEntrega(e) === origen).sort((a, b) => {
      const fa = porEntrega.get(a)?.[0]?.f_entrada ?? "", fb = porEntrega.get(b)?.[0]?.f_entrada ?? "";
      return fa.localeCompare(fb) || a.localeCompare(b);
    });
    setOrigenTxt(mayus(origen));
    setBloques(es.map((e) => {
      const fs = porEntrega.get(e) ?? [];
      const b = fs.find((x) => !x.manual) ?? fs[0];
      return {
        entrega: e, va: !entregaInicial || e === entregaInicial || origen !== inicio,
        fecha: b?.f_entrada ?? hoy, placa: mayus(b?.placa_entrada ?? b?.placa ?? ""), verSel: "", verNuevo: "", factura: b?.factura ?? null,
        renglones: fs.map((f) => ({ f, fisico: f.cantidad_real == null ? "" : nf.format(f.cantidad_real), va: f.cantidad_real == null || f.cantidad_real !== f.cantidad })),
      };
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origen]);
  /* El verificador que ya tenía cada entrega (si se armó antes) se pone solo cuando llega el historial. */
  useEffect(() => {
    if (!registros) return;
    setBloques((bs) => bs.map((b) => (b.verSel ? b : { ...b, verSel: previo(b.entrega) })));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registros, origen]);
  const ponerBloque = (e: string, cambio: Partial<Bloque>) => setBloques((bs) => bs.map((b) => (b.entrega === e ? { ...b, ...cambio } : b)));
  const ponerRenglon = (e: string, i: number, cambio: Partial<Renglon>) =>
    setBloques((bs) => bs.map((b) => (b.entrega === e ? { ...b, renglones: b.renglones.map((r, j) => (j === i ? { ...r, ...cambio } : r)) } : b)));
  const verDe = (b: Bloque) => mayus(b.verSel === OTRO ? b.verNuevo : b.verSel);

  const [texto, setTexto] = useState("De acuerdo a lo facturado vs lo recibido se identifica la siguiente inconsistencia.");
  const [pie, setPie] = useState("Pendiente por ingreso");
  const [trabajando, setTrabajando] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    caja.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !trabajando) cerrar() };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [trabajando, cerrar]);

  const van = bloques.filter((b) => b.va);
  const malo = (r: Renglon) => { const v = leerNumero(r.fisico); return v == null || !Number.isFinite(v) || v < 0 };
  const pendiente = !origen ? "Escoge el origen."
    : !van.length ? "Marca al menos una entrega."
    : (() => {
      for (const b of van) {
        const rs = b.renglones.filter((r) => r.va);
        if (!verDe(b)) return `Falta el verificador de la entrega ${b.entrega}.`;
        if (!b.placa.trim()) return `Falta la placa de la entrega ${b.entrega}.`;
        if (!rs.length) return `Marca al menos un material de la entrega ${b.entrega}.`;
        const sin = rs.filter(malo);
        if (sin.length) return `Falta la cantidad física de ${sin.map((r) => r.f.material).join(", ")} (entrega ${b.entrega}).`;
      }
      return !origenTxt.trim() ? "Falta el origen." : null;
    })();

  const para = correo.para_nov ?? [], cc = (correo.cc_nov ?? []).filter((x) => !para.some((y) => y.toLowerCase() === x.toLowerCase()));
  const asunto = `NOVEDAD ${origenTxt}`.trim();
  const aHtml = (b: Bloque): BloqueHtml => ({
    fecha: dmy(b.fecha), verificador: verDe(b) || "—", placa: b.placa.trim() || "—", origen: origenTxt || "—", entrega: b.entrega,
    filas: b.renglones.filter((r) => r.va).map((r) => ({ cod: r.f.material, desc: r.f.descripcion ?? "", fac: Number(r.f.cantidad) || 0, fis: leerNumero(r.fisico) ?? 0 })),
  });

  async function armar(abrir: boolean) {
    if (pendiente) { avisar.mal(pendiente); return }
    setTrabajando(true);
    /* Lo físico que se puso o cambió aquí queda guardado como la cantidad real (igual que en la tabla). */
    if (puedeEditar) for (const b of van) for (const r of b.renglones.filter((x) => x.va)) {
      if (leerNumero(r.fisico) !== (r.f.cantidad_real ?? null)) await guardarReal(r.f, r.fisico);
    }
    const bh = van.map(aHtml);
    const html = htmlCorreo({ saludo: correo.saludo ?? "Buenas,", texto, pie, bloques: bh });
    const copio = copiar(`<div style="font-family:Calibri,'Segoe UI',Arial,sans-serif;color:#111">${html}</div>`);
    /* EL REGISTRO PARA EL RANKING: uno por entrega (si se vuelve a armar, se actualiza). */
    const { error } = await createClient().from("tr_nov_correos").upsert(van.map((b, k) => ({
      entrega: b.entrega, fecha: b.fecha || null, verificador: verDe(b), placa: b.placa.trim(), origen: origenTxt, factura: b.factura,
      renglones: bh[k].filas, diferencia: bh[k].filas.reduce((a, x) => a + (x.fis - x.fac), 0),
    })), { onConflict: "entrega" });
    setTrabajando(false);
    if (error) avisar.mal(/tr_nov_correos|schema cache|does not exist/i.test(error.message)
      ? "La tabla quedó copiada, pero los verificadores no se guardaron: falta correr TRANSITOS-correo-entrega.sql en Supabase."
      : `La tabla quedó copiada, pero los verificadores no se guardaron: ${error.message}`);
    if (abrir) {
      const qs = [cc.length ? `cc=${cc.map(encodeURIComponent).join(";")}` : "", `subject=${encodeURIComponent(asunto)}`].filter(Boolean).join("&");
      window.location.href = `mailto:${para.map(encodeURIComponent).join(";")}?${qs}`;
    }
    if (copio) avisar.bien(`${abrir ? `Correo abierto («${asunto}») y la` : "La"} tabla copiada (${van.length} entrega${van.length === 1 ? "" : "s"}): pégala con Ctrl+V.`);
    else avisar.mal("No se pudo copiar la tabla. Intenta otra vez.");
    if (!error) cerrar();
  }

  const vista = van.length ? htmlCorreo({ saludo: correo.saludo ?? "Buenas,", texto, pie, bloques: van.map(aHtml).filter((b) => b.filas.length) }) : "";

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="nv-ce-t" onClick={(e) => { if (e.target === e.currentTarget && !trabajando) cerrar() }}>
      <div className="cf-caja tr-toolbox nv-cm nv-ce" ref={caja} tabIndex={-1}>
        <p className="tr-tb-ojo">NOVEDADES · CORREO POR ORIGEN</p>
        <h2 id="nv-ce-t">{origen ? `${origen}: ${van.length} de ${bloques.length} entrega${bloques.length === 1 ? "" : "s"}` : "Escoge el origen"}</h2>

        <div className="nv-cm-grilla">
          <div className="tr-tb-campo nv-ce-ancho"><span>Origen</span>
            <Selector valor={origen} onCambiar={setOrigen} opciones={opOrigen} vacio="Escoger…" ariaLabel="Origen" buscar /></div>
          <label className="tr-tb-campo"><span>Origen en el correo</span>
            <input className="tr-campo" value={origenTxt} onChange={(e) => setOrigenTxt(e.target.value.toUpperCase())} disabled={!origen} /></label>
          <div className="tr-tb-campo"><span>Asunto</span><output className="tr-campo nv-cm-solo">{origen ? asunto : "—"}</output></div>
        </div>

        {bloques.length > 1 && (
          <div className="nv-ce-entregas" role="group" aria-label="Entregas que van en el correo">
            {bloques.map((b) => (
              <label key={b.entrega} className={"nv-ce-chip" + (b.va ? " on" : "")}>
                <input type="checkbox" checked={b.va} onChange={(e) => ponerBloque(b.entrega, { va: e.target.checked })} />
                <b>{b.entrega}</b> <small>{b.placa || "sin placa"} · {dmy(b.fecha).slice(0, 5)}</small>
              </label>
            ))}
          </div>
        )}

        {van.map((b) => (
          <section key={b.entrega} className="nv-ce-bloque" aria-label={`Entrega ${b.entrega}`}>
            <div className="nv-ce-cab">
              <b className="nv-ce-num">Entrega {b.entrega}</b>
              <label className="tr-tb-campo"><span>Fecha</span>
                <input className="tr-campo" type="date" value={b.fecha} onChange={(e) => ponerBloque(b.entrega, { fecha: e.target.value })} /></label>
              <label className="tr-tb-campo"><span>Placa</span>
                <input className="tr-campo" value={b.placa} onChange={(e) => ponerBloque(b.entrega, { placa: e.target.value.toUpperCase() })} placeholder="Sale de tránsitos" /></label>
              <div className="tr-tb-campo nv-ce-ver"><span>Verificador</span>
                <Selector valor={b.verSel} onCambiar={(v) => ponerBloque(b.entrega, { verSel: v })} opciones={opVer} vacio={registros === null ? "Cargando…" : "Escoger…"} ariaLabel={`Verificador de la entrega ${b.entrega}`} buscar /></div>
              {b.verSel === OTRO && (
                <label className="tr-tb-campo nv-ce-ver"><span>Nombre del verificador</span>
                  <input className="tr-campo" value={b.verNuevo} onChange={(e) => ponerBloque(b.entrega, { verNuevo: e.target.value })} placeholder="Ej. ARCELIO JIMÉNEZ" autoFocus /></label>
              )}
            </div>
            <div className="nv-cm-tabla nv-ce-tabla">
              <table>
                <thead><tr><th aria-label="Va en el correo" /><th>COD</th><th>Descripción</th><th className="n">Facturado</th><th className="n">Físico</th><th className="n">Diferencia</th></tr></thead>
                <tbody>
                  {b.renglones.map((r, i) => {
                    const v = leerNumero(r.fisico), d = v == null || !Number.isFinite(v) ? null : v - (Number(r.f.cantidad) || 0);
                    return (
                      <tr key={llave(r.f)} className={(r.va && malo(r) ? "mal " : "") + (r.va ? "" : "fuera")}>
                        <td className="chk"><input type="checkbox" checked={r.va} aria-label={`Incluir ${r.f.material} en el correo`} onChange={(e) => ponerRenglon(b.entrega, i, { va: e.target.checked })} /></td>
                        <td><b>{r.f.material}</b></td>
                        <td>{r.f.descripcion}{r.f.manual && <small className="nv-ce-sinfac"> · sin facturar</small>}</td>
                        <td className="n">{nf.format(Number(r.f.cantidad) || 0)}</td>
                        <td className="n"><input inputMode="decimal" value={r.fisico} placeholder="¿Cuánto llegó?" disabled={!puedeEditar} aria-label={`Cantidad física de ${r.f.material}`}
                                                 onChange={(e) => ponerRenglon(b.entrega, i, { fisico: e.target.value, va: true })} /></td>
                        <td className={"n " + (d ? "dif" : d === 0 ? "ok" : "")}>{d == null ? "—" : <b>{nf.format(d)}</b>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))}

        {van.length > 0 && (
          <div className="nv-ce-textos">
            <label className="tr-tb-campo"><span>Texto antes de la tabla</span>
              <input className="tr-campo" value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
            <label className="tr-tb-campo"><span>Debajo de la tabla</span>
              <input className="tr-campo" value={pie} onChange={(e) => setPie(e.target.value)} /></label>
          </div>
        )}

        {vista && (
          <details className="nv-ce-vista">
            <summary>Ver cómo queda el correo</summary>
            <div dangerouslySetInnerHTML={{ __html: vista }} />
          </details>
        )}

        {ranking.length > 0 && (
          <details className="nv-ce-vista">
            <summary>Ranking de verificadores · {registros?.length ?? 0} correo{registros?.length === 1 ? "" : "s"}</summary>
            <ol className="nv-ce-rank">
              {ranking.map(([v, n]) => <li key={v}><span>{v}</span><b>{n}</b></li>)}
            </ol>
          </details>
        )}

        {falta && <p className="tr-cc-mal">Para guardar los verificadores y el ranking falta correr <b>TRANSITOS-correo-entrega.sql</b> en Supabase. La tabla sí se puede copiar.</p>}
        {origen && pendiente && <p className="tr-cc-mal">{pendiente}</p>}

        <div className="cf-botones">
          <button type="button" className="cf-btn plano" onClick={cerrar} disabled={trabajando}>Cancelar</button>
          <button type="button" className="cf-btn plano" onClick={() => armar(false)} disabled={trabajando || !!pendiente}>Copiar la tabla</button>
          <button type="button" className="cf-btn" onClick={() => armar(true)} disabled={trabajando || !!pendiente}
                  title={`Para: ${para.join("; ") || "— (ponlo en «Qué sale aquí»)"}${cc.length ? ` · CC: ${cc.join("; ")}` : ""}`}>
            {trabajando ? "Armando…" : "Copiar y abrir el correo"}
          </button>
        </div>
      </div>
    </div>
  );
}
