"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Selector } from "@/components/Selector";
import { useAvisos } from "@/components/Aviso";
import { turnoDeHora, type Area, type Falla, type Kpi, type Resultado, type TurnoDef } from "@/modulos/ocurrencias/tipos";
import { crearOcurrencia } from "../actions";

export type Estad = { veces: number; investigadas: number; cerradas: number };
export type DeDisparador = {
  id: string; fecha: string; turno: string | null; proceso: string | null; texto: string; kpi_id: string | null;
  /** El área del plan de reacción que ya se usó antes para este mismo indicador (si hay). */
  area_id?: string | null;
};
const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** «Turno A» se queda igual; «A» se lee «Turno A» (nunca «Turno Turno A»). */
const nomTurno = (t: string) => (/^turno\b/i.test(t.trim()) ? t.trim() : `Turno ${t.trim()}`);

const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const P = (v: number) => `${String(Math.round(v * 10) / 10).replace(".", ",")} %`;

const PASOS = [
  { n: 1, t: "Dónde y qué pasó", s: "Área, proceso y turno" },
  { n: 2, t: "Fallas conocidas", s: "Escoge la falla" },
  { n: 3, t: "Plan de reacción", s: "¿Funcionó?" },
];

export function Nueva({ hoy, areas, fallas, procesos, turnos, estad, disp, kpis, personas }: {
  hoy: string; areas: Area[]; fallas: Falla[]; procesos: string[]; turnos: TurnoDef[];
  estad: Record<string, Estad>; disp: DeDisparador | null;
  /** Los KPI con su Interventor ABI y los nombres de las personas, para decir a quién le llega el visto bueno. */
  kpis: Kpi[]; personas: { id: string; nombre: string }[];
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [guardando, iniciar] = useTransition();

  /* DEL DISPARADOR SE TOMA TODO LO QUE YA SE SABE: fecha, turno, proceso, KPI, qué pasó y el área del plan de reacción
     (la que ya se usó para este indicador, o la que se llama como su KPI). Si con eso ya está completo el paso 1, se
     arranca directo en las fallas conocidas; el paso 1 sigue disponible para cambiar algo. */
  const areaDisp = (() => {
    if (!disp) return "";
    if (disp.area_id && areas.some((a) => a.id === disp.area_id)) return disp.area_id;
    const k = kpis.find((x) => x.id === disp.kpi_id);
    /* El área que tiene configurada su KPI (Fallas conocidas › Personas y roles). */
    if (k?.area_id && areas.some((a) => a.id === k.area_id)) return k.area_id;
    const a = k ? areas.find((x) => norm(x.nombre) === norm(k.nombre) || norm(x.id) === norm(k.nombre)) : null;
    return a && fallas.some((f) => f.area_id === a.id) ? a.id : "";
  })();
  const [paso, setPaso] = useState(disp && areaDisp && fallas.some((f) => f.area_id === areaDisp) ? 2 : 1);
  const [fecha, setFecha] = useState(disp?.fecha ?? hoy);
  const [turno, setTurno] = useState(disp?.turno ?? turnoDeHora(turnos) ?? "");
  const [area, setArea] = useState(areaDisp);
  const [proceso, setProceso] = useState(disp?.proceso ?? "");
  const [equipo, setEquipo] = useState("");
  /* EL KPI: del disparador sale solo (el PI → su KPI); a mano se escoge. De él sale el Interventor ABI. */
  const [kpi, setKpi] = useState(disp?.kpi_id ?? "");
  const kpiSel = kpis.find((k) => k.id === kpi) ?? null;
  const interventor = kpiSel?.interventor_id ? personas.find((x) => x.id === kpiSel.interventor_id)?.nombre ?? "su interventor" : null;
  const [descripcion, setDescripcion] = useState(disp ? `Disparador de Gestión · ${disp.texto}` : "");
  const [verFaltas, setVerFaltas] = useState(false);

  const [fallaId, setFallaId] = useState<string | null>(null);
  const [nueva, setNueva] = useState(false);
  const [q, setQ] = useState("");

  const [decision, setDecision] = useState<Resultado | null>(null);
  const [planEd, setPlanEd] = useState<string[]>([]);
  const [verif, setVerif] = useState("");
  const [motivo, setMotivo] = useState("");
  const [fallaNueva, setFallaNueva] = useState("");
  const [causaNueva, setCausaNueva] = useState("");
  const [pregunta, setPregunta] = useState<null | "investigar" | "abrir5w">(null);

  const fallasArea = useMemo(() => fallas.filter((f) => f.area_id === area), [fallas, area]);
  const totalArea = fallasArea.reduce((s, f) => s + (estad[f.id]?.veces ?? 0), 0);
  const visibles = useMemo(() => {
    const b = sinTilde(q.trim());
    const l = b ? fallasArea.filter((f) => sinTilde(`${f.fallo} ${f.causa}`).includes(b)) : fallasArea;
    /* Las que más salen, primero: es por donde más probable está la de hoy. */
    return [...l].sort((x, y) => (estad[y.id]?.veces ?? 0) - (estad[x.id]?.veces ?? 0) || x.orden - y.orden);
  }, [fallasArea, q, estad]);
  const falla = fallaId ? fallas.find((f) => f.id === fallaId) ?? null : null;
  const nomArea = areas.find((a) => a.id === area)?.nombre ?? "";

  const faltaPaso1 = [!fecha && "la fecha", !area && "el área", descripcion.trim().length < 5 && "qué pasó"].filter(Boolean) as string[];
  function seguir1() {
    if (faltaPaso1.length) { setVerFaltas(true); avisar.mal(`Falta ${faltaPaso1.join(", ")}.`); return }
    setPaso(2);
  }
  function escoger(f: Falla | null) {
    setFallaId(f?.id ?? null); setNueva(!f); setDecision(f ? null : "nueva");
    setPlanEd(f ? [...f.plan] : [""]); setVerif(f?.verificacion ?? ""); setMotivo("");
    setPaso(3);
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  }

  function guardar(investigar: boolean) {
    const resultado: Resultado = nueva ? "nueva" : decision ?? "funciono";
    setPregunta(null);
    iniciar(async () => {
      const r = await crearOcurrencia({
        fecha, turno: turno || null, area_id: area, proceso: proceso || null, equipo: equipo || null,
        descripcion, disparador_id: disp?.id ?? null,
        falla_id: nueva ? null : fallaId, falla_nueva: nueva ? fallaNueva : null,
        resultado, investigar, kpi_id: kpi || null,
        propuesta: resultado === "ajustar" || (nueva && planEd.some((x) => x.trim()))
          ? { plan: planEd, verificacion: verif, motivo, causa: causaNueva } : null,
      });
      if (r.error) { avisar.mal(r.error); return }
      if (r.id && (investigar || resultado === "no_funciono" || resultado === "ajustar" || resultado === "nueva")) router.push(`/ocurrencias/${r.id}`);
      else router.push(`/ocurrencias?hecha=${encodeURIComponent(r.codigo ?? "")}`);
    });
  }

  function decidir() {
    if (nueva) {
      if (fallaNueva.trim().length < 4) { avisar.mal("Escribe cuál es la falla nueva."); return }
      setPregunta("abrir5w"); return;
    }
    if (!decision) { avisar.mal("Responde si el plan de reacción funcionó."); return }
    if (decision === "ajustar") {
      if (!planEd.some((x) => x.trim())) { avisar.mal("Escribe cómo debe quedar el plan."); return }
      if (motivo.trim().length < 5) { avisar.mal("Escribe por qué hay que ajustar el plan."); return }
    }
    /* Lo que funcionó pero hay que mejorar queda abierto para investigar, igual que lo que no funcionó. */
    setPregunta(decision === "funciono" ? "investigar" : "abrir5w");
  }

  const editorPlan = (
    <div className="oc-campos">
      <div className="oc-campo ancho">
        <span>{nueva ? "Plan de reacción propuesto" : "Cómo debe quedar el plan"} <small>· un paso por renglón{nueva ? " (opcional)" : ""}</small></span>
        <ol className="oc-pasos-ed">
          {planEd.map((x, i) => (
            <li key={i}>
              <b>{i + 1}</b>
              <textarea value={x} aria-label={`Paso ${i + 1}`} onChange={(e) => setPlanEd((p) => p.map((y, k) => (k === i ? e.target.value : y)))} />
              <button type="button" aria-label={`Quitar paso ${i + 1}`} disabled={planEd.length === 1} onClick={() => setPlanEd((p) => p.filter((_, k) => k !== i))}>×</button>
            </li>
          ))}
        </ol>
        <button type="button" className="oc-mas" onClick={() => setPlanEd((p) => [...p, ""])} disabled={planEd.length >= 15}>+ Agregar paso</button>
      </div>
      <label className="oc-campo ancho"><span>Verificación de la causa</span>
        <textarea value={verif} onChange={(e) => setVerif(e.target.value)} placeholder="Cómo se comprueba que la causa es esa" /></label>
      <label className="oc-campo ancho"><span>{nueva ? "Comentario para quien aprueba" : "Por qué hay que ajustarlo"} {!nueva && <small>(obligatorio)</small>}</span>
        <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={1000} />
        <small className="cuenta">{motivo.length}/1000</small></label>
      <p className="oc-nota">El cambio no se aplica solo: queda <b>por aprobar</b> en Planes de reacción, y el plan cambia cuando lo aprueben.</p>
    </div>
  );

  return (
    <div className="fe oc">
      {avisos}
      <section className="cabeza">
        <div>
          <p className="ojo">OCURRENCIAS · NUEVA</p>
          <h1>Nueva ocurrencia</h1>
          <p className="sub">{disp ? <>Viene de un disparador de Gestión del <b>{disp.fecha}</b>. Dónde y qué pasó se tomó del disparador{areaDisp ? "" : ": solo falta escoger el área del plan de reacción (para que salga sola, ponle área a su KPI en Fallas conocidas › Personas y roles)"}.</> : "Dónde pasó, cuál falla fue y si el plan de reacción funcionó."}</p>
        </div>
        <div className="oc-acc"><Link href="/ocurrencias" className="oc-bt plano">Cancelar</Link></div>
      </section>

      <nav className="oc-pasos" style={{ ["--n" as string]: 3 }} aria-label="Pasos">
        {PASOS.map((p) => (
          <button key={p.n} type="button" className={p.n < paso ? "hecho" : p.n === paso ? "aqui" : ""}
                  disabled={p.n > paso} onClick={() => p.n < paso && setPaso(p.n)} aria-current={p.n === paso ? "step" : undefined}>
            <span className="n">{p.n < paso ? "✓" : p.n}</span>
            <span className="t"><b>{p.t}</b><small>{p.s}</small></span>
          </button>
        ))}
      </nav>

      {paso === 1 && (
        <section className="oc-panel">
          <header><h2>Dónde y qué pasó</h2><small>El turno y la fecha salen solos; se pueden cambiar.</small></header>
          <div className="oc-campos">
            <label className="oc-campo"><span>Fecha</span>
              <input type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} /></label>
            <div className="oc-campo"><span>Turno</span>
              <Selector valor={turno} onCambiar={setTurno} vacio="Sin turno" ariaLabel="Turno"
                        opciones={[{ valor: "", etiqueta: "Sin turno" }, ...turnos.map((t) => ({ valor: t.nombre, etiqueta: nomTurno(t.nombre), nota: `${t.hora_ini.slice(0, 5)}–${t.hora_fin.slice(0, 5)}` }))]} /></div>
            <div className="oc-campo"><span>Proceso <small>(dónde pasó)</small></span>
              <Selector valor={proceso} onCambiar={setProceso} vacio="Escoge el proceso" ariaLabel="Proceso"
                        opciones={procesos.map((p) => ({ valor: p, etiqueta: p }))} /></div>
            <div className="oc-campo"><span>KPI <small>{disp?.kpi_id ? "(del disparador)" : "(define el Interventor ABI)"}</small></span>
              <Selector valor={kpi} onCambiar={setKpi} vacio="Sin KPI" ariaLabel="KPI"
                        opciones={[{ valor: "", etiqueta: "Sin KPI" }, ...kpis.map((k) => ({ valor: k.id, etiqueta: `${k.codigo} · ${k.nombre}`,
                          nota: k.interventor_id ? personas.find((x) => x.id === k.interventor_id)?.nombre ?? undefined : "sin interventor" }))]} /></div>
            <label className="oc-campo"><span>Equipo <small>(opcional)</small></span>
              <input value={equipo} onChange={(e) => setEquipo(e.target.value)} placeholder="Ej. montacargas 12, bahía 3" maxLength={120} /></label>
            <div className={"oc-campo ancho" + (verFaltas && !area ? " falta" : "")}><span>Área del plan de reacción</span>
              <div className="oc-areas" role="radiogroup" aria-label="Área">
                {areas.map((a) => {
                  const n = fallas.filter((f) => f.area_id === a.id).length;
                  return (
                    <button key={a.id} type="button" role="radio" aria-checked={area === a.id} className={"oc-chip" + (area === a.id ? " on" : "")}
                            onClick={() => { setArea(a.id); setFallaId(null); if (disp && descripcion.trim().length >= 5 && fecha) setPaso(2) }} disabled={n === 0} title={n === 0 ? "Esta área todavía no tiene fallas conocidas" : undefined}>
                      {a.nombre} <i>{n}</i>
                    </button>
                  );
                })}
              </div>
              {verFaltas && !area && <span className="err">Escoge el área.</span>}
            </div>
            <label className={"oc-campo ancho" + (verFaltas && descripcion.trim().length < 5 ? " falta" : "")}><span>Qué pasó</span>
              <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={1500}
                        placeholder="En una o dos frases: qué se vio, dónde y a qué hora" />
              <small className="cuenta">{descripcion.length}/1500</small></label>
          </div>
        </section>
      )}

      {/* LO DEL PASO 1, A LA VISTA: lo que vino lleno del disparador, con su «Cambiar». */}
      {paso > 1 && (
        <div className="oc-ya">
          <span><b>{fecha}</b>{turno ? ` · ${nomTurno(turno)}` : ""}{proceso ? ` · ${proceso}` : ""}{kpiSel ? ` · ${kpiSel.codigo} ${kpiSel.nombre}` : ""} · área <b>{nomArea}</b></span>
          <span className="txt">{descripcion}</span>
          <button type="button" className="oc-bt plano chico" onClick={() => setPaso(1)} disabled={guardando}>Cambiar</button>
        </div>
      )}

      {paso === 2 && (
        <section className="oc-panel">
          <header>
            <h2>Fallas conocidas · {nomArea}</h2>
            <small>Escoge la falla para ver su plan de reacción.</small>
          </header>
          <div className="oc-filtros" style={{ marginBottom: 12 }}>
            <input className="oc-buscar" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar la falla" aria-label="Buscar falla" />
          </div>
          {visibles.length ? (
            <>
              <div className="oc-fallas-cab" aria-hidden><span>Tipo de falla observada</span><span>% de ocurrencia</span><span className="c">Investigaciones</span><span className="c">% cerrado</span><span /></div>
              <div className="oc-fallas">
                {visibles.map((f) => {
                  const e = estad[f.id];
                  const pOc = totalArea ? (100 * (e?.veces ?? 0)) / totalArea : 0;
                  return (
                    <button key={f.id} type="button" className={"oc-falla" + (fallaId === f.id ? " on" : "")} onClick={() => escoger(f)}>
                      <span className="q"><b>{f.fallo}</b><small>{f.causa}</small></span>
                      <span className="barra">{P(pOc)}<i style={{ ["--p" as string]: `${pOc}%` }} /></span>
                      <span className="c">{e?.investigadas || "—"}<small>investigadas</small></span>
                      <span className="c">{e?.investigadas ? P((100 * e.cerradas) / e.investigadas) : "—"}<small>cerrado</small></span>
                      <span className="fl" aria-hidden>›</span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : <p className="oc-vacio">{fallasArea.length ? "Ninguna falla coincide con la búsqueda." : "Esta área todavía no tiene fallas conocidas."}</p>}
        </section>
      )}

      {paso === 3 && (
        <section className="oc-panel">
          <header>
            <div>
              <p className="oc-ojo">{nomArea}{proceso ? ` · ${proceso}` : ""}{turno ? ` · turno ${turno}` : ""}</p>
              <h2>{nueva ? "Falla nueva" : falla?.fallo}</h2>
              {!nueva && <small>{falla?.causa}{falla ? ` · plan versión ${falla.version}` : ""}</small>}
            </div>
          </header>

          {nueva ? (
            <div className="oc-campos">
              <label className="oc-campo"><span>Cuál es la falla <small>(obligatorio)</small></span>
                <input value={fallaNueva} onChange={(e) => setFallaNueva(e.target.value)} maxLength={300} placeholder="Ej. Disponibilidad de bahía por lluvia" /></label>
              <label className="oc-campo"><span>Causa <small>(si ya se sabe)</small></span>
                <input value={causaNueva} onChange={(e) => setCausaNueva(e.target.value)} maxLength={300} /></label>
              <p className="oc-aviso oc-campo ancho">Una falla nueva <b>se investiga con el 5W</b>. Si propones un plan de reacción, queda por aprobar y, al aprobarlo, la falla entra a las fallas conocidas.</p>
              <div className="oc-campo ancho">{editorPlan}</div>
            </div>
          ) : falla && (
            <div style={{ display: "grid", gap: 16 }}>
              <div>
                <p className="oc-ojo" style={{ marginBottom: 8 }}>Plan de reacción</p>
                {falla.plan.length ? <ol className="oc-plan">{falla.plan.map((x, i) => <li key={i}>{x}</li>)}</ol>
                  : <p className="oc-vacio">Esta falla todavía no tiene pasos en su plan.</p>}
              </div>
              {falla.verificacion && <p className="oc-verif"><b>Verificación de la causa:</b> {falla.verificacion}</p>}

              <div>
                <p className="oc-ojo" style={{ marginBottom: 8 }}>¿El plan de reacción funcionó?</p>
                <div className="oc-decide" role="radiogroup" aria-label="¿Funcionó?">
                  <button type="button" role="radio" aria-checked={decision === "funciono"} className={"si" + (decision === "funciono" ? " on" : "")} onClick={() => setDecision("funciono")}>
                    <span className="ic"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>
                    <b>Sí, funcionó</b><small>Se aplicó tal como está y resolvió. El Interventor ABI le da el visto bueno y se cierra.</small>
                  </button>
                  <button type="button" role="radio" aria-checked={decision === "ajustar"} className={"aj" + (decision === "ajustar" ? " on" : "")} onClick={() => setDecision("ajustar")}>
                    <span className="ic"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg></span>
                    <b>Funcionó, pero hay que mejorar el plan</b><small>Propones el cambio (va a aprobación) y la ocurrencia queda abierta para investigar.</small>
                  </button>
                  <button type="button" role="radio" aria-checked={decision === "no_funciono"} className={"no" + (decision === "no_funciono" ? " on" : "")} onClick={() => setDecision("no_funciono")}>
                    <span className="ic"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg></span>
                    <b>No funcionó</b><small>Hay que evaluar por qué: se abre el 5W.</small>
                  </button>
                </div>
              </div>
              {decision === "ajustar" && editorPlan}
            </div>
          )}
        </section>
      )}

      <div className="oc-barra">
        <small>{paso === 1 ? "Paso 1 de 3" : paso === 2 ? "Toca una falla, o registra una nueva" : nueva ? "La falla nueva abre el 5W" : "Responde si el plan funcionó"}</small>
        <div className="der">
          {paso > 1 && <button type="button" className="oc-bt plano" onClick={() => setPaso(paso - 1)} disabled={guardando}>Volver</button>}
          {paso === 1 && <button type="button" className="oc-bt pri" onClick={seguir1}>Continuar</button>}
          {paso === 2 && <button type="button" className="oc-bt" onClick={() => escoger(null)}>Encontré una falla nueva</button>}
          {paso === 3 && <button type="button" className="oc-bt pri" onClick={decidir} disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>}
        </div>
      </div>

      {pregunta && (
        <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="oc-preg" onClick={(e) => { if (e.target === e.currentTarget) setPregunta(null) }}>
          <div className="cf-caja">
            {pregunta === "investigar" ? (
              <>
                <h2 id="oc-preg">Etapa completa</h2>
                <div className="cf-dice">
                  <p>Ya identificaste la falla y el plan de reacción funcionó.</p>
                  <p>Pasa al <b>Interventor ABI</b>{interventor ? <> del KPI (<b>{interventor}</b>)</> : kpiSel ? " (el KPI no tiene interventor asignado: le llega a cualquiera con el rol)" : ""} para su visto bueno: él la cierra o la manda a investigar.</p>
                  <p>Si la falla se repite o quieres llegar a la causa raíz, investígala ya con el 5W.</p>
                </div>
                <div className="cf-botones">
                  <button type="button" className="cf-btn plano" onClick={() => guardar(false)} disabled={guardando}>Enviar al Interventor ABI</button>
                  <button type="button" className="cf-btn" onClick={() => guardar(true)} disabled={guardando}>Sí, investigar</button>
                </div>
              </>
            ) : (
              <>
                <h2 id="oc-preg">Se abre el 5W</h2>
                <div className="cf-dice"><p>{nueva ? "Una falla nueva" : decision === "ajustar" ? "Un plan que hay que mejorar" : "Un plan que no funcionó"} se investiga: queda guardada la ocurrencia{decision === "ajustar" ? ", el cambio del plan va a aprobación" : ""} y sigues con los porqués.</p></div>
                <div className="cf-botones">
                  <button type="button" className="cf-btn plano" onClick={() => setPregunta(null)} disabled={guardando}>Volver</button>
                  <button type="button" className="cf-btn" onClick={() => guardar(true)} disabled={guardando}>Guardar y continuar</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
