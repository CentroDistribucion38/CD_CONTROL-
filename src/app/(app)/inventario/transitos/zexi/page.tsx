import { misPermisos } from "@/lib/permisos";
import { hoyBogota, leerCargas, leerCruceZexi, leerMaestroTr, leerManualTr } from "@/modulos/transitos/datos";
import "../../fefo.css";
import "../transitos.css";
import { FaltaSql } from "../FaltaSql";
import { CruceZexi } from "./CruceZexi";

export const dynamic = "force-dynamic";

/** INVENTARIO · TRÁNSITOS · CRUCE ZEXI — el stock del almacén de tránsito contra lo que suma la ZLTIC, por material,
 *  con lo que se agrega a mano (SKU + cantidad) en el toolbox. */
export default async function CruceZexiPage() {
  const [permisos, cruce, cargas, maestro, manuales] = await Promise.all([misPermisos(), leerCruceZexi(), leerCargas(), leerMaestroTr(), leerManualTr()]);
  if (cruce.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS · CRUCE ZEXI" />;
  return (
    <div className="fe tr">
      <CruceZexi filas={cruce.filas} error={cruce.error} hoy={hoyBogota()} materiales={maestro.materiales} manuales={manuales}
                 puedeEditar={permisos.puedeEditar("/inventario/transitos/zexi")}
                 zexi={cargas.find((c) => c.tipo === "zexi") ?? null} zltic={cargas.find((c) => c.tipo === "zltic") ?? null} />
    </div>
  );
}
