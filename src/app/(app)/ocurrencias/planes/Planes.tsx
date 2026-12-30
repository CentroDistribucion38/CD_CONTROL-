"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Selector } from "@/components/Selector";
import { useAvisos } from "@/components/Aviso";
import { usePedirTexto } from "@/components/PedirTexto";
import { ROLES, SQL_AREA_KPI, SQL_CADENA, SQL_INTERVENTOR_KPI, diaCorto, type Area, type Cadena, type Cambio, type Falla, type Kpi, type Persona, type RolOc } from "@/modulos/ocurrencias/tipos";
import { guardarCadena, guardarFalla, guardarKpiArea, guardarKpiInterventor, guardarPersona, proponerCambio, revisarCambio } from "../actions";

type Tab = "planes" | "aprobar" | "personas";
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function Planes({ inicial, areas, fallas, personas, usuarios, cambios, edita, propone, aprueba, kpis, faltaKpi, faltaAreaKpi, cadenas, faltaCadena, procesos }: {
  inicial: Tab; areas: Area[]; fallas: Falla[]; personas: Persona[]; usuarios: { id: string; nombre: string }[];
  cambios: Cambio[]; edita: boolean; propone: boolean; aprueba: boolean;
  /** Los KPI de Gestión con su Interventor ABI. */
  kpis: Kpi[]; faltaKpi: boolean; faltaAreaKpi?: boolean;
  /** La cadena de relevos de cada área de Gestión. */
  cadenas: Cadena[]; faltaCadena: boolean; procesos: string[];
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedirTexto, pidiendo] = usePedirTexto();
  const [ocupado, iniciar] = useTransition();
  const [tab, setTab] = useState<Tab>(inicial);
  const [area, setArea] = useState(areas.find((a) => fallas.some((f) => f.area_id === a.id))?.id ?? areas[0]?.id ?? "");
  const [q, setQ] = useState("");
  const [editor, setEditor] = useState<{ modo: "editar" | "proponer" | "nueva"; f: Falla | null } | null>(null);
  const [nuevaPersona, setNuevaPersona] = useState("");

  const pendientes = cambios.filter((c) => c.estado === "pendiente");
  const revisados = cambios.filter((c) => c.estado !== "pendiente");
  const nomArea = useMemo(() => new Map(areas.map((a) => [a.id, a.nombre])), [areas]);
  const pend = useMemo(() => new Set(pendientes.map((c) => c.falla_id)), [pendientes]);

  const visibles = useMemo(() => {
    const b = sinTilde(q.trim());
    return fallas.filter((f) => (b ? sinTilde(`${f.fallo} ${f.causa} ${f.plan.join(" ")}`).includes(b) : f.area_id === area))
      .sort((x, y) => Number(y.activo) - Number(x.activo) || x.orden - y.orden);
  }, [fallas, area, q]);

  function correr(f: () => Promise<{ error?: string }>, bien: string, luego?: () => void) {
    iniciar(async () => {
      const r = await f();
      if (r.error) { avisar.mal(r.error); return }
      avisar.bien(bien); luego?.(); router.refresh();
    });
  }

  const tabs: { k: Tab; n: string; c?: number }[] = [
    { k: "planes", n: "Planes de reacción", c: fallas.filter((f) => f.activo).length },
    { k: "aprobar", n: "Por aprobar", c: pendientes.length },
    { k: "personas", n: "Personas", c: personas.length },
  ];

  return (
    <div className="fe oc">
      {avisos}{pidiendo}
      <section className="cabeza">
        <div>
          <p className="ojo">OCURRENCIAS · MAESTRO</p>
          <h1>Planes de reacción</h1>
          <p className="sub">Las fallas conocidas con su plan. Un ajuste que nace en una ocurrencia queda por aprobar; quien aprueba lo aplica y el plan sube de versión.</p>
        </div>
        {edita && tab === "planes" && (
          <div className="oc-acc"><button type="button" className="oc-bt pri" onClick={() => setEditor({ modo: "nueva", f: null })}>+ Nueva falla</button></div>
        )}
      </section>

      <div className="oc-filtros" role="tablist">
        {tabs.map((t) => (
          <button key={t.k} type="button" role="tab" aria-selected={tab === t.k} className={"oc-chip" + (tab === t.k ? " on" : "")} onClick={() => setTab(t.k)}>
            {t.n} {t.c != null && <i>{t.c}</i>}
          </button>
        ))}
      </div>

      {tab === "planes" && (
        <>
          <div className="oc-filtros">
            <div className="oc-areas">
              {areas.map((a) => (
                <button key={a.id} type="button" className={"oc-chip" + (area === a.id && !q ? " on" : "")} onClick={() => { setArea(a.id); setQ("") }}>
                  {a.nombre} <i>{fallas.filter((f) => f.area_id === a.id && f.activo).length}</i>
                </button>
              ))}
            </div>
            <input className="oc-buscar" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en todos los planes" aria-label="Buscar" />
          </div>
          {visibles.length === 0 ? <p className="oc-vacio">{q ? "Ningún plan coincide." : "Esta área no tiene fallas conocidas."}</p> : (
            <div style={{ display: "grid", gap: 12 }}>
              {visibles.map((f) => (
                <section key={f.id} className="oc-panel" style={{ opacity: f.activo ? 1 : 0.6 }}>
                  <header>
                    <div>
                      <p className="oc-ojo">{nomArea.get(f.area_id)} · versión {f.version}{!f.activo ? " · inactiva" : ""}</p>
                      <h2>{f.fallo} <small>· {f.causa}</small></h2>
                    </div>
                    <div className="oc-acc">
                      {pend.has(f.id) && <span className="oc-tag amb">Cambio por aprobar</span>}
                      {edita && <button type="button" className="oc-bt chico" onClick={() => setEditor({ modo: "editar", f })}>Editar</button>}
                      {!edita && propone && f.activo && <button type="button" className="oc-bt chico" onClick={() => setEditor({ modo: "proponer", f })}>Proponer cambio</button>}
                    </div>
                  </header>
                  {f.plan.length ? <ol className="oc-plan">{f.plan.map((x, i) => <li key={i}>{x}</li>)}</ol> : <p className="oc-nota">Sin pasos.</p>}
                  {f.verificacion && <p className="oc-verif" style={{ marginTop: 10 }}><b>Verificación:</b> {f.verificacion}</p>}
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {tab === "aprobar" && (
        <>
          {!aprueba && pendientes.length > 0 && <p className="oc-aviso">Puedes ver los cambios; aprobarlos le toca a quien tiene el rol <b>Aprueba planes</b> (pestaña Personas).</p>}
          {pendientes.length === 0 ? <p className="oc-vacio">No hay cambios por aprobar.</p> : pendientes.map((c) => (
            <section key={c.id} className="oc-panel">
              <header>
                <div>
                  <p className="oc-ojo">{c.tipo === "nueva" ? "Falla nueva" : "Ajuste del plan"} · {nomArea.get(c.area_id ?? "") ?? "—"} · {c.solicitado_nombre ?? "—"} · {diaCorto(c.solicitado_en)}</p>
                  <h2>{c.fallo} {c.causa && <small>· {c.causa}</small>}</h2>
                </div>
              </header>
              <p className="oc-solo" style={{ marginBottom: 12 }}><b>Por qué: </b>{c.motivo}</p>
              <div className="oc-dif">
                <div><p className="oc-ojo">Como está</p>{c.plan_antes?.length ? <ol>{c.plan_antes.map((x, i) => <li key={i}>{x}</li>)}</ol> : <p className="oc-nota">{c.tipo === "nueva" ? "No existe todavía." : "Sin pasos."}</p>}</div>
                <div className="nuevo"><p className="oc-ojo">Como quedaría</p><ol>{c.plan_propuesto.map((x, i) => <li key={i}>{x}</li>)}</ol></div>
              </div>
              {c.verificacion && <p className="oc-verif" style={{ marginTop: 10 }}><b>Verificación:</b> {c.verificacion}</p>}
              {aprueba && (
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap", marginTop: 14 }}>
                  <button type="button" className="oc-bt mal" disabled={ocupado} onClick={async () => {
                    const n = await pedirTexto({ titulo: "No aprobar el cambio", dice: "Quien lo propuso ve la nota en su ocurrencia.", rotulo: "Por qué no se aprueba", largo: true, minimo: 4, confirmar: "No aprobar" });
                    if (n) correr(() => revisarCambio(c.id, false, n), "Cambio no aprobado");
                  }}>No aprobar</button>
                  <button type="button" className="oc-bt pri" disabled={ocupado} onClick={() => correr(() => revisarCambio(c.id, true, ""), c.tipo === "nueva" ? "La falla entró a las fallas conocidas" : "Plan actualizado")}>Aprobar</button>
                </div>
              )}
            </section>
          ))}
          {revisados.length > 0 && (
            <details className="oc-mas-info">
              <summary>Ya revisados ({revisados.length})</summary>
              <div>
                <ol className="oc-hist">
                  {revisados.map((c) => (
                    <li key={c.id}><time>{diaCorto(c.revisado_en)}</time>
                      <div><b>{c.estado === "aprobado" ? "Aprobado" : "No aprobado"}</b> · {c.fallo} · {c.revisado_nombre ?? "—"}
                        {c.nota_revision && <p>{c.nota_revision}</p>}</div></li>
                  ))}
                </ol>
              </div>
            </details>
          )}
        </>
      )}

      {/* LA CADENA DE RELEVOS POR ÁREA (30 dic 2026): el 5W de una ocurrencia pasa solo por las personas del área donde
          pasó. Un puesto vacío sigue por roles (la tabla de abajo). */}
      {tab === "personas" && (
        <section className="oc-panel">
          <header><h2>Cadena de relevos por área</h2><small>Líder OL arma el 5W → Coordinador OL revisa → Interventor ABI valida → Líder OL cierra y califica.</small></header>
          {faltaCadena ? (
            <p className="oc-aviso">Para armar la cadena por área falta correr <b>{SQL_CADENA}</b> en Supabase.</p>
          ) : (
            <div className="oc-tabla-caja">
              <table className="oc-tabla">
                <thead><tr><th>Área</th><th>Líder OL</th><th>Coordinador OL</th><th>Interventor ABI</th></tr></thead>
                <tbody>
                  {procesos.map((ar) => {
                    const c = cadenas.find((x) => x.area === ar) ?? { area: ar, lider_id: null, coordinador_id: null, interventor_id: null };
                    const puesto = (k: "lider_id" | "coordinador_id" | "interventor_id", nombre: string) => (
                      <td style={{ minWidth: 200 }}>
                        {edita ? (
                          <Selector valor={c[k] ?? ""} ariaLabel={`${nombre} de ${ar}`} vacio="Por rol (cualquiera)"
                                    onCambiar={(v) => correr(() => guardarCadena({ ...c, [k]: v || null }), v ? `${nombre} de ${ar} guardado` : `${ar} queda por rol en ${nombre}`)}
                                    opciones={[{ valor: "", etiqueta: "Por rol (cualquiera)" }, ...usuarios.map((u) => ({ valor: u.id, etiqueta: u.nombre }))]} />
                        ) : (usuarios.find((u) => u.id === c[k])?.nombre ?? "Por rol")}
                      </td>
                    );
                    return (
                      <tr key={ar}>
                        <td><b>{ar}</b></td>
                        {puesto("lider_id", "Líder OL")}{puesto("coordinador_id", "Coordinador OL")}{puesto("interventor_id", "Interventor ABI")}
                      </tr>
                    );
                  })}
                  {procesos.length === 0 && <tr><td colSpan={4} className="oc-nota">No hay áreas activas en el Maestro de Gestión.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "personas" && (
        <section className="oc-panel">
          <header><h2>Quién hace qué</h2><small>Las estaciones del relevo del 5W y quién aprueba los planes.</small></header>
          <div className="oc-tabla-caja">
            <table className="oc-tabla">
              <thead><tr><th>Persona</th><th>Roles</th></tr></thead>
              <tbody>
                {personas.map((p) => (
                  <tr key={p.id}>
                    <td><b>{p.nombre || p.usuario}</b><span className="sub">{p.usuario}</span></td>
                    <td><Roles p={p} edita={edita} ocupado={ocupado} alCambiar={(rs) => correr(() => guardarPersona(p.id, rs), rs.length ? "Roles guardados" : "Persona quitada")} /></td>
                  </tr>
                ))}
                {personas.length === 0 && <tr><td colSpan={2} className="oc-nota">Nadie tiene roles todavía. Mientras tanto, solo quien manda puede mover el relevo.</td></tr>}
              </tbody>
            </table>
          </div>
          {edita && (
            <div className="oc-filtros" style={{ marginTop: 12 }}>
              <Selector valor={nuevaPersona} onCambiar={setNuevaPersona} vacio="Agregar una persona…" ariaLabel="Persona"
                        opciones={usuarios.filter((u) => !personas.some((p) => p.id === u.id)).map((u) => ({ valor: u.id, etiqueta: u.nombre }))} />
              <button type="button" className="oc-bt" disabled={!nuevaPersona || ocupado}
                      onClick={() => correr(() => guardarPersona(nuevaPersona, ["lider"]), "Persona agregada como Líder OL", () => setNuevaPersona(""))}>Agregar</button>
            </div>
          )}
          <ul className="oc-nota" style={{ marginTop: 12, paddingLeft: 18 }}>
            {ROLES.map((r) => <li key={r.k}><b>{r.nombre}:</b> {r.que}.</li>)}
          </ul>
        </section>
      )}

      {/* EL INTERVENTOR ABI DE CADA KPI: cuando una ocurrencia de ese KPI llega a su estación (visto bueno o validar el
          5W), solo le aparece a esa persona. Sin asignar, le llega a cualquiera con el rol. */}
      {tab === "personas" && (
        <section className="oc-panel">
          <header><h2>KPI: área del plan e interventor</h2><small>Con el área, la ocurrencia que viene de un disparador se llena sola; el interventor es a quien le llega.</small></header>
          {!faltaKpi && faltaAreaKpi && <p className="oc-aviso">Para que el área del plan se llene sola falta correr <b>{SQL_AREA_KPI}</b> en Supabase.</p>}
          {faltaKpi ? (
            <p className="oc-aviso">Para asignar interventores falta correr <b>{SQL_INTERVENTOR_KPI}</b> en Supabase.</p>
          ) : (
            <div className="oc-tabla-caja">
              <table className="oc-tabla">
                <thead><tr><th>KPI</th><th>Área del plan de reacción</th><th>Interventor ABI</th></tr></thead>
                <tbody>
                  {kpis.map((k) => (
                    <tr key={k.id}>
                      <td><b>{k.codigo}</b><span className="sub">{k.nombre}</span></td>
                      <td style={{ minWidth: 220 }}>
                        {edita && !faltaAreaKpi ? (
                          <Selector valor={k.area_id ?? ""} ariaLabel={`Área del plan de ${k.codigo}`} vacio="Sin área"
                                    onCambiar={(v) => correr(() => guardarKpiArea(k.id, v || null), v ? "Área del KPI guardada" : "El KPI queda sin área")}
                                    opciones={[{ valor: "", etiqueta: "Sin área (se escoge a mano)" },
                                      ...areas.filter((a) => a.activo !== false).map((a) => ({ valor: a.id, etiqueta: a.nombre,
                                        nota: `${fallas.filter((f) => f.area_id === a.id).length} fallas` }))]} />
                        ) : (areas.find((a) => a.id === k.area_id)?.nombre ?? "Sin área")}
                      </td>
                      <td style={{ minWidth: 240 }}>
                        {edita ? (
                          <Selector valor={k.interventor_id ?? ""} ariaLabel={`Interventor ABI de ${k.codigo}`} vacio="Cualquiera con el rol"
                                    onCambiar={(v) => correr(() => guardarKpiInterventor(k.id, v || null), v ? "Interventor asignado" : "El KPI queda para cualquier interventor")}
                                    opciones={[{ valor: "", etiqueta: "Cualquiera con el rol" },
                                      ...personas.filter((p) => p.roles.includes("interventor")).map((p) => ({ valor: p.id, etiqueta: p.nombre || p.usuario }))]} />
                        ) : (personas.find((p) => p.id === k.interventor_id)?.nombre ?? "Cualquiera con el rol")}
                      </td>
                    </tr>
                  ))}
                  {kpis.length === 0 && <tr><td colSpan={3} className="oc-nota">No hay KPI activos en el Maestro de Gestión.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          {!faltaKpi && !personas.some((p) => p.roles.includes("interventor")) && (
            <p className="oc-nota" style={{ marginTop: 10 }}>Primero dale a alguien el rol <b>Interventor ABI</b> en la tabla de arriba; luego aparece aquí para escogerlo.</p>
          )}
        </section>
      )}

      {editor && (
        <EditorFalla modo={editor.modo} f={editor.f} areas={areas} areaInicial={area}
                     alCerrar={() => setEditor(null)}
                     alListo={(m) => { avisar.bien(m); setEditor(null); router.refresh() }} />
      )}
    </div>
  );
}

function Roles({ p, edita, ocupado, alCambiar }: { p: Persona; edita: boolean; ocupado: boolean; alCambiar: (r: RolOc[]) => void }) {
  return (
    <div className="oc-roles">
      {ROLES.map((r) => {
        const on = p.roles.includes(r.k);
        return (
          <label key={r.k} className={on ? "on" : ""}>
            <input type="checkbox" checked={on} disabled={!edita || ocupado}
                   onChange={() => alCambiar(on ? p.roles.filter((x) => x !== r.k) : [...p.roles, r.k])} />{r.nombre}
          </label>
        );
      })}
    </div>
  );
}

/** EDITAR (maestro, directo), PROPONER (va a aprobación) o CREAR una falla con su plan. */
function EditorFalla({ modo, f, areas, areaInicial, alCerrar, alListo }: {
  modo: "editar" | "proponer" | "nueva"; f: Falla | null; areas: Area[]; areaInicial: string;
  alCerrar: () => void; alListo: (m: string) => void;
}) {
  const [area, setArea] = useState(f?.area_id ?? areaInicial);
  const [fallo, setFallo] = useState(f?.fallo ?? "");
  const [causa, setCausa] = useState(f?.causa ?? "");
  const [verif, setVerif] = useState(f?.verificacion ?? "");
  const [plan, setPlan] = useState<string[]>(f?.plan.length ? [...f.plan] : [""]);
  const [activo, setActivo] = useState(f?.activo ?? true);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();
  const propone = modo === "proponer";

  function guardar() {
    setError(null);
    iniciar(async () => {
      const r = propone
        ? await proponerCambio({ falla_id: f!.id, plan, verificacion: verif, motivo })
        : await guardarFalla({ id: f?.id ?? null, area_id: area, fallo, causa, verificacion: verif, plan, activo });
      if (r.error) { setError(r.error); return }
      alListo(propone ? "Cambio enviado a aprobación" : f ? "Plan guardado" : "Falla creada");
    });
  }
  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-label="Plan de reacción" onClick={(e) => { if (e.target === e.currentTarget) alCerrar() }}>
      <div className="cf-caja oc-ventana">
        <h2>{propone ? "Proponer cambio al plan" : f ? "Editar falla y plan" : "Nueva falla conocida"}</h2>
        {propone && <p className="cf-dice">El cambio queda <b>por aprobar</b>; el plan no cambia hasta que lo aprueben.</p>}
        <div className="oc-campos">
          {!propone && <>
            <div className="oc-campo"><span>Área</span>
              <Selector valor={area} onCambiar={setArea} ariaLabel="Área" opciones={areas.map((a) => ({ valor: a.id, etiqueta: a.nombre }))} /></div>
            <label className="oc-campo"><span>Falla</span><input value={fallo} onChange={(e) => setFallo(e.target.value)} maxLength={300} /></label>
            <label className="oc-campo ancho"><span>Causa</span><input value={causa} onChange={(e) => setCausa(e.target.value)} maxLength={300} /></label>
          </>}
          <div className="oc-campo ancho"><span>Plan de reacción <small>· un paso por renglón</small></span>
            <ol className="oc-pasos-ed">
              {plan.map((x, i) => (
                <li key={i}><b>{i + 1}</b>
                  <textarea value={x} aria-label={`Paso ${i + 1}`} onChange={(e) => setPlan((p) => p.map((y, k) => (k === i ? e.target.value : y)))} />
                  <button type="button" aria-label={`Quitar paso ${i + 1}`} disabled={plan.length === 1} onClick={() => setPlan((p) => p.filter((_, k) => k !== i))}>×</button></li>
              ))}
            </ol>
            <button type="button" className="oc-mas" onClick={() => setPlan((p) => [...p, ""])} disabled={plan.length >= 15}>+ Agregar paso</button>
          </div>
          <label className="oc-campo ancho"><span>Verificación de la causa</span><textarea value={verif} onChange={(e) => setVerif(e.target.value)} maxLength={600} /></label>
          {propone && <label className="oc-campo ancho"><span>Por qué se cambia <small>(obligatorio)</small></span><textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={1000} /></label>}
          {modo === "editar" && (
            <label className="oc-campo" style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} style={{ width: "auto" }} />
              <span>Activa <small>(si no, no sale al registrar ocurrencias)</small></span>
            </label>
          )}
          {error && <p className="oc-campo ancho" role="alert" style={{ color: "var(--oc-mal)", fontSize: 13, margin: 0 }}>{error}</p>}
        </div>
        <div className="cf-botones">
          <button type="button" className="cf-btn plano" onClick={alCerrar} disabled={ocupado}>Cancelar</button>
          <button type="button" className="cf-btn" onClick={guardar} disabled={ocupado}>{ocupado ? "Guardando…" : propone ? "Enviar a aprobación" : "Guardar"}</button>
        </div>
      </div>
    </div>
  );
}
