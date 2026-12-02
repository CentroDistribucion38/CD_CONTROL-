"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import { FRECUENCIAS, fmt, nombreComparable, textoDisparo, textoMeta, type Indicador, type Proceso, type Turno } from "@/modulos/gestion/semaforo";
import { activarIndicador, activarIndicadores, eliminarArea, eliminarIndicadores, guardarProceso, guardarTurno, unirIndicadores } from "../actions";
import { SoloVer } from "../comunes";
import { FichaIndicador, deIndicador, nuevoIndicador } from "../FichaIndicador";

type Pestana = "indicadores" | "procesos" | "turnos";

const aNum = (t: string): number | null => { const s = t.trim().replace(",", "."); return s !== "" && Number.isFinite(Number(s)) ? Number(s) : null };

export function Maestro({ turnos, procesos, indicadores, puedeEditar }: {
  turnos: Turno[]; procesos: Proceso[]; indicadores: Indicador[]; puedeEditar: boolean;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pend, start] = useTransition();
  const [pedir, dialogo] = useConfirmar();
  const [pestana, setPestana] = useState<Pestana>("indicadores");
  const [ficha, setFicha] = useState<ReturnType<typeof deIndicador> | null>(null);
  const [fp, setFp] = useState<{ id?: string; nombre: string; orden: string; activo: boolean } | null>(null);
  const [ft, setFt] = useState<{ id?: string; nombre: string; hora_ini: string; hora_fin: string; orden: string; activo: boolean } | null>(null);
  const pro = useMemo(() => new Map(procesos.map((p) => [p.id, p.nombre])), [procesos]);
  /* Cada KPI con sus PI debajo; al final los PI que no cuelgan de ningún KPI. */
  const ordenados = useMemo(() => {
    const o = (a: Indicador, b: Indicador) => a.orden - b.orden || a.codigo.localeCompare(b.codigo, "es", { numeric: true });
    const kpis = indicadores.filter((i) => i.tipo === "kpi").sort(o);
    const ids = new Set(kpis.map((k) => k.id));
    return [...kpis.flatMap((k) => [k, ...indicadores.filter((i) => i.tipo === "pi" && i.padre_id === k.id).sort(o)]),
      ...indicadores.filter((i) => i.tipo === "pi" && (!i.padre_id || !ids.has(i.padre_id))).sort(o)];
  }, [indicadores]);

  /* FILTROS: por KPI, por proceso (el dueño o uno que también lo usa) y por nombre/código. */
  const [fKpi, setFKpi] = useState("");
  const [fPro, setFPro] = useState("");
  const [fBusca, setFBusca] = useState("");
  const visibles = useMemo(() => {
    const ok = (i: Indicador) => i.tipo === "pi"
      && (!fKpi || (fKpi === "-" ? !i.padre_id : i.padre_id === fKpi))
      && (!fPro || (fPro === "-" ? !i.proceso_id : i.proceso_id === fPro || (i.procesos ?? []).includes(fPro)))
      && (!fBusca.trim() || nombreComparable(`${i.codigo} ${i.nombre}`).includes(nombreComparable(fBusca)));
    if (!fKpi && !fPro && !fBusca.trim()) return ordenados;
    const pis = new Set(ordenados.filter(ok).map((i) => i.id));
    const kpisCon = new Set(ordenados.filter((i) => pis.has(i.id) && i.padre_id).map((i) => i.padre_id!));
    const kpiSolo = (i: Indicador) => i.tipo === "kpi" && (fKpi ? i.id === fKpi : !fPro && !!fBusca.trim() && nombreComparable(`${i.codigo} ${i.nombre}`).includes(nombreComparable(fBusca)));
    return ordenados.filter((i) => pis.has(i.id) || kpisCon.has(i.id) || kpiSolo(i));
  }, [ordenados, fKpi, fPro, fBusca]);
  const hayFiltro = !!(fKpi || fPro || fBusca.trim());

  /* SELECCIÓN PARA ACCIONES EN BLOQUE: marcar un KPI marca también sus PI (los que se ven con el filtro). */
  const [sel, setSel] = useState<Set<string>>(new Set());
  const hijos = (k: Indicador) => visibles.filter((x) => x.padre_id === k.id).map((x) => x.id);
  const marcar = (i: Indicador, si: boolean) => setSel((s0) => {
    const n = new Set(s0);
    for (const id of [i.id, ...(i.tipo === "kpi" ? hijos(i) : [])]) { if (si) n.add(id); else n.delete(id) }
    return n;
  });
  const todos = visibles.length > 0 && visibles.every((i) => sel.has(i.id));
  const elegidos = indicadores.filter((i) => sel.has(i.id));
  const enBloque = (activo: boolean) => start(async () => {
    const r = await activarIndicadores([...sel], activo);
    fin(r, `${sel.size} ${activo ? "activado" : "desactivado"}${sel.size === 1 ? "" : "s"}.`, () => setSel(new Set()));
  });
  const eliminarSel = async () => {
    const ids = [...sel];
    const lista = elegidos.slice(0, 12).map((i) => i.codigo).join(", ") + (elegidos.length > 12 ? ` y ${elegidos.length - 12} más` : "");
    if (!(await pedir({ titulo: `¿Eliminar ${ids.length} indicador${ids.length === 1 ? "" : "es"}?`,
      dice: <><p>{lista}</p><p>Se borran de Supabase. No se puede deshacer.</p></>, confirmar: "Eliminar", peligro: true }))) return;
    start(async () => {
      let r = await eliminarIndicadores(ids, false);
      if (r.error) { avisar.mal(r.error); return }
      if ("historia" in r && r.historia?.length) {
        const h = r.historia;
        const nr = h.reduce((a, x) => a + x.resultados, 0), nd = h.reduce((a, x) => a + x.disparadores, 0);
        const sigue = await pedir({ titulo: `${h.length} tiene${h.length === 1 ? "" : "n"} datos capturados`,
          dice: <><p>{h.slice(0, 12).map((x) => `${x.codigo} (${x.resultados} resultado${x.resultados === 1 ? "" : "s"}${x.disparadores ? `, ${x.disparadores} disparador${x.disparadores === 1 ? "" : "es"}` : ""})`).join(" · ")}{h.length > 12 ? ` y ${h.length - 12} más` : ""}</p>
            <p>Si sigues, se borran también {nr} resultado{nr === 1 ? "" : "s"}{nd ? ` y ${nd} disparador${nd === 1 ? "" : "es"} con su 5 por qué y plan` : ""}. Para conservarlos, mejor desactívalos.</p></>,
          confirmar: "Eliminar todo", peligro: true });
        if (!sigue) return;
        r = await eliminarIndicadores(ids, true);
        if (r.error) { avisar.mal(r.error); return }
      }
      fin(r, `${ids.length} eliminado${ids.length === 1 ? "" : "s"}.`, () => setSel(new Set()));
    });
  };

  /* REPETIDOS: indicadores del mismo tipo con el mismo nombre (sin contar mayúsculas, tildes ni signos). Se unen en
     uno: queda el activo de código más bajo; los demás pasan a ser «el mismo PI en su área», con lo que capturaron. */
  const repetidos = useMemo(() => {
    const g = new Map<string, Indicador[]>();
    for (const i of indicadores) {
      const k = `${i.tipo}|${nombreComparable(i.nombre)}`;
      if (!nombreComparable(i.nombre)) continue;
      g.set(k, [...(g.get(k) ?? []), i]);
    }
    const cod = (a: Indicador, b: Indicador) => Number(b.activo) - Number(a.activo) || a.codigo.localeCompare(b.codigo, "es", { numeric: true });
    return [...g.values()].filter((x) => x.length > 1).map((x) => x.sort(cod))
      .sort((a, b) => (a[0].tipo === b[0].tipo ? a[0].codigo.localeCompare(b[0].codigo, "es", { numeric: true }) : a[0].tipo === "kpi" ? -1 : 1));
  }, [indicadores]);
  const [quedan, setQuedan] = useState<Record<string, string>>({});
  const reglas = (i: Indicador) => i.tipo === "kpi" ? "" : `${textoMeta(i)} · ${i.disparo_activo ? textoDisparo(i) : "sin disparador"}`;
  const nArea = (id: string | null) => (id ? pro.get(id) ?? "Área borrada" : "Sin área");
  const unir = async (grupos: Indicador[][]) => {
    const planes = grupos.map((g) => { const q = g.find((x) => x.id === quedan[g[0].id]) ?? g[0]; return { q, salen: g.filter((x) => x.id !== q.id) } });
    const dice = planes.map(({ q, salen }) => q.tipo === "kpi"
      ? `${salen.map((x) => x.codigo).join(", ")} → ${q.codigo} «${q.nombre}»: sus PI pasan a ${q.codigo}.`
      : `${salen.map((x) => `${x.codigo} (${nArea(x.proceso_id)})`).join(", ")} → ${q.codigo} «${q.nombre}»: ${salen.map((x) => nArea(x.proceso_id)).join(", ")} sigue${salen.length === 1 ? "" : "n"} capturando su dato en ${q.codigo}, con todo lo ya capturado.`
        + (salen.some((x) => reglas(x) !== reglas(q)) ? ` Queda la meta y el disparador de ${q.codigo} (${reglas(q)}).` : ""));
    if (!(await pedir({ titulo: grupos.length === 1 ? `¿Unir en ${planes[0].q.codigo}?` : `¿Unir los ${grupos.length} repetidos?`,
      dice: <>{dice.map((t, k) => <p key={k}>{t}</p>)}<p><b>Los repetidos se borran. No se puede deshacer.</b></p></>, confirmar: "Unir", peligro: true }))) return;
    start(async () => {
      let unidos = 0;
      for (const { q, salen } of planes) {
        const r = await unirIndicadores(q.id, salen.map((x) => x.id));
        if (r.error) { avisar.mal(unidos ? `Se unieron ${unidos}, pero ${q.codigo}: ${r.error}` : r.error); router.refresh(); return }
        unidos += salen.length;
      }
      avisar.bien(`Listo: ${unidos} repetido${unidos === 1 ? "" : "s"} unido${unidos === 1 ? "" : "s"}. Cada área conserva lo que capturó.`);
      router.refresh();
    });
  };

  /* Eliminar un proceso: solo si ningún indicador cuelga de él (si tiene, se desactiva o se le cambian los indicadores). */
  const eliminarProceso = async (p: Proceso) => {
    const n = indicadores.filter((i) => i.proceso_id === p.id).length;
    if (n) { avisar.mal(`«${p.nombre}» tiene ${n} indicador${n === 1 ? "" : "es"}. Pásalos a otro proceso o desactívalo en vez de eliminarlo.`); return }
    if (!(await pedir({ titulo: `¿Eliminar «${p.nombre}»?`, dice: "Se borra de Supabase y deja de salir en el tablero. No tiene indicadores.", confirmar: "Eliminar", peligro: true }))) return;
    start(async () => fin(await eliminarArea(p.id), `«${p.nombre}» eliminado.`, () => { if (fp?.id === p.id) setFp(null) }));
  };
  const fin = (r: { error?: string; ok?: boolean }, bien: string, cerrar: () => void) => {
    if (r.error) { avisar.mal(r.error); return }
    avisar.bien(bien); cerrar(); router.refresh();
  };

  return (
    <>
      {avisos}{dialogo}
      <section className="cabeza">
        <div>
          <p className="ojo">GESTIÓN · MAESTRO</p>
          <h1>Maestro</h1>
          <p className="sub">
            Aquí se parametriza todo: los turnos, los procesos y los indicadores. El KPI es solo su nombre y agrupa a sus PI;
            cada PI lleva su meta, su frecuencia, cómo se captura y cuándo salta su disparador. Nada de esto está escrito en el código.
          </p>
        </div>
      </section>

      {!puedeEditar && <SoloVer />}

      <div className="gs-chips" role="tablist">
        {([["indicadores", `Indicadores (${indicadores.length})${repetidos.length ? ` · ${repetidos.length} repetidos` : ""}`], ["procesos", `Procesos (${procesos.length})`], ["turnos", `Turnos (${turnos.length})`]] as [Pestana, string][]).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={pestana === k} className={pestana === k ? "on" : ""} onClick={() => setPestana(k)}>{t}</button>
        ))}
      </div>

      {/* ============================ INDICADORES ============================ */}
      {pestana === "indicadores" && (<>
        {puedeEditar && (
          <div className="gs-acc">
            <button type="button" className="btn" onClick={() => setFicha(nuevoIndicador(turnos, null))}>+ Nuevo KPI</button>
            <button type="button" className="btn plano" disabled={!indicadores.some((i) => i.tipo === "kpi" && i.activo)}
              title={indicadores.some((i) => i.tipo === "kpi" && i.activo) ? undefined : "Primero crea un KPI"}
              onClick={() => setFicha({ ...nuevoIndicador(turnos, null), tipo: "pi" })}>+ Nuevo PI</button>
          </div>
        )}

        <div className="gs-mfiltros">
          <label><span>KPI</span>
            <select value={fKpi} onChange={(e) => setFKpi(e.target.value)}>
              <option value="">Todos los KPI</option>
              {indicadores.filter((i) => i.tipo === "kpi").sort((a, b) => a.codigo.localeCompare(b.codigo, "es", { numeric: true }))
                .map((k) => <option key={k.id} value={k.id}>{k.codigo} · {k.nombre}{k.activo ? "" : " (inactivo)"}</option>)}
              <option value="-">PI sin KPI</option>
            </select>
          </label>
          <label><span>Proceso</span>
            <select value={fPro} onChange={(e) => setFPro(e.target.value)}>
              <option value="">Todos los procesos</option>
              {procesos.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.activo ? "" : " (inactivo)"}</option>)}
              <option value="-">Sin proceso</option>
            </select>
          </label>
          <label><span>Buscar</span>
            <input value={fBusca} onChange={(e) => setFBusca(e.target.value)} placeholder="Nombre o código" /></label>
          <div className="gs-fin">
            <small>{visibles.filter((i) => i.tipo === "pi").length} PI{hayFiltro ? ` de ${indicadores.filter((i) => i.tipo === "pi").length}` : ""}</small>
            {hayFiltro && <button type="button" className="btn plano" onClick={() => { setFKpi(""); setFPro(""); setFBusca("") }}>Quitar filtros</button>}
          </div>
        </div>

        <div className="gs-scroll">
          <table className="gs-t">
            <thead><tr>{puedeEditar && <th className="gs-sel"><input type="checkbox" aria-label="Marcar todos" checked={todos}
              ref={(el) => { if (el) el.indeterminate = sel.size > 0 && !todos }} onChange={(e) => setSel(e.target.checked ? new Set(visibles.map((i) => i.id)) : new Set())} /></th>}<th>Código</th><th>Indicador</th><th>Proceso</th><th>Meta</th><th>Frecuencia</th><th>Disparador</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {visibles.map((i) => i.tipo === "kpi" ? (
                <tr key={i.id} className={"gs-kpi" + (i.activo ? "" : " off") + (sel.has(i.id) ? " sel" : "")}>
                  {puedeEditar && <td className="gs-sel"><input type="checkbox" aria-label={`Marcar ${i.codigo}`} checked={sel.has(i.id)} onChange={(e) => marcar(i, e.target.checked)} /></td>}
                  <td className="mono">{i.codigo}</td>
                  <td colSpan={5}><span className="gs-tipo kpi">KPI</span><span className="gs-nom">{i.nombre}</span>
                    <small className="gs-sub">{indicadores.filter((x) => x.padre_id === i.id).length} PI · todas las áreas</small></td>
                  <td>{i.activo ? "Activo" : "Inactivo"}</td>
                  <td className="gs-acc">
                    {puedeEditar && <>
                      <button type="button" className="btn plano" onClick={() => setFicha(deIndicador(i, turnos))}>Editar</button>
                      <button type="button" className="btn plano" disabled={pend} onClick={() => start(async () => fin(await activarIndicador(i.id, !i.activo), i.activo ? "KPI desactivado." : "KPI activado.", () => {}))}>{i.activo ? "Desactivar" : "Activar"}</button>
                    </>}
                  </td>
                </tr>
              ) : (
                <tr key={i.id} className={(i.activo ? "" : "off") + (sel.has(i.id) ? " sel" : "")}>
                  {puedeEditar && <td className="gs-sel"><input type="checkbox" aria-label={`Marcar ${i.codigo}`} checked={sel.has(i.id)} onChange={(e) => marcar(i, e.target.checked)} /></td>}
                  <td className="mono">{i.codigo}</td>
                  <td><span className="gs-tipo pi">PI</span><span className="gs-nom">{i.nombre}</span>
                    <small className="gs-sub">{i.padre_id ? `de ${indicadores.find((k) => k.id === i.padre_id)?.nombre ?? "—"}` : "sin KPI"}</small></td>
                  <td>{i.proceso_id ? pro.get(i.proceso_id) : "—"}<small className="gs-sub">Reunión nivel {i.nivel_reunion}</small></td>
                  <td className="gs-meta">{textoMeta(i)}</td>
                  <td>{FRECUENCIAS.find((x) => x.k === i.frecuencia)?.nombre}<small className="gs-sub">{i.captura === "turnos" ? `por turno (${i.turnos.length || "todos"})` : "valor único"}</small></td>
                  <td>{i.disparo_activo ? textoDisparo(i) : "—"}</td>
                  <td>{i.activo ? "Activo" : "Inactivo"}</td>
                  <td className="gs-acc">
                    {puedeEditar && <>
                      <button type="button" className="btn plano" onClick={() => setFicha(deIndicador(i, turnos))}>Editar</button>
                      <button type="button" className="btn plano" disabled={pend} onClick={() => start(async () => fin(await activarIndicador(i.id, !i.activo), i.activo ? "Indicador desactivado." : "Indicador activado.", () => {}))}>{i.activo ? "Desactivar" : "Activar"}</button>
                    </>}
                  </td>
                </tr>
              ))}
              {indicadores.length > 0 && !visibles.length && <tr><td colSpan={puedeEditar ? 9 : 8} className="gs-vacio">Ningún indicador con ese filtro.</td></tr>}
              {!indicadores.length && <tr><td colSpan={puedeEditar ? 9 : 8} className="gs-vacio">Todavía no hay indicadores. Crea primero el KPI (solo su nombre) y después sus PI.</td></tr>}
            </tbody>
          </table>
        </div>
        {puedeEditar && sel.size > 0 && (
          <div className="gs-guardar gs-bloque" role="region" aria-label="Acciones con los marcados">
            <span><b>{sel.size}</b> marcado{sel.size === 1 ? "" : "s"}</span>
            <span className="gs-acc">
              <button type="button" className="btn plano" disabled={pend} onClick={() => setSel(new Set())}>Quitar marcas</button>
              <button type="button" className="btn plano" disabled={pend} onClick={() => enBloque(true)}>Activar</button>
              <button type="button" className="btn plano" disabled={pend} onClick={() => enBloque(false)}>Desactivar</button>
              <button type="button" className="btn gs-borrar" disabled={pend} onClick={eliminarSel}>{pend ? "Trabajando…" : `Eliminar (${sel.size})`}</button>
            </span>
          </div>
        )}
      </>)}

      {pestana === "indicadores" && repetidos.length > 0 && (
        <details className="gs-repetidos">
          <summary>Repetidos <b>{repetidos.length}</b> <small>el mismo indicador creado más de una vez · únelos en uno y cada área sigue con su dato</small></summary>
          {puedeEditar && repetidos.length > 1 && (
            <div className="gs-acc"><button type="button" className="btn" disabled={pend} onClick={() => unir(repetidos)}>Unir todos ({repetidos.length})</button></div>
          )}
          {repetidos.map((g) => {
            const q = g.find((x) => x.id === quedan[g[0].id]) ?? g[0];
            return (
              <section key={g[0].id} className="gs-rep">
                <header><span className={"gs-tipo " + g[0].tipo}>{g[0].tipo.toUpperCase()}</span><b>{q.nombre}</b><small>{g.length} veces</small></header>
                {g.map((i) => (
                  <label key={i.id} className={"gs-rep-fila" + (i.id === q.id ? " queda" : "")}>
                    <input type="radio" name={`rep-${g[0].id}`} checked={i.id === q.id} disabled={!puedeEditar} onChange={() => setQuedan((x) => ({ ...x, [g[0].id]: i.id }))} />
                    <span className="mono">{i.codigo}</span>
                    <span>{i.tipo === "kpi" ? `${indicadores.filter((x) => x.padre_id === i.id).length} PI` : nArea(i.proceso_id)}</span>
                    <span className="gs-sub">{reglas(i)}{!i.activo && " · inactivo"}</span>
                    <em>{i.id === q.id ? "queda" : "se une"}</em>
                  </label>
                ))}
                {puedeEditar && <div className="gs-acc"><button type="button" className="btn plano" disabled={pend} onClick={() => unir([g])}>Unir en {q.codigo}</button></div>}
              </section>
            );
          })}
        </details>
      )}

      {ficha && <FichaIndicador key={ficha.id ?? "nuevo-" + ficha.tipo} inicial={ficha} indicadores={indicadores} procesos={procesos} turnos={turnos} cerrar={() => setFicha(null)} />}

      {/* ============================ PROCESOS ============================ */}
      {pestana === "procesos" && (<>
        {puedeEditar && !fp && <div><button type="button" className="btn" onClick={() => setFp({ nombre: "", orden: "0", activo: true })}>+ Nuevo proceso</button></div>}
        {fp && (
          <section className="gs-form">
            <h2>{fp.id ? "Editar proceso" : "Nuevo proceso"}</h2>
            <div className="gs-grid">
              <label className="ancho">Nombre<input value={fp.nombre} onChange={(e) => setFp({ ...fp, nombre: e.target.value })} placeholder="Ej.: Despachos" /></label>
              <label>Orden<input inputMode="numeric" value={fp.orden} onChange={(e) => setFp({ ...fp, orden: e.target.value })} /></label>
              <label className="gs-chk"><input type="checkbox" checked={fp.activo} onChange={(e) => setFp({ ...fp, activo: e.target.checked })} />Activo</label>
            </div>
            <div className="gs-acc">
              <button type="button" className="btn" disabled={pend} onClick={() => start(async () => fin(await guardarProceso({ id: fp.id, nombre: fp.nombre, orden: aNum(fp.orden) ?? 0, activo: fp.activo }), "Proceso guardado.", () => setFp(null)))}>Guardar proceso</button>
              <button type="button" className="btn plano" onClick={() => setFp(null)}>Cancelar</button>
            </div>
          </section>
        )}
        <div className="gs-scroll">
          <table className="gs-t">
            <thead><tr><th>Proceso</th><th>Indicadores</th><th>Orden</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {procesos.map((p) => (
                <tr key={p.id} className={p.activo ? "" : "off"}>
                  <td><span className="gs-nom">{p.nombre}</span></td>
                  <td>{indicadores.filter((i) => i.proceso_id === p.id).length}</td><td>{p.orden}</td><td>{p.activo ? "Activo" : "Inactivo"}</td>
                  <td className="gs-acc">{puedeEditar && (<>
                    <button type="button" className="btn plano" onClick={() => setFp({ id: p.id, nombre: p.nombre, orden: String(p.orden), activo: p.activo })}>Editar</button>
                    <button type="button" className="btn plano gs-borrar" disabled={pend} onClick={() => eliminarProceso(p)}>Eliminar</button>
                  </>)}</td>
                </tr>
              ))}
              {!procesos.length && <tr><td colSpan={5} className="gs-vacio">Sin procesos todavía. Los indicadores pueden quedar sin proceso, pero agruparlos ayuda al tablero.</td></tr>}
            </tbody>
          </table>
        </div>
      </>)}

      {/* ============================ TURNOS ============================ */}
      {pestana === "turnos" && (<>
        {puedeEditar && !ft && <div><button type="button" className="btn" onClick={() => setFt({ nombre: "", hora_ini: "06:00", hora_fin: "14:00", orden: String(turnos.length + 1), activo: true })}>+ Nuevo turno</button></div>}
        {ft && (
          <section className="gs-form">
            <h2>{ft.id ? "Editar turno" : "Nuevo turno"}</h2>
            <div className="gs-grid">
              <label className="ancho">Nombre<input value={ft.nombre} onChange={(e) => setFt({ ...ft, nombre: e.target.value })} placeholder="Ej.: Turno 1" /></label>
              <label>Desde<input type="time" value={ft.hora_ini} onChange={(e) => setFt({ ...ft, hora_ini: e.target.value })} /></label>
              <label>Hasta<input type="time" value={ft.hora_fin} onChange={(e) => setFt({ ...ft, hora_fin: e.target.value })} /></label>
              <label>Orden<input inputMode="numeric" value={ft.orden} onChange={(e) => setFt({ ...ft, orden: e.target.value })} /></label>
              <label className="gs-chk"><input type="checkbox" checked={ft.activo} onChange={(e) => setFt({ ...ft, activo: e.target.checked })} />Activo</label>
            </div>
            <p className="gs-previa">Un turno que termina antes de empezar (por ejemplo 22:00 a 06:00) cruza la medianoche. El orden decide qué turno es «el último» del día para el disparador.</p>
            <div className="gs-acc">
              <button type="button" className="btn" disabled={pend} onClick={() => start(async () => fin(await guardarTurno({ id: ft.id, nombre: ft.nombre, hora_ini: ft.hora_ini, hora_fin: ft.hora_fin, orden: aNum(ft.orden) ?? 0, activo: ft.activo }), "Turno guardado.", () => setFt(null)))}>Guardar turno</button>
              <button type="button" className="btn plano" onClick={() => setFt(null)}>Cancelar</button>
            </div>
          </section>
        )}
        <div className="gs-scroll">
          <table className="gs-t">
            <thead><tr><th>Turno</th><th>Horario</th><th>Orden</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {turnos.map((t) => (
                <tr key={t.id} className={t.activo ? "" : "off"}>
                  <td><span className="gs-nom">{t.nombre}</span></td><td className="mono">{t.hora_ini.slice(0, 5)} – {t.hora_fin.slice(0, 5)}</td>
                  <td>{fmt(t.orden)}</td><td>{t.activo ? "Activo" : "Inactivo"}</td>
                  <td className="gs-acc">{puedeEditar && <button type="button" className="btn plano" onClick={() => setFt({ id: t.id, nombre: t.nombre, hora_ini: t.hora_ini.slice(0, 5), hora_fin: t.hora_fin.slice(0, 5), orden: String(t.orden), activo: t.activo })}>Editar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>)}
    </>
  );
}
