"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { useAvisos } from "@/components/Aviso";
import { Selector, type OpcionSel } from "@/components/Selector";
import type { CargaTr, CausalNov, TipoNov, Transito } from "@/modulos/transitos/datos";

/**
 * TRÁNSITOS · LA TABLA DE LA ZLTIC Y SUS NOVEDADES.
 *
 * «Quiero poder asignarle a varios renglones como si fuese Excel»: se marcan renglones (clic, Mayús+clic para un rango,
 * clic en la factura para todos sus ítems, o todo lo filtrado) y abajo aparece la barra para ponerles a TODOS el mismo
 * tipo de novedad, causal y observación. La novedad queda pegada a la entrega+posición, así que sobrevive a la ZLTIC
 * nueva de cada día.
 */

type Estado = "todos" | "ATRASADO" | "A TIEMPO" | "SIN ETA";
const clave = (f: { entrega: string; pos: string }) => `${f.entrega}|${f.pos}`;
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const corto = (iso: string | null) => iso ? new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CO", { day: "2-digit", month: "short" }) : "—";
const cuando = (ts: string) => new Date(ts).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const PASO = 400;

export function Transitos({ filasIniciales, error, tipos, causales, hoy, yo, ultima, puedeEditar, puedeCargar }: {
  filasIniciales: Transito[]; error: string | null; tipos: TipoNov[]; causales: CausalNov[]; hoy: string; yo: string;
  ultima: CargaTr | null; puedeEditar: boolean; puedeCargar: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [pedir, dialogo] = useConfirmar();
  const [avisar, avisos] = useAvisos();
  const [filas, setFilas] = useState(filasIniciales);
  const [estado, setEstado] = useState<Estado>("todos");
  const [q, setQ] = useState("");
  const [cd, setCd] = useState("");
  const [nov, setNov] = useState("");
  const [cuantas, setCuantas] = useState(PASO);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const ancla = useRef<number | null>(null);
  const [tipo, setTipo] = useState("");
  const [causal, setCausal] = useState("");
  const [obs, setObs] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => { if (error) avisar.mal(error) }, [error, avisar]);

  /* ---------- Filtros ---------- */
  const cds = useMemo(() => [...new Set(filas.map((f) => f.cd ?? "Sin centro"))].sort(), [filas]);
  const porEstado = useMemo(() => {
    const c = { todos: filas.length, ATRASADO: 0, "A TIEMPO": 0, "SIN ETA": 0 } as Record<Estado, number>;
    for (const f of filas) c[f.estado]++;
    return c;
  }, [filas]);
  const visibles = useMemo(() => {
    const t = sinTilde(q.trim());
    return filas.filter((f) => {
      if (estado !== "todos" && f.estado !== estado) return false;
      if (cd && (f.cd ?? "Sin centro") !== cd) return false;
      if (nov === "sin" && f.tipo_id) return false;
      if (nov === "con" && !f.tipo_id) return false;
      if (nov && nov !== "sin" && nov !== "con" && f.tipo_id !== nov) return false;
      if (t && !sinTilde(`${f.factura ?? ""} ${f.entrega} ${f.material} ${f.descripcion ?? ""} ${f.placa ?? ""} ${f.centro_destino ?? ""} ${f.alm_origen ?? ""} ${f.pedido ?? ""} ${f.causal ?? ""} ${f.observacion ?? ""}`).includes(t)) return false;
      return true;
    });
  }, [filas, estado, cd, nov, q]);
  useEffect(() => { setCuantas(PASO); ancla.current = null }, [estado, cd, nov, q]);
  const enPantalla = visibles.slice(0, cuantas);

  /* ---------- Selección como Excel ---------- */
  function marcar(i: number, mayus: boolean) {
    const k = clave(enPantalla[i]);
    const desde = ancla.current;
    setSel((s) => {
      const n = new Set(s);
      if (mayus && desde != null) {
        const [a, b] = desde < i ? [desde, i] : [i, desde];
        for (let j = a; j <= b; j++) n.add(clave(enPantalla[j]));
      } else if (n.has(k)) n.delete(k); else n.add(k);
      return n;
    });
    ancla.current = i;
  }
  function factura(fac: string | null) {
    if (!fac) return;
    const ks = filas.filter((f) => f.factura === fac).map(clave);
    setSel((s) => {
      const n = new Set(s);
      const todas = ks.every((k) => n.has(k));
      for (const k of ks) todas ? n.delete(k) : n.add(k);
      return n;
    });
  }
  const todasVisibles = visibles.length > 0 && visibles.every((f) => sel.has(clave(f)));
  function todo() {
    setSel((s) => {
      const n = new Set(s);
      for (const f of visibles) todasVisibles ? n.delete(clave(f)) : n.add(clave(f));
      return n;
    });
  }
  const escogidas = useMemo(() => filas.filter((f) => sel.has(clave(f))), [filas, sel]);
  const facturasSel = useMemo(() => new Set(escogidas.map((f) => f.factura)).size, [escogidas]);

  /* Al empezar a escoger, la barra trae lo que ya tenía el primer renglón: corregir es más común que empezar. */
  const antes = useRef(0);
  useEffect(() => {
    if (antes.current === 0 && escogidas.length > 0) {
      const f = escogidas[0];
      setTipo(f.tipo_id ?? ""); setCausal(f.causal_id ?? ""); setObs(f.observacion ?? "");
    }
    antes.current = escogidas.length;
  }, [escogidas]);

  const opTipos: OpcionSel[] = useMemo(() => tipos.filter((t) => t.activo || t.id === tipo).map((t) => ({ valor: t.id, etiqueta: t.nombre })), [tipos, tipo]);
  const opCausales: OpcionSel[] = useMemo(() => [
    { valor: "", etiqueta: "Sin causal" },
    ...causales.filter((c) => c.tipo_id === tipo && (c.activo || c.id === causal)).map((c) => ({ valor: c.id, etiqueta: c.nombre })),
  ], [causales, tipo, causal]);
  const opNov: OpcionSel[] = useMemo(() => [
    { valor: "", etiqueta: "Con y sin novedad" }, { valor: "sin", etiqueta: "Sin novedad" }, { valor: "con", etiqueta: "Con novedad" },
    ...tipos.map((t) => ({ valor: t.id, etiqueta: t.nombre, nota: "tipo" })),
  ], [tipos]);
  const opCd: OpcionSel[] = useMemo(() => [{ valor: "", etiqueta: "Todos los orígenes" }, ...cds.map((c) => ({ valor: c, etiqueta: c }))], [cds]);

  async function aplicar() {
    if (!tipo) { avisar.mal("Escoge el tipo de novedad."); return }
    const conOtra = escogidas.filter((f) => f.tipo_id && (f.tipo_id !== tipo || (f.causal_id ?? "") !== causal || (f.observacion ?? "") !== obs.trim())).length;
    if (conOtra > 0) {
      const ok = await pedir({
        titulo: `Cambiar la novedad de ${nf0.format(conOtra)} ${conOtra === 1 ? "renglón" : "renglones"}`,
        dice: <>De los {nf0.format(escogidas.length)} escogidos, {nf0.format(conOtra)} ya tienen otra novedad. Quedarán todos con lo que escogiste.</>,
        confirmar: "Cambiar",
      });
      if (!ok) return;
    }
    setGuardando(true);
    const lineas = escogidas.map((f) => ({ entrega: f.entrega, pos: f.pos }));
    const { data, error } = await supabase.rpc("tr_asignar", { p_lineas: lineas, p_tipo: tipo, p_causal: causal || null, p_observacion: obs.trim() || null });
    setGuardando(false);
    if (error) { avisar.mal(error.message); return }
    const nt = tipos.find((t) => t.id === tipo)?.nombre ?? null;
    const nc = causales.find((c) => c.id === causal)?.nombre ?? null;
    const ahora = new Date().toISOString();
    setFilas((fs) => fs.map((f) => sel.has(clave(f))
      ? { ...f, tipo_id: tipo, tipo: nt, causal_id: causal || null, causal: causal ? nc : null, observacion: obs.trim() || null, actualizado_por_nombre: yo, actualizado_en: ahora }
      : f));
    avisar.bien(`${nt}${nc ? " · " + nc : ""} puesta en ${nf0.format(Number(data ?? lineas.length))} ${lineas.length === 1 ? "renglón" : "renglones"}`);
    setSel(new Set());
  }

  async function quitar() {
    const con = escogidas.filter((f) => f.tipo_id);
    if (!con.length) { avisar.info("Ninguno de los escogidos tiene novedad."); return }
    const ok = await pedir({
      titulo: `Quitar la novedad de ${nf0.format(con.length)} ${con.length === 1 ? "renglón" : "renglones"}`,
      dice: "Se borran el tipo, la causal y la observación. No se puede deshacer.", confirmar: "Quitar", peligro: true,
    });
    if (!ok) return;
    setGuardando(true);
    const { error } = await supabase.rpc("tr_quitar", { p_lineas: con.map((f) => ({ entrega: f.entrega, pos: f.pos })) });
    setGuardando(false);
    if (error) { avisar.mal(error.message); return }
    const ks = new Set(con.map(clave));
    setFilas((fs) => fs.map((f) => ks.has(clave(f)) ? { ...f, tipo_id: null, tipo: null, causal_id: null, causal: null, observacion: null, actualizado_por_nombre: null, actualizado_en: null } : f));
    avisar.bien(`Novedad quitada de ${nf0.format(con.length)} ${con.length === 1 ? "renglón" : "renglones"}`);
    setSel(new Set());
  }

  function exportar() {
    const datos = visibles.map((f) => ({
      FACTURA: f.factura, ENTREGA: f.entrega, POS: f.pos, MATERIAL: f.material, DESCRIPCION: f.descripcion, CANTIDAD: f.cantidad, UMB: f.umb,
      ESTIBAS: f.estibas, "FECHA S.M.": f.fecha_sm, ORIGEN: f.alm_origen, "CENTRO DESTINO": f.centro_destino, CD: f.cd, "ETA (DÍAS)": f.eta_dias,
      ARRIBO: f.arribo, "DÍAS EN TRÁNSITO": f.dias_transito, ESTADO: f.estado, PLACA: f.placa, PEDIDO: f.pedido, LOTE: f.lote,
      "F. ENTRADA": f.f_entrada, "H. ENTRADA": f.h_entrada, "F. SALIDA": f.f_salida, GRUPO: f.grupo, FAMILIA: f.familia,
      "TIPO NOVEDAD": f.tipo, CAUSAL: f.causal, OBSERVACIONES: f.observacion, "ACTUALIZÓ": f.actualizado_por_nombre,
    }));
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(datos), "TRANSITOS");
    XLSX.writeFile(libro, `transitos-${hoy}.xlsx`);
  }

  const facturas = useMemo(() => new Set(filas.map((f) => f.factura)).size, [filas]);
  const sinNovedadAtrasados = useMemo(() => filas.filter((f) => f.estado === "ATRASADO" && !f.tipo_id).length, [filas]);

  if (!filas.length) {
    return (
      <>
        <section className="cabeza"><div>
          <p className="ojo">INVENTARIO · TRÁNSITOS</p>
          <h1>Tránsitos</h1>
          <p className="sub">Todavía no hay ZLTIC cargada. Súbela en «Cargar» junto con la ZCR1 de portería y la ZEXI.</p>
        </div></section>
        <div className="fe-vacio">
          {puedeCargar ? <Link className="btn" href="/inventario/transitos/cargar" style={{ display: "inline-flex", alignItems: "center" }}>Ir a cargar la ZLTIC</Link> : "Pide a quien carga la ZLTIC que la suba."}
        </div>
        {avisos}
      </>
    );
  }

  return (
    <>
      {dialogo}{avisos}
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · TRÁNSITOS · ZLTIC</p>
          <h1>Tránsitos</h1>
          <p className="sub">
            {nf0.format(filas.length)} renglones · {nf0.format(facturas)} facturas
            {ultima && <> · ZLTIC cargada el {cuando(ultima.creado_en)} por {ultima.quien}</>}.
            {puedeEditar && " Marca varios renglones y abajo les pones a todos la misma novedad."}
          </p>
        </div>
        <div className={"kpi" + (sinNovedadAtrasados ? " alarma" : "")}>
          <div className="corte" />
          <div className="rot">ATRASADOS SIN NOVEDAD</div>
          <div className="num">{nf0.format(sinNovedadAtrasados)}</div>
          <div className="pie">de {nf0.format(porEstado.ATRASADO)} atrasados</div>
        </div>
      </section>

      <div className="fe-barra">
        <div className="fe-pes" role="tablist">
          {(["todos", "ATRASADO", "A TIEMPO", "SIN ETA"] as Estado[]).map((e) => (
            <button key={e} type="button" role="tab" aria-selected={estado === e} className={estado === e ? "on" : ""} onClick={() => setEstado(e)}>
              {e === "todos" ? "Todos" : e === "ATRASADO" ? "Atrasados" : e === "A TIEMPO" ? "A tiempo" : "Sin ETA"} <em>{nf0.format(porEstado[e])}</em>
            </button>
          ))}
        </div>
        <label className="fe-busca">
          <span className="sr">Buscar</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Factura, entrega, material, placa, centro, observación…" />
        </label>
        <div className="tr-filtros" style={{ flex: "1 1 100%" }}>
          <Selector valor={cd} onCambiar={setCd} opciones={opCd} ariaLabel="Origen" />
          <Selector valor={nov} onCambiar={setNov} opciones={opNov} ariaLabel="Novedad" />
          <button type="button" className="btn plano" onClick={exportar}>Exportar Excel</button>
        </div>
      </div>

      <div className="tr-caja">
        <div className="tr-tabla">
          <table>
            <thead>
              <tr>
                {puedeEditar && <th className="c"><input type="checkbox" aria-label="Escoger todo lo filtrado" checked={todasVisibles} onChange={todo} /></th>}
                <th>Factura · entrega</th>
                <th>Material</th>
                <th className="n">Cantidad</th>
                <th className="n">Estibas</th>
                <th>Salida</th>
                <th>Origen → destino</th>
                <th>Arribo</th>
                <th>Estado</th>
                <th>Portería</th>
                <th>Novedad</th>
              </tr>
            </thead>
            <tbody>
              {enPantalla.length === 0 && <tr><td className="nada" colSpan={puedeEditar ? 11 : 10}>Nada con esos filtros.</td></tr>}
              {enPantalla.map((f, i) => {
                const k = clave(f);
                const rep = i > 0 && enPantalla[i - 1].factura === f.factura;
                return (
                  <tr key={f.id} className={(sel.has(k) ? "sel " : "") + (rep ? "rep" : i > 0 ? "nueva" : "")}
                      onMouseDown={puedeEditar ? (e) => { if (e.shiftKey) e.preventDefault() } : undefined}
                      onClick={puedeEditar ? (e) => { if ((e.target as HTMLElement).closest("button, input, a")) return; marcar(i, e.shiftKey) } : undefined}>
                    {puedeEditar && (
                      <td className="c">
                        <input type="checkbox" aria-label={`Escoger ${f.factura ?? f.entrega} posición ${f.pos}`} checked={sel.has(k)}
                               onClick={(e) => { e.stopPropagation(); marcar(i, e.shiftKey) }} onChange={() => {}} />
                      </td>
                    )}
                    <td className="fac">
                      {puedeEditar && f.factura
                        ? <button type="button" className="fac-btn" title="Escoger todos los ítems de esta factura" onClick={() => factura(f.factura)}>{f.factura}</button>
                        : <b>{f.factura ?? "—"}</b>}
                      <small>{f.entrega} · {f.pos}</small>
                    </td>
                    <td><b>{f.material}</b><span className="desc">{f.descripcion}</span></td>
                    <td className="n">{nf0.format(f.cantidad)} <small>{f.umb}</small></td>
                    <td className="n">{f.estibas == null ? "—" : nf2.format(f.estibas)}</td>
                    <td>{corto(f.fecha_sm)}<small>{f.placa || "sin placa"}</small></td>
                    <td><b>{f.alm_origen ?? "—"}</b> → {f.alm_destino ?? "—"}<small>{f.cd ?? "Sin centro en el maestro"}</small></td>
                    <td>
                      {corto(f.arribo)}
                      <small className={f.estado === "ATRASADO" ? "tarde" : ""}>{f.dias_transito == null ? "" : `${f.dias_transito} d en tránsito`}{f.eta_dias != null ? ` · ETA ${f.eta_dias} d` : ""}</small>
                    </td>
                    <td><span className={"tr-etq " + (f.estado === "ATRASADO" ? "mal" : f.estado === "A TIEMPO" ? "bien" : "ojo")}>{f.estado}</span></td>
                    <td>{f.f_entrada ? <>{corto(f.f_entrada)}<small>{f.h_entrada?.slice(0, 5) ?? ""}{f.placa_entrada ? ` · ${f.placa_entrada}` : ""}</small></> : <span style={{ color: "var(--fe-gris)" }}>Sin entrada</span>}</td>
                    <td className="nov">
                      {f.tipo
                        ? <><span className="t">{f.tipo}</span>{f.causal && <span className="ca"> · {f.causal}</span>}
                            {f.observacion && <span className="ob">{f.observacion}</span>}
                            {f.actualizado_por_nombre && <small>{f.actualizado_por_nombre}{f.actualizado_en ? ` · ${cuando(f.actualizado_en)}` : ""}</small>}</>
                        : <span className="sin">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {visibles.length > cuantas && (
          <div className="tr-mas"><button type="button" className="btn plano" onClick={() => setCuantas((c) => c + PASO)}>Ver {nf0.format(Math.min(PASO, visibles.length - cuantas))} más de {nf0.format(visibles.length - cuantas)}</button></div>
        )}
        <div className="tr-pie-tabla">
          <span><b>{nf0.format(visibles.length)}</b> renglones filtrados · <b>{nf0.format(visibles.reduce((a, f) => a + (f.estibas ?? 0), 0))}</b> estibas</span>
          {puedeEditar && <p className="tr-ayuda">Clic en el renglón para escogerlo · <kbd>Mayús</kbd>+clic escoge el rango · clic en la factura escoge todos sus ítems</p>}
        </div>
      </div>

      {puedeEditar && escogidas.length > 0 && (
        <div className="tr-asignar" role="region" aria-label="Poner novedad a lo escogido">
          <div className="cuenta"><b>{nf0.format(escogidas.length)}</b> {escogidas.length === 1 ? "renglón" : "renglones"} · {nf0.format(facturasSel)} factura{facturasSel === 1 ? "" : "s"}</div>
          <Selector valor={tipo} onCambiar={(v) => { setTipo(v); setCausal("") }} opciones={opTipos} vacio="Tipo de novedad…" ariaLabel="Tipo de novedad" />
          <Selector valor={causal} onCambiar={setCausal} opciones={opCausales} vacio={tipo ? "Causal…" : "Primero el tipo"} ariaLabel="Causal" />
          <input className="obs" type="text" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Observación (la misma para todos)"
                 onKeyDown={(e) => { if (e.key === "Enter" && tipo && !guardando) aplicar() }} />
          <div className="acciones">
            <button type="button" className="btn" disabled={!tipo || guardando} onClick={aplicar}>{guardando ? "Guardando…" : `Aplicar a ${nf0.format(escogidas.length)}`}</button>
            <button type="button" className="btn plano quitar" disabled={guardando} onClick={quitar}>Quitar</button>
          </div>
          <button type="button" className="tr-mini cerrar" onClick={() => setSel(new Set())}>Soltar</button>
        </div>
      )}
    </>
  );
}
