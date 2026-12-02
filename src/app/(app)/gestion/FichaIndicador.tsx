"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import { FRECUENCIAS, OPERADORES, nombreComparable, partirId, textoDisparo, textoMeta, type Indicador, type Op, type Proceso, type Turno } from "@/modulos/gestion/semaforo";
import { activarIndicador, areasDePi, eliminarIndicador, guardarIndicador, ligarPis, sacarPis } from "./actions";

/* El formulario trabaja con texto (lo que se escribe) y se convierte al guardar. */
type Form = {
  id?: string; codigo: string; nombre: string; tipo: "kpi" | "pi"; padre_id: string; proceso_id: string; nivel_reunion: 1 | 2;
  unidad: string; decimales: string; meta_op: Op; meta_valor: string; frecuencia: "dia" | "semana" | "mes"; captura: "turnos" | "unico";
  turnos: string[]; responsable: string; disparo_activo: boolean; disparo_consecutivos: string; orden: string; activo: boolean;
  /** Las OTRAS áreas que usan este PI (cada una captura su dato). */
  procesos: string[];
};
const aNum = (t: string): number | null => { const s = t.trim().replace(/\s/g, "").replace(",", "."); return s !== "" && Number.isFinite(Number(s)) ? Number(s) : null };

/** Lo que trae un indicador nuevo: el área desde donde se creó, todos los turnos, disparador a 3 seguidos. */
export function nuevoIndicador(turnos: Turno[], area: string | null, padre?: Indicador): Form {
  return {
    codigo: "", nombre: "", tipo: padre ? "pi" : "kpi", padre_id: padre?.id ?? "", proceso_id: area ?? "", nivel_reunion: 1,
    unidad: "%", decimales: "2", meta_op: "<=", meta_valor: "", frecuencia: "dia", captura: "turnos",
    turnos: turnos.filter((t) => t.activo).map((t) => t.id), responsable: "", disparo_activo: true, disparo_consecutivos: "3", orden: "0", activo: true, procesos: [],
  };
}
/** «Sin turnos marcados» en la base quiere decir todos: en la ficha salen todos marcados. */
export const deIndicador = (i: Indicador, turnos: Turno[]): Form => ({
  id: i.id, codigo: i.codigo, nombre: i.nombre, tipo: i.tipo, padre_id: i.padre_id ?? "", proceso_id: i.proceso_id ?? "", nivel_reunion: i.nivel_reunion,
  unidad: i.unidad, decimales: String(i.decimales), meta_op: i.meta_op, meta_valor: String(i.meta_valor).replace(".", ","),
  frecuencia: i.frecuencia, captura: i.captura, turnos: i.turnos.length ? i.turnos : turnos.filter((t) => t.activo).map((t) => t.id), responsable: i.responsable ?? "",
  disparo_activo: i.disparo_activo, disparo_consecutivos: String(i.disparo_consecutivos), orden: String(i.orden), activo: i.activo,
  procesos: i.base_id ? [] : i.procesos ?? [],
});
const normal = nombreComparable;
const PALABRAS_VACIAS = new Set(["de", "del", "la", "el", "los", "las", "por", "en", "y", "a", "al", "con", "para"]);
/** ¿Se parecen? Comparten la mayoría de las palabras que importan (o uno contiene al otro). */
function parecido(a: string, b: string): boolean {
  const x = normal(a), y = normal(b);
  if (!x || !y) return false;
  if (x === y || (x.length >= 5 && y.includes(x)) || (y.length >= 5 && x.includes(y))) return true;
  const px = new Set(x.split(" ").filter((w) => w.length > 2 && !PALABRAS_VACIAS.has(w)));
  const py = new Set(y.split(" ").filter((w) => w.length > 2 && !PALABRAS_VACIAS.has(w)));
  if (!px.size || !py.size) return false;
  const comunes = [...px].filter((w) => py.has(w)).length;
  return comunes >= 2 && comunes / Math.min(px.size, py.size) >= 0.6;
}

