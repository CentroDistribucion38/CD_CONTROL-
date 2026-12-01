import { misPermisos } from "@/lib/permisos";
import { leerAcciones5S, leerFormatos5S, leerUsuarios5S, miId } from "@/modulos/cinco-s/datos";
import { Acciones } from "./Acciones";
import { Falta5S } from "../Falta";
import "../cinco-s.css";
import "./acciones.css";

export const dynamic = "force-dynamic";

/**
 * 5S Y PTL · ACCIONES — el informe que se envió y las acciones que nacen de él (paso 11).
 * La única pantalla de 5S que ve quien no manda: se le abre sola cuando le envían un informe o le asignan una acción.
 * ?i=<inspección> abre ese informe; ?v=mias abre «Mis acciones» (los avisos al celular llegan así).
 */
export default async function Acciones5SPage({ searchParams }: { searchParams: Promise<{ i?: string; v?: string }> }) {
  const [sp, d, permisos, usuarios, yo, formatos] = await Promise.all([searchParams, leerAcciones5S(), misPermisos(), leerUsuarios5S(), miId(), leerFormatos5S()]);
  if (!permisos.manda && !permisos.puedeVer("/5s/acciones")) {
    return <Falta5S titulo="Acciones" error="No tienes acceso a esta pantalla." />;
  }
  if (d.falta || d.error) return <Falta5S titulo="Acciones" error={d.error} sql="2026-12-cinco-s-11-acciones.sql" />;
  return (
    <Acciones envios={d.envios} acciones={d.acciones} inspecciones={d.inspecciones} hallazgos={d.hallazgos}
              fotos={d.fotos} fotosCierre={d.fotosCierre} usuarios={usuarios} yo={yo} manda={permisos.manda}
              puedeEditar={permisos.puedeEditar("/5s/acciones")} formatos={formatos} inicial={{ i: sp.i, v: sp.v }} />
  );
}
