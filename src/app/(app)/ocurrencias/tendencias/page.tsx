import { misPermisos } from "@/lib/permisos";
import { leerOcurrencias, procesosGestion } from "@/modulos/ocurrencias/datos";
import { hoyBogota, sumarDias } from "@/modulos/ocurrencias/tipos";
import { Falta } from "../comunes";
import { Tendencias } from "./Tendencias";

export const dynamic = "force-dynamic";

/** OCURRENCIAS · TENDENCIAS: cuántas, cuáles fallas, si los planes de reacción sirven y cómo va el 5W. */
export default async function PaginaTendencias() {
  const p = await misPermisos();
  if (!p.puedeVer("/ocurrencias/tendencias")) return <Falta ojo="OCURRENCIAS · TENDENCIAS" falta={false} error="No tienes la pantalla Tendencias de Ocurrencias." />;
  const hoy = hoyBogota();
  const [d, procesos] = await Promise.all([leerOcurrencias(p.manda, sumarDias(hoy, -400)), procesosGestion()]);
  if (d.error) return <Falta ojo="OCURRENCIAS · TENDENCIAS" falta={d.falta} error={d.error} />;
  return <Tendencias hoy={hoy} ocurrencias={d.ocurrencias} analisis={d.analisis} acciones={d.acciones} fallas={d.fallas} procesos={procesos} />;
}
