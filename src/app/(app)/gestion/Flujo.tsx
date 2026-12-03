"use client";

/**
 * GESTIÓN · EL FLUJO DEL ÁREA (debajo del tablero, cuando se filtra un área).
 *
 * Cada indicador con su cadena en el orden lógico del proceso:
 *   1 Indicador (último valor contra la meta) → 2 Disparador (abierto o cerrado, y por qué saltó) →
 *   3 Plan de reacción (los del Árbol de KPI que se escogieron) → 4 Causa (la común según la tendencia del indicador,
 *   o una nueva) → 5 Cinco porqués (solo si la causa es nueva: se valida y se califica, o se reversa) →
 *   6 Plan de acción (barras de inicio a cierre).
 * Por defecto solo sale lo que pide atención; lo que va a tiempo y lo que cumple aparece con el ojo.
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { usePedirTexto } from "@/components/PedirTexto";
import { AREAS_ARBOL } from "@/modulos/gestion/referencia/arbol-datos";
import {
  RELEVO, conUnidad, diaCorto, sumarDias, textoMeta,
  type Accion, type Analisis, type Disparador, type Indicador, type PlanElegido, type Resultado, type Turno,
} from "@/modulos/gestion/semaforo";
import { elegirReaccion, ponerCausa, reversar5w, validar5w } from "./disparadores/actions";

const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const ddmm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
const dias = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
const POR_VENCER = 3;

type Paso = { t: string; v: string; c: "ok" | "mal" | "va" | "gris" };
type EstadoAccion = "vencida" | "porvencer" | "curso" | "hecha" | "tarde";
const estadoAccion = (a: Accion, hoy: string): EstadoAccion => a.estado === "hecha"
  ? (a.hecha_en && a.hecha_en.slice(0, 10) > a.fecha_limite ? "tarde" : "hecha")
  : a.fecha_limite < hoy ? "vencida" : dias(hoy, a.fecha_limite) <= POR_VENCER ? "porvencer" : "curso";
const PIDE_ATENCION: EstadoAccion[] = ["vencida", "porvencer"];

/** Todos los planes de reacción del Árbol de KPI, para escoger. */
const PLANES = AREAS_ARBOL.flatMap((a) => a.plan.map((p) => ({ area: a.nombre, ...p })));

