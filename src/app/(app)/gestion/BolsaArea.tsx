"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { nombreComparable, textoDisparo, textoMeta, type Indicador, type Proceso } from "@/modulos/gestion/semaforo";
import { areasDePi, ligarPis } from "./actions";

/**
 * «+ PI» DE UN KPI EN UN ÁREA = LA BOLSA DE ESA ÁREA. Primero salen los PI que el KPI ya tiene (de cualquier área):
 * se METEN al área (la misma PI, con su código y su meta; el área captura su propio dato) o se SACAN. Solo si el PI
 * no existe se crea uno nuevo. Así no se vuelve a crear «# de condiciones que se van a cerrar» en cada área.
 */
export function BolsaArea({ kpi, area: area0, indicadores, procesos, crearNuevo, cerrar }: {
  kpi: Indicador; area: string | null; indicadores: Indicador[]; procesos: Proceso[];
  crearNuevo: (area: string | null) => void; cerrar: () => void;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pend, start] = useTransition();
  const [area, setArea] = useState(area0 ?? "");
  const [cambios, setCambios] = useState<Map<string, boolean>>(new Map());
  const [busca, setBusca] = useState("");
  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [cerrar]);

  const nomArea = (id: string | null) => (id ? procesos.find((p) => p.id === id)?.nombre ?? "Área borrada" : "Sin área");
  const reales = indicadores.filter((i) => i.tipo === "pi" && !i.base_id);
  const usaHoy = (i: Indicador) => !!area && (i.proceso_id === area || (i.procesos ?? []).includes(area));
  const usa = (i: Indicador) => cambios.get(i.id) ?? usaHoy(i);
  const poner = (i: Indicador, meter: boolean) => setCambios((m) => {
    const n = new Map(m);
    if (meter === usaHoy(i)) n.delete(i.id); else n.set(i.id, meter);
    return n;
  });
  const orden = (a: Indicador, b: Indicador) => a.codigo.localeCompare(b.codigo, "es", { numeric: true });
  const delKpi = reales.filter((i) => i.padre_id === kpi.id);
  const adentro = delKpi.filter(usa).sort(orden);
  const filtro = (i: Indicador) => !busca.trim() || nombreComparable(`${i.codigo} ${i.nombre}`).includes(nombreComparable(busca));
  const afuera = delKpi.filter((i) => !usa(i) && (i.activo || cambios.has(i.id)) && filtro(i)).sort(orden);
  const sueltos = reales.filter((i) => !i.padre_id && i.activo && !usa(i) && filtro(i)).sort(orden);
  const n = cambios.size;

  const guardar = () => start(async () => {
    if (!area) { avisar.mal("Escoge el área."); return }
    const metenSueltos = [...cambios].filter(([id, v]) => v && !reales.find((i) => i.id === id)?.padre_id).map(([id]) => id);
    if (metenSueltos.length) {
      const l = await ligarPis(kpi.id, metenSueltos);
      if (l.error) { avisar.mal(l.error); return }
    }
    for (const [id, meter] of cambios) {
      const i = reales.find((x) => x.id === id);
      if (!i || i.proceso_id === area) continue;   // el área dueña no se quita aquí (se desactiva desde su ficha)
      const lista = meter ? [...(i.procesos ?? []), area] : (i.procesos ?? []).filter((a) => a !== area);
      const r = await areasDePi(i.id, lista);
      if (r.error) { avisar.mal(`${i.codigo}: ${r.error}`); router.refresh(); return }
    }
    avisar.bien(`Bolsa de ${nomArea(area)} guardada.`);
    router.refresh(); cerrar();
  });

  const fila = (i: Indicador, dentro: boolean) => {
    const duena = i.proceso_id === area;
    const otras = [i.proceso_id, ...(i.procesos ?? [])].filter((a): a is string => !!a && a !== area);
    return (
      <div key={i.id} className={"fb-pi" + (cambios.has(i.id) ? " entra" : "")}>
        <span className="fb-nom"><b>{i.nombre}</b>
          <small><span className="mono">{i.codigo}</span> · {textoMeta(i)} · {i.disparo_activo ? textoDisparo(i) : "sin disparador"}
            {otras.length > 0 && <> · también en {otras.map(nomArea).join(", ")}</>}
            {!i.padre_id && " · sin KPI (pasa a este)"}
            {cambios.has(i.id) && <b> · {cambios.get(i.id) ? "entra" : "sale"} al guardar</b>}</small></span>
        {dentro
          ? <button type="button" className="fb-btn" disabled={duena} onClick={() => poner(i, false)}
              title={duena ? `Es de ${nomArea(area)} (su dueña): para quitarlo, desactívalo desde su ficha` : undefined}
              aria-label={`Sacar ${i.codigo} de ${nomArea(area)}`}>{duena ? "Dueña" : "Sacar"}</button>
          : <button type="button" className="fb-btn meter" disabled={!area} onClick={() => poner(i, true)} aria-label={`Meter ${i.codigo} a ${nomArea(area)}`}>Meter</button>}
      </div>
    );
  };

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="ba-t" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      {avisos}
      <div className="cf-caja fi-caja">
        <h2 id="ba-t">{kpi.nombre} · PI de {area ? nomArea(area) : "…"}</h2>
        {!area0 && (
          <div className="fi-grid">
            <label className="ancho"><span>Área</span>
              <select value={area} onChange={(e) => { setArea(e.target.value); setCambios(new Map()) }}>
                <option value="">— escoge el área —</option>
                {procesos.filter((p) => p.activo).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </label>
          </div>
        )}

        <h3>En {area ? nomArea(area) : "el área"} <small className="fi-cuenta">{adentro.length}</small></h3>
        {adentro.length === 0
          ? <p className="fb-vacia">Todavía ningún PI de {kpi.nombre} en esta área. Mételos de abajo o crea uno nuevo.</p>
          : <div className="fb-lista">{adentro.map((i) => fila(i, true))}</div>}

        <h3>PI de {kpi.nombre} para meter</h3>
        <div className="fb-filtros">
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar PI por nombre o código" aria-label="Buscar PI" />
        </div>
        {afuera.length === 0 && sueltos.length === 0
          ? <p className="fb-vacia">{busca ? "Ningún PI con ese nombre." : "Todos los PI de este KPI ya están en esta área."}</p>
          : <div className="fb-lista">{afuera.map((i) => fila(i, false))}{sueltos.map((i) => fila(i, false))}</div>}

        <div className="fb-nuevo">
          <span>¿El PI no existe?</span>
          <button type="button" className="cf-btn" disabled={!area || n > 0} title={n ? "Guarda primero los cambios de la bolsa" : undefined}
            onClick={() => crearNuevo(area || null)}>+ Crear PI nuevo{area ? ` en ${nomArea(area)}` : ""}</button>
        </div>
        <p className="fi-previa">Meter un PI aquí no lo copia: es el mismo PI (código, meta y disparador) y {area ? nomArea(area) : "el área"} captura su propio dato.</p>

        <div className="cf-botones fi-bot">
          <span className="fi-esp" />
          <button type="button" className="cf-btn plano" onClick={cerrar}>{n ? "Cancelar" : "Cerrar"}</button>
          <button type="button" className="cf-btn" disabled={pend || !n || !area} onClick={guardar}>{pend ? "Guardando…" : n ? `Guardar (${n})` : "Guardar"}</button>
        </div>
      </div>
    </div>
  );
}
