"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  PESO, RELEVO, conUnidad, diaCorto, inicioPeriodo, sumarDias, textoMeta,
  type Accion, type Analisis, type Disparador, type Estado, type Indicador, type Proceso, type Resultado, type Turno,
} from "@/modulos/gestion/semaforo";
import { Areas } from "./Areas";
import { Capturar } from "./Capturar";
import { FichaIndicador, deIndicador, nuevoIndicador } from "./FichaIndicador";
import { BolsaArea } from "./BolsaArea";
import { Turnos } from "./Turnos";
import { Hoja5W } from "./Hoja5W";
import { PlanAccion } from "./PlanAccion";

import { CampoFecha } from "@/components/CampoFecha";
/* ---------- pequeñas utilidades ---------- */
const DOW = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const ddmm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
const corto = (n: string) => n.replace(/^Turno\s*/i, "");
const diasEntre = (d: string, h: string) => {
  const out: string[] = [];
  for (let f = d; f <= h && out.length < 62; f = sumarDias(f, 1)) out.push(f);
  return out;
};
/** «turnos», «días», «semanas» o «meses»: lo que cuenta el disparador de ese indicador. */
export const unidadDisparo = (i: Pick<Indicador, "frecuencia" | "captura">, n: number) => {
  const [uno, varios] = i.frecuencia === "semana" ? ["semana", "semanas"] : i.frecuencia === "mes" ? ["mes", "meses"]
    : i.captura === "turnos" ? ["turno", "turnos"] : ["día", "días"];
  return n === 1 ? uno : varios;
};
export const textoDisparador = (i: Indicador) =>
  i.disparo_activo ? `No cumple ${i.disparo_consecutivos} ${unidadDisparo(i, i.disparo_consecutivos)}` : "Sin disparador";

/** En qué va el 5W de un disparador: la palabra y la clase del rótulo. */
export function estado5w(d: Disparador, a?: Analisis | null): { t: string; c: string } {
  if (d.estado === "cerrado") return { t: "Cerrado", c: "ok" };
  if (d.estado === "descartado") return { t: "Descartado", c: "gris" };
  if (!a) return { t: "Pendiente", c: "mal" };
  const p = RELEVO.find((r) => r.n === (a.paso ?? 1)) ?? RELEVO[0];
  return { t: p.n === 4 ? "En OPL" : `En ${p.quien}`, c: "va" };
}

type Hoja = "tablero" | "plan";

/** Una ocurrencia como se ve en el tablero: su código, etapa, falla y lo que pasó con el plan de reacción. */
export type OcTablero = {
  id: string; codigo: string; etapa: string; fecha: string; turno: string | null; proceso: string | null;
  resultado: string | null; falla: string | null; descripcion: string;
};
const RESULTADO_OC: Record<string, string> = { funciono: "El plan funcionó", ajustar: "Funcionó, hay que mejorar el plan", no_funciono: "El plan no funcionó", nueva: "Falla nueva" };
const ETAPA_OC: Record<string, string> = { abierta: "Visto bueno ABI", investigacion: "En 5W", cerrada: "Cerrada" };

