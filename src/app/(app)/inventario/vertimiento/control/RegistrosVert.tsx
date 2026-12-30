"use client";

import { useMemo, useState } from "react";
import { Calendario, aTexto, partes, type Atajo } from "@/components/CalendarioRango";
import { Selector, type OpcionSel } from "@/components/Selector";
import type { TrasladoVert, VertidoVert } from "@/modulos/vertimiento/datos";

/**
 * VERTIMIENTO · CONTROL · TODOS LOS REGISTROS — como «Últimos movimientos» de Carnaval (donde se validan los trasiegos y
 * los pallets de Peldar): todo en una sola lista, vertimientos y traslados a BTS, y se manipula entera.
 *
 *   · Registro (con cuántos hay de cada uno): Vertimiento · Traslado a BTS · De más.
 *   · Período con el calendario de siempre (atajos Hoy, Ayer, 7 días, este mes…; los días con registros, marcados).
 *   · SKU, quién y turno; buscar por SKU, nombre, motivo o ubicación.
 *   · Resumen de lo filtrado (cajas, HL, isotanques, traslados, de más), columnas que se ordenan y Excel con lo filtrado.
 *   · Por fila: quitar el registro y, si fue de más y sigue abierto, revisarlo.
 */

const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const fechaCorta = (f: string) => new Date(`${f.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-CO", { day: "2-digit", month: "short", timeZone: "UTC" }).replace(".", "");
const diaSemana = (f: string) => new Date(`${f.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-CO", { weekday: "short", timeZone: "UTC" }).replace(".", "");
const hora = (ts: string) => new Date(ts).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" });
const masDias = (f: string, n: number) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) };
const MAX = 1500;

export type RegVert = {
  id: string; clase: "vert" | "tras"; fecha: string; creado_en: string; turno: number; quien: string;
  sku: string; descripcion: string; cajas: number; hl: number | null; isotanques: number; de_mas: number;
  detalle: string; v?: VertidoVert; t?: TrasladoVert;
};
type Orden = { col: "dia" | "turno" | "quien" | "sku" | "cajas" | "hl" | "iso"; asc: boolean };
type Chip = "vert" | "tras" | "mas";
const CHIP: Record<Chip, string> = { vert: "Vertimiento", tras: "Traslado a BTS", mas: "De más" };