/**
 * LA FICHA DEL INDICADOR, desde el tablero: todo lo que antes solo se hacía en Maestro.
 * Qué es (KPI o PI y a qué KPI explica), nombre y código, área, responsable y reunión; la meta con su unidad;
 * cómo se captura (diaria por turno —en qué turnos—, valor único, semanal o mensual); el disparador; el orden;
 * y al final activar / desactivar o eliminar (eliminar solo si no tiene historia).
 */
export function FichaIndicador({ inicial, indicadores, procesos, turnos, cerrar, abrirBolsa }: {
  inicial: Form; indicadores: Indicador[]; procesos: Proceso[]; turnos: Turno[]; cerrar: () => void;
  /** Desde el tablero: abrir la bolsa de un KPI en un área (meter los PI que ya existen). */
  abrirBolsa?: (kpi: Indicador, area: string) => void;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const [pend, start] = useTransition();
  /* En el tablero un PI que usan varias áreas sale una vez por área; la ficha abre siempre el PI de verdad (es uno solo). */
  const reales = indicadores.filter((i) => !i.base_id);
  const [f, setF] = useState<Form>(() => {
    const p = partirId(inicial.id ?? "");
    const real = p.area ? reales.find((i) => i.id === p.id) : undefined;
    return real ? deIndicador(real, turnos) : inicial;
  });
  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape" && !dialogo) cerrar() };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [cerrar, dialogo]);

  const poner = (c: Partial<Form>) => setF((x) => ({ ...x, ...c }));
  const kpis = reales.filter((i) => i.tipo === "kpi" && i.activo && i.id !== f.id);
  const tAct = turnos.filter((t) => t.activo).sort((a, b) => a.orden - b.orden);
  const meta = aNum(f.meta_valor), n = aNum(f.disparo_consecutivos) ?? 1, dec = aNum(f.decimales) ?? 0;
  const unidadN = f.frecuencia === "semana" ? (n === 1 ? "semana" : "semanas") : f.frecuencia === "mes" ? (n === 1 ? "mes" : "meses")
    : f.captura === "turnos" ? (n === 1 ? "turno" : "turnos") : (n === 1 ? "día" : "días");
  const original = f.id ? reales.find((i) => i.id === f.id) : undefined;
  const esKpi = f.tipo === "kpi";
  /* LA BOLSA DEL KPI: el KPI es solo un nombre que agrupa PI de cualquier área. Se meten y se sacan; cada área ve en su
     tablero el KPI con SUS PI de la bolsa (0 Lesiones en Líneas con los PI de Líneas, en Bodega con los de Bodega). */
  const pis = reales.filter((i) => i.tipo === "pi" && (i.activo || i.padre_id === f.id))
    .sort((a, b) => a.codigo.localeCompare(b.codigo, "es", { numeric: true }));
  const suyos = new Set(f.id ? pis.filter((i) => i.padre_id === f.id).map((i) => i.id) : []);
  const [ligar, setLigar] = useState<Set<string>>(() => new Set(suyos));
  const nuevosPis = [...ligar].filter((id) => !suyos.has(id));
  const salen = [...suyos].filter((id) => !ligar.has(id));
  const [busca, setBusca] = useState("");
  const [areaBusca, setAreaBusca] = useState("");
  const [nuevoPiArea, setNuevoPiArea] = useState("");
  const nomArea = (id: string | null) => (id ? procesos.find((p) => p.id === id)?.nombre ?? "Área borrada" : "Sin área");
  const sinTilde = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const enBolsa = pis.filter((i) => ligar.has(i.id));
  const porArea = [...new Map(enBolsa.map((i) => [i.proceso_id ?? "", [] as Indicador[]])).keys()]
    .map((a) => ({ area: a, nombre: nomArea(a || null), pis: enBolsa.filter((i) => (i.proceso_id ?? "") === a) }))
    .sort((x, y) => x.nombre.localeCompare(y.nombre, "es"));
  const fuera = pis.filter((i) => !ligar.has(i.id) && i.activo
    && (!areaBusca || (i.proceso_id ?? "") === areaBusca)
    && (!busca.trim() || sinTilde(`${i.codigo} ${i.nombre}`).includes(sinTilde(busca.trim()))));
  const mover = (id: string, meter: boolean) => setLigar((x) => { const n = new Set(x); if (meter) n.add(id); else n.delete(id); return n });

  /* SIN DUPLICADOS: al crear, los que ya existen con un nombre parecido salen para usarlos; uno igual no deja crear. */
  const parecidos = f.id || f.nombre.trim().length < 4 ? [] : reales.filter((i) => i.tipo === f.tipo && parecido(f.nombre, i.nombre))
    .sort((a, b) => Number(normal(b.nombre) === normal(f.nombre)) - Number(normal(a.nombre) === normal(f.nombre)) || Number(b.activo) - Number(a.activo)).slice(0, 6);
  const igual = parecidos.find((i) => normal(i.nombre) === normal(f.nombre));
  const areaPedida = inicial.proceso_id || f.proceso_id;
  const usarEste = (i: Indicador) => {
    const base = deIndicador(i, turnos);
    if (i.tipo === "kpi" && abrirBolsa && areaPedida) { abrirBolsa(i, areaPedida); return }
    if (i.tipo === "kpi") setLigar(new Set(pis.filter((x) => x.padre_id === i.id).map((x) => x.id)));
    else if (areaPedida && areaPedida !== i.proceso_id && !base.procesos.includes(areaPedida)) base.procesos = [...base.procesos, areaPedida];
    setF(base);
  };
  const areasAntes = original?.procesos ?? [];
  const cambianAreas = f.tipo === "pi" && (f.procesos.length !== areasAntes.length || f.procesos.some((a) => !areasAntes.includes(a)));
  const [areaMas, setAreaMas] = useState("");

  const falta = !f.nombre.trim() ? "Ponle nombre." : igual ? `Ya existe ${igual.codigo} «${igual.nombre}»: úsalo en vez de crear otro.` : esKpi ? null : meta == null ? "Escribe la meta." : f.tipo === "pi" && !f.padre_id ? "Escoge el KPI al que explica."
    : f.captura === "turnos" && f.frecuencia === "dia" && tAct.length > 0 && !f.turnos.length ? "Escoge al menos un turno." : null;

  const guardar = () => start(async () => {
    if (falta) { avisar.mal(falta); return }
    const r = await guardarIndicador({
      id: f.id, codigo: f.codigo, nombre: f.nombre, tipo: f.tipo, padre_id: f.tipo === "pi" ? f.padre_id || null : null,
      proceso_id: f.proceso_id || null, nivel_reunion: f.nivel_reunion, unidad: f.unidad, decimales: dec,
      meta_op: f.meta_op, meta_valor: meta!, amarillo_op: null, amarillo_valor: null, rojo_op: null, rojo_valor: null,
      frecuencia: f.frecuencia, captura: f.captura, turnos: f.turnos, responsable: f.responsable || null,
      disparo_activo: f.disparo_activo, disparo_en: "rojo", disparo_consecutivos: n, orden: aNum(f.orden) ?? 0, activo: f.activo,
    });
    if (r.error) { avisar.mal(r.error); return }
    if (!esKpi && cambianAreas && r.id) {
      const a = await areasDePi(r.id, f.procesos);
      if (a.error) { avisar.mal(`El PI se guardó, pero no las áreas que lo usan: ${a.error}`); router.refresh(); return }
    }
    if (esKpi && nuevosPis.length && r.id) {
      const l = await ligarPis(r.id, nuevosPis);
      if (l.error) { avisar.mal(`El KPI se guardó, pero no se pudieron meter los PI: ${l.error}`); router.refresh(); return }
    }
    if (esKpi && salen.length && r.id) {
      const l = await sacarPis(r.id, salen);
      if (l.error) { avisar.mal(`El KPI se guardó, pero no se pudieron sacar los PI: ${l.error}`); router.refresh(); return }
    }
    avisar.bien(esKpi ? (f.id ? "KPI guardado." : "KPI creado.")
        + (nuevosPis.length ? ` Entra${nuevosPis.length === 1 ? "" : "n"} ${nuevosPis.length} PI a la bolsa.` : "")
        + (salen.length ? ` Sale${salen.length === 1 ? "" : "n"} ${salen.length}.` : "")
      : (f.id ? "Indicador guardado." : "Indicador creado.") + (cambianAreas ? ` Lo usan ${f.procesos.length + 1} área${f.procesos.length ? "s" : ""}.` : ""));
    router.refresh(); cerrar();
  });

  const activar = () => original && start(async () => {
    const r = await activarIndicador(original.id, !original.activo);
    if (r.error) { avisar.mal(r.error); return }
    avisar.bien(original.activo ? "Desactivado: sale del tablero y conserva su historia." : "Activado."); router.refresh(); cerrar();
  });
  const eliminar = async () => {
    if (!original) return;
    if (!(await pedir({ titulo: `¿Eliminar ${original.codigo}?`, dice: "Se borra de Supabase. Solo se puede si no tiene resultados, disparadores ni PI colgando.", confirmar: "Eliminar", peligro: true }))) return;
    start(async () => {
      const r = await eliminarIndicador(original.id);
      if (r.error) {
        if ("conHistoria" in r && r.conHistoria && original.activo
          && await pedir({ titulo: "No se puede eliminar", dice: `${r.error} ¿Lo desactivo?`, confirmar: "Desactivar" })) { activar(); return }
        avisar.mal(r.error); return;
      }
      avisar.bien(`${original.codigo} eliminado.`); router.refresh(); cerrar();
    });
  };

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="fi-t" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      {avisos}{dialogo}
      <div className="cf-caja fi-caja">
        <h2 id="fi-t">{f.id ? `${f.codigo} · ${esKpi ? "KPI" : "ficha del indicador"}` : esKpi ? "Nuevo KPI" : "Nuevo PI"}</h2>

        <div className="fi-seg" role="group" aria-label="Tipo">
          <button type="button" aria-pressed={f.tipo === "kpi"} onClick={() => poner({ tipo: "kpi", padre_id: "" })}>KPI · el resultado</button>
          <button type="button" aria-pressed={f.tipo === "pi"} onClick={() => poner({ tipo: "pi" })}>PI · indicador de proceso</button>
        </div>

        {esKpi ? (<>
          <div className="fi-grid">
            <label className="ancho"><span>Nombre del KPI</span><input value={f.nombre} onChange={(e) => poner({ nombre: e.target.value })} placeholder="Ej.: DCBL · 0 Lesiones" autoFocus /></label>
            {parecidos.length > 0 && (
            <div className="ancho fi-parecidos" role="status">
              <b>{igual ? "Ya existe con ese nombre:" : "Ya hay parecidos · úsalo en vez de crear otro:"}</b>
              {parecidos.map((i) => (
                <div key={i.id} className="fb-pi">
                  <span className="fb-nom"><b>{i.nombre}</b><small><span className="mono">{i.codigo}</span>
                    {i.tipo === "pi" && <> · {nomArea(i.proceso_id)}{(i.procesos ?? []).length > 0 && ` + ${(i.procesos ?? []).length} área${(i.procesos ?? []).length === 1 ? "" : "s"}`}</>}
                    {!i.activo && " · inactivo"}</small></span>
                  <button type="button" className="fb-btn meter" onClick={() => usarEste(i)}>Usar este</button>
                </div>
              ))}
            </div>
          )}
          </div>
          {!f.id && abrirBolsa && areaPedida && kpis.length > 0 && (<>
            <h3>¿El KPI ya existe? Mete sus PI en {nomArea(areaPedida)}</h3>
            <div className="fb-lista">
              {kpis.filter((k) => k.activo).sort((a, b) => a.codigo.localeCompare(b.codigo, "es", { numeric: true })).map((k) => {
                const n = reales.filter((x) => x.padre_id === k.id && x.tipo === "pi" && (x.proceso_id === areaPedida || (x.procesos ?? []).includes(areaPedida))).length;
                return (
                  <div key={k.id} className="fb-pi">
                    <span className="fb-nom"><b>{k.nombre}</b><small><span className="mono">{k.codigo}</span> · {reales.filter((x) => x.padre_id === k.id).length} PI · {n} en {nomArea(areaPedida)}</small></span>
                    <button type="button" className="fb-btn meter" onClick={() => abrirBolsa(k, areaPedida)}>Abrir bolsa</button>
                  </div>
                );
              })}
            </div>
            <p className="fi-previa">Si no está, escribe arriba el nombre y créalo.</p>
          </>)}
          <h3>La bolsa · PI de este KPI <small className="fi-cuenta">{ligar.size}</small></h3>
          {porArea.length === 0
            ? <p className="fb-vacia">La bolsa está vacía. Mete abajo los PI que ya existen o crea uno nuevo.</p>
            : (
              <div className="fb-bolsa">
                {porArea.map((g) => (
                  <section key={g.area || "-"} className="fb-area">
                    <header><b>{g.nombre}</b><small>{g.pis.length} PI · así sale en el tablero de {g.nombre}</small></header>
                    {g.pis.map((i) => (
                      <div key={i.id} className={"fb-pi" + (suyos.has(i.id) ? "" : " entra")}>
                        <span className="fb-nom"><b>{i.nombre}</b><small className="mono">{i.codigo}{!suyos.has(i.id) && " · entra al guardar"}</small></span>
                        <button type="button" className="fb-btn" onClick={() => mover(i.id, false)} aria-label={`Sacar ${i.codigo} de la bolsa`}>Sacar</button>
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}
          {salen.length > 0 && <p className="fb-salen">Al guardar salen de la bolsa: {salen.map((id) => pis.find((x) => x.id === id)?.codigo).filter(Boolean).join(", ")} (quedan sin KPI, en su área).
            <button type="button" className="fb-link" onClick={() => setLigar((x) => new Set([...x, ...salen]))}>Deshacer</button></p>}

          <h3>Meter PI a la bolsa</h3>
          <div className="fb-filtros">
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar PI por nombre o código" aria-label="Buscar PI" />
            <select value={areaBusca} onChange={(e) => setAreaBusca(e.target.value)} aria-label="Área">
              <option value="">Todas las áreas</option>
              {procesos.filter((p) => p.activo).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </div>
          {fuera.length === 0
            ? <p className="fb-vacia">{busca || areaBusca ? "Ningún PI con ese filtro." : "No hay más PI fuera de esta bolsa."}</p>
            : (
              <div className="fb-lista">
                {fuera.map((i) => {
                  const otro = i.padre_id ? indicadores.find((k) => k.id === i.padre_id) : undefined;
                  return (
                    <div key={i.id} className="fb-pi">
                      <span className="fb-nom"><b>{i.nombre}</b>
                        <small><span className="mono">{i.codigo}</span> · {nomArea(i.proceso_id)} · {suyos.has(i.id) ? <b>sale de esta bolsa al guardar</b> : otro ? <>hoy en la bolsa de <b>{otro.nombre}</b> (pasa a esta)</> : "sin KPI"}</small></span>
                      <button type="button" className="fb-btn meter" onClick={() => mover(i.id, true)} aria-label={`Meter ${i.codigo} a la bolsa`}>Meter</button>
                    </div>
                  );
                })}
              </div>
            )}

          {original ? (
            <div className="fb-nuevo">
              <span>¿El PI no existe? Créalo directo en esta bolsa:</span>
              <select value={nuevoPiArea} onChange={(e) => setNuevoPiArea(e.target.value)} aria-label="Área del PI nuevo">
                <option value="">Escoge el área…</option>
                {procesos.filter((p) => p.activo).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
              <button type="button" className="cf-btn" disabled={!nuevoPiArea || nuevosPis.length > 0 || salen.length > 0}
                title={nuevosPis.length || salen.length ? "Guarda primero los cambios de la bolsa" : undefined}
                onClick={() => setF(nuevoIndicador(turnos, nuevoPiArea, original))}>+ Crear PI</button>
            </div>
          ) : <p className="fi-previa">Crea el KPI y después, desde su bolsa, podrás crear PI nuevos directo en ella.</p>}
          <p className="fi-previa">El KPI es solo su nombre: una bolsa que agrupa PI de cualquier área. Cada área ve en su tablero el KPI con sus propios PI de la bolsa.
            La meta, la captura y el disparador van en cada PI.</p>
        </>) : (<>
        <div className="fi-grid">
          <label className="ancho"><span>Indicador</span><input value={f.nombre} onChange={(e) => poner({ nombre: e.target.value })} placeholder="Ej.: Tiempo perdido por envase cristalizado" autoFocus /></label>
          {parecidos.length > 0 && (
            <div className="ancho fi-parecidos" role="status">
              <b>{igual ? "Ya existe con ese nombre:" : "Ya hay parecidos · úsalo en vez de crear otro:"}</b>
              {parecidos.map((i) => (
                <div key={i.id} className="fb-pi">
                  <span className="fb-nom"><b>{i.nombre}</b><small><span className="mono">{i.codigo}</span>
                    {i.tipo === "pi" && <> · {nomArea(i.proceso_id)}{(i.procesos ?? []).length > 0 && ` + ${(i.procesos ?? []).length} área${(i.procesos ?? []).length === 1 ? "" : "s"}`}</>}
                    {!i.activo && " · inactivo"}</small></span>
                  <button type="button" className="fb-btn meter" onClick={() => usarEste(i)}>Usar este</button>
                </div>
              ))}
            </div>
          )}
          <label><span>Código</span><input value={f.codigo} onChange={(e) => poner({ codigo: e.target.value })} placeholder="Automático (KPI-002)" /></label>
          {f.tipo === "pi" && (
            <label><span>KPI al que explica</span>
              <select value={f.padre_id} onChange={(e) => poner({ padre_id: e.target.value })}>
                <option value="">— escoge —</option>
                {kpis.map((k) => <option key={k.id} value={k.id}>{k.codigo} · {k.nombre}</option>)}
              </select>
            </label>
          )}
          <label><span>Área</span>
            <select value={f.proceso_id} onChange={(e) => poner({ proceso_id: e.target.value })}>
              <option value="">Sin área</option>
              {procesos.filter((p) => p.activo || p.id === f.proceso_id).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
          <label><span>Responsable</span><input value={f.responsable} onChange={(e) => poner({ responsable: e.target.value })} placeholder="Quién responde por él" /></label>
          <label><span>Reunión</span>
            <select value={f.nivel_reunion} onChange={(e) => poner({ nivel_reunion: Number(e.target.value) === 2 ? 2 : 1 })}>
              <option value={1}>Nivel 1</option><option value={2}>Nivel 2</option>
            </select>
          </label>
        </div>

        <h3>Áreas que usan este PI <small className="fi-cuenta">{1 + f.procesos.length}</small></h3>
        <div className="fi-areas">
          <span className="fi-area duena" title="El área dueña del PI">{nomArea(f.proceso_id || null)} <small>dueña</small></span>
          {f.procesos.map((a) => (
            <span key={a} className={"fi-area" + (areasAntes.includes(a) ? "" : " entra")}>{nomArea(a)}{!areasAntes.includes(a) && <small>entra al guardar</small>}
              <button type="button" onClick={() => poner({ procesos: f.procesos.filter((x) => x !== a) })} aria-label={`Quitar ${nomArea(a)}`}>×</button></span>
          ))}
          <select value={areaMas} aria-label="Agregar un área que use este PI"
            onChange={(e) => { const a = e.target.value; setAreaMas(""); if (a) poner({ procesos: [...f.procesos, a] }) }}>
            <option value="">+ Usarlo también en…</option>
            {procesos.filter((p) => p.activo && p.id !== f.proceso_id && !f.procesos.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </div>
        {areasAntes.some((a) => !f.procesos.includes(a)) && <p className="fb-salen">Al guardar dejan de usarlo: {areasAntes.filter((a) => !f.procesos.includes(a)).map(nomArea).join(", ")} (lo que capturaron se conserva).</p>}
        <p className="fi-previa">Es el mismo PI —mismo código, meta y KPI—; cada área lo ve en su tablero y captura su propio dato.</p>

        <h3>Meta</h3>
        <div className="fi-grid">
          <div className="ancho fi-meta">
            <select value={f.meta_op} onChange={(e) => poner({ meta_op: e.target.value as Op })} aria-label="Operador">
              {OPERADORES.map((o) => <option key={o.k} value={o.k}>{o.t}</option>)}
            </select>
            <input inputMode="decimal" value={f.meta_valor} onChange={(e) => poner({ meta_valor: e.target.value })} placeholder="Valor" aria-label="Valor de la meta" />
            <input value={f.unidad} onChange={(e) => poner({ unidad: e.target.value })} placeholder="Unidad" aria-label="Unidad" className="u" />
            <select value={f.decimales} onChange={(e) => poner({ decimales: e.target.value })} aria-label="Decimales">
              {[0, 1, 2, 3, 4].map((d) => <option key={d} value={String(d)}>{d} decimal{d === 1 ? "" : "es"}</option>)}
            </select>
          </div>
        </div>

        <h3>Captura</h3>
        <div className="fi-grid">
          <label><span>Frecuencia</span>
            <select value={f.frecuencia} onChange={(e) => { const fr = e.target.value as Form["frecuencia"]; poner({ frecuencia: fr, captura: fr === "dia" ? f.captura : "unico" }) }}>
              {FRECUENCIAS.map((x) => <option key={x.k} value={x.k}>{x.nombre}</option>)}
            </select>
          </label>
          <label><span>Cómo se digita</span>
            <select value={f.captura} disabled={f.frecuencia !== "dia"} onChange={(e) => poner({ captura: e.target.value as Form["captura"] })}>
              <option value="turnos">Por turno</option><option value="unico">Un valor por día</option>
            </select>
          </label>
          {f.captura === "turnos" && f.frecuencia === "dia" && (
            <div className="ancho fi-turnos"><span>En qué turnos se mide</span>
              {tAct.map((t) => (
                <label key={t.id}><input type="checkbox" checked={f.turnos.includes(t.id)}
                  onChange={(e) => poner({ turnos: e.target.checked ? [...f.turnos, t.id] : f.turnos.filter((x) => x !== t.id) })} />
                  {t.nombre} <small>{t.hora_ini.slice(0, 5)}–{t.hora_fin.slice(0, 5)}</small></label>
              ))}
              {!tAct.length && <em>No hay turnos activos: créalos en «Turnos».</em>}
            </div>
          )}
        </div>

        <h3>Disparador</h3>
        <div className="fi-grid">
          <label className="ancho fi-chk"><input type="checkbox" checked={f.disparo_activo} onChange={(e) => poner({ disparo_activo: e.target.checked })} /> Salta cuando no cumple la meta</label>
          <div className="ancho fi-meta">
            <input type="number" min={1} max={30} value={f.disparo_consecutivos} disabled={!f.disparo_activo} onChange={(e) => poner({ disparo_consecutivos: e.target.value })} aria-label="Veces seguidas" className="n" />
            <em>{unidadN} seguido{n === 1 ? "" : "s"}</em>
          </div>
          <label><span>Orden en el tablero</span><input inputMode="numeric" value={f.orden} onChange={(e) => poner({ orden: e.target.value })} /></label>
          <label className="fi-chk"><input type="checkbox" checked={f.activo} onChange={(e) => poner({ activo: e.target.checked })} /> Activo (sale en el tablero)</label>
        </div>

        <p className="fi-previa">
          {meta == null ? "Escribe la meta. " : <>Cumple si <b>{textoMeta({ meta_op: f.meta_op, meta_valor: meta, unidad: f.unidad, decimales: dec })}</b>. </>}
          {f.disparo_activo ? <>El disparador salta cuando {textoDisparo({ disparo_consecutivos: n }).replace(/resultados?/, unidadN)}.</> : "Sin disparador."}
          {f.id && <> Lo ya capturado conserva su color: la meta nueva cuenta desde el próximo resultado.</>}
        </p>
        </>)}

        <div className="cf-botones fi-bot">
          {original && <>
            <button type="button" className="cf-btn plano fi-borrar" disabled={pend} onClick={eliminar}>Eliminar</button>
            <button type="button" className="cf-btn plano" disabled={pend} onClick={activar}>{original.activo ? "Desactivar" : "Activar"}</button>
          </>}
          <span className="fi-esp" />
          <button type="button" className="cf-btn plano" onClick={cerrar}>Cancelar</button>
          <button type="button" className="cf-btn" disabled={pend || !!falta} title={falta ?? undefined} onClick={guardar}>{pend ? "Guardando…" : f.id ? "Guardar" : esKpi ? "Crear KPI" : "Crear PI"}</button>
        </div>
      </div>
    </div>
  );
}
