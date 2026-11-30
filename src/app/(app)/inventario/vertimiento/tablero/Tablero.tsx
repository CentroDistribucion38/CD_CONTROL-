"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { traducirError } from "@/lib/errores";
import { BotonesVert } from "./BotonesVert";
import type { DatosInformeVert } from "@/modulos/vertimiento/foto";
import type { EntradaVert, PendienteVert, UbicacionVert, VertidoVert } from "@/modulos/vertimiento/datos";

/**
 * VERTIMIENTO · TABLERO — en la gama del tablero de casco: oro oscuro, ámbar, durazno y grafito, con los porcentajes
 * escritos en cada parte (nada de adivinar a qué corresponde cada color).
 *
 *  · HL pendiente, cuánto va y CUÁNDO TERMINA al ritmo de los últimos 7 días.
 *  · La curva del pendiente día a día y la proyección punteada hasta cero.
 *  · Por ubicación: de dónde viene lo que falta (el almacén del inventario inicial y de la baja, en proporción).
 *  · Por familia, y la productividad por turno del CD (HL vertido por día y turno).
 */

const ORO = "#B58200", AMBAR = "#FFC300", DURAZNO = "#FFDCA3", GRAFITO = "#3B3B3B";
const PALETA = [ORO, AMBAR, GRAFITO, DURAZNO, "#7A5A12", "#9A9A9A"];
const TURNO_COLOR: Record<number, string> = { 1: AMBAR, 2: ORO, 3: GRAFITO };
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const dia = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "short" }).replace(".", "");
const masDias = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) };
const entre = (a: string, b: string) => Math.round((new Date(b + "T12:00:00").getTime() - new Date(a + "T12:00:00").getTime()) / 86400000);