export function Tablero({ d, h, hoy, maxDias, turnos, procesos, indicadores, resultados, disparadores, analisis, acciones, faltaSql, puedeIndicador, puedeCapturar, puede5w, areasRoturas, enOcurrencias = {}, ocSueltas = [], puedeOc = false }: {
  d: string; h: string; hoy: string; maxDias: number;
  turnos: Turno[]; procesos: Proceso[]; indicadores: Indicador[]; resultados: Resultado[]; disparadores: Disparador[];
  analisis: Analisis[]; acciones: Accion[]; faltaSql: boolean; puedeIndicador: boolean; puedeCapturar: boolean; puede5w: boolean; areasRoturas: string[];
  /** Los disparadores que ya tienen su ocurrencia en el módulo Ocurrencias (id, código y etapa). */
  enOcurrencias?: Record<string, OcTablero>; puedeOc?: boolean;
  /** Las ocurrencias abiertas sin disparador (a mano), de estas fechas o todavía abiertas. */
  ocSueltas?: OcTablero[];
}) {
  const router = useRouter();
  const [hoja, setHoja] = useState<Hoja>("tablero");
  const [area, setArea] = useState<string>("todas");
  const [ficha, setFicha] = useState<ReturnType<typeof deIndicador> | null>(null);
  const [verAreas, setVerAreas] = useState(false);
  const [bolsa, setBolsa] = useState<{ kpi: Indicador; area: string | null } | null>(null);
  const [verTurnos, setVerTurnos] = useState(false);
  const [inactivos, setInactivos] = useState(false);
  const [celda, setCelda] = useState<{ i: Indicador; f: string; t?: Turno; r?: Resultado } | null>(null);
  const [abre, setAbre] = useState<"fechas" | "param" | null>(null);
  const dropsRef = useRef<HTMLDivElement>(null);
  /* Los desplegables se cierran al tocar fuera. */
  useEffect(() => {
    if (!abre) return;
    const fuera = (e: MouseEvent) => { if (dropsRef.current && !dropsRef.current.contains(e.target as Node)) setAbre(null) };
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [abre]);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [desde, setDesde] = useState(d);
  const [hasta, setHasta] = useState(h);
  useEffect(() => { setDesde(d); setHasta(h) }, [d, h]);
  /* El área escogida se recuerda en este navegador: al volver al tablero abre en la misma. */
  useEffect(() => {
    try { const g = localStorage.getItem("gestion.area"); if (g) setArea(g) } catch { /* sin almacenamiento: queda «Todas» */ }
  }, []);
  const elegirArea = (id: string) => {
    setArea(id);
    try { localStorage.setItem("gestion.area", id) } catch { /* sin almacenamiento */ }
  };
  /* Si el área escogida se desactivó o se eliminó, vuelve a «Todas». */
  useEffect(() => {
    if (area !== "todas" && area !== "ninguna" && !procesos.some((p) => p.activo && p.id === area)) setArea("todas");
  }, [procesos, area]);

  const tActivos = useMemo(() => [...turnos].filter((t) => t.activo).sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre)), [turnos]);
  const turnoPorId = useMemo(() => new Map(turnos.map((t) => [t.id, t])), [turnos]);
  const indPorId = useMemo(() => new Map(indicadores.map((i) => [i.id, i])), [indicadores]);
  const anPor = useMemo(() => new Map(analisis.map((a) => [a.disparador_id, a])), [analisis]);
  const dias = useMemo(() => diasEntre(d, h), [d, h]);
  const nT = Math.max(1, tActivos.length);
  const opcionesArea = [{ id: "todas", nombre: "Todas" }, ...procesos.filter((p) => p.activo),
    ...(indicadores.some((i) => i.activo && i.tipo === "pi" && (!i.proceso_id || !procesos.some((p) => p.activo && p.id === i.proceso_id))) ? [{ id: "ninguna", nombre: "Sin área" }] : [])];
  const enArea = (i?: Indicador) => !!i && (area === "todas" || (area === "ninguna" ? !i.proceso_id : i.proceso_id === area));
  /* Para la barra de áreas: cuántos PI activos tiene cada una y cuántos disparadores siguen abiertos. */
  const porArea = useMemo(() => {
    const idDe = (i: Indicador) => (i.proceso_id && procesos.some((p) => p.activo && p.id === i.proceso_id) ? i.proceso_id : "ninguna");
    const pis = new Map<string, number>(), alertas = new Map<string, number>();
    for (const i of indicadores) if (i.activo && i.tipo === "pi") { const k = idDe(i); pis.set(k, (pis.get(k) ?? 0) + 1) }
    for (const x of disparadores) {
      if (x.estado !== "activo") continue;
      const i = indicadores.find((y) => y.id === x.indicador_id); if (!i) continue;
      const k = idDe(i); alertas.set(k, (alertas.get(k) ?? 0) + 1);
    }
    let tp = 0, ta = 0; pis.forEach((n) => { tp += n }); alertas.forEach((n) => { ta += n });
    pis.set("todas", tp); alertas.set("todas", ta);
    return { pis, alertas };
  }, [indicadores, disparadores, procesos]);

  /* Resultado por indicador · fecha · turno ("-" = sin turno). */
  const res = useMemo(() => {
    const m = new Map<string, Resultado>();
    for (const r of resultados) m.set(`${r.indicador_id}|${r.fecha}|${r.turno_id ?? "-"}`, r);
    return m;
  }, [resultados]);

  /* EL KPI ES DE TODAS LAS ÁREAS (0 Lesiones va en Líneas, en Maquila…): el área la pone cada PI. Un KPI sale SOLO
     en el área donde tenga PI: un KPI sin PI no se mide y no sale en el tablero (sus PI se le ligan desde el Maestro). */
  const vista = useMemo(() => {
    const ok = (i: Indicador) => i.activo || inactivos;
    const pis = indicadores.filter((i) => i.tipo === "pi" && ok(i) && enArea(i));
    const conPi = new Set(pis.map((i) => i.padre_id).filter(Boolean));
    return indicadores.filter((i) => ok(i) && (i.tipo === "pi" ? enArea(i) : conPi.has(i.id)));
  }, [indicadores, area, inactivos]); // eslint-disable-line react-hooks/exhaustive-deps
  const nInactivos = indicadores.filter((i) => !i.activo).length;
  const areaNueva = area !== "todas" && area !== "ninguna" ? area : null;
  const crear = (enArea: string | null, padre?: Indicador) => { setAbre(null); setFicha(nuevoIndicador(turnos, enArea, padre)) };

  /* Orden: por área y, dentro, cada KPI con los PI DE ESA ÁREA debajo. El mismo KPI puede salir en varias áreas. */
  type Fila = { grupo: string; id: string } | { i: Indicador; pi: boolean; en: string | null; n?: number };
  const filas = useMemo(() => {
    const orden = (xs: Indicador[]) => [...xs].sort((a, b) => a.orden - b.orden || a.codigo.localeCompare(b.codigo, "es", { numeric: true }));
    const kpis = orden(vista.filter((i) => i.tipo === "kpi"));
    const kpiIds = new Set(kpis.map((k) => k.id));
    const pis = vista.filter((i) => i.tipo === "pi");
    const out: Fila[] = [];
    const grupo = (id: string, nombre: string, xs: Indicador[]) => {
      if (!xs.length) return;
      const en = id === "ninguna" ? null : id;
      if (area === "todas") out.push({ grupo: nombre, id });
      const porKpi = new Map<string, Indicador[]>(), sueltos: Indicador[] = [];
      for (const p of xs) if (p.padre_id && kpiIds.has(p.padre_id)) { const a = porKpi.get(p.padre_id); a ? a.push(p) : porKpi.set(p.padre_id, [p]) } else sueltos.push(p);
      for (const k of kpis) {
        const suyos = porKpi.get(k.id); if (!suyos) continue;
        out.push({ i: k, pi: false, en, n: suyos.length });
        for (const p of orden(suyos)) out.push({ i: p, pi: true, en });
      }
      for (const p of orden(sueltos)) out.push({ i: p, pi: false, en });
    };
    for (const p of procesos.filter((p) => p.activo)) grupo(p.id, p.nombre, pis.filter((i) => i.proceso_id === p.id));
    grupo("ninguna", "Sin área", pis.filter((i) => !i.proceso_id || !procesos.some((p) => p.activo && p.id === i.proceso_id)));
    return out;
  }, [vista, procesos, area]);

  /* El último resultado del rango de cada indicador: con eso se cuenta quién cumple. */
  const ultimo = useMemo(() => {
    const m = new Map<string, Estado>();
    const ord = (r: Resultado) => r.fecha + String(r.turno_id ? turnoPorId.get(r.turno_id)?.orden ?? 0 : 0).padStart(4, "0");
    const rs = resultados.filter((r) => r.fecha <= h && r.fecha >= inicioPeriodo(d, "mes")).sort((a, b) => ord(a).localeCompare(ord(b)));
    for (const r of rs) {
      const i = indPorId.get(r.indicador_id);
      if (!i) continue;
      if (i.frecuencia === "dia" && r.fecha < d) continue;
      m.set(r.indicador_id, r.estado);
    }
    return m;
  }, [resultados, indPorId, turnoPorId, d, h]);

  const ocurrencias = useMemo(() => disparadores
    .filter((x) => enArea(indPorId.get(x.indicador_id)) && ((x.fecha >= d && x.fecha <= h) || x.estado === "activo"))
    .sort((a, b) => (a.estado === "activo") === (b.estado === "activo") ? b.fecha.localeCompare(a.fecha) || b.creado_en.localeCompare(a.creado_en) : a.estado === "activo" ? -1 : 1),
  [disparadores, indPorId, d, h, area]); // eslint-disable-line react-hooks/exhaustive-deps
  /* LAS OCURRENCIAS A MANO (sin disparador), del área que se mira. */
  const nomArea = area === "todas" || area === "ninguna" ? null : procesos.find((p) => p.id === area)?.nombre ?? null;
  const sueltas = ocSueltas.filter((o) => area === "todas" || (nomArea && (o.proceso ?? "").toLowerCase() === nomArea.toLowerCase()));
  /* La marca roja del renglón: disparador abierto cuya ocurrencia (si tiene) no se ha cerrado. */
  const activos = useMemo(() => new Set(disparadores.filter((x) => x.estado === "activo" && enOcurrencias[x.id]?.etapa !== "cerrada").map((x) => x.indicador_id)), [disparadores, enOcurrencias]);
  /* LA OCURRENCIA DEL INDICADOR, en su renglón: la más reciente de las de estas fechas (o la que siga abierta). */
  const ocDeInd = useMemo(() => {
    const m = new Map<string, OcTablero>();
    for (const x of ocurrencias) { const oc = enOcurrencias[x.id]; if (oc && !m.has(x.indicador_id)) m.set(x.indicador_id, oc) }
    return m;
  }, [ocurrencias, enOcurrencias]);
  /* EL DISPARADOR ABIERTO SIN OCURRENCIA, en su renglón: «Resolver» ahí mismo, sin bajar hasta la lista. */
  const resolverDe = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of ocurrencias) if (x.estado === "activo" && !enOcurrencias[x.id] && !anPor.get(x.id) && !m.has(x.indicador_id)) m.set(x.indicador_id, x.id);
    return m;
  }, [ocurrencias, enOcurrencias, anPor]);

  /* Lo que se mide son los PI: el KPI es solo el nombre que los agrupa. */
  const medibles = vista.filter((i) => i.tipo === "pi");
  const cuenta = (e: Estado | null) => medibles.filter((i) => i.activo).filter((i) => (ultimo.get(i.id) ?? null) === e).length;
  const descartados = new Set(disparadores.filter((x) => x.estado === "descartado").map((x) => x.id));
  const indDeDisp = useMemo(() => new Map(disparadores.map((x) => [x.id, x.indicador_id])), [disparadores]);
  const abiertas = acciones.filter((a) => a.estado === "abierta" && !descartados.has(a.disparador_id) && enArea(indPorId.get(indDeDisp.get(a.disparador_id) ?? ""))).length;

  const ir = (nd: string, nh: string) => {
    let a = nd, b = nh;
    if (a > b) [a, b] = [b, a];
    if (b > hoy) b = hoy;
    router.push(`/gestion?d=${a}&h=${b}`);
  };
  const lunes = inicioPeriodo(hoy, "semana");
  const atajos: [string, string, string][] = [
    ["Hoy", hoy, hoy], ["3 días", sumarDias(hoy, -2), hoy], ["7 días", sumarDias(hoy, -6), hoy], ["Esta semana", lunes, hoy],
    ["Semana pasada", sumarDias(lunes, -7), sumarDias(lunes, -1)], ["Este mes", inicioPeriodo(hoy, "mes"), hoy],
  ];

  const disp = abierto ? disparadores.find((x) => x.id === abierto) ?? null : null;

  return (
    <>
      <section className="cabeza">
        <div>
          <p className="ojo">GESTIÓN · TABLERO</p>
          <h1>Indicador · Meta · Disparador</h1>
          <p className="sub">
            Todo se parametriza aquí: toca un indicador para abrir su ficha (meta, captura, turnos, disparador), una casilla para
            escribir su resultado, y <b>Parametrizar</b> para crear indicadores, áreas y turnos. Lo que no cumple salta abajo como
            {" "}<b>ocurrencia</b> y se resuelve en el módulo <b>Ocurrencias</b>: falla conocida, plan de reacción y, si no funcionó, el <b>5W</b> en relevo. Las acciones quedan en <b>Plan de acción</b>.
          </p>
        </div>
      </section>

      <div className="tb-linea">
        <div className="tb-hojas" role="tablist" aria-label="Hoja">
          <button type="button" role="tab" aria-selected={hoja === "tablero"} className={hoja === "tablero" ? "on" : ""} onClick={() => setHoja("tablero")}>Tablero</button>
          <button type="button" role="tab" aria-selected={hoja === "plan"} className={hoja === "plan" ? "on" : ""} onClick={() => setHoja("plan")}>
            Plan de acción {abiertas > 0 && <em>{abiertas}</em>}
          </button>
        </div>
        <div className="tb-drops" ref={dropsRef} onKeyDown={(e) => { if (e.key === "Escape") setAbre(null) }}>
          {puedeIndicador && (
            <div className="tb-dropw">
              <button type="button" className={"tb-drop tb-param" + (abre === "param" ? " ab" : "")} aria-haspopup="menu" aria-expanded={abre === "param"} onClick={() => setAbre(abre === "param" ? null : "param")}>
                <b>Parametrizar</b><i aria-hidden>▾</i>
              </button>
              {abre === "param" && (
                <div className="tb-pop tb-pop-param" role="menu" aria-label="Parametrizar">
                  <button type="button" role="menuitem" onClick={() => crear(areaNueva)}>+ Nuevo indicador<small>KPI o PI{areaNueva ? ` · en ${opcionesArea.find((p) => p.id === areaNueva)?.nombre}` : ""}</small></button>
                  <button type="button" role="menuitem" onClick={() => { setAbre(null); setVerAreas(true) }}>Áreas<small>agregar, ordenar, activar, eliminar</small></button>
                  <button type="button" role="menuitem" onClick={() => { setAbre(null); setVerTurnos(true) }}>Turnos<small>las columnas de cada día · horario y orden</small></button>
                  {nInactivos > 0 && (
                    <button type="button" role="menuitemcheckbox" aria-checked={inactivos} onClick={() => { setAbre(null); setInactivos(!inactivos) }}>
                      {inactivos ? "Ocultar" : "Mostrar"} inactivos ({nInactivos})<small>para activarlos o eliminarlos desde su ficha</small>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {hoja === "tablero" && (
            <div className="tb-dropw">
              <button type="button" className={"tb-drop" + (abre === "fechas" ? " ab" : "")} aria-haspopup="dialog" aria-expanded={abre === "fechas"} onClick={() => { setDesde(d); setHasta(h); setAbre(abre === "fechas" ? null : "fechas") }}>
                <small>Fechas</small><b>{d === h ? diaCorto(d) : `${diaCorto(d)} – ${diaCorto(h)}`}</b><i aria-hidden>▾</i>
              </button>
              {abre === "fechas" && (
                <div className="tb-pop tb-pop-fechas" role="dialog" aria-label="Fechas">
                  <div className="tb-at">
                    {atajos.map(([t, a, b]) => <button key={t} type="button" className={a === d && b === h ? "on" : ""} onClick={() => { setAbre(null); ir(a, b) }}>{t}</button>)}
                  </div>
                  <div className="tb-cal">
                    <label>Desde<CampoFecha value={desde} max={hoy} onChange={(e) => setDesde(e.target.value)} hasta={hasta} alHasta={(e) => setHasta(e.target.value)} /></label>
                    <label>Hasta<CampoFecha value={hasta} max={hoy} onChange={(e) => setHasta(e.target.value)} desde={desde} alDesde={(e) => setDesde(e.target.value)} /></label>
                  </div>
                  <div className="tb-ver">
                    <small>Máximo {maxDias} días</small>
                    <button type="button" disabled={!desde || !hasta} onClick={() => { setAbre(null); ir(desde, hasta) }}>Ver</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* LAS ÁREAS A LA VISTA: un toque y el tablero, el flujo y el plan quedan en esa área. */}
      <nav className="tb-areas" aria-label="Área">
        <span className="tb-areas-t">Área</span>
        <div className="tb-areas-l" role="radiogroup" aria-label="Área">
          {opcionesArea.map((p) => {
            const on = area === p.id, n = porArea.pis.get(p.id) ?? 0, al = porArea.alertas.get(p.id) ?? 0;
            return (
              <button key={p.id} type="button" role="radio" aria-checked={on} className={on ? "on" : ""} onClick={() => elegirArea(p.id)}
                title={al ? `${al} disparador${al === 1 ? "" : "es"} abierto${al === 1 ? "" : "s"}` : undefined}>
                <span className="tb-a-top"><b>{p.nombre}</b>{al > 0 && <em aria-label={`${al} abiertos`}>{al}</em>}</span>
                <small>{n} PI</small>
              </button>
            );
          })}
        </div>
        {puedeIndicador && <button type="button" className="tb-areas-ed" onClick={() => setVerAreas(true)} title="Agregar, ordenar o activar áreas" aria-label="Editar áreas">✎</button>}
      </nav>

      {faltaSql && <p className="gs-solover">Falta crear las tablas del 5W: corre <b>supabase/migraciones/2026-10-gestion-5why-plan.sql</b> y después <b>2026-11-gestion-tablero-relevo.sql</b>.</p>}

      {hoja === "plan" ? (
        <PlanAccion
          acciones={acciones} disparadores={disparadores} indicadores={indPorId} turnos={turnoPorId} hoy={hoy}
          enArea={enArea} puede={puede5w && !faltaSql} abrir={(id) => setAbierto(id)}
        />
      ) : (
        <>
          <div className="gs-cifras c4 tb-cifras">
            <div className="gs-cif"><span>Indicadores (PI)</span><b>{medibles.length}</b></div>
            <div className="gs-cif bien"><span>Cumplen · último resultado</span><b>{cuenta("verde")}</b></div>
            <div className={"gs-cif" + (cuenta("rojo") ? " mal" : "")}><span>No cumplen</span><b>{cuenta("rojo")}</b></div>
            <a href="#ocurrencias" className={"gs-cif enlace" + (ocurrencias.length ? " mal" : "")}><span>Ocurrencias</span><b>{ocurrencias.length}</b></a>
          </div>

          {!vista.length ? (
            <p className="gs-vacio">
              {indicadores.some((i) => i.activo)
                ? "Esa área no tiene indicadores activos."
                : <>Todavía no hay indicadores.</>}
              {puedeIndicador && <>{" "}<button type="button" className="btn" onClick={() => crear(areaNueva)}>+ Crear indicador</button></>}
            </p>
          ) : (
            <div className="tb-scroll">
              <table className="tb-t">
                <thead>
                  <tr>
                    <th rowSpan={2} className="fijo f1">Indicador</th>
                    <th rowSpan={2} className="fijo f2">Meta</th>
                    <th rowSpan={2} className="fijo fu" title="Unidad de medida">UNM</th>
                    <th rowSpan={2} className="fijo f3">Disparador</th>
                    {dias.map((f) => <th key={f} colSpan={nT} className={"dia" + (f === hoy ? " hoy" : "")}>{ddmm(f)}<small>{DOW[new Date(f + "T12:00:00Z").getUTCDay()]}</small></th>)}
                  </tr>
                  <tr>
                    {dias.map((f) => tActivos.length
                      ? tActivos.map((t, k) => <th key={f + t.id} className={"tur" + (k === 0 ? " ini" : "")} title={`${t.nombre} · ${t.hora_ini.slice(0, 5)}–${t.hora_fin.slice(0, 5)}`}>{corto(t.nombre)}</th>)
                      : <th key={f} className="tur ini">Día</th>)}
                  </tr>
                </thead>
                <tbody>
                  {filas.map((x) => "grupo" in x ? (
                    <tr key={"g" + x.id} className="grupo"><td className="fijo f1" colSpan={4}>{x.grupo}
                      {puedeIndicador && x.id !== "kpi-sin" && <button type="button" className="tb-mas" onClick={() => crear(x.id === "ninguna" ? null : x.id)} title={`Nuevo indicador en ${x.grupo}`}>+ indicador</button>}</td><td colSpan={dias.length * nT} /></tr>
                  ) : x.i.tipo === "kpi" ? (
                    <tr key={(x.en ?? "-") + ":" + x.i.id} className={"es-kpi kpi-nom" + (x.i.activo ? "" : " inact")}>
                      <td className="fijo f1" colSpan={4}>
                        <button type="button" className="tb-ed" disabled={!puedeIndicador} onClick={() => setFicha(deIndicador(x.i, turnos))} title={puedeIndicador ? "Cambiar el nombre o ligarle PI" : undefined}>
                          <span className="tb-tag es-kpi">KPI</span>
                          {!x.i.activo && <span className="tb-tag off">Inactivo</span>}
                          <span className="nom">{x.i.nombre}</span>
                          <small className="kpi-n">{x.n ?? 0} PI</small>
                        </button>
                        {puedeIndicador && x.i.activo && <button type="button" className="tb-mas" onClick={() => { setAbre(null); setBolsa({ kpi: x.i, area: x.en ?? areaNueva }) }} title={`PI de ${x.i.nombre}: meter los que ya existen o crear uno`}>+ PI</button>}
                      </td>
                      <td colSpan={dias.length * nT} className="kpi-res" />
                    </tr>
                  ) : (
                    <tr key={(x.en ?? "-") + ":" + x.i.id} className={"es-pi" + (x.pi ? "" : " suelto") + (activos.has(x.i.id) ? " disp" : "") + (x.i.activo ? "" : " inact")}>
                      <td className="fijo f1">
                        <button type="button" className="tb-ed" disabled={!puedeIndicador} onClick={() => setFicha(deIndicador(x.i, turnos))} title={puedeIndicador ? "Abrir la ficha del indicador" : undefined}>
                          {/* Lo que se lee primero es QUÉ se mide; el código va pequeño debajo. */}
                          <span className="nom">{x.i.nombre}</span>
                          <b>{x.i.codigo}</b><span className="tb-tag">PI</span>
                          {!x.i.activo && <span className="tb-tag off">Inactivo</span>}
                        </button>
                        {ocDeInd.get(x.i.id) && (() => { const oc = ocDeInd.get(x.i.id)!; return (
                          <Link href={`/ocurrencias/${oc.id}`} className={"tb-oc " + oc.etapa} prefetch={false} title="Abrir la ocurrencia">
                            {oc.codigo} · {oc.etapa === "cerrada" ? "Cerrada" : oc.etapa === "abierta" ? "Visto bueno ABI" : "En 5W"}
                          </Link>
                        ) })()}
                        {!ocDeInd.get(x.i.id) && puedeOc && resolverDe.get(x.i.id) && (
                          <Link href={`/ocurrencias/nueva?disparador=${resolverDe.get(x.i.id)}`} className="tb-oc resolver" prefetch={false} title="Disparador abierto: resolverlo en Ocurrencias">
                            Resolver →
                          </Link>
                        )}
                      </td>
                      <td className="fijo f2"><button type="button" className="tb-ed val" disabled={!puedeIndicador} onClick={() => setFicha(deIndicador(x.i, turnos))}>{textoMeta({ ...x.i, unidad: "" })}{puedeIndicador && <i aria-hidden>✎</i>}</button></td>
                      <td className="fijo fu"><button type="button" className="tb-ed val" disabled={!puedeIndicador} onClick={() => setFicha(deIndicador(x.i, turnos))} title="Unidad de medida">{x.i.unidad || "—"}</button></td>
                      <td className="fijo f3"><button type="button" className={"tb-ed val" + (x.i.disparo_activo ? "" : " off")} disabled={!puedeIndicador} onClick={() => setFicha(deIndicador(x.i, turnos))}>{textoDisparador(x.i)}{puedeIndicador && <i aria-hidden>✎</i>}</button></td>
                      {dias.map((f) => <Celdas key={f} i={x.i} f={f} turnos={tActivos} nT={nT} res={res}
                        abrir={puedeCapturar && x.i.activo ? (fecha, t, r) => setCelda({ i: x.i, f: fecha, t, r }) : undefined} />)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* EL FLUJO (plan de reacción → causa → 5 porqués → plan de acción) SE MUDÓ AL MÓDULO OCURRENCIAS: cada
             disparador se resuelve allá con su falla conocida y su plan de reacción, y si no funcionó, con el 5W. */}
          <section className="tb-ocu" id="ocurrencias">
            <h2>Ocurrencias <b>{ocurrencias.length + sueltas.length}</b><small>lo que saltó en estas fechas, lo que sigue abierto y las ocurrencias registradas a mano</small></h2>
            {!ocurrencias.length && !sueltas.length ? (
              <p className="gs-vacio">Nada saltó en estas fechas.</p>
            ) : (
              <div className="tb-scroll">
                <table className="tb-o">
                  <thead><tr><th>Indicador</th><th>Cuándo</th><th>Valor vs meta</th><th>Ocurrencia</th><th>Estado</th><th /></tr></thead>
                  <tbody>
                    {ocurrencias.map((o) => {
                      const i = indPorId.get(o.indicador_id), t = o.turno_id ? turnoPorId.get(o.turno_id) : undefined;
                      const a = anPor.get(o.id), e = estado5w(o, a), oc = enOcurrencias[o.id];
                      return (
                        <tr key={o.id} className={o.estado}>
                          <td><b>{i?.codigo ?? "—"}</b> {i?.nombre ?? "Indicador eliminado"}</td>
                          <td className="nw">{ddmm(o.fecha)}{t ? ` · turno ${corto(t.nombre)}` : ""}</td>
                          <td className="nw"><span className="mal">{i ? conUnidad(o.valor, i) : o.valor} · meta {o.meta ?? "—"}</span><small className="tb-sub">{o.regla ?? ""}</small></td>
                          <td>{oc ? (
                            <><b>{oc.codigo}</b> · {oc.falla ?? "Sin falla"}<small className="tb-sub">{oc.resultado ? RESULTADO_OC[oc.resultado] ?? oc.resultado : ""}</small></>
                          ) : <span className="tb-sub">Sin ocurrencia todavía</span>}</td>
                          <td>{oc
                            ? <span className={"tb-pill " + (oc.etapa === "cerrada" ? "ok" : "va")}>{ETAPA_OC[oc.etapa] ?? "En Ocurrencias"}</span>
                            : <span className={"tb-pill " + e.c}>{e.t}</span>}</td>
                          <td className="nw">
                            {oc ? (
                              <Link className="btn plano" href={`/ocurrencias/${oc.id}`}>Ver {oc.codigo}</Link>
                            ) : o.estado === "activo" && !a && puedeOc ? (
                              /* ANTES DEL 5W, LA FALLA CONOCIDA: se resuelve en Ocurrencias (falla → plan de reacción → ¿funcionó? → 5W). */
                              <Link className="btn" href={`/ocurrencias/nueva?disparador=${o.id}`}>Resolver</Link>
                            ) : (
                              <button type="button" className={"btn" + (o.estado === "activo" && !a && puede5w ? "" : " plano")} onClick={() => setAbierto(o.id)}>
                                {o.estado === "activo" && puede5w && !faltaSql ? (a ? "Seguir 5W" : "Hacer 5W") : "Ver 5W"}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {sueltas.map((oc) => (
                      <tr key={"oc" + oc.id}>
                        <td><b>Sin disparador</b> {oc.proceso ?? ""}<small className="tb-sub">{oc.descripcion}</small></td>
                        <td className="nw">{ddmm(oc.fecha)}{oc.turno ? ` · ${oc.turno.toLowerCase()}` : ""}</td>
                        <td className="nw">—</td>
                        <td><b>{oc.codigo}</b> · {oc.falla ?? "Sin falla"}<small className="tb-sub">{oc.resultado ? RESULTADO_OC[oc.resultado] ?? oc.resultado : ""}</small></td>
                        <td><span className={"tb-pill " + (oc.etapa === "cerrada" ? "ok" : "va")}>{ETAPA_OC[oc.etapa] ?? "En Ocurrencias"}</span></td>
                        <td className="nw"><Link className="btn plano" href={`/ocurrencias/${oc.id}`}>Ver {oc.codigo}</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {verAreas && <Areas procesos={procesos} indicadores={indicadores} deRoturas={areasRoturas} cerrar={() => setVerAreas(false)} />}
      {bolsa && <BolsaArea kpi={bolsa.kpi} area={bolsa.area} indicadores={indicadores} procesos={procesos} cerrar={() => setBolsa(null)}
        crearNuevo={(a) => { const k = bolsa.kpi; setBolsa(null); crear(a, k) }} />}
      {ficha && <FichaIndicador key={ficha.id ?? "nuevo"} inicial={ficha} indicadores={indicadores} procesos={procesos} turnos={turnos} cerrar={() => setFicha(null)}
        abrirBolsa={(kpi, a) => { setFicha(null); setBolsa({ kpi, area: a }) }} />}
      {verTurnos && <Turnos turnos={turnos} cerrar={() => setVerTurnos(false)} />}
      {celda && <Capturar i={celda.i} fecha={celda.f} turno={celda.t} r={celda.r} cerrar={() => setCelda(null)} />}
      {disp && (
        <Hoja5W
          key={disp.id + (anPor.get(disp.id)?.actualizado_en ?? "-")}
          d={disp} i={indPorId.get(disp.indicador_id)} turno={disp.turno_id ? turnoPorId.get(disp.turno_id) : undefined}
          an={anPor.get(disp.id) ?? null} acciones={acciones.filter((a) => a.disparador_id === disp.id)}
          puede={puede5w && !faltaSql} hoy={hoy} cerrar={() => setAbierto(null)}
        />
      )}
    </>
  );
}

/** Las celdas de un día: una por turno, o una sola si el indicador es de valor único, semanal o mensual.
 *  Con permiso de capturar, cada casilla se toca para escribir (o corregir) su resultado. */
function Celdas({ i, f, turnos, nT, res, abrir }: {
  i: Indicador; f: string; turnos: Turno[]; nT: number; res: Map<string, Resultado>;
  abrir?: (fecha: string, t: Turno | undefined, r: Resultado | undefined) => void;
}) {
  const porTurno = i.frecuencia === "dia" && i.captura === "turnos" && turnos.length > 0;
  const dentro = (txt: string, fn: () => void, titulo?: string) => abrir
    ? <button type="button" className="tb-cel" onClick={fn} title={titulo ? `${titulo} · tocar para cambiar` : "Tocar para escribir el resultado"}>{txt}</button>
    : txt;
  if (!porTurno) {
    const dia = inicioPeriodo(f, i.frecuencia);
    let r = res.get(`${i.id}|${dia}|-`);
    /* Un diario de valor único que alguien cargó con turno: se muestra el peor del día. */
    if (!r && i.frecuencia === "dia") r = turnos.map((t) => res.get(`${i.id}|${dia}|${t.id}`)).filter(Boolean).sort((a, b) => PESO[b!.estado] - PESO[a!.estado])[0];
    const per = i.frecuencia !== "dia";
    const tit = per ? (i.frecuencia === "semana" ? "Valor de la semana" : "Valor del mes") : r?.comentario ?? undefined;
    return (
      <td colSpan={nT} className={"c ini " + (r?.estado ?? "sin") + (per ? " per" : "")} title={abrir ? undefined : tit}>
        {dentro(r ? conUnidad(r.valor, i) : "—", () => abrir!(dia, undefined, r?.turno_id ? undefined : r), tit)}
      </td>
    );
  }
  return (
    <>
      {turnos.map((t, k) => {
        const aplica = !i.turnos.length || i.turnos.includes(t.id);
        const r = aplica ? res.get(`${i.id}|${f}|${t.id}`) : undefined;
        return (
          <td key={t.id} className={"c" + (k === 0 ? " ini" : "") + (aplica ? " " + (r?.estado ?? "sin") : " na")} title={aplica ? (abrir ? undefined : r?.comentario ?? undefined) : "No se mide en este turno"}>
            {aplica ? dentro(r ? conUnidad(r.valor, i) : "—", () => abrir!(f, t, r), r?.comentario ?? undefined) : ""}
          </td>
        );
      })}
    </>
  );
}
