import { hoyBogota, leerEntradas, leerPendiente, leerUbicaciones, leerVertidos } from "@/modulos/vertimiento/datos";
import "../../fefo.css";
import "../../casco/casco.css";
import "../vertimiento.css";
import { FaltaSql } from "../FaltaSql";
import { Tablero } from "./Tablero";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · VERTIMIENTO · TABLERO.
 *
 * Lo que pidió el tablero del informe: 1) HL pendiente por verter, 2) por ubicación, 3) por familia, 4) productividad por
 * turno (HL vertido). Y la curva del pendiente día a día con la proyección de cuándo llega a cero al ritmo de la última
 * semana. Colores del tablero de casco, con los porcentajes a la vista.
 */
export default async function TableroVertimientoPage() {
  const [pendiente, vertidos, entradas, ubicaciones] = await Promise.all([leerPendiente(), leerVertidos(), leerEntradas(), leerUbicaciones()]);
  if (pendiente.sinTabla) return <FaltaSql ojo="INVENTARIO · VERTIMIENTO · TABLERO" />;
  return (
    <div className="fe cas vt">
      <Tablero pendiente={pendiente.lista} vertidos={vertidos.lista} entradas={entradas.lista} ubicaciones={ubicaciones.falta ? null : ubicaciones.lista} hoy={hoyBogota()}
               error={pendiente.error ?? vertidos.error ?? entradas.error} />
    </div>
  );
}