export function Tablero({ pendiente, vertidos, entradas, ubicaciones, hoy, error }: {
  pendiente: PendienteVert[]; vertidos: VertidoVert[]; entradas: EntradaVert[]; ubicaciones: UbicacionVert[] | null; hoy: string; error: string | null;
}) {
  const hlDe = useMemo(() => new Map(pendiente.map((p) => [p.sku, p.hl_caja ?? 0])), [pendiente]);

  /* ---------- LAS CIFRAS ---------- */
  const tot = useMemo(() => pendiente.reduce((t, p) => {
    const hc = p.hl_caja ?? 0;
    t.inicial += p.inicial * hc; t.bajas += p.bajas * hc; t.pend += p.pendiente * hc; t.pendCj += p.pendiente;
    t.vert += (p.vertido - p.de_mas) * hc; t.mas += p.de_mas;
    return t;
  }, { inicial: 0, bajas: 0, pend: 0, pendCj: 0, vert: 0, mas: 0 }), [pendiente]);
  const entro = tot.inicial + tot.bajas;
  const pct = entro > 0 ? Math.max(0, Math.min(1, 1 - tot.pend / entro)) : 0;

  /* EL RITMO: HL vertido (lo que de verdad bajó el pendiente) en los últimos 7 días, por día. */
  const hlEfectivo = (v: VertidoVert) => (v.hl ?? 0) * (v.cajas > 0 ? (v.cajas - v.de_mas) / v.cajas : 0);
  const ritmo = useMemo(() => {
    const desde = masDias(hoy, -6);
    return vertidos.filter((v) => v.fecha >= desde && v.fecha <= hoy).reduce((t, v) => t + hlEfectivo(v), 0) / 7;
  }, [vertidos, hoy]);
  const diasFin = ritmo > 0 && tot.pend > 0 ? Math.ceil(tot.pend / ritmo) : null;
  const fin = diasFin != null ? masDias(hoy, diasFin) : null;

  /* ---------- LA CURVA: el pendiente de cada día, SKU por SKU (como la vista: un SKU no baja de cero). ---------- */
  const curva = useMemo(() => {
    if (!entradas.length) return [] as { f: string; v: number }[];
    const primero = entradas.reduce((m, e) => (e.fecha < m ? e.fecha : m), hoy);
    const n = Math.min(entre(primero, hoy), 180);
    const ini = masDias(hoy, -n);
    const ent = new Map<string, Map<string, number>>();  // sku → día → cajas
    const ver = new Map<string, Map<string, number>>();
    const sumar = (m: Map<string, Map<string, number>>, sku: string, f: string, c: number) => {
      const x = m.get(sku) ?? new Map<string, number>(); const d = f < ini ? ini : f; x.set(d, (x.get(d) ?? 0) + c); m.set(sku, x);
    };
    for (const e of entradas) if (e.destino === "pendiente") sumar(ent, e.sku, e.fecha, e.cajas);
    for (const v of vertidos) sumar(ver, v.sku, v.fecha, v.cajas - v.de_mas);
    const skus = [...new Set([...ent.keys(), ...ver.keys()])];
    const acE = new Map<string, number>(), acV = new Map<string, number>();
    const out: { f: string; v: number }[] = [];
    for (let i = 0; i <= n; i++) {
      const f = masDias(ini, i);
      let t = 0;
      for (const s of skus) {
        const e = (acE.get(s) ?? 0) + (ent.get(s)?.get(f) ?? 0); acE.set(s, e);
        const v = (acV.get(s) ?? 0) + (ver.get(s)?.get(f) ?? 0); acV.set(s, v);
        t += Math.max(e - v, 0) * (hlDe.get(s) ?? 0);
      }
      out.push({ f, v: t });
    }
    return out;
  }, [entradas, vertidos, hoy, hlDe]);

  /* ---------- POR UBICACIÓN: dónde está HOY lo que falta (lo cargado ± los traslados − lo vertido en BTS). Si todavía no
     está el SQL del traslado, se reparte el pendiente según el almacén por el que entró. ---------- */
  const ubic = useMemo(() => {
    const r = new Map<string, number>();
    if (ubicaciones) {
      for (const u of ubicaciones) r.set(u.ubicacion, (r.get(u.ubicacion) ?? 0) + u.cajas * (u.hl_caja ?? 0));
    } else {
      const peso = new Map<string, Map<string, number>>();
      for (const e of entradas) {
        if (e.destino !== "pendiente") continue;
        const m = peso.get(e.sku) ?? new Map<string, number>();
        const k = (e.almacen ?? "Sin almacén").trim().toUpperCase() || "SIN ALMACÉN";
        m.set(k, (m.get(k) ?? 0) + e.cajas); peso.set(e.sku, m);
      }
      for (const p of pendiente) {
        if (p.pendiente <= 0) continue;
        const hl = p.pendiente * (p.hl_caja ?? 0);
        const m = peso.get(p.sku);
        const total = m ? [...m.values()].reduce((a, b) => a + b, 0) : 0;
        if (!m || total <= 0) { r.set("SIN ALMACÉN", (r.get("SIN ALMACÉN") ?? 0) + hl); continue }
        for (const [k, c] of m) r.set(k, (r.get(k) ?? 0) + hl * (c / total));
      }
    }
    const lista = [...r.entries()].filter(([, v]) => v > 0.0005).sort((a, b) => b[1] - a[1]);
    const suma = lista.reduce((t, [, v]) => t + v, 0);
    /* Más de 5 ubicaciones no se leen en una dona: de la sexta en adelante van juntas. */
    const top = lista.slice(0, 5);
    const resto = lista.slice(5).reduce((t, [, v]) => t + v, 0);
    if (resto > 0) top.push(["OTRAS", resto]);
    return { lista: top.map(([k, v], i) => ({ k, v, p: suma ? v / suma : 0, c: k === "BTS" ? AMBAR : PALETA[i % PALETA.length] })), suma };
  }, [entradas, pendiente, ubicaciones]);

  const familias = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of pendiente) if (p.pendiente > 0) m.set(p.familia, (m.get(p.familia) ?? 0) + p.pendiente * (p.hl_caja ?? 0));
    const lista = [...m.entries()].sort((a, b) => b[1] - a[1]);
    const suma = lista.reduce((t, [, v]) => t + v, 0);
    return { lista: lista.slice(0, 10), resto: lista.length - 10, suma, max: lista[0]?.[1] ?? 0 };
  }, [pendiente]);

  /* ---------- PRODUCTIVIDAD POR TURNO: HL vertido por día (últimos 14) y turno. ---------- */
  const turnos = useMemo(() => {
    const dias = Array.from({ length: 14 }, (_, i) => masDias(hoy, i - 13));
    const m = new Map(dias.map((d) => [d, { 1: 0, 2: 0, 3: 0 } as Record<number, number>]));
    const porTurno: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
    for (const v of vertidos) {
      const x = m.get(v.fecha);
      if (!x) continue;
      const t = [1, 2, 3].includes(v.turno) ? v.turno : 1;
      x[t] += v.hl ?? 0; porTurno[t] += v.hl ?? 0;
    }
    const filas = dias.map((d) => ({ d, t: m.get(d)!, total: [1, 2, 3].reduce((s, k) => s + m.get(d)![k], 0) }));
    return { filas, porTurno, max: Math.max(0, ...filas.map((f) => f.total)), suma: porTurno[1] + porTurno[2] + porTurno[3] };
  }, [vertidos, hoy]);
  /* Los isotanques que se llenaron, por día y turno (los mismos 14 días). */
  const isos = useMemo(() => {
    const dias = Array.from({ length: 14 }, (_, i) => masDias(hoy, i - 13));
    const m = new Map(dias.map((d) => [d, { 1: 0, 2: 0, 3: 0 } as Record<number, number>]));
    let suma = 0;
    for (const v of vertidos) {
      const x = m.get(v.fecha);
      if (!x || !v.isotanques) continue;
      x[[1, 2, 3].includes(v.turno) ? v.turno : 1] += v.isotanques; suma += v.isotanques;
    }
    const filas = dias.map((d) => ({ d, t: m.get(d)!, total: [1, 2, 3].reduce((s, k) => s + m.get(d)![k], 0) }));
    const conDato = filas.filter((f) => f.total > 0).length;
    return { filas, suma, max: Math.max(0, ...filas.map((f) => f.total)), prom: conDato ? suma / conDato : 0 };
  }, [vertidos, hoy]);

  /* LO MISMO QUE SE VE, PARA LAS IMÁGENES Y EL INFORME (Dashboard, Detalle, PDF, Word). */
  const datos: DatosInformeVert = useMemo(() => {
    const donde = new Map<string, { bts: number; fuera: number; lugares: string[] }>();
    for (const u of ubicaciones ?? []) {
      const x = donde.get(u.sku) ?? { bts: 0, fuera: 0, lugares: [] };
      if (u.ubicacion === "BTS") x.bts += u.cajas; else { x.fuera += u.cajas; x.lugares.push(u.ubicacion) }
      donde.set(u.sku, x);
    }
    return {
      corte: hoy, pendHl: tot.pend, pendCj: tot.pendCj, skus: pendiente.filter((p) => p.pendiente > 0).length,
      inicialHl: tot.inicial, bajasHl: tot.bajas, vertidoHl: tot.vert, deMasCj: tot.mas,
      deMasAbiertos: vertidos.filter((v) => v.de_mas > 0 && !v.revisado).length,
      btsHl: ubic.lista.find((u) => u.k === "BTS")?.v ?? 0, fueraHl: ubic.lista.filter((u) => u.k !== "BTS").reduce((t, u) => t + u.v, 0),
      pct, ritmo, fin, curva, ubicaciones: ubic.lista,
      familias: familias.lista.map(([k, v]) => ({ k, v, p: familias.suma ? v / familias.suma : 0 })),
      turnos: turnos.filas, isotanques: isos.filas.map((f) => ({ d: f.d, v: f.total })),
      filas: pendiente.filter((p) => p.pendiente > 0).map((p) => {
        const w = donde.get(p.sku), entro = p.inicial + p.bajas;
        return {
          sku: p.sku, descripcion: p.descripcion, familia: p.familia, pendiente: p.pendiente,
          bts: w?.bts ?? 0, fuera: w?.fuera ?? 0, lugares: w?.lugares ?? [], hl: p.pendiente * (p.hl_caja ?? 0),
          avance: entro > 0 ? Math.max(0, Math.min(1, 1 - p.pendiente / entro)) : null, deMas: p.de_mas,
        };
      }).sort((a, b) => b.hl - a.hl || b.pendiente - a.pendiente),
    };
  }, [hoy, tot, pendiente, vertidos, ubicaciones, ubic, pct, ritmo, fin, curva, familias, turnos, isos]);

  if (!pendiente.length && !vertidos.length) {
    return (
      <>
        <section className="cabeza"><div><p className="ojo">INVENTARIO · VERTIMIENTO · TABLERO</p><h1>Todavía no hay datos</h1>
          <p className="sub">El tablero sale de lo cargado y lo vertido. Empieza en <Link href="/inventario/vertimiento/cargar">Registro</Link>.</p></div></section>
        {error && <p className="vt-aviso mal">{traducirError(error)}</p>}
      </>
    );
  }

  return (
    <div>
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · VERTIMIENTO · TABLERO</p>
          <h1>Vertimiento en BTS</h1>
          <p className="sub">Corte: {dia(hoy)} · HL con el maestro (unidades por caja × HL).</p>
        </div>
        <BotonesVert datos={datos} />
      </section>
      {error && <p className="vt-aviso mal">{traducirError(error)}</p>}

      <div className="vt-tab">
        {/* 1 · HL PENDIENTE */}
        <div className="vt-c vt-hero">
          <span className="vt-k">1 · HL pendiente por verter</span>
          <div className="v">{nf1.format(tot.pend)}<small>HL</small></div>
          <div className="s">{nf0.format(tot.pendCj)} cajas · {pendiente.filter((p) => p.pendiente > 0).length} SKU</div>
          <div className="vt-prog" role="img" aria-label={`Va ${Math.round(pct * 100)} % vertido`}><i style={{ width: `${pct * 100}%` }} /></div>
          <div className="vt-pl"><span><b>{Math.round(pct * 100)} %</b> vertido</span><span>{nf1.format(entro)} HL entraron</span></div>
          <div className="vt-cuatro">
            <div><span className="vt-k">Inventario inicial</span><b>{nf1.format(tot.inicial)}</b><small>HL</small></div>
            <div><span className="vt-k">Bajas</span><b>+{nf1.format(tot.bajas)}</b><small>HL</small></div>
            <div><span className="vt-k">Vertido</span><b>{nf1.format(tot.vert)}</b><small>HL</small></div>
            <div><span className="vt-k">De más</span><b style={{ color: tot.mas ? "#8A5A00" : undefined }}>{nf1.format(tot.mas)}</b><small>cajas, en seguimiento</small></div>
          </div>
          <div className="vt-fin">
            {tot.pend <= 0 ? <><b>Todo vertido</b>No queda pendiente.</>
              : fin ? <><b>Termina el {dia(fin)}</b>A {nf1.format(ritmo)} HL por día (ritmo de los últimos 7 días): faltan {diasFin} día{diasFin === 1 ? "" : "s"}.</>
              : <><b>Sin ritmo todavía</b>No se ha vertido nada en los últimos 7 días: no hay con qué proyectar.</>}
          </div>
        </div>

        {/* LA CURVA */}
        <div className="vt-c vt-curva">
          <span className="vt-k">El pendiente día a día</span>
          <h3>Cuánto falta y cuándo llega a cero</h3>
          <div className="vt-ley"><span><i style={{ background: ORO }} />Pendiente (HL)</span><span><i style={{ background: "transparent", borderTop: `2px dashed ${GRAFITO}`, height: 0, width: 14 }} />Proyección</span></div>
          <Curva curva={curva} hoy={hoy} ritmo={ritmo} fin={fin} />
        </div>

        {/* 2 · POR UBICACIÓN */}
        <div className="vt-c">
          <span className="vt-k">2 · Por ubicación</span>
          <h3>{ubicaciones ? "Dónde está lo que falta" : "De dónde viene lo que falta"}</h3>
          <div className="vt-ub">
            <Dona partes={ubic.lista} total={ubic.suma} />
            <ol>
              {ubic.lista.length === 0 && <li style={{ gridTemplateColumns: "1fr" }}>Nada pendiente.</li>}
              {ubic.lista.map((u) => (
                <li key={u.k}><i style={{ background: u.c }} /><b>{u.k}</b><span>{nf1.format(u.v)} HL</span><em>{Math.round(u.p * 100)} %</em></li>
              ))}
            </ol>
          </div>
        </div>

        {/* 3 · POR FAMILIA */}
        <div className="vt-c">
          <span className="vt-k">3 · Por familia</span>
          <h3>HL pendiente por familia</h3>
          {familias.lista.length === 0 && <p className="cas-nota">Nada pendiente.</p>}
          {familias.lista.map(([f, v]) => (
            <div key={f} className="vt-fam">
              <b title={f}>{f}</b>
              <span><i style={{ width: `${familias.max ? (v / familias.max) * 100 : 0}%` }} /></span>
              <span>{nf1.format(v)} · <b style={{ font: "inherit", fontWeight: 900 }}>{familias.suma ? Math.round((v / familias.suma) * 100) : 0}%</b></span>
            </div>
          ))}
          {familias.resto > 0 && <p className="cas-nota" style={{ marginTop: 6 }}>Y {familias.resto} familia{familias.resto === 1 ? "" : "s"} más.</p>}
        </div>

        {/* 4 · PRODUCTIVIDAD POR TURNO */}
        <div className="vt-c vt-turnos">
          <span className="vt-k">4 · Productividad por turno</span>
          <h3>HL vertido · últimos 14 días</h3>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, margin: "0 0 6px", fontSize: 12 }}>
            {[1, 2, 3].map((t) => (
              <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <i style={{ display: "inline-block", width: 10, height: 10, background: TURNO_COLOR[t] }} />
                Turno {t}: <b>{nf1.format(turnos.porTurno[t])} HL</b> ({turnos.suma ? Math.round((turnos.porTurno[t] / turnos.suma) * 100) : 0} %)
              </span>
            ))}
          </div>
          <Turnos filas={turnos.filas} max={turnos.max} />
        </div>

        {/* ISOTANQUES */}
        <div className="vt-c vt-isos">
          <span className="vt-k">Isotanques</span>
          <h3>Isotanques llenados · 14 días</h3>
          <div style={{ display: "flex", gap: 18, margin: "0 0 6px", fontSize: 12.5, color: "var(--fe-gris)" }}>
            <span><b style={{ font: "900 20px var(--fe-titulo)", color: "var(--fe-tinta)" }}>{nf1.format(isos.suma)}</b> en total</span>
            <span><b style={{ font: "900 20px var(--fe-titulo)", color: "var(--fe-tinta)" }}>{nf1.format(isos.prom)}</b> por día con vertimiento</span>
          </div>
          <Turnos filas={isos.filas} max={isos.max} vacio="Todavía no se han registrado isotanques" decimales />
        </div>
      </div>
    </div>
  );
}

