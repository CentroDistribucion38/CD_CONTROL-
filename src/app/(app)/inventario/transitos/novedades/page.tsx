import { misPermisos } from "@/lib/permisos";
import { hoyBogota, leerCorreo, leerListas, leerMaestroTr, leerMaterialesRecibo, leerNovManual, leerTransitos } from "@/modulos/transitos/datos";
import { registrarNovedades } from "@/modulos/transitos/historial";
import "../../fefo.css";
import "../transitos.css";
import "./novedades.css";
import { FaltaSql } from "../FaltaSql";
import { Novedades } from "./Novedades";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · TRÁNSITOS · NOVEDADES — lo pendiente de ingreso y de facturación (troque, faltante, sobrante…) con una
 * columna para poner lo que EN REALIDAD llegó; se filtra como en Excel, se baja en Excel y se copia el correo (Jeremy).
 */
export default async function NovedadesTransitosPage() {
  const [permisos, listas, datos, correo, manuales, maestro, recibo] = await Promise.all([misPermisos(), leerListas(), leerTransitos(), leerCorreo(), leerNovManual(), leerMaestroTr(), leerMaterialesRecibo(),
    /* Cada vez que se abre, lo que sale en Novedades queda guardado para el Tablero (y se cierra lo que ya no sale). */
    registrarNovedades()]);
  if (listas.falta || datos.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS · NOVEDADES" />;
  return (
    <div className="fe tr">
      <Novedades filas={datos.filas} manuales={manuales} centros={maestro.centros} materiales={maestro.materiales} recibo={recibo} tipos={listas.tipos} causales={listas.causales} correo={correo} hoy={hoyBogota()}
                 puedeEditar={permisos.puedeEditar("/inventario/transitos/novedades") || permisos.puedeEditar("/inventario/transitos")}
                 puedeConfigurar={permisos.puedeEditar("/inventario/transitos/maestro")} />
    </div>
  );
}
