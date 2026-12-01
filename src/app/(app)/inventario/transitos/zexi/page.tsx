import { hoyBogota, leerCargas, leerCruceZexi } from "@/modulos/transitos/datos";
import "../../fefo.css";
import "../transitos.css";
import { FaltaSql } from "../FaltaSql";
import { CruceZexi } from "./CruceZexi";

export const dynamic = "force-dynamic";

/** INVENTARIO · TRÁNSITOS · CRUCE ZEXI — el stock del almacén de tránsito contra lo que suma la ZLTIC, por material. */
export default async function CruceZexiPage() {
  const [cruce, cargas] = await Promise.all([leerCruceZexi(), leerCargas()]);
  if (cruce.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS · CRUCE ZEXI" />;
  return (
    <div className="fe tr">
      <CruceZexi filas={cruce.filas} error={cruce.error} hoy={hoyBogota()}
                 zexi={cargas.find((c) => c.tipo === "zexi") ?? null} zltic={cargas.find((c) => c.tipo === "zltic") ?? null} />
    </div>
  );
}
