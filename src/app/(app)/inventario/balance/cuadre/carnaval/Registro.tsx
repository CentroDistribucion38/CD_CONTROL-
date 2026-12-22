"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Producto, Movimiento } from "@/modulos/carnaval/datos";
import type { Comparacion } from "@/modulos/carnaval/logica";
import { leerPeldar, type Lectura } from "@/modulos/carnaval/leer";
import { SelectorCodigo } from "./SelectorCodigo";
import { anularMovimiento, aplicarPeldar, editarMovimiento, eliminarMovimiento, previsualizarPeldar, registrarMovimiento } from "./actions";

import { CampoFecha } from "@/components/CampoFecha";
import { createClient } from "@/lib/supabase/client";
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const TIPO: Record<string, string> = { INICIAL: "Inicial", INGRESO: "Ingreso Peldar", TRASIEGO: "Trasiego", AJUSTE: "Ajuste" };
const fechaCorta = (f: string) => new Date(`${f.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-CO", { day: "2-digit", month: "short", timeZone: "UTC" }).replace(".", "");
const diaSemana = (f: string) => new Date(`${f.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-CO", { weekday: "short", timeZone: "UTC" }).replace(".", "");
const conSigno = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + nf.format(Math.abs(v));
type Aviso = { t: string; mal?: boolean } | null;

export function Registro({ productos, corte, hoy, puedeEditar, movimientos, saldos }: { productos: Producto[]; corte: string; hoy: string; puedeEditar: boolean; movimientos: Movimiento[]; saldos: Record<string, number> }) {
  const router = useRouter();
  const dlg = useRef<HTMLDialogElement>(null);
  const [pend, start] = useTransition();
  const [aviso, setAviso] = useState<Aviso>(null);
  const nombre = useMemo(() => new Map(productos.map((p) => [p.codigo, p.descripcion])), [productos]);

  /* ----- el archivo de Peldar ----- */
  const [lect, setLect] = useState<Lectura | null>(null);
  const [archivo, setArchivo] = useState("");
  const [comp, setComp] = useState<{ c: Comparacion; corte: string; totalArchivo: number; anterioresLocal: number; enviadas: string } | null>(null);
  const [aprob, setAprob] = useState<Record<string, boolean>>({});

  async function alElegir(f: File | undefined) {
    if (!f) return;
    setAviso(null); setComp(null);
    const l = await leerPeldar(f);
    setLect(l); setArchivo(f.name);
    if (l.error) { setAviso({ t: l.error, mal: true }); return }
    const nuevas = l.filas.filter((x) => x.fecha > corte);
    const anterioresLocal = l.filas.length - nuevas.length;
    const enviadas = JSON.stringify(nuevas);
    start(async () => {
      const r = await previsualizarPeldar(enviadas);
      if ("error" in r) { setAviso({ t: r.error, mal: true }); return }
      setComp({ ...r, anterioresLocal, enviadas });
      setAprob({});
      dlg.current?.showModal();
    });
  }
  useEffect(() => { const d = dlg.current; const cerrar = () => setAprob({}); d?.addEventListener("close", cerrar); return () => d?.removeEventListener("close", cerrar) }, []);

  const c = comp?.c;
  const aprobadas = c ? c.cambiadas.filter((x) => aprob[x.clave]).map((x) => x.clave) : [];
  const nuevasPorCodigo = useMemo(() => {
    const m = new Map<string, { filas: number; pallets: number }>();
    for (const f of c?.nuevas ?? []) { const x = m.get(f.codigo) ?? { filas: 0, pallets: 0 }; x.filas++; x.pallets += f.pallets; m.set(f.codigo, x) }
    return [...m];
  }, [c]);
  const hayAlgo = !!c && (c.nuevas.length > 0 || c.reactivar.length > 0 || aprobadas.length > 0 || c.conEM > 0);

  function guardarArchivo() {
    if (!comp) return;
    start(async () => {
      const r = await aplicarPeldar(comp.enviadas, aprobadas);
      if (r.error) { setAviso({ t: r.error, mal: true }); return }
      dlg.current?.close();
      setAviso({ t: `Listo: ${r.nuevas} ingresos nuevos${r.reactivadas ? `, ${r.reactivadas} reactivados (estaban anulados)` : ""}${r.actualizadas ? ` y ${r.actualizadas} cambios aprobados` : ""}.${r.avisoEM ? ` ${r.avisoEM}` : r.conEM ? ` Entrada de mercancía leída en ${r.conEM} ingresos: ${r.sinEM ? `${r.sinEM} todavía no la tienen (no están en SAP)` : "todos están en SAP"}.` : ""}`, mal: !!r.avisoEM });
      setComp(null); setLect(null);
      router.refresh();
    });
  }

  /* ----- trasiego / ajuste ----- */
  const [tipo, setTipo] = useState<"TRASIEGO" | "AJUSTE">("TRASIEGO");
  const [fecha, setFecha] = useState(hoy);
  const [codigo, setCodigo] = useState("");
  const [pallets, setPallets] = useState("");
  const [nota, setNota] = useState("");
  function registrar() {
    setAviso(null);
    start(async () => {
      const r = await registrarMovimiento({ fecha, tipo, codigo, pallets: Number(pallets.replace(",", ".")), nota });
      if (r.error) { setAviso({ t: r.error, mal: true }); return }
      setAviso({ t: `${TIPO[tipo]} registrado.` });
      setPallets(""); setNota("");
      router.refresh();
    });
  }

  /* ----- anular ----- */
  const [anulando, setAnulando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  function anular(id: string) {
    start(async () => {
      const r = await anularMovimiento(id, motivo);
      if (r.error) { setAviso({ t: r.error, mal: true }); return }
      setAnulando(null); setMotivo(""); setAviso({ t: "Movimiento anulado." });
      router.refresh();
    });
  }

  /* ----- filtrar la lista ----- */
  const [fSku, setFSku] = useState("");
  const [fTipos, setFTipos] = useState<Set<string>>(new Set());   // vacío = todos
  const [fDesde, setFDesde] = useState("");
  const [fHasta, setFHasta] = useState("");
  const [fRem, setFRem] = useState("");
  const [verAnulados, setVerAnulados] = useState(true);
  const rq = fRem.trim().toLowerCase();
  const pasaMenosTipo = (m: Movimiento) => (!fSku || m.codigo === fSku) && (!fDesde || m.fecha >= fDesde) && (!fHasta || m.fecha <= fHasta)
    && (!rq || `${m.remision ?? ""} ${m.placa ?? ""}`.toLowerCase().includes(rq)) && (verAnulados || !m.anulado);
  const visibles = useMemo(() => movimientos.filter((m) => pasaMenosTipo(m) && (fTipos.size === 0 || fTipos.has(m.tipo))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [movimientos, fSku, fTipos, fDesde, fHasta, rq, verAnulados]);
  const cuentaTipo = useMemo(() => { const c: Record<string, number> = {}; for (const m of movimientos) if (pasaMenosTipo(m)) c[m.tipo] = (c[m.tipo] ?? 0) + 1; return c },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [movimientos, fSku, fDesde, fHasta, rq, verAnulados]);
  const tot = useMemo(() => {
    const v = visibles.filter((m) => !m.anulado);
    const s = (t: string) => v.filter((m) => m.tipo === t).reduce((a, m) => a + m.pallets, 0);
    return { ing: s("INGRESO"), tra: s("TRASIEGO"), aju: s("AJUSTE"), neto: v.reduce((a, m) => a + m.pallets, 0), und: v.filter((m) => m.tipo === "INGRESO").reduce((a, m) => a + (Number(m.und) || 0), 0) };
  }, [visibles]);
  const neto = tot.neto;
  const filtrando = !!fSku || fTipos.size > 0 || !!fDesde || !!fHasta || !!rq || !verAnulados;
  const alternarTipo = (t: string) => setFTipos((x) => { const n = new Set(x); if (n.has(t)) n.delete(t); else n.add(t); return n });
  const limpiar = () => { setFSku(""); setFTipos(new Set()); setFDesde(""); setFHasta(""); setFRem(""); setVerAnulados(true) };

  /* ----- exportar a Excel (lo de la base con los filtros de la pantalla, no solo los últimos cargados) ----- */
  const [menuX, setMenuX] = useState(false);
  const [bajando, setBajando] = useState(false);
  const cajaX = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuX) return;
    const fuera = (e: MouseEvent) => { if (!cajaX.current?.contains(e.target as Node)) setMenuX(false) };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuX(false) };
    document.addEventListener("mousedown", fuera); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", esc) };
  }, [menuX]);
  async function exportar(que: "INGRESO" | "TRASIEGO" | "LOS_DOS") {
    setMenuX(false); setBajando(true); setAviso(null);
    try {
      const tipos = que === "LOS_DOS" ? ["INGRESO", "TRASIEGO"] : [que];
      const sb = createClient();
      const filas: Movimiento[] = [];
      for (let desde = 0; desde < 50_000; desde += 1000) {
        let c = sb.from("carnaval_movimientos").select("id, fecha, tipo, codigo, pallets, und, remision, placa, nota, anulado, anulado_motivo, creado_en, historial").in("tipo", tipos);
        if (fSku) c = c.eq("codigo", fSku);
        if (fDesde) c = c.gte("fecha", fDesde);
        if (fHasta) c = c.lte("fecha", fHasta);
        if (!verAnulados) c = c.eq("anulado", false);
        const r = await c.order("fecha", { ascending: false }).order("id").range(desde, desde + 999);
        if (r.error) throw new Error(r.error.message);
        filas.push(...((r.data ?? []) as Movimiento[]));
        if ((r.data?.length ?? 0) < 1000) break;
      }
      const usar = filas.filter((m) => !rq || `${m.remision ?? ""} ${m.placa ?? ""}`.toLowerCase().includes(rq));
      const { armarLibroCarnaval } = await import("@/modulos/carnaval/libro-movimientos");
      const filtros = [fSku ? `código ${fSku}` : "", fDesde || fHasta ? `del ${fDesde || "inicio"} al ${fHasta || hoy}` : "", rq ? `remisión o placa «${fRem.trim()}»` : "", verAnulados ? "" : "sin anulados"].filter(Boolean).join(" · ");
      const blob = await armarLibroCarnaval({ que, filtros, filas: usar.map((m) => ({ fecha: m.fecha, tipo: m.tipo, codigo: m.codigo, descripcion: nombre.get(m.codigo) ?? "", pallets: Number(m.pallets), und: m.und == null ? null : Number(m.und),
        remision: m.remision, placa: m.placa, nota: m.nota, anulado: m.anulado, anulado_motivo: m.anulado_motivo, creado_en: m.creado_en, corregido: (m.historial?.length ?? 0) > 0 })) });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `carnaval-${que === "INGRESO" ? "ingreso-peldar" : que === "TRASIEGO" ? "trasiego" : "movimientos"}-${hoy}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { setAviso({ t: `No se pudo armar el Excel: ${(e as Error).message}`, mal: true }) }
    finally { setBajando(false) }
  }

  /* ----- editar o eliminar (ventana propia, sin confirm del navegador) ----- */
  const dMov = useRef<HTMLDialogElement>(null);
  const [acc, setAcc] = useState<{ modo: "editar" | "eliminar"; m: Movimiento } | null>(null);
  const [eFecha, setEFecha] = useState("");
  const [eCodigo, setECodigo] = useState("");
  const [ePallets, setEPallets] = useState("");
  const [eNota, setENota] = useState("");
  const [eTipo, setETipo] = useState<"TRASIEGO" | "AJUSTE">("TRASIEGO");
  const [eRemision, setERemision] = useState("");
  const [ePlaca, setEPlaca] = useState("");
  const [eMotivo, setEMotivo] = useState("");
  const [eError, setEError] = useState("");
  function abrir(modo: "editar" | "eliminar", m: Movimiento) {
    setAcc({ modo, m }); setEError(""); setEMotivo("");
    setEFecha(m.fecha); setECodigo(m.codigo); setEPallets(String(m.tipo === "TRASIEGO" ? Math.abs(m.pallets) : m.pallets).replace(".", ",")); setENota(m.nota ?? "");
    setETipo(m.tipo === "AJUSTE" ? "AJUSTE" : "TRASIEGO"); setERemision(m.remision ?? ""); setEPlaca(m.placa ?? "");
    requestAnimationFrame(() => dMov.current?.showModal());
  }
  function cerrar() { dMov.current?.close() }
  useEffect(() => { const d = dMov.current; const al = () => setAcc(null); d?.addEventListener("close", al); return () => d?.removeEventListener("close", al) }, []);
  function guardarEdicion() {
    if (!acc) return;
    setEError("");
    start(async () => {
      const r = await editarMovimiento(acc.m.id, {
        fecha: eFecha, codigo: eCodigo, pallets: Number(ePallets.replace(",", ".")), nota: eNota,
        ...(acc.m.tipo === "INGRESO" ? { remision: eRemision, placa: ePlaca } : { tipo: eTipo }),
      });
      if (r.error) { setEError(r.error); return }
      cerrar(); setAviso({ t: "Movimiento corregido. Quedó anotado qué había antes." });
      router.refresh();
    });
  }
  function borrar() {
    if (!acc) return;
    setEError("");
    start(async () => {
      const r = await eliminarMovimiento(acc.m.id, eMotivo);
      if (r.error) { setEError(r.error); return }
      cerrar(); setAviso({ t: "Movimiento eliminado. Quedó guardado quién lo eliminó y por qué." });
      router.refresh();
    });
  }

  return (
    <>
      {aviso && <p className={`cv-msg ${aviso.mal ? "mal" : ""}`} role="status">{aviso.t}</p>}
      {!puedeEditar && <p className="cv-msg mal">Tu rol solo puede ver. Para registrar necesitas permiso de «editar» en Cuadre SAP (Admin → Roles).</p>}

      <section className="cv-bloque">
        <h2><b>1</b>Archivo de Peldar <small>· suma al inventario</small></h2>
        <div>
          <label className={`cv-drop ${pend || !puedeEditar ? "off" : ""}`}>
            <span><strong>{archivo || "Elige el archivo del día"}</strong><small>Excel con Fecha de recibo, Código, remisión, placa, # PAL y Und</small></span>
            <span className="cv-btn">{pend ? "Revisando…" : "Seleccionar archivo"}</span>
            <input type="file" accept=".xlsx,.xlsm,.xls" disabled={pend || !puedeEditar} onChange={(e) => { void alElegir(e.target.files?.[0]); e.target.value = "" }} />
          </label>
          {comp && <p style={{ margin: "10px 0 0" }}><button type="button" className="cs-bt alt" onClick={() => dlg.current?.showModal()}>Ver la revisión de {archivo}</button></p>}
          <p className="cv-nota">Solo se agrega lo que falta. Si algo ya cargado cambió (por ejemplo 50 pallets ayer y 45 hoy), no se cambia solo: sale una ventana para que una persona lo apruebe o lo deje como estaba. Cada fila se identifica por remisión + placa + código. Lo recibido hasta el {corte} ya está dentro del saldo inicial.</p>
        </div>
      </section>

      <section className="cv-bloque">
        <h2><b>2</b>Trasiego o ajuste <small>· resta o corrige</small></h2>
        <div>
          <div className="cv-form">
            <label style={{ width: 170 }}>Movimiento
              <select value={tipo} onChange={(e) => setTipo(e.target.value as "TRASIEGO" | "AJUSTE")} disabled={!puedeEditar}>
                <option value="TRASIEGO">Trasiego (resta)</option>
                <option value="AJUSTE">Ajuste (+ o −)</option>
              </select>
            </label>
            <label style={{ width: 150 }}>Día
              <CampoFecha value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} disabled={!puedeEditar} />
            </label>
            <label className="ancho" style={{ minWidth: 260 }}>Código
              <SelectorCodigo productos={productos} saldos={saldos} value={codigo} onChange={setCodigo} soloConSaldo={tipo === "TRASIEGO"} disabled={!puedeEditar} />
            </label>
            <label style={{ width: 110 }}>Pallets{tipo === "AJUSTE" ? " (− si resta)" : ""}
              <input inputMode="decimal" value={pallets} onChange={(e) => setPallets(e.target.value)} placeholder={tipo === "TRASIEGO" ? "20" : "-3"} style={{ width: "100%" }} disabled={!puedeEditar} />
            </label>
            <label className="ancho">Nota {tipo === "AJUSTE" ? "(obligatoria)" : "(opcional)"}
              <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder={tipo === "AJUSTE" ? "Por qué se ajusta" : "A dónde fue"} disabled={!puedeEditar} />
            </label>
            <button type="button" className="cs-bt" disabled={pend || !puedeEditar || !codigo || !pallets} onClick={registrar}>Registrar</button>
          </div>
        </div>
      </section>

      <details className="cv-hist mv">
        <summary><span>Últimos movimientos</span><small>{movimientos.length} cargados</small></summary>
        <div className="mv-cab">
          <div className="mv-fil">
            <div className="mv-campo"><span className="mv-lab">Movimiento</span>
              <div className="mv-chips" role="group" aria-label="Movimiento">
                <button type="button" aria-pressed={fTipos.size === 0} onClick={() => setFTipos(new Set())}>Todos <small>{Object.values(cuentaTipo).reduce((a, b) => a + b, 0)}</small></button>
                {(["INGRESO", "TRASIEGO", "AJUSTE", "INICIAL"] as const).filter((t) => t !== "INICIAL" || cuentaTipo[t]).map((t) => (
                  <button key={t} type="button" aria-pressed={fTipos.has(t)} onClick={() => alternarTipo(t)}><i className={"mv-pt " + t.toLowerCase()} aria-hidden="true" />{TIPO[t]} <small>{cuentaTipo[t] ?? 0}</small></button>
                ))}
              </div>
            </div>
            <label className="mv-campo mv-ancho"><span className="mv-lab">Código (SKU)</span>
              <SelectorCodigo productos={productos} value={fSku} onChange={setFSku} placeholder="Todos los códigos" />
            </label>
            <label className={"mv-campo" + (fDesde ? " on" : "")}><span className="mv-lab">Desde</span><CampoFecha value={fDesde} max={fHasta || hoy} onChange={(e) => setFDesde(e.target.value)} /></label>
            <label className={"mv-campo" + (fHasta ? " on" : "")}><span className="mv-lab">Hasta</span><CampoFecha value={fHasta} min={fDesde || undefined} max={hoy} onChange={(e) => setFHasta(e.target.value)} /></label>
            <label className={"mv-campo" + (rq ? " on" : "")}><span className="mv-lab">Remisión o placa</span><input value={fRem} onChange={(e) => setFRem(e.target.value)} placeholder="89675… / WLT…" /></label>
            <label className="mv-tog"><input type="checkbox" checked={verAnulados} onChange={(e) => setVerAnulados(e.target.checked)} /><i aria-hidden="true" />Mostrar anulados</label>
            {filtrando && <button type="button" className="mv-limpiar" onClick={limpiar}>Quitar filtros</button>}
          </div>
          <div className="mv-exp" ref={cajaX}>
            <button type="button" className="mv-btn" aria-haspopup="menu" aria-expanded={menuX} disabled={bajando} onClick={() => setMenuX((x) => !x)}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v9M4.5 6.5L8 10l3.5-3.5M2 14h12" /></svg>{bajando ? "Preparando…" : "Exportar Excel"}<span aria-hidden="true">▾</span>
            </button>
            {menuX && (
              <div className="mv-menu" role="menu">
                <p>Qué exportar</p>
                <button type="button" role="menuitem" onClick={() => void exportar("INGRESO")}><i className="mv-pt ingreso" /><span>Ingreso Peldar<small>remisión, placa, pallets y unidades</small></span></button>
                <button type="button" role="menuitem" onClick={() => void exportar("TRASIEGO")}><i className="mv-pt trasiego" /><span>Trasiego<small>pallets por turno y a dónde fue</small></span></button>
                <button type="button" role="menuitem" className="dest" onClick={() => void exportar("LOS_DOS")}><i className="mv-pt los" /><span>Los dos<small>resumen, neto por día y por código</small></span></button>
                <p>Sale con el código, las fechas y la remisión que filtraste</p>
              </div>
            )}
          </div>
        </div>
        <div className="mv-res">
          <div><span>Movimientos</span><b>{nf.format(visibles.length)}</b><small>{filtrando ? `de ${movimientos.length}` : "los últimos cargados"}</small></div>
          <div><span>Ingreso Peldar</span><b className="pos">{conSigno(tot.ing)}</b><small>pallets</small></div>
          <div><span>Trasiego</span><b className="neg">{conSigno(tot.tra)}</b><small>pallets</small></div>
          {tot.aju !== 0 && <div><span>Ajuste</span><b>{conSigno(tot.aju)}</b><small>pallets</small></div>}
          <div><span>Neto</span><b>{conSigno(neto)}</b><small>sin anulados</small></div>
          <div><span>Unidades Peldar</span><b>{nf.format(tot.und)}</b><small>del archivo</small></div>
        </div>
        <div className="cv-tabla-cont mv-cont">
          <table className="mv-tabla">
            <thead><tr><th>Día</th><th>Movimiento</th><th>Código</th><th className="r">Pallets</th><th>Remisión · placa</th><th>Nota</th><th><span className="sr">Acciones</span></th></tr></thead>
            <tbody>
              {visibles.length === 0 && <tr><td colSpan={7} className="cv-vacio">Ningún movimiento coincide con el filtro.</td></tr>}
              {visibles.map((m) => (
                <tr key={m.id} className={m.anulado ? "anulado" : ""}>
                  <td className="mv-dia"><b>{fechaCorta(m.fecha)}</b><small>{diaSemana(m.fecha)}</small></td>
                  <td><span className={"mv-tipo " + m.tipo.toLowerCase()}>{m.tipo === "INGRESO" ? "▲ " : m.tipo === "TRASIEGO" ? "▼ " : ""}{TIPO[m.tipo]}</span>{m.historial.length > 0 && <small className="mv-corr" title="Tuvo un cambio aprobado">corregido</small>}</td>
                  <td><b className="mv-sku">{m.codigo}</b> <span className="mv-nom">{nombre.get(m.codigo)}</span></td>
                  <td className="r"><b className={m.anulado ? "" : m.pallets > 0 ? "pos" : m.pallets < 0 ? "neg" : ""}>{conSigno(m.pallets)}</b></td>
                  <td className="mv-rem">{[m.remision, m.placa].filter(Boolean).join(" · ") || <span className="mv-g">—</span>}</td>
                  <td>{m.anulado ? <span className="mv-anul">Anulado: {m.anulado_motivo ?? ""}</span> : /^TURNO\s/i.test(m.nota ?? "") ? <span className="mv-turno">{m.nota}</span> : <span className="mv-g">{m.nota}</span>}</td>
                  <td className="cv-acc mv-acc">
                    {puedeEditar && m.tipo !== "INICIAL" && (anulando === m.id
                      ? <span className="cv-form"><input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo" style={{ height: 30, width: 150 }} />
                          <button type="button" className="cs-bt" style={{ minHeight: 30 }} disabled={pend || !motivo.trim()} onClick={() => anular(m.id)}>Anular</button>
                          <button type="button" className="cs-bt alt" style={{ minHeight: 30 }} onClick={() => { setAnulando(null); setMotivo("") }}>No</button></span>
                      : <>
                          {!m.anulado && <button type="button" className="mv-ico" title="Editar" aria-label="Editar" onClick={() => abrir("editar", m)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11 2l3 3-8 8H3v-3z" /></svg></button>}
                          {!m.anulado && <button type="button" className="mv-ico" title="Anular" aria-label="Anular" onClick={() => { setAnulando(m.id); setMotivo("") }}><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" /><path d="M4 12L12 4" /></svg></button>}
                          <button type="button" className="mv-ico mal" title="Eliminar" aria-label="Eliminar" onClick={() => abrir("eliminar", m)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M6 4V2h4v2M4 4l1 10h6l1-10" /></svg></button>
                        </>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      {/* EDITAR / ELIMINAR UN MOVIMIENTO */}
      <dialog ref={dMov} className="cv-dlg cv-dlg-mov" aria-label={acc?.modo === "eliminar" ? "Eliminar movimiento" : "Editar movimiento"}>
        {acc && (
          <div className="cv-dlg-caja">
            <div className="cv-dlg-cab">
              <div><p>Carnaval · {TIPO[acc.m.tipo]}</p><h2>{acc.modo === "editar" ? "Editar movimiento" : "Eliminar movimiento"}</h2></div>
              <button type="button" className="cv-dlg-x" aria-label="Cerrar" onClick={cerrar}>×</button>
            </div>
            <div className="cv-dlg-cuerpo">
              <p className="cv-nota" style={{ margin: 0 }}>
                <b>{acc.m.fecha}</b> · <code>{acc.m.codigo}</code> {nombre.get(acc.m.codigo)} · <b>{conSigno(acc.m.pallets)} pallets</b>{acc.m.remision ? ` · ${[acc.m.remision, acc.m.placa].filter(Boolean).join(" · ")}` : ""}
              </p>
              {acc.modo === "editar" ? (
                <>
                  {/* TODO EL RENGLÓN SE CORRIGE, como en una caja de herramientas: tipo, día, código, pallets,
                      remisión y placa (ingresos de Peldar) y nota. */}
                  <div className="cv-form cv-edit-fila">
                    <label style={{ width: 170 }}>Movimiento
                      {acc.m.tipo === "INGRESO"
                        ? <span className="cv-fijo">Ingreso Peldar</span>
                        : <select value={eTipo} onChange={(e) => setETipo(e.target.value as "TRASIEGO" | "AJUSTE")}>
                            <option value="TRASIEGO">Trasiego (resta)</option><option value="AJUSTE">Ajuste (+ / −)</option>
                          </select>}
                    </label>
                    <label style={{ width: 150 }}>Día
                      <CampoFecha value={eFecha} max={hoy} onChange={(e) => setEFecha(e.target.value)} />
                    </label>
                    <label style={{ width: 130 }}>Pallets{acc.m.tipo !== "INGRESO" && eTipo === "AJUSTE" ? " (− si resta)" : ""}
                      <input inputMode="decimal" value={ePallets} onChange={(e) => setEPallets(e.target.value)} style={{ width: "100%" }} />
                    </label>
                  </div>
                  <label className="cv-form-uno">Código (SKU)
                    <SelectorCodigo productos={productos} saldos={saldos} value={eCodigo} onChange={setECodigo} />
                  </label>
                  {acc.m.tipo === "INGRESO" && (
                    <div className="cv-form cv-edit-fila">
                      <label style={{ flex: "1 1 180px" }}>Remisión
                        <input value={eRemision} onChange={(e) => setERemision(e.target.value.replace(/\s/g, ""))} inputMode="numeric" />
                      </label>
                      <label style={{ flex: "1 1 140px" }}>Placa
                        <input value={ePlaca} onChange={(e) => setEPlaca(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} placeholder="ABC123" />
                      </label>
                    </div>
                  )}
                  <label className="cv-form-uno">Nota {acc.m.tipo !== "INGRESO" && eTipo === "AJUSTE" ? "(obligatoria)" : "(opcional)"}
                    <input value={eNota} onChange={(e) => setENota(e.target.value)} placeholder={eTipo === "AJUSTE" ? "Por qué se ajusta" : "A dónde fue"} />
                  </label>
                  {acc.m.tipo === "INGRESO" && <p className="cv-nota" style={{ margin: 0 }}>Es un ingreso del archivo de Peldar: aunque le corrijas el código, la remisión o la placa, la próxima carga del archivo lo sigue reconociendo como el mismo (no se duplica). Si cambias los pallets o el día, la carga lo mostrará «con cambios» para que decidas cuál queda.</p>}
                  <p className="cv-nota" style={{ margin: 0 }}>Queda anotado en el movimiento qué había antes, quién lo cambió y cuándo.</p>
                </>
              ) : (
                <>
                  <p className="cv-peligro"><b>Esto no se puede deshacer.</b> El movimiento desaparece de la lista y de los saldos. Si solo quieres que no cuente, mejor <b>Anular</b>: queda visible, tachado, y se puede revisar.</p>
                  {acc.m.tipo === "INGRESO" && <p className="cv-nota" style={{ margin: 0 }}>Es un ingreso de Peldar: si el archivo de Peldar todavía lo trae, la próxima carga lo vuelve a proponer como nuevo.</p>}
                  <label className="cv-form-uno">Motivo (obligatorio)
                    <input value={eMotivo} onChange={(e) => setEMotivo(e.target.value)} placeholder="Por qué se elimina" autoFocus />
                  </label>
                  <p className="cv-nota" style={{ margin: 0 }}>Aunque se elimine, queda guardado quién lo hizo, cuándo, el motivo y cómo era el movimiento.</p>
                </>
              )}
              {eError && <p className="cv-msg mal" role="alert" style={{ margin: 0 }}>{eError}</p>}
            </div>
            <div className="cv-dlg-pie">
              <span />
              <span className="cv-form">
                <button type="button" className="cs-bt alt" onClick={cerrar}>Cancelar</button>
                {acc.modo === "editar"
                  ? <button type="button" className="cs-bt" disabled={pend || !ePallets.trim() || !eFecha} onClick={guardarEdicion}>{pend ? "Guardando…" : "Guardar cambios"}</button>
                  : <button type="button" className="cs-bt cv-bt-peligro" disabled={pend || !eMotivo.trim()} onClick={borrar}>{pend ? "Eliminando…" : "Eliminar para siempre"}</button>}
              </span>
            </div>
          </div>
        )}
      </dialog>

      {/* LA VENTANA DE APROBACIÓN: lo nuevo se agrega; lo que cambió se aprueba fila por fila */}
      <dialog ref={dlg} className="cv-dlg" aria-label="Revisión del archivo de Peldar">
        <div className="cv-dlg-caja">
          <div className="cv-dlg-cab">
            <div><p>Carnaval · archivo de Peldar</p><h2>{archivo || "Revisión"}</h2></div>
            <button type="button" className="cv-dlg-x" aria-label="Cerrar" onClick={() => dlg.current?.close()}>×</button>
          </div>
          {c && comp && (
            <div className="cv-dlg-cuerpo">
              <div className="cv-resumen">
                <span><b>{c.nuevas.length}</b> nuevas</span>
                {c.reactivar.length > 0 && <span title="Estaban cargadas y anuladas; el archivo las vuelve a traer"><b>{c.reactivar.length}</b> reactivadas</span>}
                <span className={c.cambiadas.length ? "alerta" : ""}><b>{c.cambiadas.length}</b> con cambios</span>
                <span><b>{c.iguales}</b> iguales</span>
                <span><b>{comp.anterioresLocal + c.anteriores}</b> hasta el corte ({corte}), no se suman</span>
                {c.ausentes.length > 0 && <span className="alerta"><b>{c.ausentes.length}</b> ya cargadas que hoy no vienen</span>}
                {c.sinProducto.length > 0 && <span className="alerta"><b>{c.sinProducto.reduce((t, x) => t + x.n, 0)}</b> sin código en Carnaval</span>}
                {lect && lect.omitidas.otraBodega + lect.omitidas.invalidas > 0 && <span>{lect.omitidas.otraBodega} de otra bodega · {lect.omitidas.invalidas} incompletas</span>}
                {lect?.corregidas && lect.corregidas.length > 0 && <span className="alerta"><b>{lect.corregidas.length}</b> fechas corregidas al leer</span>}
              </div>

              {lect?.corregidas && lect.corregidas.length > 0 && (
                <details className="cv-corregidas">
                  <summary>Fechas que venían con el año o el mes mal en el archivo y se leyeron corregidas ({lect.corregidas.length})</summary>
                  <div className="cv-tabla-cont"><table className="cv-tabla">
                    <thead><tr><th>Remisión · placa</th><th>En el archivo</th><th /><th>Se toma</th></tr></thead>
                    <tbody>{lect.corregidas.map((x, i) => (
                      <tr key={i}><td>{x.remision} · {x.placa}</td><td>{x.antes}</td><td className="cv-flecha">→</td><td><b>{x.queda}</b></td></tr>
                    ))}</tbody>
                  </table></div>
                </details>
              )}

              {c.cambiadas.length > 0 && (
                <div>
                  <h3>Lo que ya estaba cargado y hoy viene distinto. Marca los que SÍ quieres cambiar; los demás se quedan como estaban.</h3>
                  <div className="cv-tabla-cont"><table className="cv-tabla">
                    <thead><tr><th>Aceptar</th><th>Remisión · placa</th><th>Código</th><th>Antes</th><th /><th>Hoy</th></tr></thead>
                    <tbody>
                      {c.cambiadas.map((x) => (
                        <tr key={x.clave} className="cv-cambio">
                          <td><input type="checkbox" checked={!!aprob[x.clave]} onChange={(e) => setAprob((a) => ({ ...a, [x.clave]: e.target.checked }))} aria-label={`Aceptar el cambio de ${x.clave}`} /></td>
                          <td>{x.fila.remision} · {x.fila.placa}</td>
                          <td><code>{x.fila.codigo}</code></td>
                          <td>{nf.format(x.antes.pallets)} pallets{x.antes.fecha !== x.fila.fecha ? ` · ${x.antes.fecha}` : ""}</td>
                          <td className="cv-flecha">→</td>
                          <td><b>{nf.format(x.fila.pallets)} pallets</b>{x.antes.fecha !== x.fila.fecha ? ` · ${x.fila.fecha}` : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                  <div className="cv-form" style={{ marginTop: 8 }}>
                    <button type="button" className="cs-bt alt" onClick={() => setAprob(Object.fromEntries(c.cambiadas.map((x) => [x.clave, true])))}>Aceptar todos</button>
                    <button type="button" className="cs-bt alt" onClick={() => setAprob({})}>Dejar todos como estaban</button>
                  </div>
                </div>
              )}

              {nuevasPorCodigo.length > 0 && (
                <div>
                  <h3>Entran nuevas ({c.nuevas.length} filas)</h3>
                  <div className="cv-tabla-cont"><table className="cv-tabla">
                    <thead><tr><th>Código</th><th>Descripción</th><th className="r">Filas</th><th className="r">Pallets</th></tr></thead>
                    <tbody>{nuevasPorCodigo.map(([cod, v]) => <tr key={cod}><td><code>{cod}</code></td><td>{nombre.get(cod)}</td><td className="r">{v.filas}</td><td className="r">+{nf.format(v.pallets)}</td></tr>)}</tbody>
                  </table></div>
                </div>
              )}

              {c.sinProducto.length > 0 && (
                <div><h3>Códigos que no están en Carnaval (no se cargan; pídele al administrador agregarlos)</h3>
                  <p className="cv-nota">{c.sinProducto.map((x) => `${x.codigo} (${x.n} filas)`).join(" · ")}</p></div>
              )}
              {c.ausentes.length > 0 && (
                <div><h3>Ya cargadas que el archivo de hoy no trae (no se tocan; si fue un error de Peldar, anúlalas en Últimos movimientos)</h3>
                  <p className="cv-nota">{c.ausentes.slice(0, 12).map((x) => `${x.clave.split("|").join(" · ")} (${nf.format(x.pallets)})`).join(" — ")}{c.ausentes.length > 12 ? ` … y ${c.ausentes.length - 12} más` : ""}</p></div>
              )}
              {!c.nuevas.length && !c.reactivar.length && !c.cambiadas.length && <p className="cv-nota">No hay nada nuevo ni distinto: todo lo del archivo ya estaba cargado.</p>}
            </div>
          )}
          <div className="cv-dlg-pie">
            <span className="cv-nota" style={{ margin: 0 }}>{c ? `Se guardará: ${c.nuevas.length} nuevas${c.reactivar.length ? `, ${c.reactivar.length} reactivadas` : ""} y ${aprobadas.length} cambios aprobados.` : ""}</span>
            <span className="cv-form">
              <button type="button" className="cs-bt alt" onClick={() => dlg.current?.close()}>Cancelar</button>
              <button type="button" className="cs-bt" disabled={pend || !hayAlgo} onClick={guardarArchivo}>{pend ? "Guardando…" : "Guardar"}</button>
            </span>
          </div>
        </div>
      </dialog>
    </>
  );
}
