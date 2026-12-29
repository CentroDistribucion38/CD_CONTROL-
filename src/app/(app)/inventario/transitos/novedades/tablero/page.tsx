import { misPermisos } from "@/lib/permisos";
import { hoyBogota } from "@/modulos/transitos/datos";
import { leerHistorial } from "@/modulos/transitos/historial";
import "../../../fefo.css";
import "../../transitos.css";
import "../novedades.css";
import "./tablero-nov.css";
import { TableroNov } from "./TableroNov";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · TRÁNSITOS · NOVEDADES · TABLERO — el ranking por origen, los Pareto (origen, causal, material), el tiempo
 * para responder y la semana a semana, con lo que salió en Novedades aunque ya esté cerrado (tr_nov_historial).
 */
export default async function TableroNovedadesPage() {
  const permisos = await misPermisos();
  const puede = permisos.puedeVer("/inventario/transitos/novedades") || permisos.puedeVer("/inventario/transitos");
  if (!puede) {
    return (
      <div className="fe tr"><section className="cabeza"><div>
        <p className="ojo">INVENTARIO · TRÁNSITOS · NOVEDADES · TABLERO</p>
        <h1>Esta pantalla no es para tu rol</h1>
        <p className="sub">Pide en Admin › Roles el permiso de «Novedades».</p>
      </div></section></div>
    );
  }
  const { filas, falta } = await leerHistorial();
  return (
    <div className="fe tr">
      <TableroNov filas={filas} falta={falta} hoy={hoyBogota()} />
    </div>
  );
}
