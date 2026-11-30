import { misPermisos } from "@/lib/permisos";
import { leerPendiente, leerVertidos } from "@/modulos/vertimiento/datos";
import "../../fefo.css";
import "../../casco/casco.css";
import "../vertimiento.css";
import { FaltaSql } from "../FaltaSql";
import { Control } from "./Control";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · VERTIMIENTO · CONTROL — el pendiente por SKU (inventario inicial + bajas − lo vertido) y lo vertido de más,
 * con su seguimiento: «que en el control quede la evidencia de que se virtió de más de lo que estaba en inventario, cuánto
 * fue eso de más, para hacerle seguimiento».
 */
export default async function ControlVertimientoPage() {
  const [permisos, pendiente, vertidos] = await Promise.all([misPermisos(), leerPendiente(), leerVertidos()]);
  if (pendiente.sinTabla) return <FaltaSql ojo="INVENTARIO · VERTIMIENTO · CONTROL" />;
  return (
    <div className="fe cas vt">
      <Control pendiente={pendiente.lista} vertidos={vertidos.lista} error={pendiente.error ?? vertidos.error}
               puedeRevisar={permisos.puedeEditar("/inventario/vertimiento/cargar")} />
    </div>
  );
}
