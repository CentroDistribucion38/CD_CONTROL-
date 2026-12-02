"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ESTADOS, RUTAS, hora, limpiarPlaca, plano, verPlaca, type TipoVerif, type Viaje } from "@/modulos/recibo/comun";

/** Una tarjeta por placa: grande para el dedo, con origen, documento y cuánto lleva. */
function Tarjeta({ v, yo, tipo }: { v: Viaje; yo: string | null; tipo: TipoVerif }) {
  const total = 4 * v.columnas;
  const pct = Math.min(100, Math.round(((v.estibas ?? 0) / total) * 100));
  const mio = !!yo && v.verificador === yo && v.estado !== "cerrado";
  return (
    <Link href={`${RUTAS[tipo].base}/${v.id}`} className={"rc-pl" + (mio ? " mio" : "")} prefetch={false}>
      <span className="p mono">{verPlaca(v.placa)}</span>
      <span className={"rc-e " + (v.estado === "cerrado" && v.novedades ? "mal" : v.estado)}>
        {v.estado === "verificando" ? `Verificando ${v.estibas}/${total}` : v.estado === "cerrado" && v.novedades ? `Con novedad · ${v.novedades}` : ESTADOS[v.estado]}
      </span>
      <span className="d">{v.origen}{v.destino ? ` → ${v.destino}` : ""} · doc. <span className="mono">{v.documento}</span> · llegó {hora(v.llego_en)}
        {mio ? " · asignado a ti" : v.verificador_nombre ? ` · ${v.verificador_nombre}` : ""}</span>
      {v.estado === "verificando" && <span className="bar"><i style={{ width: `${pct}%` }} /></span>}
    </Link>
  );
}

export function Verificar({ tipo, viajes, yo, puedeEditar }: { tipo: TipoVerif; viajes: Viaje[]; yo: string | null; puedeEditar: boolean }) {
  const [busca, setBusca] = useState("");
  const q = limpiarPlaca(busca) || plano(busca);
  const ok = (v: Viaje) => !q || v.placa.includes(q) || v.documento.includes(q) || plano(v.origen).includes(plano(busca));
  const abiertos = useMemo(() => viajes.filter((v) => v.estado === "por_verificar" || v.estado === "verificando")
    .sort((a, b) => Number(b.verificador === yo) - Number(a.verificador === yo) || (a.llego_en < b.llego_en ? -1 : 1)), [viajes, yo]);
  const cerrados = viajes.filter((v) => v.estado === "cerrado" || v.estado === "facturado");
  const lista = abiertos.filter(ok);
  return (
    <>
      <label className="rc-busca"><span className="lbl">Buscar</span>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Placa o documento" inputMode="search" autoCapitalize="characters" /></label>
      {!puedeEditar && <p className="rc-vacio">Puedes ver los camiones, pero no verificar: pide «{tipo === "recibo" ? "Recibo" : "Despacho"} › Verificar» en editar.</p>}
      {lista.length ? <div className="rc-placas">{lista.map((v) => <Tarjeta key={v.id} v={v} yo={yo} tipo={tipo} />)}</div>
        : <p className="rc-vacio">{busca ? "Ninguna placa con eso." : "No hay camiones por verificar. Cuando la torre de control cargue uno, aparece aquí."}</p>}
      {cerrados.length > 0 && (
        <details className="rc-mas">
          <summary>Verificados <small>{cerrados.length} en las últimas 36 horas</small></summary>
          <div className="rc-placas">{cerrados.filter(ok).map((v) => <Tarjeta key={v.id} v={v} yo={yo} tipo={tipo} />)}</div>
        </details>
      )}
    </>
  );
}
