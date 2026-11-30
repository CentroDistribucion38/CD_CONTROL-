"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { Selector } from "@/components/Selector";
import { traducirError } from "@/lib/errores";
import type { PendienteVert, TrasladoVert, UbicacionVert, VertidoVert } from "@/modulos/vertimiento/datos";

/**
 * VERTIMIENTO · CONTROL.
 *
 * Arriba, las cifras que importan (HL pendiente, cajas, vertido, de más sin revisar). Después, la tabla por SKU: lo que
 * entró (inicial + bajas), lo vertido, lo que falta y cuánto va. Al final, cerrados: lo vertido de más con su seguimiento
 * (quién, cuándo, cuánto, por qué y si ya se revisó) y todos los registros.
 */

const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cuando = (ts: string) => new Date(ts).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function Control({ pendiente, vertidos, ubicaciones, traslados, error, puedeRevisar }: {
  pendiente: PendienteVert[]; vertidos: VertidoVert[]; ubicaciones: UbicacionVert[] | null; traslados: TrasladoVert[]; error: string | null; puedeRevisar: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [pedir, dialogo] = useConfirmar();
  const [q, setQ] = useState("");
  const [familia, setFamilia] = useState("");
  const [soloPend, setSoloPend] = useState(true);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "mal"; texto: string } | null>(null);
  const [revisando, setRevisando] = useState<VertidoVert | null>(null);
  const [nota, setNota] = useState("");
  const [abrirMas, setAbrirMas] = useState(false);
  useEffect(() => {
    if (!revisando) return;
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") setRevisando(null) };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [revisando]);

  /* DÓNDE ESTÁ: lo que hay en BTS (listo para verter) y lo que falta traer, por SKU. */
  const donde = useMemo(() => {
    const m = new Map<string, { bts: number; fuera: number; lugares: string[] }>();
    for (const u of ubicaciones ?? []) {
      const x = m.get(u.sku) ?? { bts: 0, fuera: 0, lugares: [] };
      if (u.ubicacion === "BTS") x.bts += u.cajas; else { x.fuera += u.cajas; x.lugares.push(u.ubicacion) }
      m.set(u.sku, x);
    }
    return m;
  }, [ubicaciones]);
  const familias = useMemo(() => [...new Set(pendiente.map((p) => p.familia))].sort(), [pendiente]);
  const filas = useMemo(() => {
    const t = sinTilde(q.trim());
    return pendiente
      .filter((p) => (!soloPend || p.pendiente > 0 || p.de_mas_abiertos > 0) && (!familia || p.familia === familia) && (!t || sinTilde(`${p.sku} ${p.descripcion}`).includes(t)))
      .sort((a, b) => b.pendiente * (b.hl_caja ?? 0) - a.pendiente * (a.hl_caja ?? 0) || b.pendiente - a.pendiente);
  }, [pendiente, q, familia, soloPend]);

  const tot = useMemo(() => pendiente.reduce((t, p) => {
    const hc = p.hl_caja ?? 0;
    t.entro += p.inicial + p.bajas; t.entroHl += (p.inicial + p.bajas) * hc;
    t.pend += p.pendiente; t.pendHl += p.pendiente * hc;
    t.vert += p.vertido; t.vertHl += p.vertido * hc;
    t.mas += p.de_mas;
    t.btsHl += (donde.get(p.sku)?.bts ?? 0) * hc;
    if (p.pendiente > 0) t.skus++;
    return t;
  }, { entro: 0, entroHl: 0, pend: 0, pendHl: 0, vert: 0, vertHl: 0, mas: 0, skus: 0, btsHl: 0 }), [pendiente, donde]);
  const deMas = useMemo(() => vertidos.filter((v) => v.de_mas > 0), [vertidos]);
  const abiertos = deMas.filter((v) => !v.revisado);
  const avance = tot.entroHl > 0 ? Math.min(1, 1 - tot.pendHl / tot.entroHl) : 0;

  const revisar = async () => {
    if (!revisando) return;
    const { error: e } = await supabase.rpc("vert_revisar", { p_id: revisando.id, p_nota: nota.trim() || null });
    if (e) { setAviso({ tipo: "mal", texto: traducirError(e.message) }); return }
    setAviso({ tipo: "ok", texto: `Quedó revisado lo de más de ${revisando.sku} (${revisando.quien}).` });
    setRevisando(null); setNota("");
    router.refresh();
  };
  const quitar = async (v: VertidoVert) => {
    const ok = await pedir({
      titulo: `¿Quitar el registro de ${nf1.format(v.cajas)} cajas de ${v.sku}?`,
      dice: <>Lo registró <b>{v.quien}</b> el {cuando(v.creado_en)}. Las cajas vuelven al pendiente por verter y el registro desaparece.</>,
      confirmar: "Quitar el registro", cancelar: "Cancelar", peligro: true,
    });
    if (!ok) return;
    const { error: e } = await supabase.rpc("vert_anular", { p_id: v.id });
    if (e) { setAviso({ tipo: "mal", texto: traducirError(e.message) }); return }
    setAviso({ tipo: "ok", texto: `Se quitó el registro de ${v.sku}.` });
    router.refresh();
  };

  const quitarTraslado = async (t: TrasladoVert) => {
    const ok = await pedir({
      titulo: `¿Quitar el traslado de ${nf1.format(t.cajas)} cajas de ${t.sku}?`,
      dice: <>Lo registró <b>{t.quien}</b> el {cuando(t.creado_en)}. Las cajas vuelven a {t.desde}. Si ya se vertieron en BTS, primero hay que quitar ese vertimiento.</>,
      confirmar: "Quitar el traslado", cancelar: "Cancelar", peligro: true,
    });
    if (!ok) return;
    const { error: e } = await supabase.rpc("vert_anular_traslado", { p_id: t.id });
    if (e) { setAviso({ tipo: "mal", texto: traducirError(e.message) }); return }
    setAviso({ tipo: "ok", texto: `Se quitó el traslado de ${t.sku}.` });
    router.refresh();
  };

  const exportar = () => {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas.map((p) => ({
      SKU: p.sku, Descripción: p.descripcion, Familia: p.familia, "Inventario inicial (cj)": p.inicial, "Bajas (cj)": p.bajas, "Vertido (cj)": p.vertido,
      "De más (cj)": p.de_mas, "Pendiente (cj)": p.pendiente, "En BTS (cj)": donde.get(p.sku)?.bts ?? 0, "Por traer (cj)": donde.get(p.sku)?.fuera ?? 0, "Pendiente (HL)": p.hl_caja == null ? null : Math.round(p.pendiente * p.hl_caja * 100) / 100,
    }))), "Pendiente");
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(deMas.map((v) => ({
      Fecha: v.fecha, Hora: new Date(v.creado_en).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }), Turno: v.turno, Quién: v.quien, SKU: v.sku,
      Descripción: v.descripcion, "Vertió (cj)": v.cajas, "Había (cj)": v.habia, "De más (cj)": v.de_mas, Motivo: v.motivo,
      Estado: v.revisado ? "Revisado" : "Abierto", "Revisó": v.revisor, "Nota": v.nota_revision,
    }))), "De más");
    if (ubicaciones) XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(ubicaciones.map((u) => ({
      SKU: u.sku, Ubicación: u.ubicacion, Cajas: Math.round(u.cajas * 1000) / 1000, HL: u.hl_caja == null ? null : Math.round(u.cajas * u.hl_caja * 100) / 100,
    }))), "Por ubicación");
    if (traslados.length) XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(traslados.map((t) => ({
      Fecha: t.fecha, Hora: new Date(t.creado_en).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }), Turno: t.turno, Quién: t.quien,
      SKU: t.sku, Descripción: t.descripcion, Desde: t.desde, Hasta: t.hasta, Cajas: t.cajas, Unidades: t.unidades,
    }))), "Traslados");
    XLSX.writeFile(libro, `Vertimiento - Control ${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <>
      {dialogo}
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · VERTIMIENTO · CONTROL</p>
          <h1>Pendiente por verter</h1>
          <p className="sub">Inventario inicial + bajas − lo vertido en BTS. Lo vertido de más no baja el pendiente de cero: queda aparte, para seguimiento.</p>
        </div>
      </section>
      {error && <p className="vt-aviso mal">{traducirError(error)}</p>}
      {aviso && <p className={"vt-aviso " + aviso.tipo} role="status">{aviso.texto}</p>}

      <div className="vt-tarjetas">
        <div><span className="vt-k">HL pendiente</span><b>{nf1.format(tot.pendHl)}</b><small>{nf0.format(tot.pend)} cajas · {tot.skus} SKU</small></div>
        {ubicaciones && <div><span className="vt-k">Listo en BTS</span><b>{nf1.format(tot.btsHl)} HL</b><small>por traer: {nf1.format(Math.max(tot.pendHl - tot.btsHl, 0))} HL</small></div>}
        <div><span className="vt-k">Vertido</span><b>{nf1.format(tot.vertHl)} HL</b><small>{nf0.format(tot.vert)} cajas</small></div>
        <div><span className="vt-k">Avance</span><b>{Math.round(avance * 100)} %</b><small>de {nf1.format(tot.entroHl)} HL que entraron</small></div>
        <div className={abiertos.length ? "vt-mas" : ""}>
          <span className="vt-k">De más sin revisar</span><b>{nf0.format(abiertos.length)}</b>
          <small>{nf1.format(abiertos.reduce((t, v) => t + v.de_mas, 0))} cajas · {deMas.length ? <button type="button" className="reg-link" style={{ background: "none", border: 0, padding: 0, textDecoration: "underline", cursor: "pointer", color: "inherit", font: "inherit" }}
            onClick={() => { setAbrirMas(true); setTimeout(() => document.getElementById("vt-de-mas")?.scrollIntoView({ behavior: "smooth" }), 50) }}>ver</button> : "nada"}</small>
        </div>
      </div>

      <div className="vt-filtros">
        <input type="search" placeholder="Buscar SKU o nombre…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
        <Selector valor={familia} onCambiar={setFamilia} opciones={[{ valor: "", etiqueta: "Todas las familias" }, ...familias.map((f) => ({ valor: f, etiqueta: f }))]} ariaLabel="Familia" vacio="Todas las familias" />
        <label className="vt-chk"><input type="checkbox" checked={soloPend} onChange={(e) => setSoloPend(e.target.checked)} /> Solo con pendiente</label>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn" onClick={exportar}>Exportar a Excel</button>
        <Link className="btn" href="/inventario/vertimiento/tablero">Tablero</Link>
      </div>

      <div className="vt-caja" style={{ maxHeight: "70vh", overflow: "auto" }}>
        <table className="vt-tabla">
          <thead><tr>
            <th>SKU</th><th>Familia</th><th className="n">Inicial</th><th className="n">Bajas</th><th className="n">Vertido</th>
            <th className="n">Pendiente cj</th>{ubicaciones && <><th className="n">En BTS</th><th className="n">Por traer</th></>}<th className="n">Pendiente HL</th><th>Avance</th><th>De más</th>
          </tr></thead>
          <tbody>
            {filas.length === 0 && <tr><td colSpan={11} className="vt-vacio">{pendiente.length ? "Nada con esos filtros." : <>Todavía no hay inventario cargado. Empieza en <Link href="/inventario/vertimiento/cargar">Registro</Link>.</>}</td></tr>}
            {filas.map((p) => {
              const entro = p.inicial + p.bajas;
              const efectivo = p.vertido - p.de_mas;
              const pct = entro > 0 ? Math.min(1, efectivo / entro) : 0;
              return (
                <tr key={p.sku} className={p.pendiente <= 0 ? "vt-cero" : undefined}>
                  <td><span className="cod">{p.sku}</span><small>{p.descripcion}</small></td>
                  <td>{p.familia}</td>
                  <td className="n">{nf1.format(p.inicial)}</td>
                  <td className="n">{p.bajas ? `+${nf1.format(p.bajas)}` : "—"}</td>
                  <td className="n">{p.vertido ? nf1.format(p.vertido) : "—"}</td>
                  <td className="n"><b>{nf1.format(p.pendiente)}</b></td>
                  {ubicaciones && <>
                    <td className="n">{donde.get(p.sku)?.bts ? nf1.format(donde.get(p.sku)!.bts) : "—"}</td>
                    <td className="n">{donde.get(p.sku)?.fuera ? <>{nf1.format(donde.get(p.sku)!.fuera)}<small>{donde.get(p.sku)!.lugares.join(", ")}</small></> : "—"}</td>
                  </>}
                  <td className="n">{p.hl_caja == null ? "—" : nf2.format(p.pendiente * p.hl_caja)}</td>
                  <td><span className="vt-barra"><span><i style={{ width: `${pct * 100}%` }} /></span><small>{Math.round(pct * 100)}%</small></span></td>
                  <td>{p.de_mas > 0 ? <span className="vt-flag">+{nf1.format(p.de_mas)} cj{p.de_mas_abiertos ? " · abierto" : ""}</span> : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <details className="vt-caja" id="vt-de-mas" style={{ marginTop: 12 }} open={abrirMas} onToggle={(e) => setAbrirMas((e.target as HTMLDetailsElement).open)}>
        <summary style={{ padding: "14px 16px", cursor: "pointer", font: "900 16px var(--fe-titulo)" }}>
          Vertido de más · seguimiento <span className="vt-flag" style={{ marginLeft: 8 }}>{abiertos.length} abierto{abiertos.length === 1 ? "" : "s"}</span>
        </summary>
        <p style={{ margin: 0, padding: "0 16px 10px", fontSize: 12.5, color: "var(--fe-gris)" }}>Cada vez que alguien vierte más de lo que había en inventario. Queda abierto hasta que alguien lo revisa.</p>
        <table className="vt-tabla">
          <thead><tr><th>Cuándo</th><th>Quién</th><th>SKU</th><th className="n">Vertió</th><th className="n">Había</th><th className="n">De más</th><th>Motivo</th><th>Estado</th></tr></thead>
          <tbody>
            {deMas.length === 0 && <tr><td colSpan={8} className="vt-vacio">Nadie ha vertido de más.</td></tr>}
            {deMas.map((v) => (
              <tr key={v.id}>
                <td>{cuando(v.creado_en)}<small>Turno {v.turno}</small></td>
                <td>{v.quien}</td>
                <td><span className="cod">{v.sku}</span><small>{v.descripcion}</small></td>
                <td className="n">{nf1.format(v.cajas)}</td>
                <td className="n">{nf1.format(v.habia)}</td>
                <td className="n"><b style={{ color: "#8A5A00" }}>+{nf1.format(v.de_mas)}</b></td>
                <td>{v.motivo}</td>
                <td>
                  {v.revisado
                    ? <><span className="vt-est">Revisado</span><small>{v.revisor ?? ""}{v.nota_revision ? ` · ${v.nota_revision}` : ""}</small></>
                    : puedeRevisar
                      ? <button type="button" className="btn vt-mini" onClick={() => { setRevisando(v); setNota("") }}>Revisar</button>
                      : <span className="vt-est abierto">Abierto</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      {ubicaciones && (
        <details className="vt-caja" style={{ marginTop: 12 }}>
          <summary style={{ padding: "14px 16px", cursor: "pointer", font: "900 16px var(--fe-titulo)" }}>Traslados a BTS · {nf0.format(traslados.length)}</summary>
          <table className="vt-tabla">
            <thead><tr><th>Cuándo</th><th>Quién</th><th>SKU</th><th>Desde</th><th className="n">Cajas</th><th /></tr></thead>
            <tbody>
              {traslados.length === 0 && <tr><td colSpan={6} className="vt-vacio">Todavía no se ha pasado nada a BTS.</td></tr>}
              {traslados.slice(0, 1500).map((t) => (
                <tr key={t.id}>
                  <td>{cuando(t.creado_en)}<small>Turno {t.turno}</small></td>
                  <td>{t.quien}</td>
                  <td><span className="cod">{t.sku}</span><small>{t.descripcion}</small></td>
                  <td>{t.desde} → {t.hasta}</td>
                  <td className="n">{nf1.format(t.cajas)}</td>
                  <td>{puedeRevisar && <button type="button" className="vt-quitar" onClick={() => void quitarTraslado(t)}>Quitar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      <details className="vt-caja" style={{ marginTop: 12 }}>
        <summary style={{ padding: "14px 16px", cursor: "pointer", font: "900 16px var(--fe-titulo)" }}>Todos los registros de vertimiento · {nf0.format(vertidos.length)}</summary>
        <table className="vt-tabla">
          <thead><tr><th>Cuándo</th><th>Quién</th><th>SKU</th><th className="n">Cajas</th><th className="n">HL</th><th className="n">Isotanques</th><th /></tr></thead>
          <tbody>
            {vertidos.length === 0 && <tr><td colSpan={7} className="vt-vacio">Todavía no se ha registrado vertimiento.</td></tr>}
            {vertidos.slice(0, 1500).map((v) => (
              <tr key={v.id}>
                <td>{cuando(v.creado_en)}<small>Turno {v.turno}</small></td>
                <td>{v.quien}</td>
                <td><span className="cod">{v.sku}</span><small>{v.descripcion}</small></td>
                <td className="n">{nf1.format(v.cajas)}{v.de_mas > 0 && <small>+{nf1.format(v.de_mas)} de más</small>}</td>
                <td className="n">{v.hl == null ? "—" : nf2.format(v.hl)}</td>
                <td className="n">{v.isotanques ? nf1.format(v.isotanques) : "—"}</td>
                <td>{puedeRevisar && <button type="button" className="vt-quitar" onClick={() => void quitar(v)}>Quitar</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      {revisando && (
        <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="vt-rev-t" onClick={(e) => { if (e.target === e.currentTarget) setRevisando(null) }}>
          <div className="cf-caja">
            <h2 id="vt-rev-t">Revisar lo vertido de más</h2>
            <div className="cf-dice">
              <b>{revisando.quien}</b> vertió <b>{nf1.format(revisando.cajas)}</b> cajas de <b>{revisando.sku}</b> ({revisando.descripcion}) el {cuando(revisando.creado_en)};
              había <b>{nf1.format(revisando.habia)}</b>, así que fueron <b>{nf1.format(revisando.de_mas)} de más</b>. Motivo: «{revisando.motivo}».
            </div>
            <label className="cas-c" style={{ display: "grid", gap: 4, marginTop: 10 }}>
              <span>Qué se hizo (opcional)</span>
              <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={3} placeholder="Ej.: se ajustó el inventario inicial; se habló con el operario…"
                        style={{ width: "100%", padding: 10, border: "1px solid var(--fe-linea)", borderRadius: 0, font: "500 14px var(--fe-texto)", resize: "vertical" }} />
            </label>
            <div className="cf-botones">
              <button type="button" className="cf-btn plano" onClick={() => setRevisando(null)}>Cancelar</button>
              <button type="button" className="cf-btn" onClick={() => void revisar()}>Marcar revisado</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
