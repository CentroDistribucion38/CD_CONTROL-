"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import {
  enTurno, estadoDe, etiquetaPeriodo, inicioPeriodo, sumarDias, textoMeta,
  type Indicador, type Proceso, type Resultado, type Turno,
} from "@/modulos/gestion/semaforo";
import { guardarResultados, type FilaResultado } from "../actions";
import { Semaforo, SoloVer } from "../comunes";

import { CampoFecha } from "@/components/CampoFecha";
const aNumero = (t: string): number | null => {
  const s = t.trim().replace(/\s/g, "").replace(",", ".");
  if (s === "" || !/^-?\d*\.?\d+$/.test(s)) return null;
  return Number(s);
};
const texto = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ","));

export function Resultados({ fecha, hoy, turnoInicial, turnos, procesos, indicadores, resultados, puedeEditar }: {
  fecha: string; hoy: string; turnoInicial: string | null; turnos: Turno[]; procesos: Proceso[];
  indicadores: Indicador[]; resultados: Resultado[]; puedeEditar: boolean;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pend, start] = useTransition();
  const activos = useMemo(() => turnos.filter((t) => t.activo), [turnos]);
  const [turnoId, setTurnoId] = useState<string | null>(turnoInicial ?? activos[0]?.id ?? null);
  /* Lo que se ha escrito y todavía no se guarda, por indicador y turno. */
  const [edits, setEdits] = useState<Record<string, { v?: string; c?: string }>>({});
  const nombreProceso = useMemo(() => new Map(procesos.map((p) => [p.id, p.nombre])), [procesos]);

  const clave = (i: Indicador, tId: string | null) => `${i.id}|${i.captura === "turnos" && i.frecuencia === "dia" ? tId ?? "" : ""}`;
  const existente = (i: Indicador, tId: string | null) => {
    const ini = inicioPeriodo(fecha, i.frecuencia);
    const t = i.captura === "turnos" && i.frecuencia === "dia" ? tId : null;
    return resultados.find((r) => r.indicador_id === i.id && r.fecha === ini && (r.turno_id ?? null) === (t ?? null));
  };

  const act = useMemo(() => indicadores.filter((i) => i.activo && i.tipo === "pi"), [indicadores]);
  const delTurno = useMemo(() => (turnoId ? act.filter((i) => enTurno(i, turnoId)) : []), [act, turnoId]);
  const unicos = useMemo(() => act.filter((i) => !(i.captura === "turnos" && i.frecuencia === "dia")), [act]);

  const valorDe = (i: Indicador) => edits[clave(i, turnoId)]?.v ?? texto(existente(i, turnoId)?.valor);
  const comDe = (i: Indicador) => edits[clave(i, turnoId)]?.c ?? existente(i, turnoId)?.comentario ?? "";
  const poner = (i: Indicador, campo: "v" | "c", x: string) =>
    setEdits((e) => ({ ...e, [clave(i, turnoId)]: { ...e[clave(i, turnoId)], [campo]: x } }));

  const capturados = (xs: Indicador[]) => xs.filter((i) => aNumero(valorDe(i)) != null).length;
  const cambios = [...delTurno, ...unicos].filter((i) => edits[clave(i, turnoId)] !== undefined);

  const guardar = (solo?: Indicador, luego?: () => void) => {
    const lista = solo ? [solo] : cambios;
    const filas: FilaResultado[] = lista.map((i) => ({ indicador_id: i.id, valor: aNumero(valorDe(i)), comentario: comDe(i) }));
    start(async () => {
      const r = await guardarResultados(fecha, turnoId, filas);
      if (r.error) { avisar.mal(r.error); return }
      setEdits((e) => {
        if (!solo) return {};
        const n = { ...e }; delete n[clave(solo, turnoId)]; return n;
      });
      avisar.bien(solo ? `${solo.codigo} guardado.` : `Guardado: ${r.guardados} resultado${r.guardados === 1 ? "" : "s"}.`);
      if (r.disparados) avisar.info(`Saltó ${r.disparados} disparador${r.disparados === 1 ? "" : "es"}: míralo en Disparadores.`);
      luego?.();
      router.refresh();
    });
  };

  const ir = (f: string) => { setEdits({}); router.push(f === hoy ? "/gestion/resultados" : `/gestion/resultados?fecha=${f}`) };

  /* ===== POR ÁREA: escoges tu área → salen sus indicadores en tarjetas → tocas uno y lo registras. ===== */
  /* Se recuerda el área de cada quien en este navegador: la próxima vez entra directo a la suya. */
  const [areaSel, setAreaSel] = useState<string | null>(null);
  useEffect(() => {
    try { const g = localStorage.getItem("gs-resultados-area"); if (g) setAreaSel(g) } catch { /* sin almacenamiento */ }
  }, []);
  const [indSel, setIndSel] = useState<string | null>(null);
  const escogerArea = (a: string | null) => {
    setAreaSel(a); setIndSel(null);
    try { if (a) localStorage.setItem("gs-resultados-area", a); else localStorage.removeItem("gs-resultados-area") } catch { /* sin almacenamiento */ }
  };
  const SIN = "_sin";
  const areaDe = (i: Indicador) => i.proceso_id ?? SIN;
  /* Las tarjetas: todas las áreas activas, en el orden del Maestro; «Sin proceso» solo si hay indicadores sin área. */
  const areas = useMemo(() => {
    const todos = [...delTurno, ...unicos];
    const lista = procesos.filter((p) => p.activo).sort((a, b) => a.orden - b.orden).map((p) => ({ id: p.id, nombre: p.nombre }));
    if (todos.some((i) => !i.proceso_id)) lista.push({ id: SIN, nombre: "Sin proceso" });
    return lista.map((a) => {
      const xs = todos.filter((i) => areaDe(i) === a.id);
      const rojos = xs.filter((i) => { const v = aNumero(valorDe(i)); return v != null && estadoDe(i, v) !== "verde" }).length;
      return { ...a, xs, hechos: capturados(xs), rojos };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [procesos, delTurno, unicos, edits, resultados, turnoId, fecha]);
  const conInd = areas.filter((a) => a.xs.length);
  const sinInd = areas.filter((a) => !a.xs.length);
  const totalInd = conInd.reduce((n, a) => n + a.xs.length, 0);
  const totalRojos = conInd.reduce((n, a) => n + a.rojos, 0);
  const turnoNom = activos.find((t) => t.id === turnoId)?.nombre ?? null;
  /* Si el área recordada ya no existe o quedó sin indicadores, se vuelve a escoger. */
  const area = areas.find((a) => a.id === areaSel && a.xs.length) ?? null;
  const delArea = area ? area.xs : [];
  const turnoArea = delArea.filter((i) => delTurno.includes(i));
  const unicosArea = delArea.filter((i) => unicos.includes(i));
  const sel = delArea.find((i) => i.id === indSel) ?? null;
  /* El siguiente que falta (después del escogido; si no hay, el primero que falte). */
  const siguiente = (desde: Indicador | null) => {
    const k = desde ? delArea.indexOf(desde) : -1;
    const orden = [...delArea.slice(k + 1), ...delArea.slice(0, Math.max(0, k))];
    return orden.find((i) => aNumero(valorDe(i)) == null) ?? null;
  };

  const tarjetaInd = (i: Indicador) => {
    const v = aNumero(valorDe(i));
    const est = v == null ? null : estadoDe(i, v);
    const sucio = edits[clave(i, turnoId)] !== undefined;
    return (
      <button key={clave(i, turnoId)} type="button" className={"gs-ind" + (est === "verde" ? " ok" : est ? " mal" : "") + (sel?.id === i.id ? " on" : "")}
              onClick={() => setIndSel(sel?.id === i.id ? null : i.id)} aria-pressed={sel?.id === i.id}>
        <span className="gs-ind-cab"><span className="mono">{i.codigo}</span>
          <span className={"gs-ind-est " + (est === "verde" ? "ok" : est ? "mal" : "")}>
            {v == null ? "Falta" : `${texto(v)}${i.unidad ? " " + i.unidad : ""} · ${est === "verde" ? "cumple" : "no cumple"}`}{sucio ? " · sin guardar" : ""}
          </span></span>
        <b>{i.nombre}</b>
        <small>Meta {textoMeta(i)}{i.frecuencia !== "dia" ? ` · ${etiquetaPeriodo(fecha, i.frecuencia)}` : ""}</small>
      </button>
    );
  };

  const captura = sel && (() => {
    const v = aNumero(valorDe(sel));
    const ya = existente(sel, turnoId);
    const sig = siguiente(sel);
    return (
      <section className="gs-capt" aria-label={`Registrar ${sel.codigo}`}>
        <div className="gs-capt-txt">
          <span className="mono">{sel.codigo} · {area?.nombre}</span>
          <h3>{sel.nombre}</h3>
          <p>Meta <b>{textoMeta(sel)}</b>{sel.frecuencia !== "dia" ? ` · ${etiquetaPeriodo(fecha, sel.frecuencia)}` : ""}{ya ? " · ya tiene un valor guardado" : ""}</p>
          <input className="gs-com" value={comDe(sel)} placeholder="Comentario (opcional)" disabled={!puedeEditar || pend}
                 onChange={(e) => poner(sel, "c", e.target.value)} aria-label={`Comentario de ${sel.nombre}`} />
        </div>
        <div className="gs-capt-num">
          <div className="gs-campo grande">
            <input inputMode="decimal" value={valorDe(sel)} placeholder="—" disabled={!puedeEditar || pend} autoFocus
                   onChange={(e) => poner(sel, "v", e.target.value)} aria-label={`Resultado de ${sel.nombre}`}
                   onKeyDown={(e) => { if (e.key === "Enter" && puedeEditar && aNumero(valorDe(sel)) != null) guardar(sel, () => setIndSel(sig?.id ?? null)) }} />
            {sel.unidad && <span>{sel.unidad}</span>}
          </div>
          <Semaforo estado={v == null ? null : estadoDe(sel, v)} />
          {puedeEditar && (
            <button type="button" className="btn" disabled={pend || v == null}
                    onClick={() => guardar(sel, () => setIndSel(sig?.id ?? null))}>
              {pend ? "Guardando…" : sig ? "Guardar y siguiente" : "Guardar"}
            </button>
          )}
        </div>
      </section>
    );
  })();

  return (
    <>
      {avisos}
      <section className="cabeza">
        <div>
          <p className="ojo">GESTIÓN · RESULTADO POR TURNO</p>
          <h1>Resultado por turno</h1>
          <p className="sub">Escoge tu área, toca el indicador y registra su número. El semáforo se ve mientras escribes; al guardar, la app revisa si saltó algún disparador.</p>
        </div>
      </section>

      {!puedeEditar && <SoloVer />}

      <div className="gs-barra">
        <div className="gs-fecha">
          <button type="button" onClick={() => ir(sumarDias(fecha, -1))} aria-label="Día anterior">‹</button>
          <CampoFecha value={fecha} max={hoy} onChange={(e) => e.target.value && ir(e.target.value)} aria-label="Día" />
          <button type="button" onClick={() => ir(sumarDias(fecha, 1))} disabled={fecha >= hoy} aria-label="Día siguiente">›</button>
          {fecha !== hoy && <button type="button" className="gs-hoy" onClick={() => ir(hoy)}>Hoy</button>}
        </div>
        <div className="gs-turnos" role="group" aria-label="Turno">
          {activos.map((t) => (
            <button key={t.id} type="button" className={t.id === turnoId ? "on" : ""} onClick={() => { setTurnoId(t.id); setIndSel(null) }}>
              {t.nombre}<small>{t.hora_ini.slice(0, 5)}–{t.hora_fin.slice(0, 5)}</small>
            </button>
          ))}
        </div>
      </div>

      {!act.length && <p className="gs-vacio">No hay indicadores activos. Créalos en el Maestro.</p>}

      {/* 1 · EL ÁREA: tarjetas grandes con su ícono, anillo de avance y lo que falta. Las áreas sin indicadores van en una
          línea al final (no ocupan tarjeta). Escogida una, quedan solo ella y sus indicadores. */}
      {act.length > 0 && !area && (
        <section className="gs-proceso">
          <h2>¿De qué área eres?<small>{turnoNom ? `Turno ${turnoNom} · ` : ""}{totalInd} indicador{totalInd === 1 ? "" : "es"}{totalRojos ? ` · ${totalRojos} no cumple${totalRojos === 1 ? "" : "n"}` : ""}</small></h2>
          <div className="gs-areas">
            {conInd.map((a) => {
              const lleno = a.hechos === a.xs.length;
              return (
                <button key={a.id} type="button" className={"gs-area" + (lleno ? " lleno" : "")} onClick={() => escogerArea(a.id)}>
                  <span className="gs-area-ic"><IconoArea nombre={a.nombre} /></span>
                  <Anillo hechos={a.hechos} total={a.xs.length} />
                  <b>{a.nombre}</b>
                  <span className="gs-area-num"><em>{a.hechos}</em> de {a.xs.length} registrados</span>
                  <span className="gs-area-est">
                    {a.rojos > 0 ? <span className="gs-mal">{a.rojos} no cumple{a.rojos === 1 ? "" : "n"}</span>
                      : lleno ? <span className="gs-ok">Completo</span>
                      : a.hechos === 0 ? <span className="gs-gris">Falta todo el turno</span>
                      : <span className="gs-gris">Faltan {a.xs.length - a.hechos}</span>}
                  </span>
                  <span className="gs-area-ir"><span>{lleno ? "Ver o corregir" : `Registrar ${a.nombre}`}</span><span aria-hidden>›</span></span>
                </button>
              );
            })}
          </div>
          {sinInd.length > 0 && <p className="gs-sin-ind">Sin indicadores todavía: {sinInd.map((a) => a.nombre).join(" · ")} — se agregan en Maestro</p>}
        </section>
      )}

      {area && (
        <>
          <div className={"gs-area-sel" + (area.hechos === area.xs.length ? " lleno" : "")}>
            <span className="gs-area-ic"><IconoArea nombre={area.nombre} /></span>
            <div>
              <b>{area.nombre}</b>
              <span className="gs-area-num"><em>{area.hechos}</em> de {area.xs.length} registrados
                {area.rojos > 0 && <span className="gs-mal">{area.rojos} no cumple{area.rojos === 1 ? "" : "n"}</span>}</span>
            </div>
            <Anillo hechos={area.hechos} total={area.xs.length} />
            <button type="button" onClick={() => escogerArea(null)}>Cambiar de área</button>
          </div>

          {/* 2 · EL INDICADOR. 3 · su registro, justo debajo de las tarjetas. */}
          {turnoArea.length > 0 && (
            <section className="gs-proceso">
              <h2>Del turno<small>{capturados(turnoArea)} de {turnoArea.length} · toca uno para registrarlo</small></h2>
              <div className="gs-inds">{turnoArea.map(tarjetaInd)}</div>
              {sel && turnoArea.includes(sel) && captura}
            </section>
          )}
          {unicosArea.length > 0 && (
            <section className="gs-proceso">
              <h2>Valor único<small>{capturados(unicosArea)} de {unicosArea.length} · diarios sin turno, semanales y mensuales</small></h2>
              <div className="gs-inds">{unicosArea.map(tarjetaInd)}</div>
              {sel && unicosArea.includes(sel) && captura}
            </section>
          )}

          {puedeEditar && cambios.length > 0 && (
            <div className="gs-guardar">
              <span>{cambios.length} cambio{cambios.length === 1 ? "" : "s"} sin guardar</span>
              <button type="button" className="btn" disabled={pend} onClick={() => guardar()}>{pend ? "Guardando…" : "Guardar todo"}</button>
            </div>
          )}
        </>
      )}
    </>
  );
}

/** EL ANILLO DE AVANCE: cuánto del área ya se registró. Verde cuando está completo. */
function Anillo({ hechos, total }: { hechos: number; total: number }) {
  const p = total ? hechos / total : 0;
  const r = 27, c = 2 * Math.PI * r;
  return (
    <svg className="gs-anillo" viewBox="0 0 64 64" role="img" aria-label={`${Math.round(p * 100)} % registrado`}>
      <circle cx="32" cy="32" r={r} className="fondo" />
      {p > 0 && <circle cx="32" cy="32" r={r} className={p >= 1 ? "lleno" : "va"} strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 32 32)" />}
      <text x="32" y="37" textAnchor="middle">{Math.round(p * 100)}%</text>
    </svg>
  );
}

/** EL ÍCONO DEL ÁREA, por su nombre (el Maestro manda los nombres; lo que no se reconoce lleva el ícono general). */
function IconoArea({ nombre }: { nombre: string }) {
  const n = nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  let d: React.ReactNode;
  if (/^t\d|transporte|camion|despacho|carg/.test(n)) d = <><path d="M3 6.5h10.5v9H3z" /><path d="M13.5 9.5h4l3 3.2v2.8h-7" /><circle cx="7" cy="17.3" r="1.8" /><circle cx="17" cy="17.3" r="1.8" /></>;
  else if (/linea|produc|envas|planta/.test(n)) d = <><path d="M3 20V10l5 3V10l5 3V10l5 3V4h3v16z" /><path d="M7 16.5h2M11.5 16.5h2M16 16.5h2" /></>;
  else if (/repar|estiba|taller|manten/.test(n)) d = <><path d="M14.5 6.5a3.5 3.5 0 0 0 4.7 4.7l-8.4 8.4a2.1 2.1 0 0 1-3-3z" /><path d="M14.5 6.5L17 4l3 3-2.5 2.5" /></>;
  else if (/traspas|traslad/.test(n)) d = <><path d="M4 8h13l-3-3M20 16H7l3 3" /></>;
  else if (/maquil/.test(n)) d = <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5L12 12l8-4.5M12 12v9" /></>;
  else if (/sort|clasif/.test(n)) d = <><path d="M4 6h16M7 12h10M10 18h4" /></>;
  else d = <><rect x="4" y="4" width="7" height="7" /><rect x="13" y="4" width="7" height="7" /><rect x="4" y="13" width="7" height="7" /><rect x="13" y="13" width="7" height="7" /></>;
  return <svg viewBox="0 0 24 24" aria-hidden {...P}>{d}</svg>;
}
