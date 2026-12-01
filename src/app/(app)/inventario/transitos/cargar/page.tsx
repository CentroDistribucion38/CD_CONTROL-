import { misPermisos } from "@/lib/permisos";
import { contarTr, leerCargas } from "@/modulos/transitos/datos";
import "../../fefo.css";
import "../transitos.css";
import { FaltaSql } from "../FaltaSql";
import { Cargar } from "./Cargar";

export const dynamic = "force-dynamic";

/** INVENTARIO · TRÁNSITOS · CARGAR — ZLTIC (reemplaza), ZCR1 (acumula) y ZEXI (reemplaza). */
export default async function CargarTransitosPage() {
  const [permisos, actuales, cargas] = await Promise.all([misPermisos(), contarTr(), leerCargas()]);
  if (actuales.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS · CARGAR" />;
  return (
    <div className="fe tr">
      <Cargar cargas={cargas} actuales={actuales} puedeEditar={permisos.puedeEditar("/inventario/transitos/cargar")} />
    </div>
  );
}