/** El ancho real de la caja de la gráfica: el dibujo se arma a esa medida (en el celular las letras no se encogen). */
function useAncho(inicial: number): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(inicial);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}

/* ================= LAS GRÁFICAS (SVG, para que se copien y se impriman igual que se ven) ================= */

function Curva({ curva, hoy, ritmo, fin }: { curva: { f: string; v: number }[]; hoy: string; ritmo: number; fin: string | null }) {
  const [ref, W] = useAncho(720);
  if (curva.length < 1) return <p className="cas-nota">Todavía no hay inventario cargado.</p>;
  const H = W < 520 ? 220 : 260, L = 44, R = 12, T = 18, B = 30;
  const ini = curva[0].f;
  const ultimo = curva[curva.length - 1];
  /* La proyección se dibuja hasta cero, pero el eje no se estira más de 60 días después de hoy. */
  const finEje = fin ? (entre(hoy, fin) > 60 ? masDias(hoy, 60) : fin) : hoy;
  const nDias = Math.max(entre(ini, finEje), 1);
  const max = Math.max(...curva.map((c) => c.v), 1) * 1.12;
  const x = (f: string) => L + (entre(ini, f) / nDias) * (W - L - R);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const linea = curva.map((c, i) => `${i ? "L" : "M"}${x(c.f).toFixed(1)},${y(c.v).toFixed(1)}`).join(" ");
  const area = `${linea} L${x(ultimo.f).toFixed(1)},${y(0)} L${x(ini).toFixed(1)},${y(0)} Z`;
  const vFinEje = fin ? Math.max(ultimo.v - ritmo * entre(hoy, finEje), 0) : ultimo.v;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => k * max / 1.12);
  const nx = Math.min(W < 520 ? 3 : 6, nDias + 1);
  const fechas = Array.from({ length: nx }, (_, i) => masDias(ini, Math.round((i / Math.max(nx - 1, 1)) * nDias)));
  const pico = curva.reduce((m, c) => (c.v > m.v ? c : m), curva[0]);
  return (
    <div ref={ref}>
    <svg className="vt-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Pendiente por verter, día a día">
      <defs><linearGradient id="vt-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={AMBAR} stopOpacity=".55" /><stop offset="1" stopColor={DURAZNO} stopOpacity=".15" /></linearGradient></defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#EEF0F2" />
          <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="10.5" fill="#6b7280">{nf0.format(t)}</text>
        </g>
      ))}
      {fechas.map((f, i) => <text key={f + i} x={x(f)} y={H - 10} textAnchor={i === 0 ? "start" : i === fechas.length - 1 ? "end" : "middle"} fontSize="10.5" fill="#6b7280">{dia(f)}</text>)}
      <path d={area} fill="url(#vt-area)" />
      <path d={linea} fill="none" stroke={ORO} strokeWidth="2.5" strokeLinejoin="round" />
      {fin && ultimo.v > 0 && <line x1={x(ultimo.f)} y1={y(ultimo.v)} x2={x(finEje)} y2={y(vFinEje)} stroke={GRAFITO} strokeWidth="2" strokeDasharray="6 5" />}
      {fin && finEje === fin && <g><circle cx={x(fin)} cy={y(0)} r="4.5" fill={GRAFITO} /><text x={x(fin) - 6} y={y(0) - 10} textAnchor="end" fontSize="11.5" fontWeight="800" fill={GRAFITO}>0 HL · {dia(fin)}</text></g>}
      {pico.f !== ultimo.f && <g><circle cx={x(pico.f)} cy={y(pico.v)} r="3.5" fill={ORO} /><text x={x(pico.f) + 6} y={y(pico.v) - 7} fontSize="11" fill="#6b5000">Máx. {nf0.format(pico.v)} HL</text></g>}
      <circle cx={x(ultimo.f)} cy={y(ultimo.v)} r="5.5" fill={AMBAR} stroke={ORO} strokeWidth="2" />
      <g transform={`translate(${Math.min(x(ultimo.f) + 8, W - R - 96)},${Math.max(y(ultimo.v) - 30, T)})`}>
        <rect width="92" height="22" fill={GRAFITO} />
        <text x="46" y="15" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#fff">Hoy · {nf1.format(ultimo.v)} HL</text>
      </g>
    </svg>
    </div>
  );
}

