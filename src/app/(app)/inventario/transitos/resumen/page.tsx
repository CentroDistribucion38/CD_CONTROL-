import { hoyBogota, leerCargas, leerCorreo, leerCruceZexi, leerListas, leerTransitos } from "@/modulos/transitos/datos";
import "../../fefo.css";
import "../transitos.css";
import { FaltaSql } from "../FaltaSql";
import { Resumen } from "./Resumen";

export const dynamic = "force-dynamic";

/** INVENTARIO · TRÁNSITOS · RESUMEN — el tablero y el correo de «Tránsitos abiertos»: una tabla por tipo de novedad y el
 *  producto en tránsito, para copiar y pegar en Outlook. */
export default async function ResumenTransitosPage() {
  const [listas, datos, cargas, correo, cruce] = await Promise.all([leerListas(), leerTransitos(), leerCargas(), leerCorreo(), leerCruceZexi()]);
  if (listas.falta || datos.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS · RESUMEN" />;
  return (
    <div className="fe tr">
      <Resumen filas={datos.filas} tipos={listas.tipos} causales={listas.causales} cruce={cruce.filas} hoy={hoyBogota()} ultima={cargas.find((c) => c.tipo === "zltic") ?? null} correo={correo} ahora0={Date.now()} />
    </div>
  );
}
