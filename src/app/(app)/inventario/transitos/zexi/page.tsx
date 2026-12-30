import { misPermisos } from "@/lib/permisos";
import { hoyBogota, leerAg40Entregas, leerCargas, leerCruceZexi, leerMaestroTr, leerManualTr, leerMb51Dia } from "@/modulos/transitos/datos";
import "../../fefo.css";
import "../transitos.css";
import "./mb51-dia.css";
import { FaltaSql } from "../FaltaSql";
import { CruceZexi } from "./CruceZexi";

export const dynamic = "force-dynamic";

/** INVENTARIO · TRÁNSITOS · CRUCE ZEXI — el stock del almacén de tránsito contra lo que suma la ZLTIC, por material,
 *  con lo que se agrega a mano (SKU + cantidad) en el toolbox y la MB51 del día que explica las diferencias. */
export default async function CruceZexiPage() {
  const hoy = hoyBogota();
  const [permisos, cruce, cargas, maestro, manuales, mb51, ag40] = await Promise.all([misPermisos(), leerCruceZexi(), leerCargas(), leerMaestroTr(), leerManualTr(), leerMb51Dia(hoy), leerAg40Entregas()]);
  if (cruce.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS · CRUCE ZEXI" />;
  return (
    <div className="fe tr">
      <CruceZexi filas={cruce.filas} error={cruce.error} hoy={hoy} mb51={mb51} ag40={ag40} cargaMb51={cargas.find((c) => c.tipo === "mb51") ?? null} materiales={maestro.materiales} manuales={manuales}
                 puedeEditar={permisos.puedeEditar("/inventario/transitos/zexi")}
                 zexi={cargas.find((c) => c.tipo === "zexi") ?? null} zltic={cargas.find((c) => c.tipo === "zltic") ?? null} />
    </div>
  );
}
