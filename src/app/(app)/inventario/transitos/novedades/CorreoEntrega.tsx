"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Selector, type OpcionSel } from "@/components/Selector";
import type { CorreoTr, Transito } from "@/modulos/transitos/datos";

/**
 * NOVEDADES · EL CORREO DE UNA ENTREGA.
 *
 * «Me toca enviar correo: que pueda seleccionar la entrega, me arme la tablita en un toolbox y me pida lo que falte,
 *  el verificador, para llevar el ranking. El origen y la placa los puedes obtener tú mismo de los tránsitos.»
 *
 * Se escoge la entrega y sale sola la tabla del correo de siempre (Fecha · Verificador · Placa · Origen · No. Entrega a
 * la izquierda; COD · Descripción · Cant. facturación · Cant. físico · Diferencia por material). Fecha, placa, origen y
 * lo facturado vienen de tránsitos; lo físico, de la cantidad real (aquí mismo se completa lo que falte y queda guardado
 * en la tabla). Solo se pide el verificador. Al copiar, el correo queda registrado (uno por entrega) y de ahí sale el
 * ranking de verificadores.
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

type Registro = { entrega: string; verificador: string; creado_en: string };
type Renglon = { f: Transito; fisico: string; va: boolean };

/* ---------- LA TABLA DEL CORREO (estilos en línea para Outlook; cabecera ámbar y letra negra como los de tránsitos) ---------- */
const AMB = "#FFC300", NEG = "#111111";
const FUENTE = "font-family:Calibri,'Segoe UI',Arial,sans-serif;font-size:10.5pt;line-height:1.35";
function htmlCorreo(c: { saludo: string; texto: string; pie: string; fecha: string; verificador: string; placa: string; origen: string; entrega: string;
  filas: { cod: string; desc: string; fac: number; fis: number }[] }) {
  const th = (t: string) => `<th bgcolor="${AMB}" style="background:${AMB};color:${NEG};padding:6px 11px;${FUENTE};font-size:9.5pt;font-weight:bold;text-align:center;border:1px solid ${NEG};white-space:nowrap">${esc(t)}</th>`;
  const td = (v: unknown, al = "center", b = false, css = "", extra = "") => `<td${extra} style="padding:5px 11px;${FUENTE};text-align:${al};vertical-align:middle;border:1px solid #9A9A9A;white-space:nowrap;color:${NEG}${b ? ";font-weight:bold" : ""};${css}">${esc(v)}</td>`;
  const n = Math.max(1, c.filas.length), rs = ` rowspan="${n}"`;
  const cuerpo = c.filas.map((r, i) => {
    const d = r.fis - r.fac;
    const izq = i === 0 ? td(c.fecha, "center", false, "", rs) + td(c.verificador, "center", true, "", rs) + td(c.placa, "center", false, "", rs)
      + td(c.origen, "center", true, "", rs) + td(c.entrega, "center", true, "", rs) : "";
    return `<tr>${izq}${td(r.cod, "center", true)}${td(r.desc, "left")}${td(nf.format(r.fac), "right")}${td(nf.format(r.fis), "right")}`
      + `${td(nf.format(d), "right", true, d ? "background:#FBDDE0;color:#B0001E" : "background:#DDF2E5;color:#0B6B3A")}</tr>`;
  }).join("");
  return (c.saludo.trim() ? `<p style="margin:0 0 8px;${FUENTE};font-size:11pt">${esc(c.saludo.trim())}</p>` : "")
    + (c.texto.trim() ? `<p style="margin:0 0 8px;${FUENTE};font-size:11pt">${esc(c.texto.trim())}</p>` : "")
    + `<table style="border-collapse:collapse;border:1.5px solid ${NEG};margin:0 0 10px"><tr>${th("Fecha")}${th("Verificador")}${th("Placa")}${th("Origen")}${th("No. Entrega")}`
    + `${th("COD")}${th("Descripción")}${th("Cant. Facturación")}${th("Cant. Físico")}${th("Diferencia")}</tr>${cuerpo}</table>`
    + (c.pie.trim() ? `<p style="margin:6px 0 0;${FUENTE};font-size:11pt;font-weight:bold">${esc(c.pie.trim())}</p>` : "")
    + `<p style="font:11pt Calibri,Arial,sans-serif;margin:0">&nbsp;</p>`;
}

