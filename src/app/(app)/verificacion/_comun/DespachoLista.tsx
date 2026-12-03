"use client";

/**
 * DESPACHO · VERIFICAR — el verificador escribe la placa, escoge el destino (el origen es el CD: Barranquilla por
 * defecto) y entra directo al formato. Abajo, los camiones abiertos para seguirlos y los ya cerrados de hoy.
 */
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { ESTADOS, PLACA_OK, RUTAS, hora, limpiarPlaca, nf, teclearPlaca, verPlaca, type Origen, type Viaje } from "@/modulos/recibo/comun";
import { crearDespacho } from "./actions";
import { BuscaCentro } from "./BuscaCentro";

const LLAVE_ORIGEN = "despacho.origen";

export function DespachoLista({ viajes, origenes, puedeEditar }: { viajes: Viaje[]; origenes: Origen[]; puedeEditar: boolean }) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pend, start] = useTransition();
  const [placa, setPlaca] = useState("");
  const [destino, setDestino] = useState("");
  const [origen, setOrigen] = useState("AG01");
  const [cambiarOrigen, setCambiarOrigen] = useState(false);
  useEffect(() => { try { const o = localStorage.getItem(LLAVE_ORIGEN); if (o) setOrigen(o) } catch { /* sin almacenamiento */ } }, []);

  const p = limpiarPlaca(placa);
  const falta = !PLACA_OK.test(p) ? "La placa son 3 letras y 3 números." : !destino ? "Escoge el destino." : null;
  const empezar = () => start(async () => {
    const r = await crearDespacho({ placa: p, origen, destino });
    if (r.error) { avisar.mal(r.error); return }
    try { localStorage.setItem(LLAVE_ORIGEN, origen) } catch { /* sin almacenamiento */ }
    if ("seguia" in r && r.seguia) avisar.bien(`${verPlaca(p)} ya estaba abierto: sigues donde ibas.`);
    router.push(`${RUTAS.despacho.base}/${r.id}`);
  });
  const nomCd = (c: string | null) => { const o = origenes.find((x) => x.codigo === c); return o ? `${o.codigo} · ${o.nombre}` : c ?? "—" };
  const abiertos = viajes.filter((v) => v.estado === "por_verificar" || v.estado === "verificando");
  const cerrados = viajes.filter((v) => v.estado === "cerrado" || v.estado === "facturado");
  const cajas = (v: Viaje) => (v.lineas ?? []).reduce((a, l) => a + (Number(l.cajas) || 0), 0);

  return (
    <div className="dp">
      {avisos}
      {puedeEditar ? (
        <section className="dp-nuevo" aria-label="Nuevo despacho">
          <label><span className="lbl">Placa</span>
            <input value={placa} onChange={(e) => setPlaca(teclearPlaca(e.target.value))} placeholder="ABC123" maxLength={6}
              autoCapitalize="characters" autoComplete="off" className="mono" /></label>
          <div><span className="lbl">Destino</span><BuscaCentro valor={destino} centros={origenes} etiqueta="Destino" onCambio={setDestino} /></div>
          <div className="org"><span className="lbl">Origen</span>
            {cambiarOrigen ? <BuscaCentro valor={origen} centros={origenes} etiqueta="Origen" onCambio={(c) => { setOrigen(c); setCambiarOrigen(false) }} />
              : <button type="button" className="dp-org" onClick={() => setCambiarOrigen(true)} title="Cambiar el origen">{nomCd(origen)} <small>cambiar</small></button>}
          </div>
          <button type="button" className="rc-btn" disabled={pend || !!falta} title={falta ?? undefined} onClick={empezar}>{pend ? "Abriendo…" : "Empezar verificación"}</button>
        </section>
      ) : <p className="rc-vacio">Tu rol puede ver los despachos pero no verificarlos (Despacho › Verificar en editar).</p>}

      <h2 className="dp-h">En verificación <small>{abiertos.length}</small></h2>
      {abiertos.length === 0 ? <p className="rc-vacio">No hay camiones a medias.</p> : (
        <div className="dp-tarjetas">
          {abiertos.map((v) => (
            <Link key={v.id} href={`${RUTAS.despacho.base}/${v.id}`} prefetch={false} className="dp-tarjeta">
              <b className="mono">{verPlaca(v.placa)}</b><span>{nomCd(v.destino)}</span>
              <small>{(v.lineas ?? []).filter((l) => l.sku).length} SKU · {nf.format(cajas(v))} cajas · desde {hora(v.iniciado_en ?? v.llego_en)}{v.verificador_nombre ? ` · ${v.verificador_nombre}` : ""}</small>
            </Link>
          ))}
        </div>
      )}

      <details className="rc-plegable">
        <summary>Cerrados ({cerrados.length})</summary>
        {cerrados.length === 0 ? <p className="rc-vacio">Nada cerrado en este rango.</p> : (
          <div className="rc-scroll">
            <table className="rc-t">
              <thead><tr><th>Placa</th><th>Destino</th><th>Cajas</th><th>Estado</th><th /></tr></thead>
              <tbody>
                {cerrados.map((v) => (
                  <tr key={v.id}>
                    <td className="mono"><b>{verPlaca(v.placa)}</b></td><td>{nomCd(v.destino)}</td><td>{nf.format(cajas(v))}</td>
                    <td><span className={"rc-e " + v.estado}>{ESTADOS[v.estado]}</span></td>
                    <td><div className="acc"><Link href={`${RUTAS.despacho.base}/${v.id}`} prefetch={false}>Ver</Link>
                      <a href={`${RUTAS.despacho.base}/${v.id}/imprimir`} target="_blank" rel="noopener">Imprimir</a></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </div>
  );
}
