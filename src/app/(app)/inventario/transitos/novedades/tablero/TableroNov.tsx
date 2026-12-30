"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Calendario, aTexto, partes, type Atajo } from "@/components/CalendarioRango";
import { Selector, type OpcionSel } from "@/components/Selector";
import { causalDe, cuentas, diaDe, origenDe, type FilaHist } from "@/modulos/transitos/historial-cuentas";
import { dias, selloDataUrl, svgPareto, svgParetoV, svgSemanas, svgTablero, svgAPng } from "@/modulos/transitos/graficas-nov";

/**
 * NOVEDADES · TABLERO.
 *
 * «Quiero otra hoja que diga Tablero, para ir llevando el ranking por CD de las novedades… gráficas de las novedades por
 *  origen, por causal, el tiempo para responder, Pareto de todo eso, y poder compartirlas.»
 *
 * Sale de tr_nov_historial: cada novedad que salió en Novedades queda guardada aunque luego se cierre y salga de la ZLTIC.
 * Arriba los filtros (período, origen, abiertas/cerradas); las fichas; los Pareto; el tiempo para cerrar por origen; el
 * ranking por origen y la semana a semana. Se comparte como foto (WhatsApp) o en Excel.
 */

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const masDias = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function Avisos({ texto, tipo }: { texto: string; tipo: "bien" | "mal" }) {
  return <div className={`tb-aviso ${tipo}`} role="status">{texto}</div>;
}