export function Flujo({ areaNombre, indicadores, resultados, disparadores, analisis, acciones, turnos, hoy, d, h, puede, abrir5w }: {
  areaNombre: string; indicadores: Indicador[]; resultados: Resultado[]; disparadores: Disparador[];
  analisis: Map<string, Analisis>; acciones: Accion[]; turnos: Map<string, Turno>; hoy: string; d: string; h: string;
  puede: boolean; abrir5w: (id: string) => void;
}) {
  const [verTodo, setVerTodo] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);

  /* Por indicador: su último resultado, sus disparadores y sus acciones. */
  const fichas = useMemo(() => indicadores.map((i) => {
    const rs = resultados.filter((r) => r.indicador_id === i.id && r.fecha <= h).sort((a, b) => a.fecha.localeCompare(b.fecha) || (turnos.get(a.turno_id ?? "")?.orden ?? 0) - (turnos.get(b.turno_id ?? "")?.orden ?? 0));
    const ultimo = rs[rs.length - 1] ?? null;
    const todos = disparadores.filter((x) => x.indicador_id === i.id);
    const ds = todos.filter((x) => x.estado === "activo" || (x.fecha >= d && x.fecha <= h))
      .sort((a, b) => (a.estado === "activo" ? 0 : 1) - (b.estado === "activo" ? 0 : 1) || b.fecha.localeCompare(a.fecha));
    const foco = ds[0] ?? null;
    const ids = new Set(todos.map((x) => x.id));
    const acc = acciones.filter((a) => ids.has(a.disparador_id));
    const an = foco ? analisis.get(foco.id) ?? null : null;
    const atencion = ultimo?.estado === "rojo" || ds.some((x) => x.estado === "activo")
      || acc.some((a) => PIDE_ATENCION.includes(estadoAccion(a, hoy)));
    return { i, ultimo, rs: rs.slice(-10), todos, ds, foco, an, acc, atencion };
  }), [indicadores, resultados, disparadores, analisis, acciones, turnos, hoy, d, h]);

  const lista = verTodo ? fichas : fichas.filter((f) => f.atencion);
  const escondidos = fichas.length - fichas.filter((f) => f.atencion).length;

  return (
    <section className="fl" aria-label={`Flujo de ${areaNombre}`}>
      <header className="fl-cab">
        <div>
          <h2>Flujo · {areaNombre} <b>{fichas.filter((f) => f.atencion).length}</b></h2>
          <small>Indicador → disparador → plan de reacción → causa → 5 porqués → plan de acción. Toca un indicador para trabajarlo.</small>
        </div>
        <button type="button" className={"fl-ojo" + (verTodo ? " on" : "")} aria-pressed={verTodo} onClick={() => setVerTodo(!verTodo)}
                title={verTodo ? "Esconder lo que cumple y lo que va a tiempo" : `Ver también lo que cumple y va a tiempo${escondidos ? ` (${escondidos} indicadores)` : ""}`}>
          <svg viewBox="0 0 24 24" aria-hidden><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{!verTodo && <path d="M3 3l18 18" />}</svg>
          <span>{verTodo ? "Viendo todo" : "Ver a tiempo"}</span>
        </button>
      </header>

      {!lista.length && <p className="gs-vacio">Nada pide atención en {areaNombre}: todos cumplen y no hay acciones vencidas ni por vencer.{escondidos ? " Toca el ojo para verlos." : ""}</p>}

      {lista.map((f) => {
        const pasos = pasosDe(f, hoy);
        const ab = abierto === f.i.id;
        return (
          <article key={f.i.id} className={"fl-ind" + (ab ? " ab" : "")}>
            <button type="button" className="fl-fila" aria-expanded={ab} onClick={() => setAbierto(ab ? null : f.i.id)}>
              <span className="fl-nom"><b>{f.i.nombre}</b><small>{f.i.codigo} · meta {textoMeta(f.i)}</small></span>
              <ol className="fl-cadena">
                {pasos.map((p, k) => <li key={k} className={p.c}><small>{k + 1} {p.t}</small><b>{p.v}</b></li>)}
              </ol>
            </button>
            {ab && <Detalle f={f} hoy={hoy} turnos={turnos} puede={puede} verTodo={verTodo} abrir5w={abrir5w} areaNombre={areaNombre} />}
          </article>
        );
      })}
    </section>
  );
}

type Ficha = {
  i: Indicador; ultimo: Resultado | null; rs: Resultado[]; todos: Disparador[]; ds: Disparador[]; foco: Disparador | null;
  an: Analisis | null; acc: Accion[]; atencion: boolean;
};

/** La cadena resumida de un indicador: seis pasos, cada uno con su color. */
function pasosDe(f: Ficha, hoy: string): Paso[] {
  const o = f.foco, abierto = o?.estado === "activo";
  const veces = o?.causa ? f.todos.filter((x) => x.causa && sinTilde(x.causa) === sinTilde(o.causa!)).length : 0;
  const ea = f.acc.map((a) => estadoAccion(a, hoy));
  const venc = ea.filter((e) => e === "vencida").length, porv = ea.filter((e) => e === "porvencer").length;
  const an = f.an;
  return [
    { t: "Indicador", v: f.ultimo ? conUnidad(f.ultimo.valor, f.i) : "Sin dato", c: f.ultimo?.estado === "rojo" ? "mal" : f.ultimo?.estado === "verde" ? "ok" : f.ultimo ? "va" : "gris" },
    { t: "Disparador", v: !o ? "No saltó" : abierto ? "Abierto" : o.estado === "cerrado" ? "Cerrado" : "Descartado", c: !o ? "gris" : abierto ? "mal" : "ok" },
    { t: "Plan reacción", v: !o ? "—" : o.reaccion?.length ? `${o.reaccion.length} escogido${o.reaccion.length === 1 ? "" : "s"}` : abierto ? "Por escoger" : "—", c: !o ? "gris" : o.reaccion?.length ? "ok" : abierto ? "va" : "gris" },
    { t: "Causa", v: !o ? "—" : o.causa ? (o.causa_nueva ? "Nueva" : `Común · ${veces}×`) : abierto ? "Por definir" : "—", c: !o ? "gris" : o.causa ? "ok" : abierto ? "va" : "gris" },
    { t: "Porqués", v: !o ? "—" : an?.revision ? "Reversado" : an?.calificacion ? `Validado ${an.calificacion}/5` : an ? `En ${RELEVO.find((r) => r.n === (an.paso ?? 1))?.quien ?? "Sup OL"}` : o.causa && !o.causa_nueva ? "No aplica" : abierto ? "Pendiente" : "—",
      c: !o ? "gris" : an?.revision ? "mal" : an?.calificacion ? "ok" : an ? "va" : o.causa && !o.causa_nueva ? "gris" : abierto ? "va" : "gris" },
    { t: "Plan de acción", v: venc ? `${venc} vencida${venc === 1 ? "" : "s"}` : porv ? `${porv} por vencer` : f.acc.length ? `${ea.filter((e) => e === "hecha" || e === "tarde").length}/${f.acc.length} hechas` : abierto ? "Sin acciones" : "—",
      c: venc ? "mal" : porv ? "va" : f.acc.length ? "ok" : abierto ? "va" : "gris" },
  ];
}