export function CorreoEntrega({ fuente, entregaInicial, correo, hoy, puedeEditar, copiar, guardarReal, cerrar, avisar }: {
  /** Todos los renglones (tránsitos y lo agregado a mano), con lo real que ya se puso. */
  fuente: Transito[]; entregaInicial: string | null; correo: CorreoTr; hoy: string; puedeEditar: boolean;
  copiar: (html: string) => boolean;
  /** Guarda la cantidad real de un renglón (la misma casilla de la tabla). */
  guardarReal: (f: Transito, texto: string) => Promise<void>;
  cerrar: () => void;
  avisar: { bien: (t: string) => void; mal: (t: string) => void };
}) {
  /* LAS ENTREGAS: una opción por entrega, con su origen y placa para reconocerla. */
  const porEntrega = useMemo(() => {
    const m = new Map<string, Transito[]>();
    for (const f of fuente) if (f.entrega && f.entrega !== "SIN ENTREGA") m.set(f.entrega, [...(m.get(f.entrega) ?? []), f]);
    return m;
  }, [fuente]);
  const opEntregas: OpcionSel[] = useMemo(() => [...porEntrega].map(([e, fs]) => {
    const f = fs.find((x) => !x.manual) ?? fs[0];
    return { valor: e, codigo: e, etiqueta: [f.cd ?? f.alm_origen, f.placa_entrada ?? f.placa].filter(Boolean).join(" · "), nota: `${fs.length} mat.` };
  }), [porEntrega]);

  const [entrega, setEntrega] = useState(entregaInicial && porEntrega.has(entregaInicial) ? entregaInicial : "");
  const base = useMemo(() => {
    const fs = porEntrega.get(entrega) ?? [];
    return fs.find((x) => !x.manual) ?? fs[0] ?? null;
  }, [porEntrega, entrega]);
  const [fecha, setFecha] = useState("");
  const [placa, setPlaca] = useState("");
  const [origen, setOrigen] = useState("");
  const [renglones, setRenglones] = useState<Renglon[]>([]);
  /* AL ESCOGER LA ENTREGA se llena todo solo: fecha de entrada, placa, origen y sus materiales (van los que tienen diferencia
     o les falta lo físico; los que cuadran quedan sin marcar y se pueden agregar). */
  useEffect(() => {
    const fs = porEntrega.get(entrega) ?? [];
    setFecha(base?.f_entrada ?? hoy);
    setPlaca((base?.placa_entrada ?? base?.placa ?? "").toUpperCase());
    setOrigen((base?.cd ?? base?.alm_origen ?? "").toUpperCase());
    setRenglones(fs.map((f) => ({ f, fisico: f.cantidad_real == null ? "" : nf.format(f.cantidad_real), va: f.cantidad_real == null || f.cantidad_real !== f.cantidad })));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entrega]);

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
  const previo = registros?.find((r) => r.entrega === entrega)?.verificador ?? "";
  const [verSel, setVerSel] = useState("");
  const [verNuevo, setVerNuevo] = useState("");
  useEffect(() => { setVerSel(previo); setVerNuevo("") }, [previo]);
  const opVer: OpcionSel[] = useMemo(() => [...ranking.map(([v, n]) => ({ valor: v, etiqueta: v, nota: `${n} correo${n === 1 ? "" : "s"}` })),
    { valor: OTRO, etiqueta: "＋ Otro verificador…" }], [ranking]);
  const verificador = (verSel === OTRO ? verNuevo : verSel).trim().replace(/\s+/g, " ").toUpperCase();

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

  const van = renglones.filter((r) => r.va);
  const sinFisico = van.filter((r) => { const v = leerNumero(r.fisico); return v == null || !Number.isFinite(v) || v < 0 });
  const pendiente = !entrega ? "Escoge la entrega."
    : !verificador ? "Falta el verificador."
    : !placa.trim() ? "Falta la placa."
    : !origen.trim() ? "Falta el origen."
    : !van.length ? "Marca al menos un material."
    : sinFisico.length ? `Falta la cantidad física de ${sinFisico.map((r) => r.f.material).join(", ")}.`
    : null;

  const para = correo.para_nov ?? [], cc = (correo.cc_nov ?? []).filter((x) => !para.some((y) => y.toLowerCase() === x.toLowerCase()));
  const asunto = `NOVEDAD ${origen.trim().toUpperCase()}`.trim();

  async function armar(abrir: boolean) {
    if (pendiente) { avisar.mal(pendiente); return }
    setTrabajando(true);
    /* Lo físico que se puso o cambió aquí queda guardado como la cantidad real (igual que en la tabla). */
    for (const r of van) {
      const v = leerNumero(r.fisico);
      if (puedeEditar && v !== (r.f.cantidad_real ?? null)) await guardarReal(r.f, r.fisico);
    }
    const filas = van.map((r) => ({ cod: r.f.material, desc: r.f.descripcion ?? "", fac: Number(r.f.cantidad) || 0, fis: leerNumero(r.fisico) ?? 0 }));
    const html = htmlCorreo({ saludo: correo.saludo ?? "Buenas,", texto, pie, fecha: dmy(fecha), verificador, placa: placa.trim().toUpperCase(), origen: origen.trim().toUpperCase(), entrega, filas });
    const copio = copiar(`<div style="font-family:Calibri,'Segoe UI',Arial,sans-serif;color:#111">${html}</div>`);
    /* EL REGISTRO PARA EL RANKING: uno por entrega (si se vuelve a armar, se actualiza). */
    const { error } = await createClient().from("tr_nov_correos").upsert({
      entrega, fecha: fecha || null, verificador, placa: placa.trim().toUpperCase(), origen: origen.trim().toUpperCase(), factura: base?.factura ?? null,
      renglones: filas, diferencia: filas.reduce((a, x) => a + (x.fis - x.fac), 0),
    }, { onConflict: "entrega" });
    setTrabajando(false);
    if (error) avisar.mal(/tr_nov_correos|schema cache|does not exist/i.test(error.message)
      ? "La tabla quedó copiada, pero el verificador no se guardó: falta correr TRANSITOS-correo-entrega.sql en Supabase."
      : `La tabla quedó copiada, pero el verificador no se guardó: ${error.message}`);
    if (abrir) {
      const qs = [cc.length ? `cc=${cc.map(encodeURIComponent).join(";")}` : "", `subject=${encodeURIComponent(asunto)}`].filter(Boolean).join("&");
      window.location.href = `mailto:${para.map(encodeURIComponent).join(";")}?${qs}`;
    }
    if (copio) avisar.bien(abrir ? `Correo abierto («${asunto}») y la tabla copiada: pégala con Ctrl+V.` : "Tabla copiada: pégala con Ctrl+V en el correo.");
    else avisar.mal("No se pudo copiar la tabla. Intenta otra vez.");
    if (!error) cerrar();
  }

  const vista = entrega && van.length ? htmlCorreo({ saludo: correo.saludo ?? "Buenas,", texto, pie, fecha: dmy(fecha), verificador: verificador || "—",
    placa: placa.trim().toUpperCase() || "—", origen: origen.trim().toUpperCase() || "—", entrega,
    filas: van.map((r) => ({ cod: r.f.material, desc: r.f.descripcion ?? "", fac: Number(r.f.cantidad) || 0, fis: leerNumero(r.fisico) ?? 0 })) }) : "";

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="nv-ce-t" onClick={(e) => { if (e.target === e.currentTarget && !trabajando) cerrar() }}>
      <div className="cf-caja tr-toolbox nv-cm nv-ce" ref={caja} tabIndex={-1}>
        <p className="tr-tb-ojo">NOVEDADES · CORREO DE UNA ENTREGA</p>
        <h2 id="nv-ce-t">{entrega ? `Entrega ${entrega}` : "Escoge la entrega"}</h2>

        <div className="nv-cm-grilla">
          <div className="tr-tb-campo nv-ce-ancho"><span>Entrega</span>
            <Selector valor={entrega} onCambiar={setEntrega} opciones={opEntregas} vacio="Escoger…" ariaLabel="Entrega" buscar /></div>
          <div className="tr-tb-campo nv-ce-ancho"><span>Verificador</span>
            <Selector valor={verSel} onCambiar={setVerSel} opciones={opVer} vacio={registros === null ? "Cargando…" : "Escoger…"} ariaLabel="Verificador" buscar /></div>
          {verSel === OTRO && (
            <label className="tr-tb-campo nv-ce-ancho"><span>Nombre del verificador</span>
              <input className="tr-campo" value={verNuevo} onChange={(e) => setVerNuevo(e.target.value)} placeholder="Ej. ARCELIO JIMÉNEZ" autoFocus /></label>
          )}
          <label className="tr-tb-campo"><span>Fecha</span>
            <input className="tr-campo" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={!entrega} /></label>
          <label className="tr-tb-campo"><span>Placa</span>
            <input className="tr-campo" value={placa} onChange={(e) => setPlaca(e.target.value.toUpperCase())} disabled={!entrega} placeholder="Sale de tránsitos" /></label>
          <label className="tr-tb-campo"><span>Origen</span>
            <input className="tr-campo" value={origen} onChange={(e) => setOrigen(e.target.value.toUpperCase())} disabled={!entrega} placeholder="Sale de tránsitos" /></label>
          <div className="tr-tb-campo"><span>Asunto</span><output className="tr-campo nv-cm-solo">{entrega ? asunto : "—"}</output></div>
        </div>

        {entrega && (
          <div className="nv-cm-tabla nv-ce-tabla">
            <table>
              <thead><tr><th aria-label="Va en el correo" /><th>COD</th><th>Descripción</th><th className="n">Facturado</th><th className="n">Físico</th><th className="n">Diferencia</th></tr></thead>
              <tbody>
                {renglones.map((r, i) => {
                  const v = leerNumero(r.fisico), d = v == null || !Number.isFinite(v) ? null : v - (Number(r.f.cantidad) || 0);
                  const mala = r.va && sinFisico.includes(r);
                  return (
                    <tr key={llave(r.f)} className={(mala ? "mal " : "") + (r.va ? "" : "fuera")}>
                      <td className="chk"><input type="checkbox" checked={r.va} aria-label={`Incluir ${r.f.material} en el correo`}
                                                 onChange={(e) => setRenglones((rs) => rs.map((x, j) => j === i ? { ...x, va: e.target.checked } : x))} /></td>
                      <td><b>{r.f.material}</b></td>
                      <td>{r.f.descripcion}{r.f.manual && <small className="nv-ce-sinfac"> · sin facturar</small>}</td>
                      <td className="n">{nf.format(Number(r.f.cantidad) || 0)}</td>
                      <td className="n"><input inputMode="decimal" value={r.fisico} placeholder="¿Cuánto llegó?" disabled={!puedeEditar}
                                               aria-label={`Cantidad física de ${r.f.material}`}
                                               onChange={(e) => { const t = e.target.value; setRenglones((rs) => rs.map((x, j) => j === i ? { ...x, fisico: t, va: true } : x)) }} /></td>
                      <td className={"n " + (d ? "dif" : d === 0 ? "ok" : "")}>{d == null ? "—" : <b>{nf.format(d)}</b>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {entrega && (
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

        {falta && <p className="tr-cc-mal">Para guardar el verificador y el ranking falta correr <b>TRANSITOS-correo-entrega.sql</b> en Supabase. La tabla sí se puede copiar.</p>}
        {entrega && pendiente && <p className="tr-cc-mal">{pendiente}</p>}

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
