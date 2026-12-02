"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import {
  ESTADOS, PLACA_OK, RUTAS, diaHora, limpiarPlaca, teclearPlaca, verPlaca,
  type Origen, type Placa, type TipoVerif, type TipoVh, type Viaje,
} from "@/modulos/recibo/comun";
import { estadoLlegada, guardarLlegada, type FormLlegada } from "./actions";
import { BuscaCentro } from "./BuscaCentro";

/* El CD destino casi siempre es el mismo: se recuerda el último que se usó en este equipo. */
const llaveCd = (t: TipoVerif) => (t === "recibo" ? "recibo.destino" : "despacho.origen");
const cdGuardado = (t: TipoVerif) => { try { return localStorage.getItem(llaveCd(t)) || "" } catch { return "" } };
const VACIO = (t: TipoVerif, tipo: string, cd = ""): FormLlegada =>
  ({ tipo: t, placa: "", origen: t === "despacho" ? cd : "", documento: "", transportadora: "", tipo_vh: tipo, verificador: null, destino: t === "recibo" ? cd : "" });

export function Llegadas({ tipo: tv, viajes, dias, origenes, tipos, placas, gente, puedeEditar }: {
  tipo: TipoVerif; viajes: Viaje[]; dias: number; origenes: Origen[]; tipos: TipoVh[]; placas: Placa[];
  gente: { id: string; nombre: string }[]; puedeEditar: boolean;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const [pend, start] = useTransition();
  const tipoBase = tipos.find((t) => t.activo)?.clave ?? "sider";
  const [f, setF] = useState<FormLlegada>(VACIO(tv, tipoBase));
  useEffect(() => {
    const d = cdGuardado(tv);
    if (d) setF((x: FormLlegada) => (tv === "recibo" ? (x.destino ? x : { ...x, destino: d }) : (x.origen ? x : { ...x, origen: d })));
  }, [tv]);
  const poner = (c: Partial<FormLlegada>) => setF((x) => ({ ...x, ...c }));
  const conocida = placas.find((p) => p.placa === limpiarPlaca(f.placa));

  /* La placa conocida trae su tipo de vehículo. */
  const cambiarPlaca = (t: string) => {
    const placa = teclearPlaca(t);
    const p = PLACA_OK.test(placa) ? placas.find((x) => x.placa === placa) : undefined;
    poner({ placa, ...(p?.tipo_vh ? { tipo_vh: p.tipo_vh } : {}) });
  };

  const cargar = () => start(async () => {
    const r = await guardarLlegada(f);
    if (r.error) { avisar.mal(r.error); return }
    avisar.bien(f.id ? `${verPlaca(limpiarPlaca(f.placa))} actualizado.` : `${verPlaca(limpiarPlaca(f.placa))} cargado: ya le aparece al verificador de ${tv}.`);
    const cd = (tv === "recibo" ? f.destino : f.origen) ?? "";
    try { if (cd) localStorage.setItem(llaveCd(tv), cd) } catch { /* sin almacenamiento */ }
    setF(VACIO(tv, tipoBase, cd)); router.refresh();
  });
  const editar = (v: Viaje) => {
    setF({ id: v.id, tipo: tv, placa: v.placa, origen: v.origen, documento: v.documento, transportadora: v.transportadora ?? "", tipo_vh: v.tipo_vh, verificador: v.verificador, destino: v.destino ?? "" });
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
  const falta = !PLACA_OK.test(limpiarPlaca(f.placa)) ? "La placa son 3 letras y 3 números." : !f.origen ? "Escoge el origen." : tv === "despacho" && !f.destino ? "Escoge el destino." : !/^\d{6,12}$/.test(f.documento.replace(/\s/g, "")) ? "Escribe el documento." : null;

  return (
    <>
      {avisos}{dialogo}
      {puedeEditar && (
        <section className="rc-form" aria-label={f.id ? "Corregir camión" : "Cargar camión"}>
          <label><span className="lbl">Placa</span>
            {/* SE ESCRIBE COMPLETA, sin lista: 3 letras y 3 números. Si ya vino antes, trae solo su tipo de vehículo. */}
            <input value={f.placa} onChange={(e) => cambiarPlaca(e.target.value)} placeholder="ABC123" autoCapitalize="characters" autoComplete="off" maxLength={6} className="mono" aria-describedby="rc-placa-ayuda" />
            <span className="ayuda" id="rc-placa-ayuda">{!f.placa ? "3 letras y 3 números" : !PLACA_OK.test(f.placa) ? "faltan " + (6 - f.placa.length) + (f.placa.length < 3 ? " (letras y números)" : " números") : conocida ? "placa conocida" : "placa nueva"}</span>
          </label>
          <div><span className="lbl">CD origen</span>
            <BuscaCentro valor={f.origen} centros={origenes} etiqueta="CD origen" onCambio={(c) => poner({ origen: c })} /><span className="ayuda" /></div>
          <div><span className="lbl">CD destino</span>
            <BuscaCentro valor={f.destino ?? ""} centros={origenes} etiqueta="CD destino" onCambio={(c) => poner({ destino: c })} /><span className="ayuda" /></div>
          <label><span className="lbl">No. documento</span>
            <input value={f.documento} onChange={(e) => poner({ documento: e.target.value.replace(/\D/g, "").slice(0, 12) })} inputMode="numeric" placeholder="8921773764" className="mono" />
            <span className="ayuda" /></label>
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
            <span className="ayuda">{f.id ? <button type="button" className="rc-lnk" onClick={() => { setF(VACIO(tv, tipoBase, cdGuardado(tv))) }}>cancelar</button> : ""}</span>
          </div>
        </section>
      )}

      <div className="rc-filtro" role="group" aria-label="Desde cuándo">
        {[1, 7, 30].map((d) => <button key={d} type="button" aria-pressed={dias === d} onClick={() => router.push(d === 1 ? RUTAS[tv].torre : `${RUTAS[tv].torre}?dias=${d}`)}>{d === 1 ? "Hoy" : `${d} días`}</button>)}
        <small style={{ marginLeft: "auto", color: "var(--fe-gris)" }}>{viajes.length} camion{viajes.length === 1 ? "" : "es"} · los abiertos salen siempre</small>
      </div>

      {viajes.length === 0 ? <p className="rc-vacio">No hay camiones en este rango.</p> : (
        <div className="rc-scroll">
          <table className="rc-t">
            <thead><tr><th>{tv === "recibo" ? "Llegó" : "Cargado"}</th><th>Placa</th><th>{tv === "recibo" ? "Origen" : "Destino"}</th><th>Documento</th><th>Verificador</th><th>Estado</th><th>Estibas</th><th /></tr></thead>
            <tbody>
              {viajes.map((v) => (
                <tr key={v.id} className={v.estado === "anulado" ? "off" : ""}>
                  <td>{diaHora(v.llego_en)}</td>
                  <td className="mono"><b>{verPlaca(v.placa)}</b></td>
                  <td>{nomOrigen(tv === "recibo" ? v.origen : (v.destino ?? ""))}</td>
                  <td className="mono">{v.documento}</td>
                  <td>{v.verificador_nombre || (v.verificador ? gente.find((g) => g.id === v.verificador)?.nombre : null) || "—"}</td>
                  <td><span className={"rc-e " + (v.estado === "cerrado" && v.novedades ? "mal" : v.estado)}>{v.estado === "cerrado" && v.novedades ? `Con novedad · ${v.novedades}` : ESTADOS[v.estado]}</span></td>
                  <td>{v.estibas ? `${v.estibas} / ${4 * v.columnas}` : "—"}</td>
                  <td><div className="acc">
                    <Link href={`${RUTAS[tv].base}/${v.id}`} prefetch={false}>Ver</Link>
                    {v.estibas ? <a href={`${RUTAS[tv].base}/${v.id}/imprimir`} target="_blank" rel="noopener">Imprimir</a> : null}
                    {puedeEditar && v.estado !== "anulado" && <button type="button" onClick={() => editar(v)}>Editar</button>}
                    {puedeEditar && (v.estado === "cerrado" || v.estado === "facturado") && <button type="button" onClick={() => accion(v, "reabrir")}>Reabrir</button>}
                    {puedeEditar && v.estado !== "anulado" && v.estado !== "cerrado" && v.estado !== "facturado" && (v.estibas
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
