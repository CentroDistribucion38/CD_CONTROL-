import "../../inventario/fefo.css";
import "../recibo.css";
import { misPermisos } from "@/lib/permisos";
import { maestroRecibo } from "@/modulos/recibo/datos";
import { Falta } from "../Falta";
import { Maestro } from "./Maestro";

export const dynamic = "force-dynamic";

/** RECIBO · MAESTRO — el área de trabajo (código ↔ boom), los centros de distribución, transportadoras, placas y tipos de vehículo. */
export default async function MaestroReciboPage() {
  const [m, permisos] = await Promise.all([maestroRecibo(), misPermisos()]);
  if (m.error) return <Falta falta={m.falta} error={m.error} />;
  return (
    <div className="fe rc">
      <section className="cabeza">
        <div>
          <p className="ojo">RECIBO · MAESTRO</p>
          <h1>Maestro de recibo</h1>
          <p className="sub">El área de trabajo: cada material con su código y su boom (canasta con envase). Lo que no está aquí, el verificador lo ve en rojo.</p>
        </div>
      </section>
      <Maestro {...m} puedeEditar={permisos.puedeEditar("/recibo/maestro")} />
    </div>
  );
}