function Dona({ partes, total }: { partes: { k: string; v: number; p: number; c: string }[]; total: number }) {
  const S = 190, c = S / 2, rE = 88, rI = 52;
  let a0 = -Math.PI / 2;
  const punto = (r: number, a: number) => [c + r * Math.cos(a), c + r * Math.sin(a)];
  return (
    <svg viewBox={`0 0 ${S} ${S}`} width="190" height="190" role="img" aria-label="Pendiente por ubicación" style={{ flex: "none", maxWidth: "100%" }}>
      {partes.length === 0 && <circle cx={c} cy={c} r={(rE + rI) / 2} fill="none" stroke="#F0F1F3" strokeWidth={rE - rI} />}
      {partes.length === 1 && <circle cx={c} cy={c} r={(rE + rI) / 2} fill="none" stroke={partes[0].c} strokeWidth={rE - rI} />}
      {partes.length > 1 && partes.map((p) => {
        const a1 = a0 + p.p * Math.PI * 2;
        const g = a1 - a0 > Math.PI ? 1 : 0;
        const [x0, y0] = punto(rE, a0), [x1, y1] = punto(rE, a1), [x2, y2] = punto(rI, a1), [x3, y3] = punto(rI, a0);
        const d = `M${x0},${y0} A${rE},${rE} 0 ${g} 1 ${x1},${y1} L${x2},${y2} A${rI},${rI} 0 ${g} 0 ${x3},${y3} Z`;
        const am = (a0 + a1) / 2; a0 = a1;
        const [lx, ly] = punto((rE + rI) / 2, am);
        const oscuro = p.c === GRAFITO || p.c === ORO || p.c === "#7A5A12";
        return (
          <g key={p.k}>
            <path d={d} fill={p.c} stroke="#fff" strokeWidth="1.5" />
            {p.p >= 0.05 && <text x={lx} y={ly + 4} textAnchor="middle" fontSize="11.5" fontWeight="900" fill={oscuro ? "#fff" : "#1b1b1b"}>{Math.round(p.p * 100)}%</text>}
          </g>
        );
      })}
      <text x={c} y={c - 2} textAnchor="middle" fontSize="20" fontWeight="900" fill="#111">{nf0.format(total)}</text>
      <text x={c} y={c + 15} textAnchor="middle" fontSize="10.5" fill="#6b7280">HL pendiente</text>
    </svg>
  );
}