export function TableroNov({ filas, falta, hoy }: { filas: FilaHist[]; falta: boolean; hoy: string }) {
  /* EL PERÍODO, con el calendario de siempre (CalendarioRango): por defecto todo el historial; «Hoy» muestra cómo quedó hoy. */
  const minF = useMemo(() => filas.reduce((m, f) => { const d = diaDe(f); return d < m ? d : m }, hoy), [filas, hoy]);
  const [desde, setDesde] = useState(minF);
  const [hasta, setHasta] = useState(hoy);
  const marcados = useMemo(() => new Set(filas.map(diaDe)), [filas]);
  const atajos: Atajo[] = useMemo(() => {
    const { a, m } = partes(hoy), am = m === 0 ? a - 1 : a, mm = m === 0 ? 11 : m - 1;
    return [
      { t: "Hoy", d: () => [hoy, hoy] }, { t: "Ayer", d: () => [masDias(hoy, -1), masDias(hoy, -1)] },
      { t: "Últimos 7 días", d: () => [masDias(hoy, -6), hoy] }, { t: "Este mes", d: () => [aTexto(a, m, 1), hoy] },
      { t: "Mes pasado", d: () => [aTexto(am, mm, 1), aTexto(am, mm, new Date(Date.UTC(am, mm + 1, 0)).getUTCDate())] },
      { t: "Últimos 30 días", d: () => [masDias(hoy, -29), hoy] }, { t: "Todo el historial", d: () => [minF, hoy] },
    ];
  }, [hoy, minF]);
  const [origen, setOrigen] = useState("");
  const [estado, setEstado] = useState<"" | "abiertas" | "cerradas">("");
  const [causal, setCausal] = useState("");
  const [aviso, setAviso] = useState<{ texto: string; tipo: "bien" | "mal" } | null>(null);
  const [trabajando, setTrabajando] = useState<"" | "foto" | "excel">("");
  const decir = (texto: string, tipo: "bien" | "mal" = "bien") => { setAviso({ texto, tipo }); setTimeout(() => setAviso(null), 4500) };

  const todo = desde <= minF && hasta >= hoy;
  const delPeriodo = useMemo(() => filas.filter((f) => { const d = diaDe(f); return d >= desde && d <= hasta }), [filas, desde, hasta]);
  const opOrigen: OpcionSel[] = useMemo(() => {
    const m = new Map<string, number>(); for (const f of delPeriodo) m.set(origenDe(f), (m.get(origenDe(f)) ?? 0) + 1);
    return [{ valor: "", etiqueta: "Todos los orígenes" }, ...[...m].sort((a, b) => a[0].localeCompare(b[0], "es")).map(([o, n]) => ({ valor: o, etiqueta: o, nota: `${n}` }))];
  }, [delPeriodo]);
  const opCausal: OpcionSel[] = useMemo(() => {
    const m = new Map<string, number>(); for (const f of delPeriodo) m.set(causalDe(f), (m.get(causalDe(f)) ?? 0) + 1);
    return [{ valor: "", etiqueta: "Todas las causales" }, ...[...m].sort((a, b) => b[1] - a[1]).map(([o, n]) => ({ valor: o, etiqueta: o, nota: `${n}` }))];
  }, [delPeriodo]);
  const vista = useMemo(() => delPeriodo.filter((f) =>
    (!origen || origenDe(f) === origen) && (!causal || causalDe(f) === causal)
    && (!estado || (estado === "abiertas" ? !f.cerrada_en : !!f.cerrada_en))), [delPeriodo, origen, causal, estado]);
  const ahora = useMemo(() => Date.now(), []);
  const c = useMemo(() => cuentas(vista, ahora), [vista, ahora]);

  const guardandoDesde = filas.length ? filas.reduce((m, f) => (f.primera_vez < m ? f.primera_vez : m), filas[0].primera_vez) : null;
  const subtitulo = todo ? "Todo el historial" : desde === hasta ? dmy(desde) : `${dmy(desde)} – ${dmy(hasta)}`;
  const filtro = [origen, causal, estado === "abiertas" ? "Abiertas" : estado === "cerradas" ? "Cerradas" : ""].filter(Boolean).join(" · ");
  const titulo = `Tablero de novedades${origen ? ` · ${origen}` : ""}`;

  async function copiarFoto() {
    setTrabajando("foto");
    try {
      const t = svgTablero(c, titulo, [subtitulo, filtro].filter(Boolean).join(" · "), await selloDataUrl());
      const blob = await svgAPng(t.svg, t.ancho, t.alto);
      let copio = false;
      try { if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); copio = true } } catch { copio = false }
      if (copio) decir("Foto del tablero copiada: pégala con Ctrl+V en WhatsApp.");
      else {
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `TABLERO NOVEDADES ${dmy(hoy).replace(/\//g, "-")}.png`;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        decir("Este navegador no deja copiar imágenes: la foto se descargó para adjuntarla.");
      }
    } catch (e) { decir(`No se pudo armar la foto: ${e instanceof Error ? e.message : String(e)}`, "mal") }
    finally { setTrabajando("") }
  }
  async function bajarExcel() {
    setTrabajando("excel");
    try {
      const { armarLibroTableroNov } = await import("@/modulos/transitos/libro-tablero-nov");
      const blob = await armarLibroTableroNov({ filas: vista, c, periodo: subtitulo, filtro });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `TABLERO NOVEDADES ${dmy(hoy).replace(/\//g, "-")}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) { decir(`No se pudo armar el Excel: ${e instanceof Error ? e.message : String(e)}`, "mal") }
    finally { setTrabajando("") }
  }

  const ANCHO = 560;
  const g = {
    origen: svgParetoV(c.origen, { ancho: ANCHO, unidad: "entregas" }),
    causal: svgParetoV(c.causal, { ancho: ANCHO, unidad: "renglones" }),
    material: svgParetoV(c.material, { ancho: ANCHO, unidad: "renglones" }),
    tiempo: svgPareto(c.tiempo, { ancho: ANCHO, unidad: "días", fmt: (v) => nf1.format(v), acumulado: false }),
    semanas: svgSemanas(c.semanas, { ancho: 1160, alto: 170 }),
  };

  return (
    <>
      {aviso && <Avisos {...aviso} />}
      <nav className="nv-pestanas" aria-label="Novedades">
        <Link href="/inventario/transitos/novedades">Novedades</Link>
        <Link href="/inventario/transitos/novedades/tablero" aria-current="page" className="on">Tablero</Link>
      </nav>
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · TRÁNSITOS · NOVEDADES · TABLERO</p>
          <h1>{titulo}</h1>
          <p className="sub">Todo lo que salió en Novedades, también lo ya cerrado: ranking por origen, Pareto y tiempo para responder.{guardandoDesde ? ` Guardando desde el ${dmy(new Date(Date.parse(guardandoDesde) - 5 * 3_600_000).toISOString().slice(0, 10))}.` : ""}</p>
        </div>
        <div className="tr-rs-acciones">
          <button type="button" className="tr-ico" onClick={copiarFoto} disabled={!!trabajando || !vista.length}
                  title="Copiar el tablero como foto (con los filtros puestos) para pegarlo en WhatsApp" aria-label="Copiar el tablero como foto">
            <svg viewBox="0 0 24 24" aria-hidden><path d="M3 8h4l2-3h6l2 3h4v11H3z" /><circle cx="12" cy="13" r="3.6" /></svg>
          </button>
          <button type="button" className="tr-ico" onClick={bajarExcel} disabled={!!trabajando || !vista.length} title="Bajar el tablero en Excel" aria-label="Bajar el tablero en Excel">
            <svg viewBox="0 0 24 24" aria-hidden><path d="M5 3h10l4 4v14H5z" /><path d="M9 11l6 6M15 11l-6 6" /></svg>
          </button>
        </div>
      </section>

      {falta ? (
        <section className="tb-falta">
          <h2>Falta un paso en Supabase</h2>
          <p>Corre <b>TRANSITOS-novedades-historial.sql</b> en el editor de SQL. Desde ese momento, cada novedad que salga en Novedades queda guardada para el tablero, aunque después se cierre.</p>
        </section>
      ) : (
        <>
          <div className="tb-filtros">
            <div className="tb-f tb-cal"><Calendario desde={desde} hasta={hasta} minF={minF} maxF={hoy} atajos={atajos} marcados={marcados} flechaAntesEnMovil
              aplicar={(d, h) => { if (d) { setDesde(d); setHasta(h || d) } }} /></div>
            <div className="tb-f"><Selector valor={origen} onCambiar={setOrigen} opciones={opOrigen} vacio="Todos los orígenes" ariaLabel="Origen" buscar /></div>
            <div className="tb-f"><Selector valor={causal} onCambiar={setCausal} opciones={opCausal} vacio="Todas las causales" ariaLabel="Causal" buscar /></div>
            <div className="tb-seg" role="group" aria-label="Abiertas o cerradas">
              {([["", "Todas"], ["abiertas", "Abiertas"], ["cerradas", "Cerradas"]] as const).map(([v, t]) => (
                <button key={v} type="button" className={estado === v ? "on" : ""} aria-pressed={estado === v} onClick={() => setEstado(v)}>{t}</button>
              ))}
            </div>
            <span className="tb-cuenta">{nf.format(vista.length)} renglones · {subtitulo}</span>
          </div>

          <div className="tb-fichas">
            <div className="tb-ficha"><span>NOVEDADES</span><b>{nf.format(c.renglones)}</b><small>{nf.format(c.entregas)} entregas</small></div>
            <div className={"tb-ficha" + (c.conDif ? " roja" : "")}><span>CON DIFERENCIA</span><b>{nf.format(c.conDif)}</b><small>lo que llegó no es lo facturado</small></div>
            <div className="tb-ficha"><span>ABIERTAS</span><b>{nf.format(c.abiertas)}</b><small>{nf.format(c.cerradas)} cerradas</small></div>
            <div className="tb-ficha"><span>DÍAS PARA CERRAR</span><b>{dias(c.diasCierre)}</b><small>promedio, desde la entrada</small></div>
            <div className="tb-ficha"><span>DÍAS AL CORREO</span><b>{dias(c.diasCorreo)}</b><small>promedio, desde la entrada</small></div>
            <div className="tb-ficha"><span>EDAD DE LO ABIERTO</span><b>{dias(c.edadAbiertas)}</b><small>promedio, hoy</small></div>
          </div>

          {!vista.length ? <p className="tb-vacio">No hay novedades con estos filtros.</p> : (
            <>
              <div className="tb-rejilla">
                <section className="tb-tarjeta"><header><h2>Pareto por origen</h2><span>entregas (documentos) con novedad</span></header><div className="tb-svg" dangerouslySetInnerHTML={{ __html: g.origen.svg }} /></section>
                <section className="tb-tarjeta"><header><h2>Pareto por causal</h2><span>renglones con novedad</span></header><div className="tb-svg" dangerouslySetInnerHTML={{ __html: g.causal.svg }} /></section>
                <section className="tb-tarjeta"><header><h2>Pareto por material</h2><span>renglones con novedad</span></header><div className="tb-svg" dangerouslySetInnerHTML={{ __html: g.material.svg }} /></section>
                <section className="tb-tarjeta"><header><h2>Tiempo para cerrar, por origen</h2><span>días promedio desde la entrada</span></header>
                  {c.tiempo.length ? <div className="tb-svg" dangerouslySetInnerHTML={{ __html: g.tiempo.svg }} /> : <p className="tb-vacio">Todavía no se ha cerrado ninguna en este período.</p>}</section>
              </div>
              <p className="tb-nota">Pareto: a la izquierda las cantidades y a la derecha el % acumulado (el total y el 100 % caen en la misma raya); encima de cada columna la cantidad y dentro su %; la raya roja marca el 80 % y en ámbar va lo que lo suma. Los días se cuentan desde la entrada del camión.</p>

              <section className="tb-tarjeta ancha">
                <header><h2>Ranking por origen</h2><span>de más a menos entregas (documentos) con novedad</span></header>
                <div className="tb-tabla">
                  <table>
                    <thead><tr><th>#</th><th>Origen</th><th className="n">Entregas</th><th className="n">Renglones</th><th className="n">Con dif.</th><th className="n">Faltante</th><th className="n">Sobrante</th><th className="n">Abiertas</th><th className="n">Días a cerrar</th><th className="n">Días al correo</th></tr></thead>
                    <tbody>
                      {c.ranking.map((x, i) => (
                        <tr key={x.origen} className={origen === x.origen ? "on" : ""} onClick={() => setOrigen(origen === x.origen ? "" : x.origen)} title="Ver solo este origen">
                          <td>{i + 1}</td><td><b>{x.origen}</b></td><td className="n">{nf.format(x.entregas)}</td><td className="n"><b>{nf.format(x.renglones)}</b></td>
                          <td className="n">{nf.format(x.conDif)}</td><td className={"n" + (x.faltante ? " rojo" : "")}>{nf.format(x.faltante)}</td><td className="n">{nf.format(x.sobrante)}</td>
                          <td className="n">{nf.format(x.abiertas)}</td><td className="n">{dias(x.diasCierre)}</td><td className="n">{dias(x.diasCorreo)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="tb-tarjeta ancha">
                <header><h2>Novedades por semana de entrada</h2><span>renglones · la semana actual en ámbar</span></header>
                <div className="tb-svg" dangerouslySetInnerHTML={{ __html: g.semanas.svg }} />
              </section>
            </>
          )}
        </>
      )}
    </>
  );
}
