"use client";

import { useMemo, useState } from "react";
import { Selector } from "@/components/Selector";
import { PASOS, areasDe, sumarDias, type Accion, type Analisis, type Falla, type Ocurrencia, type Resultado } from "@/modulos/ocurrencias/tipos";

/* La gama de los informes de CONTROL (carbón, ocre, amarillo, crema), no un semáforo. */
const COLOR: Record<Resultado, string> = { funciono: "#2B2B2B", ajustar: "#F2B705", no_funciono: "#B7791F", nueva: "#D9C9A3" };
const NOMBRE: Record<Resultado, string> = { funciono: "Funcionó", ajustar: "Funcionó con ajuste", no_funciono: "No funcionó", nueva: "Falla nueva" };
const ORDEN: Resultado[] = ["funciono", "ajustar", "no_funciono", "nueva"];
const P = (v: number | null) => (v == null ? "—" : `${String(Math.round(v * 10) / 10).replace(".", ",")} %`);
const N1 = (v: number | null) => (v == null ? "—" : String(Math.round(v * 10) / 10).replace(".", ","));

/** El lunes de la semana de un día. */
function lunes(d: string) { const x = new Date(d + "T12:00:00Z"); const k = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - k); return x.toISOString().slice(0, 10) }
const corto = (d: string) => new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z")).replace(".", "");
const dias = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000;

