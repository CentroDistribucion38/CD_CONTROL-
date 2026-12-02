import "../../inventario/fefo.css";
import "../recibo.css";
import { misPermisos } from "@/lib/permisos";
import { maestroRecibo, verificadores, viajesRecibo } from "@/modulos/recibo/datos";
import { Falta } from "../Falta";
import { Llegadas } from "./Llegadas";

export const dynamic = "force-dynamic";
const DIAS = [1, 7, 30];

/**
 * RECIBO · TORRE DE CONTROL — carga el camión que llega (placa, CD origen, documento, transportadora, tipo de
 * vehículo y, si quiere, a quién le toca verificarlo). Al verificador le aparece de una en su lista.
 */
export default async function LlegadasPage({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  const sp = await searchParams;
  const dias = DIAS.includes(Number(sp.dias)) ? Number(sp.dias) : 1;
  const desde = new Date(Date.now() - dias * 86400_000).toISOString();
  const [d, m, gente, permisos] = await Promise.all([viajesRecibo(desde), maestroRecibo(), verificadores(), misPermisos()]);
  if (d.error || m.error) return <Falta falta={d.falta || m.falta} error={d.error ?? m.error} />;
  return (
    <div className="fe rc">
      <section className="cabeza">
        <div>
          <p className="ojo">RECIBO · TORRE DE CONTROL</p>
          <h1>Camiones que llegan</h1>
          <p className="sub">Carga el camión al llegar. El verificador solo escoge la placa en su celular y llena el camión.</p>
        </div>
      </section>
      <Llegadas viajes={d.viajes} dias={dias} origenes={m.origenes} transportadoras={m.transportadoras} tipos={m.tipos}
        placas={m.placas} gente={gente} puedeEditar={permisos.puedeEditar("/recibo/llegadas")} />
    </div>
  );
}
