import { misPermisos } from "@/lib/permisos";
import { contarTr } from "@/modulos/transitos/datos";
import "../../fefo.css";
import "../transitos.css";
import { FaltaSql } from "../FaltaSql";
import { Datos } from "./Datos";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · TRÁNSITOS · DATOS — la ZLTIC, la ZCR1 y la ZEXI como hojas de Excel para corregir lo que vino mal de SAP.
 * La puede abrir quien tenga esta pantalla o la de Cargar (quien sube los archivos es quien los corrige).
 */
export default async function DatosTransitosPage(
  { searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }
) {
  const [permisos, actuales, q] = await Promise.all([misPermisos(), contarTr(), searchParams]);
  if (actuales.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS · DATOS" />;
  const ver = permisos.puedeVer("/inventario/transitos/datos") || permisos.puedeVer("/inventario/transitos/cargar");
  const editar = permisos.puedeEditar("/inventario/transitos/datos") || permisos.puedeEditar("/inventario/transitos/cargar");
  const h = Array.isArray(q.hoja) ? q.hoja[0] : q.hoja;
  const hoja = h === "zcr1" || h === "zexi" ? h : "zltic";
  if (!ver) {
    return (
      <div className="fe tr"><section className="cabeza"><div>
        <p className="ojo">INVENTARIO · TRÁNSITOS · DATOS</p>
        <h1>Datos cargados</h1>
        <p className="sub">No tienes esta pantalla. Pídela en Roles (Tránsitos › Datos).</p>
      </div></section></div>
    );
  }
  return (
    <div className="fe tr">
      <Datos hojaInicial={hoja} cuentas={{ zltic: actuales.zltic, zcr1: actuales.zcr1, zexi: actuales.zexi }} puedeEditar={editar} />
    </div>
  );
}