const ancho0 = (W: number, n: number) => (W - 8) / Math.max(n, 1);

function Turnos({ filas, max, vacio = "Nada vertido en estos 14 días", decimales = false }: {
  filas: { d: string; t: Record<number, number>; total: number }[]; max: number; vacio?: string; decimales?: boolean;
}) {
  const [ref, W] = useAncho(960);
  const H = W < 520 ? 200 : 240, L = 4, R = 4, T = 22, B = 26;
  const angosto = ancho0(W, filas.length) < 44;
  const ancho = ancho0(W, filas.length);
  const tope = Math.max(max, 1) * 1.08;
  const y = (v: number) => (v / tope) * (H - T - B);
  return (
    <div ref={ref}>
    <svg className="vt-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="HL vertido por día y turno">
      <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="#D5DCE5" />
      {filas.map((f, i) => {
        let base = H - B;
        const x0 = L + i * ancho + ancho * 0.16, w = ancho * 0.68;
        return (
          <g key={f.d}>
            {[1, 2, 3].map((t) => {
              const h = y(f.t[t]);
              if (h <= 0) return null;
              base -= h;
              return (
                <g key={t}>
                  <rect x={x0} y={base} width={w} height={h} fill={TURNO_COLOR[t]} />
                  {h >= 14 && !angosto && f.total > 0 && <text x={x0 + w / 2} y={base + h / 2 + 3.5} textAnchor="middle" fontSize="10.5" fontWeight="800" fill={t === 1 ? "#1b1b1b" : "#fff"}>{Math.round((f.t[t] / f.total) * 100)}%</text>}
                </g>
              );
            })}
            {f.total > 0 && <text x={x0 + w / 2} y={base - 5} textAnchor="middle" fontSize="11" fontWeight="800" fill="#111">{(decimales ? nf1 : nf0).format(f.total)}</text>}
            {(!angosto || i % 2 === 1) && <text x={x0 + w / 2} y={H - 9} textAnchor="middle" fontSize="11" fill="#6b7280">{angosto ? f.d.slice(8) : dia(f.d)}</text>}
          </g>
        );
      })}
      {max <= 0 && <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="12" fill="#6b7280">{vacio}</text>}
    </svg>
    </div>
  );
}
