"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import {
  ESTADOS, diaHora, limpiarPlaca, verPlaca,
  type Origen, type Placa, type TipoVh, type Transportadora, type Viaje,
} from "@/modulos/recibo/comun";
import { estadoLlegada, guardarLlegada, type FormLlegada } from "../actions";

/* El CD destino casi siempre es el mismo: se recuerda el último que se usó en este equipo. */
const destinoGuardado = () => { try { return localStorage.getItem("recibo.destino") || "" } catch { return "" } };
const VACIO = (tipo: string, destino = ""): FormLlegada => ({ placa: "", origen: "", documento: "", transportadora: "", tipo_vh: tipo, verificador: null, destino });

export function Llegadas({ viajes, dias, origenes, transportadoras, tipos, placas, gente, puedeEditar }: {
  viajes: Viaje[]; dias: number; origenes: Origen[]; transportadoras: Transportadora[]; tipos: TipoVh[]; placas: Placa[];
  gente: { id: string; nombre: string }[]; puedeEditar: boolean;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const [pend, start] = useTransition();
  const tipoBase = tipos.find((t) => t.activo)?.clave ?? "sider";
  const [f, setF] = useState<FormLlegada>(VACIO(tipoBase));
  useEffect(() => { const d = destinoGuardado(); if (d) setF((x) => (x.destino ? x : { ...x, destino: d })) }, []);
  const [otra, setOtra] = useState(false);
  const poner = (c: Partial<FormLlegada>) => setF((x) => ({ ...x, ...c }));
  const conocida = placas.find((p) => p.placa === limpiarPlaca(f.placa));

  /* La placa conocida trae su transportadora y su tipo de vehículo. */
  const cambiarPlaca = (t: string) => {
    const p = placas.find((x) => x.placa === limpiarPlaca(t));
    poner({ placa: t.toUpperCase(), ...(p ? { transportadora: p.transportadora ?? "", tipo_vh: p.tipo_vh ?? f.tipo_vh } : {}) });
    if (p?.transportadora) setOtra(false);
  };

  const cargar = () => start(async () => {
    const r = await guardarLlegada(f);
    if (r.error) { avisar.mal(r.error); return }
    avisar.bien(f.id ? `${verPlaca(limpiarPlaca(f.placa))} actualizado.` : `${verPlaca(limpiarPlaca(f.placa))} cargado: ya le aparece al verificador.`);
    try { if (f.destino) localStorage.setItem("recibo.destino", f.destino) } catch { /* sin almacenamiento */ }
    setF(VACIO(tipoBase, f.destino ?? "")); setOtra(false); router.refresh();
  });
  const editar = (v: Viaje) => {
    setF({ id: v.id, placa: v.placa, origen: v.origen, documento: v.documento, transportadora: v.transportadora ?? "", tipo_vh: v.tipo_vh, verificador: v.verificador, destino: v.destino ?? "" });
    setOtra(!!v.transportadora && !transportadoras.some((t) => t.nombre === v.transportadora));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const accion = async (v: Viaje, a: "anular" | "reabrir" | "eliminar") => {
    const txt = { anular: ["Anular", "Deja de salirle al verificador. Lo verificado se conserva."], reabrir: ["Volver a abrir", "El verificador podrá corregir sus estibas."], eliminar: ["Eliminar", "Se borra: fue cargado por error y no tiene nada verificado."] }[a];
    if (!(await pedir({ titulo: `¿${txt[0]} ${verPlaca(v.placa)}?`, dice: txt[1], confirmar: txt[0], peligro: a !== "reabrir" }))) return;
    start(async () => {
      const r = await estadoLlegada(v.id, a);
      if (r.error) { avisar.mal(r.error); return }
      avisar.bien(`${verPlaca(v.placa)}: ${a === "anular" ? "anulado" : a === "reabrir" ? "abierto otra vez" : "eliminado"}.`); router.refresh();
    });
  };
  const nomOrigen = (c: string) => { const o = origenes.find((x) => x.codigo === c); return o ? `${o.codigo} · ${o.nombre}` : c };
  const falta = limpiarPlaca(f.placa).length < 5 ? "Escribe la placa." : !f.origen ? "Escoge el origen." : !/^\d{6,12}$/.test(f.documento.replace(/\s/g, "")) ? "Escribe el documento." : null;

  return (
    <>
      {avisos}{dialogo}
      {puedeEditar && (
        <section className="rc-form" aria-label={f.id ? "Corregir camión" : "Cargar camión"}>
          <label><span className="lbl">Placa</span>
            <input value={f.placa} onChange={(e) => cambiarPlaca(e.target.value)} list="rc-placas" placeholder="XKE636" autoCapitalize="characters" className="mono" />
            <span className="ayuda">{conocida ? (conocida.transportadora ? `${conocida.transportadora} (de la placa)` : "placa conocida") : f.placa ? "placa nueva: se guarda" : ""}</span>
            <datalist id="rc-placas">{placas.filter((p) => p.activo).map((p) => <option key={p.placa} value={p.placa}>{p.transportadora ?? ""}</option>)}</datalist>
          </label>
          <label><span className="lbl">CD origen</span>
            <select value={f.origen} onChange={(e) => poner({ origen: e.target.value })}>
              <option value="">— escoge —</option>
              {origenes.filter((o) => o.activo || o.codigo === f.origen).map((o) => <option key={o.codigo} value={o.codigo}>{o.codigo} · {o.nombre}</option>)}
            </select><span className="ayuda" /></label>
          <label><span className="lbl">CD destino</span>
            <select value={f.destino ?? ""} onChange={(e) => poner({ destino: e.target.value })}>
              <option value="">— escoge —</option>
              {origenes.filter((o) => o.activo || o.codigo === f.destino).map((o) => <option key={o.codigo} value={o.codigo}>{o.codigo} · {o.nombre}</option>)}
            </select><span className="ayuda" /></label>
          <label><span className="lbl">No. documento</span>
            <input value={f.documento} onChange={(e) => poner({ documento: e.target.value.replace(/\D/g, "").slice(0, 12) })} inputMode="numeric" placeholder="8921773764" className="mono" />
            <span className="ayuda" /></label>
          <label><span className="lbl">Transportadora</span>
            {otra ? <input value={f.transportadora ?? ""} onChange={(e) => poner({ transportadora: e.target.value })} placeholder="Nombre de la transportadora" autoFocus />
              : <select value={f.transportadora ?? ""} onChange={(e) => { if (e.target.value === "__otra") { setOtra(true); poner({ transportadora: "" }) } else poner({ transportadora: e.target.value }) }}>
                  <option value="">— escoge —</option>
                  {transportadoras.filter((t) => t.activo || t.nombre === f.transportadora).map((t) => <option key={t.nombre} value={t.nombre}>{t.nombre}</option>)}
                  <option value="__otra">Otra…</option>
                </select>}
            <span className="ayuda">{otra ? "se guarda para la próxima" : ""}</span></label>
          <label><span className="lbl">Vehículo</span>
            <select value={f.tipo_vh} onChange={(e) => poner({ tipo_vh: e.target.value })}>
              {tipos.filter((t) => t.activo || t.clave === f.tipo_vh).map((t) => <option key={t.clave} value={t.clave}>{t.nombre}</option>)}
            </select><span className="ayuda" /></label>
          <label><span className="lbl">Verificador</span>
            <select value={f.verificador ?? ""} onChange={(e) => poner({ verificador: e.target.value || null })}>
              <option value="">Cualquiera</option>
              {gente.map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
            </select><span className="ayuda" /></label>
          <div>
            <button type="button" className="rc-btn" disabled={pend || !!falta} title={falta ?? undefined} onClick={cargar}>{pend ? "Guardando…" : f.id ? "Guardar" : "+ Cargar"}</button>
            <span className="ayuda">{f.id ? <button type="button" className="rc-lnk" onClick={() => { setF(VACIO(tipoBase, destinoGuardado())); setOtra(false) }}>cancelar</button> : ""}</span>
          </div>
        </section>
      )}

      <div className="rc-filtro" role="group" aria-label="Desde cuándo">
        {[1, 7, 30].map((d) => <button key={d} type="button" aria-pressed={dias === d} onClick={() => router.push(d === 1 ? "/recibo/llegadas" : `/recibo/llegadas?dias=${d}`)}>{d === 1 ? "Hoy" : `${d} días`}</button>)}
        <small style={{ marginLeft: "auto", color: "var(--fe-gris)" }}>{viajes.length} camion{viajes.length === 1 ? "" : "es"} · los abiertos salen siempre</small>
      </div>

      {viajes.length === 0 ? <p className="rc-vacio">No hay camiones en este rango.</p> : (
        <div className="rc-scroll">
          <table className="rc-t">
            <thead><tr><th>Llegó</th><th>Placa</th><th>Origen</th><th>Documento</th><th>Transportadora</th><th>Verificador</th><th>Estado</th><th>Estibas</th><th /></tr></thead>
            <tbody>
              {viajes.map((v) => (
                <tr key={v.id} className={v.estado === "anulado" ? "off" : ""}>
                  <td>{diaHora(v.llego_en)}</td>
                  <td className="mono"><b>{verPlaca(v.placa)}</b></td>
                  <td>{nomOrigen(v.origen)}</td>
                  <td className="mono">{v.documento}</td>
                  <td>{v.transportadora || "—"}</td>
                  <td>{v.verificador_nombre || (v.verificador ? gente.find((g) => g.id === v.verificador)?.nombre : null) || "—"}</td>
                  <td><span className={"rc-e " + (v.estado === "cerrado" && v.novedades ? "mal" : v.estado)}>{v.estado === "cerrado" && v.novedades ? `Con novedad · ${v.novedades}` : ESTADOS[v.estado]}</span></td>
                  <td>{v.estibas ? `${v.estibas} / ${4 * v.columnas}` : "—"}</td>
                  <td><div className="acc">
                    <Link href={`/recibo/${v.id}`} prefetch={false}>Ver</Link>
                    {v.estibas ? <a href={`/recibo/${v.id}/imprimir`} target="_blank" rel="noopener">Imprimir</a> : null}
                    {puedeEditar && v.estado !== "anulado" && <button type="button" onClick={() => editar(v)}>Editar</button>}
                    {puedeEditar && v.estado === "cerrado" && <button type="button" onClick={() => accion(v, "reabrir")}>Reabrir</button>}
                    {puedeEditar && v.estado !== "anulado" && v.estado !== "cerrado" && (v.estibas
                      ? <button type="button" className="peligro" onClick={() => accion(v, "anular")}>Anular</button>
                      : <button type="button" className="peligro" onClick={() => accion(v, "eliminar")}>Eliminar</button>)}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
