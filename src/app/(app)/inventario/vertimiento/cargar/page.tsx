import { misPermisos } from "@/lib/permisos";
import { hoyBogota, leerReglasVert, productosVert } from "@/modulos/vertimiento/datos";
import "../../fefo.css";
import "../../casco/casco.css";
import "../../casco/registrar/registrar.css";
import "../vertimiento.css";
import { FaltaSql } from "../FaltaSql";
import { Cargar } from "./Cargar";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · VERTIMIENTO · INVENTARIO INICIAL Y BAJA.
 *
 * «El inventario inicial y la baja que se vean así como Registrar de casco: subir el archivo, las bajas, las reglas de
 *  textos y demás.» Dos hojas arriba (Inventario inicial / Baja) y, dentro, Subir archivo · Archivos subidos · Filas
 * cargadas · Exportar. Nada se guarda hasta apretar «Cargar».
 */
export default async function CargarVertimientoPage() {
  const [permisos, reglas, productos] = await Promise.all([misPermisos(), leerReglasVert(), productosVert()]);
  if (reglas.falta) return <FaltaSql ojo="INVENTARIO · VERTIMIENTO · INVENTARIO INICIAL Y BAJA" />;
  return (
    <div className="fe cas reg vt">
      <Cargar reglasIniciales={reglas.lista} productos={productos} hoy={hoyBogota()}
              puedeEditar={permisos.puedeEditar("/inventario/vertimiento/cargar")} />
    </div>
  );
}
