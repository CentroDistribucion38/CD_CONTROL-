import { misPermisos } from "@/lib/permisos";
import { disparadoresSinOcurrencia, leerOcurrencias, procesosGestion } from "@/modulos/ocurrencias/datos";
import { hoyBogota, sumarDias } from "@/modulos/ocurrencias/tipos";
import { Falta } from "./comunes";
import { Bandeja } from "./Bandeja";

export const dynamic = "force-dynamic";

/**
 * OCURRENCIAS · BANDEJA. Lo principal arriba: las ocurrencias con dónde va cada una (plan de reacción y relevo
 * del 5W). Los disparadores de Gestión sin ocurrencia y los cambios de plan por aprobar van al final, cerrados.
 */
export default async function PaginaOcurrencias({ searchParams }: { searchParams: Promise<{ hecha?: string }> }) {
  const sp = await searchParams;
  const p = await misPermisos();
  if (!p.puedeVer("/ocurrencias")) return <Falta ojo="OCURRENCIAS" falta={false} error="No tienes la pantalla Ocurrencias. Pídela en Administración › Roles." />;
  const hoy = hoyBogota();
  const [d, disp, procesos] = await Promise.all([leerOcurrencias(p.manda, sumarDias(hoy, -365)), disparadoresSinOcurrencia(), procesosGestion()]);
  if (d.error) return <Falta ojo="OCURRENCIAS" falta={d.falta} error={d.error} />;
  return (
    <Bandeja
      hoy={hoy} hecha={sp.hecha ?? null}
      ocurrencias={d.ocurrencias} analisis={d.analisis} acciones={d.acciones} cambios={d.cambios}
      areas={d.areas} procesos={procesos} fallas={d.fallas} misRoles={d.misRoles} yo={d.yo?.id ?? null}
      disparadores={disp} kpis={d.kpis} cadenas={d.cadenas}
      puede={p.puedeEditar("/ocurrencias")} verPlanes={p.puedeVer("/ocurrencias/planes")}
    />
  );
}
