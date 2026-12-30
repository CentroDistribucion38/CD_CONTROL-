import { hoyBogota, leerAg40Entregas, leerCargas, leerCorreo, leerCruceZexi, leerListas, leerMb51Dia, leerTransitos } from "@/modulos/transitos/datos";
import "../../fefo.css";
import "../transitos.css";
import { FaltaSql } from "../FaltaSql";
import { Resumen } from "./Resumen";

export const dynamic = "force-dynamic";

/** INVENTARIO · TRÁNSITOS · RESUMEN — el tablero y el correo de «Tránsitos abiertos»: una tabla por tipo de novedad y el
 *  producto en tránsito, para copiar y pegar en Outlook. */
export default async function ResumenTransitosPage() {
  const hoy = hoyBogota();
  const [listas, datos, cargas, correo, cruce, mb51, ag40] = await Promise.all([leerListas(), leerTransitos(), leerCargas(), leerCorreo(), leerCruceZexi(), leerMb51Dia(hoy), leerAg40Entregas()]);
  if (listas.falta || datos.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS · RESUMEN" />;
  return (
    <div className="fe tr">
      <Resumen filas={datos.filas} tipos={listas.tipos} causales={listas.causales} cruce={cruce.filas} hoy={hoy} ultima={cargas.find((c) => c.tipo === "zltic") ?? null}
               zexiCarga={cargas.find((c) => c.tipo === "zexi") ?? null} mb51={{ movs: mb51.movs, rango: mb51.rango ? { desde: mb51.rango.desde, hasta: mb51.rango.hasta } : null, ag40 }} correo={correo} ahora0={Date.now()} />
    </div>
  );
}
