import { misPermisos } from "@/lib/permisos";
import { contarTr, leerCargas, leerEntregasZltic, leerParaT1 } from "@/modulos/transitos/datos";
import "../../fefo.css";
import "../transitos.css";
import { FaltaSql } from "../FaltaSql";
import { Cargar } from "./Cargar";

export const dynamic = "force-dynamic";

/** INVENTARIO · TRÁNSITOS · CARGAR — ZLTIC (reemplaza), MB51 (reemplaza), ZCR1 (acumula) y ZEXI (reemplaza). */
export default async function CargarTransitosPage() {
  const [permisos, actuales, cargas, ent, t1] = await Promise.all([misPermisos(), contarTr(), leerCargas(), leerEntregasZltic(), leerParaT1()]);
  if (actuales.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS · CARGAR" />;
  return (
    <div className="fe tr">
      <Cargar cargas={cargas} actuales={actuales} entregas={ent.entregas} conAg40={ent.conAg40} puedeEditar={permisos.puedeEditar("/inventario/transitos/cargar")}
              t1={t1} puedeNovedad={permisos.puedeEditar("/inventario/transitos")} />
    </div>
  );
}
