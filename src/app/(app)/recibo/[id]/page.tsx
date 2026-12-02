import "../../inventario/fefo.css";
import "../recibo.css";
import { notFound } from "next/navigation";
import { misPermisos } from "@/lib/permisos";
import { fotosRecibo, maestroRecibo, viajeConEstibas } from "@/modulos/recibo/datos";
import { Falta } from "../Falta";
import { Camion } from "./Camion";

export const dynamic = "force-dynamic";

/** RECIBO · EL CAMIÓN — el verificador llena las estibas del sider (o del vehículo que sea). */
export default async function CamionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [d, m, permisos, f] = await Promise.all([viajeConEstibas(id), maestroRecibo(), misPermisos(), fotosRecibo(id)]);
  if (d.error || m.error) return <Falta falta={d.falta || m.falta} error={d.error ?? m.error} />;
  if (!d.viaje) notFound();
  const origen = m.origenes.find((o) => o.codigo === d.viaje!.origen);
  return (
    <div className="fe rc">
      <Camion
        viaje={d.viaje} estibasIniciales={d.estibas} materiales={m.materiales.filter((x) => x.activo)}
        origenNombre={origen ? `${origen.codigo} · ${origen.nombre}` : d.viaje.origen}
        tipoNombre={m.tipos.find((t) => t.clave === d.viaje!.tipo_vh)?.nombre ?? d.viaje.tipo_vh}
        puedeEditar={permisos.puedeEditar("/recibo")} fotos={f.fotos} faltaFotos={f.falta}
      />
    </div>
  );
}