export function Tendencias({ hoy, ocurrencias, analisis, acciones, fallas, procesos }: {
  hoy: string; ocurrencias: Ocurrencia[]; analisis: Analisis[]; acciones: Accion[]; fallas: Falla[]; procesos: string[];
}) {
  const [periodo, setPeriodo] = useState("90");
  const [area, setArea] = useState("");
  const desde = sumarDias(hoy, -Number(periodo) + 1);
  const fa = useMemo(() => new Map(fallas.map((f) => [f.id, f])), [fallas]);
  const an = useMemo(() => new Map(analisis.map((a) => [a.ocurrencia_id, a])), [analisis]);

  const os = useMemo(() => ocurrencias.filter((o) => o.etapa !== "anulada" && o.fecha >= desde && o.fecha <= hoy && (!area || (o.proceso ?? "") === area)),
    [ocurrencias, desde, hoy, area]);
  const ids = new Set(os.map((o) => o.id));

  /* --- los números de arriba --- */
  const conPlan = os.filter((o) => o.falla_id && o.resultado && o.resultado !== "nueva");
  const sirvio = conPlan.filter((o) => o.resultado === "funciono" || o.resultado === "ajustar").length;
  const inv = os.filter((o) => o.investigar);
  const cal = inv.map((o) => an.get(o.id)?.calificacion).filter((x): x is number => x != null);
  const cierres = inv.filter((o) => o.etapa === "cerrada" && o.cerrado_en).map((o) => dias(o.creado_en, o.cerrado_en!));
  const accs = acciones.filter((a) => ids.has(a.ocurrencia_id) && a.estado === "hecha");
  const aTiempo = accs.filter((a) => (a.hecha_en ?? "").slice(0, 10) <= a.fecha_limite).length;

  /* --- por semana --- */
  const semanas = useMemo(() => {
    const m = new Map<string, Record<Resultado, number>>();
    for (let s = lunes(desde); s <= hoy; s = sumarDias(s, 7)) m.set(s, { funciono: 0, ajustar: 0, no_funciono: 0, nueva: 0 });
    for (const o of os) { const k = lunes(o.fecha); const r = (o.resultado ?? "nueva") as Resultado; const x = m.get(k); if (x) x[r]++ }
    return [...m].map(([s, v]) => ({ s, v, t: ORDEN.reduce((n, r) => n + v[r], 0) }));
  }, [os, desde, hoy]);
  const maxSem = Math.max(1, ...semanas.map((x) => x.t));

  /* --- pareto de fallas --- */
  const pareto = useMemo(() => {
    const m = new Map<string, { n: number; nombre: string; causa: string }>();
    for (const o of os) {
      const f = o.falla_id ? fa.get(o.falla_id) : null;
      const k = f?.id ?? `nueva:${(o.falla_nueva ?? "").toLowerCase()}`;
      const x = m.get(k) ?? { n: 0, nombre: f?.fallo ?? o.falla_nueva ?? "Sin falla", causa: f?.causa ?? "Falla nueva" };
      x.n++; m.set(k, x);
    }
    const l = [...m.values()].sort((a, b) => b.n - a.n).slice(0, 10);
    let acum = 0;
    return l.map((x) => ({ ...x, acum: (acum += x.n) / Math.max(1, os.length) }));
  }, [os, fa]);
  const maxPar = Math.max(1, ...pareto.map((x) => x.n));

  /* --- utilidad de los planes de reacción --- */
  const utilidad = useMemo(() => {
    const m = new Map<string, Record<Resultado, number>>();
    for (const o of conPlan) {
      const x = m.get(o.falla_id!) ?? { funciono: 0, ajustar: 0, no_funciono: 0, nueva: 0 };
      x[o.resultado as Resultado]++; m.set(o.falla_id!, x);
    }
    return [...m].map(([id, v]) => {
      const n = v.funciono + v.ajustar + v.no_funciono;
      return { id, f: fa.get(id), v, n, malo: v.no_funciono / Math.max(1, n) };
    }).sort((a, b) => b.malo - a.malo || b.n - a.n).slice(0, 12);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [os, fa]);

  /* --- el relevo: dónde están y cuánto se demora cada estación --- */
  const relevo = useMemo(() => {
    const en = [0, 0, 0, 0, 0, 0];
    const tiempos: number[][] = [[], [], [], [], [], []];
    for (const o of inv) {
      const a = an.get(o.id); if (!a) continue;
      en[a.paso]++;
      const rs = a.relevos;
      for (let i = 1; i < rs.length; i++) {
        const de = rs[i].de; if (de >= 1 && de <= 4) tiempos[de].push(dias(rs[i - 1].en, rs[i].en));
      }
    }
    return PASOS.slice(0, 4).map((p) => ({ p, ahora: en[p.n], dias: tiempos[p.n].length ? tiempos[p.n].reduce((s, x) => s + x, 0) / tiempos[p.n].length : null }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [os, an]);

  const W = 640, H = 220, pad = { l: 28, r: 8, t: 14, b: 28 };
  const bw = (W - pad.l - pad.r) / Math.max(1, semanas.length);

  return (
    <div className="fe oc">
      <section className="cabeza">
        <div>
          <p className="ojo">OCURRENCIAS · TENDENCIAS</p>
          <h1>Tendencias</h1>
          <p className="sub">Cuántas ocurrencias hay, cuáles fallas se repiten, si los planes de reacción sirven y cómo va el 5W.</p>
        </div>
      </section>

      <div className="oc-filtros">
        {[["30", "30 días"], ["90", "90 días"], ["180", "6 meses"], ["365", "1 año"]].map(([k, n]) => (
          <button key={k} type="button" className={"oc-chip" + (periodo === k ? " on" : "")} onClick={() => setPeriodo(k)}>{n}</button>
        ))}
        <Selector valor={area} onCambiar={setArea} vacio="Todas las áreas" ariaLabel="Área"
                  opciones={[{ valor: "", etiqueta: "Todas las áreas" }, ...areasDe(procesos, ocurrencias).map((a) => ({ valor: a, etiqueta: a }))]} />
      </div>

      <div className="oc-kpis">
        <div className="oc-kpi"><span>Ocurrencias</span><b>{os.length}</b><small>{corto(desde)} – {corto(hoy)}</small></div>
        <div className="oc-kpi bien"><span>El plan sirvió</span><b>{P(conPlan.length ? (100 * sirvio) / conPlan.length : null)}</b><small>{sirvio} de {conPlan.length} con falla conocida</small></div>
        <div className="oc-kpi"><span>Investigadas</span><b>{P(os.length ? (100 * inv.length) / os.length : null)}</b><small>{inv.length} con 5W</small></div>
        <div className="oc-kpi"><span>Calificación 5W</span><b>{N1(cal.length ? cal.reduce((s, x) => s + x, 0) / cal.length : null)}<small style={{ fontSize: 13 }}> / 5</small></b><small>{cal.length} calificados por ABI</small></div>
        <div className="oc-kpi"><span>Cierre del 5W</span><b>{N1(cierres.length ? cierres.reduce((s, x) => s + x, 0) / cierres.length : null)}<small style={{ fontSize: 13 }}> días</small></b><small>promedio de {cierres.length}</small></div>
        <div className="oc-kpi"><span>Acciones a tiempo</span><b>{P(accs.length ? (100 * aTiempo) / accs.length : null)}</b><small>{aTiempo} de {accs.length} hechas</small></div>
      </div>

      {os.length === 0 ? <p className="oc-vacio">No hay ocurrencias en este periodo.</p> : (
        <div className="oc-graf">
          <section className="oc-panel">
            <header><h2>Ocurrencias por semana</h2><small>según lo que pasó con el plan</small></header>
            <svg className="oc-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ocurrencias por semana">
              {[0, 0.5, 1].map((t) => { const y = pad.t + (H - pad.t - pad.b) * (1 - t); return <g key={t}><line x1={pad.l} x2={W - pad.r} y1={y} y2={y} stroke="var(--fe-linea)" /><text x={pad.l - 6} y={y + 4} textAnchor="end">{Math.round(maxSem * t)}</text></g> })}
              {semanas.map((s, i) => {
                let y = H - pad.b;
                const x = pad.l + i * bw + bw * 0.15, w = bw * 0.7;
                return (
                  <g key={s.s}>
                    {ORDEN.map((r) => { const h = ((H - pad.t - pad.b) * s.v[r]) / maxSem; y -= h; return h > 0 ? <rect key={r} x={x} y={y} width={w} height={h} fill={COLOR[r]}><title>{`${corto(s.s)}: ${s.v[r]} ${NOMBRE[r].toLowerCase()}`}</title></rect> : null })}
                    {s.t > 0 && bw > 18 && <text className="v" x={x + w / 2} y={y - 4} textAnchor="middle">{s.t}</text>}
                    {(semanas.length <= 14 || i % Math.ceil(semanas.length / 12) === 0) && <text x={x + w / 2} y={H - 10} textAnchor="middle">{corto(s.s)}</text>}
                  </g>
                );
              })}
            </svg>
            <div className="oc-leyenda">{ORDEN.map((r) => <span key={r}><i style={{ background: COLOR[r] }} />{NOMBRE[r]}</span>)}</div>
          </section>

          <section className="oc-panel">
            <header><h2>Fallas que más se repiten</h2><small>Pareto · las 10 primeras</small></header>
            <div className="oc-util">
              {pareto.map((x, i) => (
                <div key={i}>
                  <span title={x.causa}><b>{x.nombre}</b><br /><small style={{ color: "var(--fe-gris)" }}>{x.causa}</small></span>
                  <span className="b" style={{ background: "transparent" }}><i style={{ width: `${(100 * x.n) / maxPar}%`, background: i < 3 ? "#B7791F" : "#D9C9A3" }} /></span>
                  <span className="n">{x.n} · {Math.round(100 * x.acum)} %</span>
                </div>
              ))}
            </div>
            <p className="oc-nota" style={{ marginTop: 10 }}>El % de la derecha es el acumulado: muestra cuántas fallas explican la mayoría de ocurrencias.</p>
          </section>

          <section className="oc-panel">
            <header><h2>Utilidad de los planes de reacción</h2><small>por falla · primero las que menos sirven</small></header>
            {utilidad.length ? (
              <div className="oc-util">
                {utilidad.map((x) => (
                  <div key={x.id}>
                    <span><b>{x.f?.fallo ?? "—"}</b><br /><small style={{ color: "var(--fe-gris)" }}>{x.f?.causa}</small></span>
                    <span className="b" aria-label={`${x.v.funciono} funcionó, ${x.v.ajustar} con ajuste, ${x.v.no_funciono} no funcionó`}>
                      {(["funciono", "ajustar", "no_funciono"] as Resultado[]).map((r) => x.v[r] ? <i key={r} style={{ width: `${(100 * x.v[r]) / x.n}%`, background: COLOR[r] }} title={`${NOMBRE[r]}: ${x.v[r]}`} /> : null)}
                    </span>
                    <span className="n">{x.n} vez{x.n > 1 ? "es" : ""}</span>
                  </div>
                ))}
              </div>
            ) : <p className="oc-nota">Todavía no hay ocurrencias con falla conocida en este periodo.</p>}
            <div className="oc-leyenda">{(["funciono", "ajustar", "no_funciono"] as Resultado[]).map((r) => <span key={r}><i style={{ background: COLOR[r] }} />{NOMBRE[r]}</span>)}</div>
          </section>

          <section className="oc-panel">
            <header><h2>El relevo del 5W</h2><small>dónde están hoy y cuánto tarda cada estación</small></header>
            <div className="oc-tabla-caja">
              <table className="oc-tabla">
                <thead><tr><th>Estación</th><th className="num">Están ahí</th><th className="num">Días promedio</th></tr></thead>
                <tbody>
                  {relevo.map((r) => (
                    <tr key={r.p.n}><td><b>{r.p.quien}</b><span className="sub">{r.p.que}</span></td><td className="num">{r.ahora}</td><td className="num">{N1(r.dias)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