function Detalle({ f, hoy, turnos, puede, verTodo, abrir5w, areaNombre }: {
  f: Ficha; hoy: string; turnos: Map<string, Turno>; puede: boolean; verTodo: boolean; abrir5w: (id: string) => void; areaNombre: string;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedirTexto, pidiendo] = usePedirTexto();
  const [pend, start] = useTransition();
  const o = f.foco;
  const edita = puede && o?.estado === "activo";
  const correr = (fn: () => Promise<{ error?: string }>, ok: string, despues?: () => void) => start(async () => {
    const r = await fn();
    if (r.error) { avisar.mal(r.error); return }
    avisar.bien(ok); despues?.(); router.refresh();
  });

  /* ---------- 3 · plan de reacción ---------- */
  const [escoger, setEscoger] = useState(false);
  const [q, setQ] = useState("");
  const [marcados, setMarcados] = useState<PlanElegido[]>(o?.reaccion ?? []);
  const llave = (p: PlanElegido) => `${p.area}|${p.fallo}|${p.causa}`;
  const elegidos = new Set(marcados.map(llave));
  const sugeridos = useMemo(() => {
    const t = sinTilde(q), area = sinTilde(areaNombre);
    const base = PLANES.filter((p) => !t || sinTilde(`${p.area} ${p.fallo} ${p.causa} ${p.verificacion}`).includes(t));
    return [...base].sort((a, b) => Number(sinTilde(b.area) === area) - Number(sinTilde(a.area) === area)).slice(0, 40);
  }, [q, areaNombre]);
  const detallePlan = (p: PlanElegido) => PLANES.find((x) => llave({ area: x.area, fallo: x.fallo, causa: x.causa }) === llave(p));

  /* ---------- 4 · cuadro de causas (la tendencia de este indicador) ---------- */
  const causas = useMemo(() => {
    const m = new Map<string, { causa: string; veces: number; ultima: string }>();
    for (const x of f.todos) if (x.causa) {
      const k = sinTilde(x.causa), e = m.get(k);
      if (e) { e.veces++; if (x.fecha > e.ultima) e.ultima = x.fecha } else m.set(k, { causa: x.causa, veces: 1, ultima: x.fecha });
    }
    /* Las causas de los planes de reacción escogidos entran como opción aunque nunca se hayan dado. */
    for (const p of o?.reaccion ?? []) { const k = sinTilde(p.causa); if (!m.has(k)) m.set(k, { causa: p.causa, veces: 0, ultima: "" }) }
    return [...m.values()].sort((a, b) => b.veces - a.veces || b.ultima.localeCompare(a.ultima));
  }, [f.todos, o]);
  const comun = causas[0]?.veces >= 2 ? causas[0] : null;
  const [otra, setOtra] = useState("");

  /* ---------- 5 · validar / calificar / reversar ---------- */
  const an = f.an;
  const [nota, setNota] = useState(0);
  const reversar = async () => {
    if (!o) return;
    const t = await pedirTexto({ titulo: "¿Reversar este 5 porqués?", dice: "Vuelve al Sup OL con tu nota para que lo corrija; se borra la calificación.", rotulo: "Qué está mal", minimo: 5, confirmar: "Reversar", peligro: true });
    if (t) correr(() => reversar5w(o.id, t), "5 porqués reversado: volvió al Sup OL.");
  };

  /* ---------- 6 · plan de acción ---------- */
  const acc = verTodo ? f.acc : f.acc.filter((a) => PIDE_ATENCION.includes(estadoAccion(a, hoy)));
  const ocultas = f.acc.length - f.acc.filter((a) => PIDE_ATENCION.includes(estadoAccion(a, hoy))).length;
  const ini = (a: Accion) => a.fecha_inicio ?? a.creado_en.slice(0, 10);
  const desde = acc.length ? acc.map(ini).sort()[0] : hoy;
  const hasta = acc.length ? [...acc.map((a) => a.fecha_limite), hoy].sort().reverse()[0] : hoy;
  const total = Math.max(1, dias(desde, sumarDias(hasta, 1)));
  const pos = (fe: string) => Math.max(0, Math.min(100, (dias(desde, fe) / total) * 100));

  return (
    <div className="fl-det">
      {avisos}{pidiendo}
      {/* 1 · indicador */}
      <section className="fl-blq">
        <h3><span>1</span>Indicador <small>últimos resultados contra la meta {textoMeta(f.i)}</small></h3>
        {f.rs.length ? (
          <div className="fl-tend">
            {f.rs.map((r) => <span key={r.id} className={r.estado} title={`${ddmm(r.fecha)}${r.turno_id ? ` · ${turnos.get(r.turno_id)?.nombre ?? ""}` : ""}${r.comentario ? ` · ${r.comentario}` : ""}`}>
              <b>{conUnidad(r.valor, f.i)}</b><small>{ddmm(r.fecha)}{r.turno_id ? ` ${(turnos.get(r.turno_id)?.nombre ?? "").replace(/^Turno\s*/i, "")}` : ""}</small></span>)}
          </div>
        ) : <p className="gs-nota">Sin resultados capturados.</p>}
      </section>

      {/* 2 · disparadores */}
      <section className="fl-blq">
        <h3><span>2</span>Disparadores <small>abiertos y los de estas fechas</small></h3>
        {!f.ds.length ? <p className="gs-nota">No saltó ningún disparador.</p> : (
          <ul className="fl-disp">
            {f.ds.map((x) => (
              <li key={x.id} className={x.estado}>
                <span className={"tb-pill " + (x.estado === "activo" ? "mal" : x.estado === "cerrado" ? "ok" : "gris")}>{x.estado === "activo" ? "Abierto" : x.estado === "cerrado" ? "Cerrado" : "Descartado"}</span>
                <div>
                  <b>{ddmm(x.fecha)}{x.turno_id ? ` · turno ${(turnos.get(x.turno_id)?.nombre ?? "").replace(/^Turno\s*/i, "")}` : ""}: {conUnidad(x.valor, f.i)} contra meta {x.meta ?? "—"}</b>
                  <small>Saltó porque {x.regla ? x.regla.charAt(0).toLowerCase() + x.regla.slice(1) : "no cumplió la meta"}.{x.estado !== "activo" && x.nota ? ` ${x.estado === "cerrado" ? "Cierre" : "Motivo"}: ${x.nota}` : ""}{x.cerrado_en ? ` · ${diaCorto(x.cerrado_en.slice(0, 10))}` : ""}</small>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {o && (<>
        {/* 3 · plan de reacción */}
        <section className="fl-blq">
          <h3><span>3</span>Plan de reacción <small>del Árbol de KPI · lo que se hizo apenas saltó</small>
            {edita && <button type="button" className="btn plano" onClick={() => { setMarcados(o.reaccion ?? []); setEscoger(!escoger) }}>{escoger ? "Cerrar" : o.reaccion?.length ? "Cambiar" : "Escoger"}</button>}</h3>
          {(o.reaccion ?? []).length > 0 ? (
            <ul className="fl-plan">
              {(o.reaccion ?? []).map((p) => { const x = detallePlan(p); return (
                <li key={llave(p)}><b>{p.fallo}</b><small>{p.area} · causa: {p.causa}{x ? ` · verificación: ${x.verificacion}` : ""}</small>
                  {x?.accion?.length ? <em>{x.accion.join(" ")}</em> : null}</li>
              ) })}
            </ul>
          ) : <p className="gs-nota">{edita ? "Escoge qué plan de reacción se aplicó." : "No se escogió plan de reacción."}</p>}
          {escoger && edita && (
            <div className="fl-esc">
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar fallo, causa o área…" />
              <div className="fl-esc-l">
                {sugeridos.map((p) => { const k = llave(p); return (
                  <label key={k}><input type="checkbox" checked={elegidos.has(k)} onChange={(e) => setMarcados((m) => e.target.checked ? [...m, { area: p.area, fallo: p.fallo, causa: p.causa }] : m.filter((x) => llave(x) !== k))} />
                    <span><b>{p.fallo}</b><small>{p.area} · causa: {p.causa}</small></span></label>
                ) })}
                {!sugeridos.length && <p className="gs-nota">Nada con «{q}».</p>}
              </div>
              <div className="fl-esc-pie"><small>{marcados.length} escogido{marcados.length === 1 ? "" : "s"}</small>
                <button type="button" className="btn" disabled={pend} onClick={() => correr(() => elegirReaccion(o.id, marcados), "Plan de reacción guardado.", () => setEscoger(false))}>Guardar</button></div>
            </div>
          )}
        </section>

        {/* 4 · cuadro de causas */}
        <section className="fl-blq">
          <h3><span>4</span>Causa <small>la tendencia de este indicador: la que más se repite es la común</small></h3>
          {o.causa && <p className="fl-causa"><b>{o.causa}</b> {o.causa_nueva ? <span className="tb-pill va">Nueva · con 5 porqués</span> : <span className="tb-pill ok">Común</span>}</p>}
          {causas.length > 0 && (
            <table className="fl-causas">
              <thead><tr><th>Causa</th><th>Veces</th><th>Última</th><th /></tr></thead>
              <tbody>
                {causas.map((c) => (
                  <tr key={c.causa} className={comun?.causa === c.causa ? "comun" : ""}>
                    <td>{c.causa}{comun?.causa === c.causa && <span className="tb-pill va">Común</span>}</td>
                    <td>{c.veces || "—"}</td><td>{c.ultima ? ddmm(c.ultima) : "plan de reacción"}</td>
                    <td>{edita && sinTilde(o.causa ?? "") !== sinTilde(c.causa) && <button type="button" className="btn plano" disabled={pend} onClick={() => correr(() => ponerCausa(o.id, c.causa, false), "Causa puesta.")}>Es esta</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {edita && (
            <div className="fl-otra">
              <input value={otra} onChange={(e) => setOtra(e.target.value)} placeholder={causas.length ? "¿No es ninguna? Escribe la causa nueva" : "Escribe la causa"} />
              <button type="button" className="btn" disabled={pend || otra.trim().length < 3}
                onClick={() => correr(() => ponerCausa(o.id, otra, true), "Causa nueva: haz el 5 porqués.", () => { setOtra(""); abrir5w(o.id) })}>Agregar con 5 porqués</button>
            </div>
          )}
        </section>

        {/* 5 · cinco porqués */}
        <section className="fl-blq">
          <h3><span>5</span>Cinco porqués <small>{o.causa && !o.causa_nueva ? "la causa es común: no hace falta, pero se puede hacer" : "se valida y se califica, o se reversa si está mal"}</small>
            <button type="button" className="btn plano" onClick={() => abrir5w(o.id)}>{an ? (edita ? "Abrir 5W" : "Ver 5W") : edita ? "Hacer 5W" : "Ver"}</button></h3>
          {an?.revision && <p className="fl-rev"><b>Reversado{an.reversado_en ? ` ${diaCorto(an.reversado_en.slice(0, 10))}` : ""}:</b> {an.revision}</p>}
          {an ? (<>
            <ol className="fl-pq">
              {[an.porque1, an.porque2, an.porque3, an.porque4, an.porque5].map((p, k) => p?.trim() ? <li key={k}>{p}</li> : null)}
            </ol>
            <p className="fl-raiz"><small>Causa raíz</small>{an.causa_raiz || "—"}</p>
            {an.calificacion ? (
              <p className="fl-val"><span className="fl-estrellas" aria-label={`${an.calificacion} de 5`}>{"★".repeat(an.calificacion)}{"☆".repeat(5 - an.calificacion)}</span>
                Validado{an.validado_nombre ? ` por ${an.validado_nombre}` : ""}{an.validado_en ? ` · ${diaCorto(an.validado_en.slice(0, 10))}` : ""}
                {edita && <button type="button" className="btn plano" disabled={pend} onClick={reversar}>Reversar</button>}</p>
            ) : edita && an.porque1?.trim() && (an.causa_raiz ?? "").trim().length >= 10 ? (
              <div className="fl-cal">
                <span>Calificación</span>
                <div role="radiogroup" aria-label="Calificación del 5 porqués">
                  {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={nota === n} className={n <= nota ? "on" : ""} onClick={() => setNota(n)}>{n <= nota ? "★" : "☆"}</button>)}
                </div>
                <button type="button" className="btn" disabled={pend || !nota} onClick={() => correr(() => validar5w(o.id, nota), "5 porqués validado.")}>Validar</button>
                <button type="button" className="btn plano peligro" disabled={pend} onClick={reversar}>Reversar</button>
              </div>
            ) : <p className="gs-nota">Para validarlo faltan los porqués y la causa raíz.</p>}
          </>) : <p className="gs-nota">{o.causa_nueva ? "La causa es nueva: falta hacer el 5 porqués." : "Sin 5 porqués."}</p>}
        </section>
      </>)}

      {/* 6 · plan de acción */}
      <section className="fl-blq">
        <h3><span>6</span>Plan de acción <small>{verTodo ? "todas las acciones" : `solo vencidas y por vencer${ocultas ? ` · ${ocultas} a tiempo o cerradas escondidas (el ojo)` : ""}`}</small>
          {o && edita && <button type="button" className="btn plano" onClick={() => abrir5w(o.id)}>+ Acción</button>}</h3>
        {!acc.length ? <p className="gs-nota">{f.acc.length ? "Nada vencido ni por vencer." : "Sin acciones."}</p> : (
          <div className="fl-gantt">
            <div className="fl-g-eje"><span>{ddmm(desde)}</span><span>hoy {ddmm(hoy)}</span><span>{ddmm(hasta)}</span></div>
            {acc.map((a) => {
              const e = estadoAccion(a, hoy), i0 = ini(a), fin = a.estado === "hecha" && a.hecha_en ? a.hecha_en.slice(0, 10) : a.fecha_limite;
              const l = pos(i0), w = Math.max(2, pos(sumarDias(fin > i0 ? fin : i0, 1)) - l);
              return (
                <div key={a.id} className={"fl-g-fila " + e}>
                  <div className="fl-g-txt"><b>{a.accion}</b><small>{a.responsable} · {ddmm(i0)} → {ddmm(a.fecha_limite)}{e === "vencida" ? ` · vencida hace ${dias(a.fecha_limite, hoy)} d` : e === "porvencer" ? ` · cierra en ${dias(hoy, a.fecha_limite)} d` : e === "hecha" ? " · hecha a tiempo" : e === "tarde" ? " · hecha tarde" : ""}</small></div>
                  <div className="fl-g-barra"><i className="hoy" style={{ left: `${pos(hoy)}%` }} /><span style={{ left: `${l}%`, width: `${w}%` }} /></div>
                </div>
              );
            })}
            <p className="fl-g-ley"><span className="vencida" />vencida <span className="porvencer" />por vencer ({POR_VENCER} días) <span className="curso" />en curso <span className="hecha" />hecha</p>
          </div>
        )}
      </section>
    </div>
  );
}
