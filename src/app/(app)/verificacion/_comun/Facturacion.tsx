"use client";

/**
 * DESPACHO · FACTURACIÓN — «Verificación con factura» del formato de papel: el facturador toma el camión que el
 * verificador cerró, lo compara con la factura (# cajas, destino, CNT, SKU), escribe el número de factura y valida.
 * Lo que no cuadra se explica en la observación (sin ella no deja validar con un chequeo en «no»).
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { RUTAS, diaHora, nf, verPlaca, type Chequeo, type Viaje } from "@/modulos/recibo/comun";
import type { LineaSku } from "@/modulos/recibo/datos";
import { facturar } from "./actions";

type V = Viaje & { destino_nombre: string; resumen: LineaSku[] };
const CHEQUEOS: [keyof Chequeo, string][] = [["cajas", "Cajas"], ["destino", "Destino"], ["cnt", "CNT"], ["sku", "SKU"]];
const fv = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

function Tarjeta({ v, puedeEditar }: { v: V; puedeEditar: boolean }) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pend, start] = useTransition();
  const [factura, setFactura] = useState(v.factura ?? "");
  const [ch, setCh] = useState<Chequeo>(v.factura_chequeo ?? { cajas: true, destino: true, cnt: true, sku: true });
  const [obs, setObs] = useState(v.factura_obs ?? "");
  const cajas = v.resumen.reduce((a, l) => a + l.cajas, 0);
  const todo = ch.cajas && ch.destino && ch.cnt && ch.sku;
  const falta = !/^[A-Za-z0-9-]{4,20}$/.test(factura.replace(/\s/g, "")) ? "Escribe el número de la factura." : !todo && !obs.trim() ? "Explica en la observación lo que no cuadra." : null;
  const validar = () => start(async () => {
    const r = await facturar(v.id, { factura, chequeo: ch, obs });
    if (r.error) { avisar.mal(r.error); return }
    avisar.bien(`${verPlaca(v.placa)} validado con la factura ${factura}.`); router.refresh();
  });
  return (
    <article className="rc-fac">
      {avisos}
      <header>
        <b className="mono">{verPlaca(v.placa)}</b>
        <span>{v.destino_nombre || "—"}</span>
        <span className="mono">Doc. {v.documento}</span>
        <small>Cerrado {v.cerrado_en ? diaHora(v.cerrado_en) : "—"}{v.verificador_nombre ? ` · ${v.verificador_nombre}` : ""}</small>
      </header>
      <div className="rc-scroll">
        <table className="rc-t">
          <thead><tr><th>SKU · producto</th><th>Est.</th><th>Cajas</th><th>FV</th></tr></thead>
          <tbody>
            {v.resumen.map((l) => <tr key={l.codigo}><td className="rc-sku"><b className="mono">{l.codigo}</b><small>{l.descripcion}</small></td><td>{l.estibas}</td><td><b>{nf.format(l.cajas)}</b></td><td className="mono">{fv(l.vence)}</td></tr>)}
            {!v.resumen.length && <tr><td colSpan={4} className="rc-vacio">Sin estibas.</td></tr>}
          </tbody>
          <tfoot><tr><td className="rc-sku">Total<small>madera {v.estibas_madera ?? "—"} · PT/ERR {v.estibas_pt ?? "—"}</small></td><td>{v.resumen.reduce((a, l) => a + l.estibas, 0)}</td><td><b>{nf.format(cajas)}</b></td><td /></tr></tfoot>
        </table>
      </div>
      {puedeEditar ? (
        <div className="rc-fac-form">
          <label><span className="lbl">No. factura</span>
            <input className="mono" value={factura} onChange={(e) => setFactura(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20))} placeholder="FE123456" autoCapitalize="characters" /></label>
          <div role="group" aria-label="Coincide con la factura" className="rc-chq">
            {CHEQUEOS.map(([k, t]) => (
              <button key={k} type="button" aria-pressed={ch[k]} className={ch[k] ? "si" : "no"} onClick={() => setCh({ ...ch, [k]: !ch[k] })}>
                <span aria-hidden>{ch[k] ? "✓" : "✕"}</span>{t}
              </button>
            ))}
          </div>
          <label className="ancho"><span className="lbl">Observación facturador{todo ? "" : " (obligatoria)"}</span>
            <textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value.slice(0, 500))} placeholder={todo ? "Opcional" : "¿Qué no cuadra con la factura?"} /></label>
          <div className="ancho rc-fac-acc">
            <a href={`${RUTAS.despacho.base}/${v.id}/imprimir`} target="_blank" rel="noopener" className="rc-lnk">Imprimir formato</a>
            <button type="button" className="rc-btn" disabled={pend || !!falta} title={falta ?? undefined} onClick={validar}>
              {pend ? "Guardando…" : v.estado === "facturado" ? "Guardar cambios" : "Validar con factura"}</button>
          </div>
        </div>
      ) : <p className="rc-vacio">Solo lectura.</p>}
    </article>
  );
}

export function Facturacion({ viajes, dias, puedeEditar }: { viajes: V[]; dias: number; puedeEditar: boolean }) {
  const router = useRouter();
  const pendientes = viajes.filter((v) => v.estado === "cerrado");
  const hechos = viajes.filter((v) => v.estado === "facturado");
  return (
    <>
      {pendientes.length === 0
        ? <p className="rc-vacio">No hay camiones por facturar. Aparecen aquí cuando el verificador cierra el despacho.</p>
        : pendientes.map((v) => <Tarjeta key={v.id} v={v} puedeEditar={puedeEditar} />)}

      <details className="rc-plegable">
        <summary>Ya validados ({hechos.length})</summary>
        <div className="rc-filtro" role="group" aria-label="Desde cuándo">
          {[1, 7, 30].map((d) => <button key={d} type="button" aria-pressed={dias === d} onClick={() => router.push(d === 1 ? RUTAS.despacho.factura : `${RUTAS.despacho.factura}?dias=${d}`)}>{d === 1 ? "Hoy" : `${d} días`}</button>)}
        </div>
        {hechos.length === 0 ? <p className="rc-vacio">Nada validado en este rango.</p> : (
          <div className="rc-scroll">
            <table className="rc-t">
              <thead><tr><th>Placa</th><th>Destino</th><th>Factura</th><th>Coincide</th><th>Validó</th><th /></tr></thead>
              <tbody>
                {hechos.map((v) => {
                  const c = v.factura_chequeo;
                  const ok = c && c.cajas && c.destino && c.cnt && c.sku;
                  return (
                    <tr key={v.id}>
                      <td className="mono"><b>{verPlaca(v.placa)}</b></td><td>{v.destino_nombre}</td><td className="mono">{v.factura}</td>
                      <td><span className={"rc-e " + (ok ? "cerrado" : "mal")}>{ok ? "Todo" : CHEQUEOS.filter(([k]) => c && !c[k]).map(([, t]) => t).join(", ") + " no"}</span></td>
                      <td>{v.facturador_nombre ?? "—"}{v.facturado_en ? ` · ${diaHora(v.facturado_en)}` : ""}</td>
                      <td><div className="acc"><Link href={`${RUTAS.despacho.base}/${v.id}`} prefetch={false}>Ver</Link>
                        <a href={`${RUTAS.despacho.base}/${v.id}/imprimir`} target="_blank" rel="noopener">Imprimir</a></div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </>
  );
}
