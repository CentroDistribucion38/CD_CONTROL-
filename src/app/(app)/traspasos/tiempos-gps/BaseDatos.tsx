"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { createClient } from "@/lib/supabase/client";
import { placaClave } from "@/modulos/traspasos/gps/plan";

/* ===================================================================
   BASE DE DATOS — todo lo que dejó el GPS en el periodo, para filtrar por placa, zona y evento y bajarlo a Excel.

   · Movimientos: cada estancia en una zona (En zona), cada tramo entre zonas (Tránsito) y cada parada fuera de las
     zonas (Parado en vía), con lo que duró frente a lo normal. Sale de los mismos datos del mapa.
   · Puntos GPS: cada posición tal como llegó del celular.
   · Alertas: los avisos que se mandaron a los celulares.
   =================================================================== */

export type MovBD = {
  key: string; vehiculo: string; placa: string; color: string;
  tipo: "zona" | "transito" | "via";
  donde: string; colorDonde: string; zona: string | null;
  ini: string; fin: string | null; segundos: number; normal: number | null; larga: boolean; quien: string | null;
};
type Sub = "mov" | "pts" | "al";
type Punto = { id: number; placa: string; lat: number; lng: number; precision: number | null; velocidad: number | null; rumbo: number | null; en: string };
type Aviso = { id: number; tipo: string; placa: string | null; titulo: string; cuerpo: string; enviadas: number; en: string };

const POR_PAG = 25;
const TZ = "America/Bogota";
const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-CO", { day: "2-digit", month: "short", timeZone: TZ });
const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", timeZone: TZ });
const horaS = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: TZ });
const hm = (s: number | null | undefined) => (s == null || !Number.isFinite(s) ? "—" : `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`);
const EVENTO: Record<MovBD["tipo"], string> = { zona: "En zona", transito: "Tránsito", via: "Parado en vía" };
/** Lo que quiere decir cada evento (sale en la ventanita al pasar el mouse). */
const QUE_ES: Record<MovBD["tipo"], string> = {
  zona: "Estuvo dentro de esta geocerca: «Entra» es la hora en que cruzó el borde al llegar y «Sale» cuando salió. «Duró» es su espera o cargue ahí.",
  transito: "Iba andando entre dos zonas: desde que salió de una hasta que entró a la siguiente.",
  via: "Estuvo quieto 15 min o más fuera de todas las zonas (en la calle o la vía).",
};
const QUE_ES_AVISO: Record<string, string> = {
  llego: "Se avisó a los celulares que la placa entró a la zona.", entra: "Se avisó a los celulares que la placa entró a la zona.",
  salio: "Se avisó a los celulares que la placa salió de la zona.", sale: "Se avisó a los celulares que la placa salió de la zona.",
  espera: "Lleva en la zona más de lo normal (o más de 45 min si aún no hay historia).", parado: "Lleva 15 min o más quieto fuera de las zonas.",
  tramo: "Se está demorando entre dos zonas más de lo normal.", senal: "El celular dejó de mandar la ubicación.",
};
const AVISO: Record<string, string> = { llego: "Llegó", salio: "Salió", entra: "Entró", sale: "Salió", espera: "Espera larga", parado: "Parado en vía", tramo: "Tramo largo", senal: "Sin señal" };
const num = (n: number) => n.toLocaleString("es-CO");