export function RegistrosVert({ vertidos, traslados, hoy, puedeQuitar, puedeRevisar, onQuitar, onQuitarTraslado, onRevisar, onExportar }: {
  vertidos: VertidoVert[]; traslados: TrasladoVert[] | null; hoy: string; puedeQuitar: boolean; puedeRevisar: boolean;
  onQuitar: (v: VertidoVert) => void; onQuitarTraslado: (t: TrasladoVert) => void; onRevisar: (v: VertidoVert) => void;
  onExportar: (filas: RegVert[], filtros: string) => Promise<void>;
}) {
  /* UNA SOLA LISTA: lo vertido y lo pasado a BTS. */
  const todos: RegVert[] = useMemo(() => [
    ...vertidos.map((v): RegVert => ({
      id: `v-${v.id}`, clase: "vert", fecha: v.fecha, creado_en: v.creado_en, turno: v.turno, quien: v.quien, sku: v.sku, descripcion: v.descripcion ?? "",
      cajas: v.cajas, hl: v.hl, isotanques: v.isotanques, de_mas: v.de_mas,
      detalle: v.de_mas > 0 ? `+${nf1.format(v.de_mas)} cj de más (había ${nf1.format(v.habia)})${v.motivo ? ` · ${v.motivo}` : ""}` : "", v,
    })),
    ...(traslados ?? []).map((t): RegVert => ({
      id: `t-${t.id}`, clase: "tras", fecha: t.fecha, creado_en: t.creado_en, turno: t.turno, quien: t.quien, sku: t.sku, descripcion: t.descripcion ?? "",
      cajas: t.cajas, hl: null, isotanques: 0, de_mas: 0, detalle: `${t.desde} → ${t.hasta}${t.nota ? ` · ${t.nota}` : ""}`, t,
    })),
  ], [vertidos, traslados]);

  /* EL PERÍODO: el calendario de siempre. Por defecto, todo el historial. */
  const minF = useMemo(() => todos.reduce((m, r) => (r.fecha < m ? r.fecha : m), hoy), [todos, hoy]);
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const d0 = desde || minF, h0 = hasta || hoy;
  const marcados = useMemo(() => new Set(todos.map((r) => r.fecha)), [todos]);
  const atajos: Atajo[] = useMemo(() => {
    const { a, m } = partes(hoy), am = m === 0 ? a - 1 : a, mm = m === 0 ? 11 : m - 1;
    return [
      { t: "Hoy", d: () => [hoy, hoy] }, { t: "Ayer", d: () => [masDias(hoy, -1), masDias(hoy, -1)] },
      { t: "Últimos 7 días", d: () => [masDias(hoy, -6), hoy] }, { t: "Este mes", d: () => [aTexto(a, m, 1), hoy] },
      { t: "Mes pasado", d: () => [aTexto(am, mm, 1), aTexto(am, mm, new Date(Date.UTC(am, mm + 1, 0)).getUTCDate())] },
      { t: "Últimos 30 días", d: () => [masDias(hoy, -29), hoy] }, { t: "Todo el historial", d: () => [minF, hoy] },
    ];
  }, [hoy, minF]);

  const [chips, setChips] = useState<Set<Chip>>(new Set());
  const [sku, setSku] = useState("");
  const [quien, setQuien] = useState("");
  const [turno, setTurno] = useState(0);
  const [q, setQ] = useState("");
  const [orden, setOrden] = useState<Orden>({ col: "dia", asc: false });
  const [bajando, setBajando] = useState(false);

  const t = sinTilde(q.trim());
  const pasaChip = (r: RegVert) => chips.size === 0 || (chips.has("vert") && r.clase === "vert") || (chips.has("tras") && r.clase === "tras") || (chips.has("mas") && r.de_mas > 0);
  const pasaFecha = (r: RegVert) => r.fecha >= d0 && r.fecha <= h0;
  const pasaResto = (r: RegVert, sin?: "sku" | "quien" | "turno") =>
    (sin === "sku" || !sku || r.sku === sku) && (sin === "quien" || !quien || r.quien === quien) && (sin === "turno" || !turno || r.turno === turno)
    && (!t || sinTilde(`${r.sku} ${r.descripcion} ${r.detalle} ${r.quien}`).includes(t));

  const visibles = useMemo(() => {
    const l = todos.filter((r) => pasaFecha(r) && pasaChip(r) && pasaResto(r));
    const s = orden.asc ? 1 : -1;
    const val = (r: RegVert) => orden.col === "dia" ? r.creado_en : orden.col === "turno" ? r.turno : orden.col === "quien" ? r.quien : orden.col === "sku" ? r.sku
      : orden.col === "cajas" ? r.cajas : orden.col === "hl" ? (r.hl ?? -1) : r.isotanques;
    return l.sort((a, b) => { const x = val(a), y = val(b); return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "es")) * s || b.creado_en.localeCompare(a.creado_en) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todos, d0, h0, chips, sku, quien, turno, t, orden]);

  /* Cuántos hay de cada registro con los demás filtros (como los chips de Carnaval). */
  const cuenta = useMemo(() => {
    const c = { todos: 0, vert: 0, tras: 0, mas: 0 };
    for (const r of todos) if (pasaFecha(r) && pasaResto(r)) { c.todos++; if (r.clase === "vert") c.vert++; else c.tras++; if (r.de_mas > 0) c.mas++ }
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todos, d0, h0, sku, quien, turno, t]);
  const opciones = (llave: (r: RegVert) => string, sin: "sku" | "quien", nombre?: (k: string) => string): OpcionSel[] => {
    const m = new Map<string, number>();
    for (const r of todos) if (pasaFecha(r) && pasaChip(r) && pasaResto(r, sin)) m.set(llave(r), (m.get(llave(r)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).map(([k, n]) => ({ valor: k, etiqueta: nombre ? nombre(k) : k, codigo: nombre ? k : undefined, nota: `${n}` }));
  };
  const nomSku = useMemo(() => new Map(todos.map((r) => [r.sku, r.descripcion])), [todos]);
  const opSku = [{ valor: "", etiqueta: "Todos los SKU" }, ...opciones((r) => r.sku, "sku", (k) => nomSku.get(k) || k)];
  const opQuien = [{ valor: "", etiqueta: "Todos" }, ...opciones((r) => r.quien, "quien")];

  const tot = useMemo(() => visibles.reduce((a, r) => {
    if (r.clase === "vert") { a.vert++; a.cj += r.cajas; a.hl += r.hl ?? 0; a.iso += r.isotanques; a.mas += r.de_mas; if (r.de_mas > 0 && !r.v?.revisado) a.abiertos++ }
    else { a.tras++; a.trasCj += r.cajas }
    return a;
  }, { vert: 0, cj: 0, hl: 0, iso: 0, mas: 0, abiertos: 0, tras: 0, trasCj: 0 }), [visibles]);

  const todoElPeriodo = d0 <= minF && h0 >= hoy;
  const filtrando = chips.size > 0 || !!sku || !!quien || !!turno || !!t || !todoElPeriodo;
  const limpiar = () => { setChips(new Set()); setSku(""); setQuien(""); setTurno(0); setQ(""); setDesde(""); setHasta("") };
  const alternar = (c: Chip) => setChips((x) => { const n = new Set(x); if (n.has(c)) n.delete(c); else n.add(c); return n });
  const ordenar = (col: Orden["col"]) => setOrden((o) => (o.col === col ? { col, asc: !o.asc } : { col, asc: col === "quien" || col === "sku" }));
  const th = (col: Orden["col"], txt: string, r = false) => (
    <th className={r ? "r" : undefined} aria-sort={orden.col === col ? (orden.asc ? "ascending" : "descending") : "none"}>
      <button type="button" className="vr-orden" onClick={() => ordenar(col)}>{txt}<span aria-hidden="true">{orden.col === col ? (orden.asc ? "▲" : "▼") : ""}</span></button>
    </th>
  );
  const textoFiltros = [
    todoElPeriodo ? "" : d0 === h0 ? `el ${d0}` : `del ${d0} al ${h0}`,
    chips.size ? [...chips].map((c) => CHIP[c]).join(" + ") : "", sku ? `SKU ${sku}` : "", quien ? `quién: ${quien}` : "", turno ? `turno ${turno}` : "", t ? `«${q.trim()}»` : "",
  ].filter(Boolean).join(" · ");

  async function exportar() {
    setBajando(true);
    try { await onExportar(visibles, textoFiltros) } finally { setBajando(false) }
  }

  return (
    <div className="vr">
      <div className="vr-cab">
        <div className="vr-fil">
          <div className="vr-campo"><span className="vr-lab">Registro</span>
            <div className="vr-chips" role="group" aria-label="Registro">
              <button type="button" aria-pressed={chips.size === 0} onClick={() => setChips(new Set())}>Todos <small>{cuenta.todos}</small></button>
              <button type="button" aria-pressed={chips.has("vert")} onClick={() => alternar("vert")}><i className="vr-pt vert" aria-hidden="true" />{CHIP.vert} <small>{cuenta.vert}</small></button>
              {traslados && <button type="button" aria-pressed={chips.has("tras")} onClick={() => alternar("tras")}><i className="vr-pt tras" aria-hidden="true" />{CHIP.tras} <small>{cuenta.tras}</small></button>}
              <button type="button" aria-pressed={chips.has("mas")} onClick={() => alternar("mas")}><i className="vr-pt mas" aria-hidden="true" />{CHIP.mas} <small>{cuenta.mas}</small></button>
            </div>
          </div>
          <div className={"vr-campo vr-cal" + (todoElPeriodo ? "" : " on")}><span className="vr-lab">Período</span>
            <Calendario desde={d0} hasta={h0} minF={minF} maxF={hoy} atajos={atajos} marcados={marcados} flechaAntesEnMovil
              aplicar={(d, h) => { if (d) { setDesde(d); setHasta(h || d) } }} />
          </div>
          <div className={"vr-campo vr-ancho" + (sku ? " on" : "")}><span className="vr-lab">SKU</span>
            <Selector valor={sku} onCambiar={setSku} opciones={opSku} vacio="Todos los SKU" ariaLabel="SKU" buscar />
          </div>
          <div className={"vr-campo" + (quien ? " on" : "")} style={{ minWidth: 190 }}><span className="vr-lab">Quién</span>
            <Selector valor={quien} onCambiar={setQuien} opciones={opQuien} vacio="Todos" ariaLabel="Quién" buscar />
          </div>
          <div className="vr-campo"><span className="vr-lab">Turno</span>
            <div className="vr-chips" role="group" aria-label="Turno">
              {[0, 1, 2, 3].map((n) => <button key={n} type="button" aria-pressed={turno === n} onClick={() => setTurno(n)}>{n ? n : "Todos"}</button>)}
            </div>
          </div>
          <label className={"vr-campo" + (t ? " on" : "")}><span className="vr-lab">Buscar</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="SKU, nombre, motivo, ubicación…" />
          </label>
          {filtrando && <button type="button" className="vr-limpiar" onClick={limpiar}>Quitar filtros</button>}
        </div>
        <button type="button" className="vr-btn" disabled={bajando || visibles.length === 0} onClick={() => void exportar()}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v9M4.5 6.5L8 10l3.5-3.5M2 14h12" /></svg>{bajando ? "Preparando…" : "Exportar lo filtrado"}
        </button>
      </div>

      <div className="vr-res">
        <div><span>Registros</span><b>{nf1.format(visibles.length)}</b><small>{filtrando ? `de ${nf1.format(todos.length)}` : "todos"}</small></div>
        <div><span>Vertido</span><b>{nf1.format(tot.cj)}</b><small>cajas · {tot.vert} registros</small></div>
        <div><span>HL vertido</span><b>{nf2.format(tot.hl)}</b><small>hectolitros</small></div>
        <div><span>Isotanques</span><b>{nf1.format(tot.iso)}</b><small>anotados</small></div>
        {traslados && <div><span>Pasado a BTS</span><b>{nf1.format(tot.trasCj)}</b><small>cajas · {tot.tras} traslados</small></div>}
        <div className={tot.mas > 0 ? "vr-mas" : undefined}><span>De más</span><b>{nf1.format(tot.mas)}</b><small>cajas · {tot.abiertos} sin revisar</small></div>
      </div>

      <div className="vr-cont">
        <table className="vr-tabla">
          <thead><tr>
            {th("dia", "Día")}{th("turno", "Turno")}<th>Registro</th>{th("quien", "Quién")}{th("sku", "SKU")}
            {th("cajas", "Cajas", true)}{th("hl", "HL", true)}{th("iso", "Isotanques", true)}<th>Detalle</th><th><span className="sr">Acciones</span></th>
          </tr></thead>
          <tbody>
            {visibles.length === 0 && <tr><td colSpan={10} className="vt-vacio">{todos.length ? "Ningún registro coincide con el filtro." : "Todavía no se ha registrado vertimiento."}</td></tr>}
            {visibles.slice(0, MAX).map((r) => (
              <tr key={r.id} className={r.de_mas > 0 ? "vr-con-mas" : undefined}>
                <td className="vr-dia"><b>{fechaCorta(r.fecha)}</b><small>{diaSemana(r.fecha)} · {hora(r.creado_en)}</small></td>
                <td><span className="vr-turno">T{r.turno}</span></td>
                <td><span className={"vr-tipo " + r.clase}>{r.clase === "vert" ? "▼ Vertimiento" : "→ Traslado a BTS"}</span>{r.de_mas > 0 && <small className={"vr-flag" + (r.v?.revisado ? " ok" : "")}>{r.v?.revisado ? "de más · revisado" : "de más · abierto"}</small>}</td>
                <td>{r.quien}</td>
                <td><b className="vr-sku">{r.sku}</b> <span className="vr-nom">{r.descripcion}</span></td>
                <td className="r"><b>{nf1.format(r.cajas)}</b></td>
                <td className="r">{r.hl == null ? <span className="vr-g">—</span> : nf2.format(r.hl)}</td>
                <td className="r">{r.isotanques ? nf1.format(r.isotanques) : <span className="vr-g">—</span>}</td>
                <td className="vr-det">{r.detalle || <span className="vr-g">—</span>}{r.v?.revisado && r.v.nota_revision ? <small>Revisión: {r.v.nota_revision}</small> : null}</td>
                <td className="vr-acc">
                  {r.v && r.de_mas > 0 && !r.v.revisado && puedeRevisar && (
                    <button type="button" className="vr-ico" title="Revisar lo de más" aria-label="Revisar lo de más" onClick={() => onRevisar(r.v!)}>
                      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" /></svg>
                    </button>
                  )}
                  {puedeQuitar && (
                    <button type="button" className="vr-ico mal" title="Quitar el registro" aria-label="Quitar el registro" onClick={() => (r.v ? onQuitar(r.v) : r.t && onQuitarTraslado(r.t))}>
                      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M6 4V2h4v2M4 4l1 10h6l1-10" /></svg>
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visibles.length > MAX && <p className="vr-nota">Se muestran los primeros {nf1.format(MAX)} de {nf1.format(visibles.length)}. Filtra para ver el resto, o exporta: el Excel lleva todos.</p>}
      </div>
    </div>
  );
}