export function BaseDatos({ supabase, movs, placas, zonas, desde, rango, rangos, setRango, ahoraIso, normalesZona, enDemo, alVer }: {
  supabase: ReturnType<typeof createClient>;
  movs: MovBD[];
  placas: { id: string; placa: string; color: string; quien: string | null }[];
  zonas: { nombre: string; color: string }[];
  desde: string; rango: string; rangos: [string, string][]; setRango: (r: never) => void;
  ahoraIso: string; normalesZona: Map<string, number | null>; enDemo: boolean;
  alVer: (vehiculo: string) => void;
}) {
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());   // vacío = todas
  const [zona, setZona] = useState("");
  const [evento, setEvento] = useState<"" | MovBD["tipo"]>("");
  const [soloLargas, setSoloLargas] = useState(false);
  const [busca, setBusca] = useState("");
  const [sub, setSub] = useState<Sub>("mov");
  const [pag, setPag] = useState(0);
  const [orden, setOrden] = useState<"nuevo" | "viejo" | "dura">("nuevo");
  const [pts, setPts] = useState<{ filas: Punto[]; total: number; cargando: boolean }>({ filas: [], total: 0, cargando: false });
  const [avisos, setAvisos] = useState<{ filas: Aviso[]; cargando: boolean }>({ filas: [], cargando: false });
  const [bajando, setBajando] = useState(false);
  /* Ventanita propia (no la del navegador) con lo que quiere decir el evento; fija en pantalla para que la tabla
     con barra no la corte. */
  const [tip, setTip] = useState<{ texto: string; x: number; y: number; abajo: boolean } | null>(null);
  const verTip = (texto: string) => (e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const abajo = r.top < 120;
    setTip({ texto, x: Math.min(window.innerWidth - 150, Math.max(150, r.left + r.width / 2)), y: abajo ? r.bottom + 8 : r.top - 8, abajo });
  };
  const tipProps = (texto: string) => ({ tabIndex: 0, "aria-label": texto, onMouseEnter: verTip(texto), onFocus: verTip(texto), onMouseLeave: () => setTip(null), onBlur: () => setTip(null) });

  const claves = useMemo(() => [...elegidas].map((id) => placaClave(placas.find((p) => p.id === id)?.placa ?? "")), [elegidas, placas]);
  const pasa = (vehiculo: string) => elegidas.size === 0 || elegidas.has(vehiculo);
  const pasaPlaca = (placa: string | null) => elegidas.size === 0 || (!!placa && claves.includes(placaClave(placa)));

  /* --------------------------------------------------------- movimientos filtrados */
  const q = busca.trim().toLowerCase();
  const filtrados = useMemo(() => {
    const f = movs.filter((m) => pasa(m.vehiculo) && (!zona || m.zona === zona || (zona === "__fuera" && m.tipo === "via"))
      && (!evento || m.tipo === evento) && (!soloLargas || m.larga)
      && (!q || `${m.placa} ${m.donde} ${m.quien ?? ""}`.toLowerCase().includes(q)));
    return f.sort((a, b) => orden === "dura" ? b.segundos - a.segundos : orden === "viejo" ? a.ini.localeCompare(b.ini) : b.ini.localeCompare(a.ini));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movs, elegidas, zona, evento, soloLargas, q, orden]);
  useEffect(() => { setPag(0) }, [elegidas, zona, evento, soloLargas, q, sub, rango, orden]);

  const cuenta = useMemo(() => {
    const porV = new Map<string, number>();
    for (const m of movs) porV.set(m.vehiculo, (porV.get(m.vehiculo) ?? 0) + 1);
    return porV;
  }, [movs]);

  const k = useMemo(() => {
    const z = filtrados.filter((m) => m.tipo === "zona"), t = filtrados.filter((m) => m.tipo === "transito"), v = filtrados.filter((m) => m.tipo === "via");
    const sum = (a: MovBD[]) => a.reduce((s, m) => s + m.segundos, 0);
    const largas = z.filter((m) => m.larga).length;
    return { z: z.length, zs: sum(z), t: t.length, ts: sum(t), v: v.length, vs: sum(v), largas, pct: z.length ? Math.round((largas / z.length) * 100) : 0 };
  }, [filtrados]);

  /* --------------------------------------------------------- puntos GPS y alertas (de la base, al abrirlos) */
  useEffect(() => {
    if (sub !== "pts" || enDemo) return;
    let vivo = true;
    setPts((p) => ({ ...p, cargando: true }));
    (async () => {
      let c = supabase.from("gps_posiciones").select("id, placa, lat, lng, precision, velocidad, rumbo, en", { count: "exact" }).gte("en", desde);
      if (elegidas.size) c = c.in("placa", claves);
      const r = await c.order("en", { ascending: false }).range(pag * POR_PAG, pag * POR_PAG + POR_PAG - 1);
      if (!vivo) return;
      setPts({ filas: (r.data ?? []) as Punto[], total: r.count ?? 0, cargando: false });
    })();
    return () => { vivo = false };
  }, [sub, supabase, desde, claves, elegidas.size, pag, enDemo]);

  const [nPuntos, setNPuntos] = useState<number | null>(null);
  useEffect(() => {
    if (enDemo) return;
    let vivo = true;
    (async () => {
      let c = supabase.from("gps_posiciones").select("id", { count: "exact", head: true }).gte("en", desde);
      if (elegidas.size) c = c.in("placa", claves);
      const r = await c;
      if (vivo) setNPuntos(r.count ?? null);
    })();
    return () => { vivo = false };
  }, [supabase, desde, claves, elegidas.size, enDemo]);

  useEffect(() => {
    if (sub !== "al" || enDemo) return;
    let vivo = true;
    setAvisos((a) => ({ ...a, cargando: true }));
    (async () => {
      const r = await supabase.from("gps_alertas_enviadas").select("id, tipo, placa, titulo, cuerpo, enviadas, en").gte("en", desde).order("en", { ascending: false }).limit(1000);
      if (vivo) setAvisos({ filas: (r.data ?? []) as Aviso[], cargando: false });
    })();
    return () => { vivo = false };
  }, [sub, supabase, desde, enDemo]);
  const avisosF = avisos.filas.filter((a) => pasaPlaca(a.placa) && (!q || `${a.placa ?? ""} ${a.titulo} ${a.cuerpo}`.toLowerCase().includes(q)));

  /* --------------------------------------------------------- lado: actividad por hora y promedio por zona */
  const calor = useMemo(() => {
    const porPlaca = new Map<string, number[]>();
    for (const m of filtrados) {
      const arr = porPlaca.get(m.vehiculo) ?? Array(24).fill(0);
      let t = Date.parse(m.ini); const fin = m.fin ? Date.parse(m.fin) : Date.parse(ahoraIso);
      let guard = 0;
      while (t < fin && guard++ < 24 * 31) {
        const h = Number(new Date(t).toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: TZ })) % 24;
        const sig = Math.min(fin, (Math.floor(t / 3600_000) + 1) * 3600_000);
        arr[h] += (sig - t) / 60_000; t = sig;
      }
      porPlaca.set(m.vehiculo, arr);
    }
    const max = Math.max(1, ...[...porPlaca.values()].flat());
    return { porPlaca, max };
  }, [filtrados, ahoraIso]);

  const porZona = useMemo(() => {
    const m = new Map<string, { s: number; n: number }>();
    for (const x of filtrados) if (x.tipo === "zona" && x.zona) { const a = m.get(x.zona) ?? { s: 0, n: 0 }; a.s += x.segundos; a.n++; m.set(x.zona, a) }
    const filas = [...m].map(([z, a]) => ({ z, prom: a.s / a.n, n: a.n, normal: normalesZona.get(z) ?? 45 * 60, color: zonas.find((y) => y.nombre === z)?.color ?? "#8a94a0" }));
    const max = Math.max(1, ...filas.map((f) => Math.max(f.prom, f.normal ?? 0)));
    return { filas: filas.sort((a, b) => b.prom - a.prom), max: max * 1.15 };
  }, [filtrados, normalesZona, zonas]);

  /* --------------------------------------------------------- Excel */
  const bajar = async () => {
    setBajando(true);
    try {
      const X = await import("xlsx");
      const libro = X.utils.book_new();
      const mov = filtrados.map((m) => ({ Fecha: fecha(m.ini), Entra: hora(m.ini), Sale: m.fin ? hora(m.fin) : "sigue", Placa: m.placa, Evento: EVENTO[m.tipo], Dónde: m.donde,
        "Duró (h:mm)": hm(m.segundos), "Minutos": Math.round(m.segundos / 60), "Normal (h:mm)": m.normal ? hm(m.normal) : "", "Diferencia (min)": m.normal ? Math.round((m.segundos - m.normal) / 60) : "",
        "Pasó de lo normal": m.larga ? "Sí" : "", "Lo manda": m.quien ?? "" }));
      X.utils.book_append_sheet(libro, X.utils.json_to_sheet(mov), "Movimientos");
      if (!enDemo) {
        let c = supabase.from("gps_posiciones").select("placa, lat, lng, precision, velocidad, rumbo, en").gte("en", desde);
        if (elegidas.size) c = c.in("placa", claves);
        const r = await c.order("en", { ascending: false }).limit(20000);
        X.utils.book_append_sheet(libro, X.utils.json_to_sheet(((r.data ?? []) as Punto[]).map((p) => ({ Fecha: fecha(p.en), Hora: horaS(p.en), Placa: p.placa, Latitud: p.lat, Longitud: p.lng,
          "Velocidad (km/h)": p.velocidad == null ? "" : Math.round(p.velocidad * 3.6), "Precisión (m)": p.precision == null ? "" : Math.round(p.precision), Rumbo: p.rumbo == null ? "" : Math.round(p.rumbo) }))), "Puntos GPS");
        if (avisosF.length) X.utils.book_append_sheet(libro, X.utils.json_to_sheet(avisosF.map((a) => ({ Fecha: fecha(a.en), Hora: hora(a.en), Placa: a.placa ?? "", Tipo: AVISO[a.tipo] ?? a.tipo, Aviso: a.titulo, Detalle: a.cuerpo, Celulares: a.enviadas }))), "Alertas");
      }
      X.writeFile(libro, `tiempos-gps-${new Date().toLocaleDateString("sv", { timeZone: TZ })}.xlsx`);
    } finally { setBajando(false) }
  };

  const limpiar = () => { setElegidas(new Set()); setZona(""); setEvento(""); setSoloLargas(false); setBusca("") };
  const alternar = (id: string) => setElegidas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n });
  const total = sub === "mov" ? filtrados.length : sub === "pts" ? pts.total : avisosF.length;
  const paginas = Math.max(1, Math.ceil(total / POR_PAG));
  const vista = filtrados.slice(pag * POR_PAG, pag * POR_PAG + POR_PAG);
  const avisosV = avisosF.slice(pag * POR_PAG, pag * POR_PAG + POR_PAG);
  const nPlacas = elegidas.size || placas.length;

  return (
    <div className="bd">
      {tip && <div className={"bd-tip" + (tip.abajo ? " abajo" : "")} role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.texto}</div>}
      <section className="bd-filtros" aria-label="Filtros">
        <div className="bd-placas">
          <span className="bd-lab">Placas</span>
          <div className="bd-chips">
            <button type="button" className={"bd-chip todas" + (elegidas.size === 0 ? " on" : "")} aria-pressed={elegidas.size === 0} onClick={() => setElegidas(new Set())}>Todas · {placas.length}</button>
            {placas.map((p) => {
              const on = elegidas.has(p.id), apagada = elegidas.size > 0 && !on;
              return (
                <button key={p.id} type="button" className={"bd-chip" + (on ? " on" : "") + (apagada ? " off" : "")} aria-pressed={on} onClick={() => alternar(p.id)}>
                  <i style={{ background: p.color }} aria-hidden="true" />{p.placa}<small>{num(cuenta.get(p.id) ?? 0)}</small>
                </button>
              );
            })}
          </div>
          <span className="bd-cuantas">{elegidas.size ? `${elegidas.size} de ${placas.length} placas` : "Todas las placas"}</span>
        </div>
        <div className="bd-fila">
          <div className="bd-campo"><span className="bd-lab">Periodo</span>
            <span className="bd-seg" role="group" aria-label="Periodo">
              {rangos.map(([r, et]) => <button key={r} type="button" aria-pressed={rango === r} onClick={() => setRango(r as never)}>{et}</button>)}
            </span>
          </div>
          <div className="bd-campo"><span className="bd-lab">Zona</span>
            <Desplegable etiqueta="Zona" valor={zona} alCambiar={setZona}
              opciones={[{ v: "", t: "Todas las zonas" }, ...zonas.map((z) => ({ v: z.nombre, t: z.nombre, color: z.color })), { v: "__fuera", t: "Fuera de las zonas", color: "#e8590c", nota: "paradas en vía" }]} />
          </div>
          <div className="bd-campo"><span className="bd-lab">Evento</span>
            <Desplegable etiqueta="Evento" valor={evento} alCambiar={(v) => setEvento(v as typeof evento)}
              opciones={[{ v: "", t: "Todos los eventos" }, { v: "zona", t: "En zona", color: "#1c7ed6", nota: "dentro de una geocerca" }, { v: "transito", t: "Tránsito", color: "#868e96", nota: "andando entre dos zonas" }, { v: "via", t: "Parado en vía", color: "#e8590c", nota: "15 min o más quieto fuera de zonas" }]} />
          </div>
          <div className="bd-campo"><span className="bd-lab">Tiempo</span>
            <Desplegable etiqueta="Tiempo" valor={soloLargas ? "1" : ""} alCambiar={(v) => setSoloLargas(v === "1")}
              opciones={[{ v: "", t: "Todos los tiempos" }, { v: "1", t: "Solo lo que pasó de lo normal", color: "#e03131" }]} />
          </div>
          <label className="bd-campo bd-busca"><span className="bd-lab">Buscar</span>
            <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Placa, zona o quién manda…" />
          </label>
          <div className="bd-acc">
            <button type="button" className="tg-btn" onClick={limpiar}>Limpiar</button>
            <button type="button" className="tg-btn tg-btn-pri" onClick={() => void bajar()} disabled={bajando}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v9M4 6l4 4 4-4M2 14h12" /></svg>{bajando ? "Preparando…" : "Descargar Excel"}
            </button>
          </div>
        </div>
      </section>

      <section className="bd-kpis" aria-label="Resumen del filtro">
        <div style={{ ["--c" as string]: "#14161a" }}><span>Movimientos</span><b>{num(filtrados.length)}</b><small>de {nPlacas} {nPlacas === 1 ? "placa" : "placas"}</small></div>
        <div style={{ ["--c" as string]: "#1c7ed6" }}><span>Horas en zonas</span><b>{hm(k.zs)}</b><small>{k.z} {k.z === 1 ? "visita" : "visitas"}</small></div>
        <div style={{ ["--c" as string]: "#868e96" }}><span>Horas en tránsito</span><b>{hm(k.ts)}</b><small>{k.t} {k.t === 1 ? "tramo" : "tramos"}</small></div>
        <div style={{ ["--c" as string]: "#e8590c" }}><span>Parado en vía</span><b>{hm(k.vs)}</b><small>{k.v} {k.v === 1 ? "parada" : "paradas"}</small></div>
        <div style={{ ["--c" as string]: "#e03131" }}><span>Pasó de lo normal</span><b>{k.largas}</b><small>de {k.z} visitas · {k.pct} %</small></div>
        <div style={{ ["--c" as string]: "#2f9e44" }}><span>Puntos GPS</span><b>{nPuntos == null ? "—" : num(nPuntos)}</b><small>posiciones guardadas</small></div>
      </section>

      <div className="bd-cuerpo">
        <section className="bd-caja bd-tabla">
          <div className="bd-cab">
            <h3>Registros</h3>
            <div className="bd-sub" role="tablist">
              {([["mov", "Movimientos"], ["pts", "Puntos GPS"], ["al", "Alertas"]] as [Sub, string][]).map(([s, et]) => (
                <button key={s} type="button" role="tab" aria-selected={sub === s} onClick={() => setSub(s)}>{et}</button>
              ))}
            </div>
            {sub === "mov" && (
              <Desplegable chico etiqueta="Ordenar" valor={orden} alCambiar={(v) => setOrden(v as typeof orden)}
                opciones={[{ v: "nuevo", t: "Lo más nuevo primero" }, { v: "viejo", t: "Lo más viejo primero" }, { v: "dura", t: "Lo que más duró" }]} />
            )}
            <span className="bd-cnt">{num(total)} {total === 1 ? "fila" : "filas"}</span>
          </div>
          <div className="bd-scroll">
            {sub === "mov" && (
              filtrados.length === 0 ? <p className="bd-vacio">No hay movimientos con estos filtros en el periodo.</p> : (
                <table>
                  <thead><tr><th>Fecha</th><th className="n">Entra</th><th className="n">Sale</th><th>Placa</th><th>Evento</th><th>Dónde</th><th className="n">Duró h:mm</th><th className="n">Normal</th><th className="n">Diferencia</th><th>Lo manda</th></tr></thead>
                  <tbody>
                    {vista.map((m) => {
                      const dif = m.normal ? m.segundos - m.normal : null;
                      const media = !m.larga && dif != null && dif > 0;
                      const tope = m.normal ? m.normal * 2 : 3600;
                      return (
                        <tr key={m.key} className={m.larga ? "mal" : undefined} tabIndex={0} title="Ver esta placa en el mapa"
                          onClick={() => alVer(m.vehiculo)} onKeyDown={(e) => { if (e.key === "Enter") alVer(m.vehiculo) }}>
                          <td className="f">{fecha(m.ini)}</td><td className="n">{hora(m.ini)}</td><td className="n">{m.fin ? hora(m.fin) : <em>sigue</em>}</td>
                          <td><span className="bd-pl"><i style={{ background: m.color }} aria-hidden="true" />{m.placa}</span></td>
                          <td><span className={"bd-ev " + m.tipo} {...tipProps(QUE_ES[m.tipo])}>{EVENTO[m.tipo]}</span></td>
                          <td><span className="bd-lug"><i style={{ background: m.colorDonde }} aria-hidden="true" />{m.donde}</span></td>
                          <td className="n"><span className="bd-dur"><b className={m.larga ? "r" : media ? "a" : undefined}>{hm(m.segundos)}</b>
                            <span className="bd-bar"><s style={{ width: `${Math.min(100, (m.segundos / tope) * 100)}%`, background: m.larga ? "#e03131" : media ? "#f2a900" : m.normal ? "#2f9e44" : "#adb5bd" }} /></span></span></td>
                          <td className="n g">{m.normal ? hm(m.normal) : "—"}</td>
                          <td className={"n " + (m.larga ? "r" : "g")}>{dif == null ? "—" : `${dif >= 0 ? "+" : "−"}${hm(Math.abs(dif))}`}</td>
                          <td className="g">{m.quien?.split("@")[0] ?? "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            )}
            {sub === "pts" && (
              enDemo ? <p className="bd-vacio">En modo demo no se guardan puntos.</p> : pts.cargando && pts.filas.length === 0 ? <p className="bd-vacio">Cargando…</p> : pts.filas.length === 0 ? <p className="bd-vacio">No hay puntos GPS con estos filtros en el periodo.</p> : (
                <table>
                  <thead><tr><th>Fecha</th><th className="n">Hora</th><th>Placa</th><th className="n">Latitud</th><th className="n">Longitud</th><th className="n">Velocidad</th><th className="n">Precisión</th><th className="n">Rumbo</th><th></th></tr></thead>
                  <tbody>
                    {pts.filas.map((p) => {
                      const v = placas.find((x) => placaClave(x.placa) === placaClave(p.placa));
                      return (
                        <tr key={p.id}>
                          <td className="f">{fecha(p.en)}</td><td className="n">{horaS(p.en)}</td>
                          <td><span className="bd-pl"><i style={{ background: v?.color ?? "#8a94a0" }} aria-hidden="true" />{p.placa}</span></td>
                          <td className="n">{p.lat.toFixed(6)}</td><td className="n">{p.lng.toFixed(6)}</td>
                          <td className="n">{p.velocidad == null ? "—" : `${Math.round(p.velocidad * 3.6)} km/h`}</td>
                          <td className={"n " + ((p.precision ?? 0) > 30 ? "a" : "g")}>{p.precision == null ? "—" : `±${Math.round(p.precision)} m`}</td>
                          <td className="n g">{p.rumbo == null ? "—" : `${Math.round(p.rumbo)}°`}</td>
                          <td><a className="tg-link" href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noreferrer">Ver punto</a></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            )}
            {sub === "al" && (
              enDemo ? <p className="bd-vacio">En modo demo no se mandan alertas.</p> : avisos.cargando && avisos.filas.length === 0 ? <p className="bd-vacio">Cargando…</p> : avisosF.length === 0 ? <p className="bd-vacio">No se mandaron alertas con estos filtros en el periodo.</p> : (
                <table>
                  <thead><tr><th>Fecha</th><th className="n">Hora</th><th>Placa</th><th>Tipo</th><th>Aviso</th><th className="n">Celulares</th></tr></thead>
                  <tbody>
                    {avisosV.map((a) => {
                      const v = placas.find((x) => a.placa && placaClave(x.placa) === placaClave(a.placa));
                      return (
                        <tr key={a.id}>
                          <td className="f">{fecha(a.en)}</td><td className="n">{hora(a.en)}</td>
                          <td>{a.placa ? <span className="bd-pl"><i style={{ background: v?.color ?? "#8a94a0" }} aria-hidden="true" />{a.placa}</span> : "—"}</td>
                          <td><span className={"bd-ev al-" + a.tipo} {...(QUE_ES_AVISO[a.tipo] ? tipProps(QUE_ES_AVISO[a.tipo]) : {})}>{AVISO[a.tipo] ?? a.tipo}</span></td>
                          <td className="bd-txt"><b>{a.titulo}</b><small>{a.cuerpo}</small></td>
                          <td className="n g">{a.enviadas}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            )}
          </div>
          {total > POR_PAG && (
            <div className="bd-pie">
              <span>Mostrando {num(pag * POR_PAG + 1)}–{num(Math.min(total, (pag + 1) * POR_PAG))} de {num(total)}</span>
              <span className="bd-pag">
                <button type="button" disabled={pag === 0} onClick={() => setPag((p) => p - 1)} aria-label="Página anterior">‹</button>
                <b>{pag + 1} / {paginas}</b>
                <button type="button" disabled={pag >= paginas - 1} onClick={() => setPag((p) => p + 1)} aria-label="Página siguiente">›</button>
              </span>
            </div>
          )}
        </section>

        <aside className="bd-lado">
          <section className="bd-caja">
            <div className="bd-cab"><h3>Actividad por hora</h3><span className="bd-cnt">minutos con movimiento</span></div>
            {calor.porPlaca.size === 0 ? <p className="bd-vacio">Sin movimientos.</p> : (<>
              <div className="bd-calor">
                {placas.filter((p) => calor.porPlaca.has(p.id)).map((p) => (
                  <div key={p.id} className="bd-calor-f">
                    <b><i style={{ background: p.color }} aria-hidden="true" />{p.placa}</b>
                    <div>{calor.porPlaca.get(p.id)!.map((m, h) => {
                      const r = m / calor.max;
                      return <s key={h} title={`${String(h).padStart(2, "0")}:00 · ${Math.round(m)} min`} style={{ background: m === 0 ? "#f1f3f5" : r < .25 ? "#ffe8a3" : r < .5 ? "#ffc20e" : r < .8 ? "#e8590c" : "#a61e1e" }} />;
                    })}</div>
                  </div>
                ))}
              </div>
              <div className="bd-calor-eje"><span /><div><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div></div>
              <p className="bd-ley">menos <s style={{ background: "#f1f3f5" }} /><s style={{ background: "#ffe8a3" }} /><s style={{ background: "#ffc20e" }} /><s style={{ background: "#e8590c" }} /><s style={{ background: "#a61e1e" }} /> más</p>
            </>)}
          </section>
          <section className="bd-caja">
            <div className="bd-cab"><h3>Promedio por zona</h3><span className="bd-cnt">▏= normal</span></div>
            {porZona.filas.length === 0 ? <p className="bd-vacio">Sin visitas a zonas.</p> : porZona.filas.map((f) => {
              const larga = f.normal ? f.prom > 1.5 * f.normal : false, media = !larga && f.normal ? f.prom > f.normal : false;
              return (
                <div key={f.z} className="bd-zona">
                  <b><i style={{ background: f.color }} aria-hidden="true" />{f.z}</b>
                  <span className="bd-zb"><s style={{ width: `${(f.prom / porZona.max) * 100}%`, background: larga ? "#e03131" : media ? "#f2a900" : "#2f9e44" }} />
                    {f.normal ? <u style={{ left: `${(f.normal / porZona.max) * 100}%` }} title={`Normal ${hm(f.normal)}`} /> : null}</span>
                  <span className="n">{hm(f.prom)}</span><span className="n g">{f.n} vis.</span>
                </div>
              );
            })}
          </section>
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Desplegable propio (blanco, línea ámbar)
   En lugar del <select> del sistema (azul, distinto en cada equipo): botón blanco con borde y, abierto, una lista
   blanca con la opción escogida marcada en ámbar. Teclado: flechas, Enter y Esc. */
type Opcion = { v: string; t: string; color?: string; nota?: string };
function Desplegable({ etiqueta, valor, opciones, alCambiar, chico }: { etiqueta: string; valor: string; opciones: Opcion[]; alCambiar: (v: string) => void; chico?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [foco, setFoco] = useState(0);
  const caja = useRef<HTMLDivElement>(null);
  const id = useId();
  const actual = opciones.find((o) => o.v === valor) ?? opciones[0];
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false) };
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [abierto]);
  const abrir = () => { setFoco(Math.max(0, opciones.findIndex((o) => o.v === valor))); setAbierto(true) };
  const escoger = (v: string) => { alCambiar(v); setAbierto(false) };
  const tecla = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { setAbierto(false); return }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!abierto) { abrir(); return }
      setFoco((f) => (f + (e.key === "ArrowDown" ? 1 : -1) + opciones.length) % opciones.length);
    }
    if ((e.key === "Enter" || e.key === " ") && abierto) { e.preventDefault(); escoger(opciones[foco].v) }
  };
  const cambiado = valor !== opciones[0].v;
  return (
    <div className={"bd-dd" + (abierto ? " abierto" : "") + (cambiado ? " cambiado" : "") + (chico ? " chico" : "")} ref={caja}>
      <button type="button" className="bd-dd-b" aria-haspopup="listbox" aria-expanded={abierto} aria-controls={id} aria-label={`${etiqueta}: ${actual.t}`}
        onClick={() => (abierto ? setAbierto(false) : abrir())} onKeyDown={tecla}>
        {actual.color && <i style={{ background: actual.color }} aria-hidden="true" />}
        <span>{actual.t}</span>
        <svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" /></svg>
      </button>
      {abierto && (
        <ul className="bd-dd-l" role="listbox" id={id} aria-label={etiqueta}>
          {opciones.map((o, i) => (
            <li key={o.v} role="option" aria-selected={o.v === valor} className={i === foco ? "foco" : undefined}
              onMouseEnter={() => setFoco(i)} onMouseDown={(e) => { e.preventDefault(); escoger(o.v) }}>
              {o.color ? <i style={{ background: o.color }} aria-hidden="true" /> : <i className="vacio" aria-hidden="true" />}
              <span>{o.t}{o.nota && <small>{o.nota}</small>}</span>
              {o.v === valor && <svg viewBox="0 0 14 10" aria-hidden="true"><path d="M1 5l4 4 8-8" /></svg>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
