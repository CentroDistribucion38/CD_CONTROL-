import { misPermisos } from "@/lib/permisos";
import { leerMaestro } from "@/modulos/ocurrencias/datos";
import { Falta } from "../comunes";
import { Planes } from "./Planes";

export const dynamic = "force-dynamic";

/** OCURRENCIAS · PLANES DE REACCIÓN: las fallas conocidas con su plan, los cambios por aprobar y quién hace qué. */
export default async function PaginaPlanes({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const sp = await searchParams;
  const p = await misPermisos();
  if (!p.puedeVer("/ocurrencias/planes")) return <Falta ojo="OCURRENCIAS · PLANES" falta={false} error="No tienes la pantalla Planes de reacción de Ocurrencias." />;
  const m = await leerMaestro(p.manda);
  if (m.error) return <Falta ojo="OCURRENCIAS · PLANES" falta={m.falta} error={m.error} />;
  return (
    <Planes inicial={sp.ver === "aprobar" ? "aprobar" : "planes"}
            areas={m.areas} fallas={m.fallas} personas={m.personas} usuarios={m.usuarios} cambios={m.cambios}
            edita={p.puedeEditar("/ocurrencias/planes")} propone={p.puedeEditar("/ocurrencias") || p.puedeEditar("/ocurrencias/planes")}
            aprueba={m.misRoles.includes("aprobador")} kpis={m.kpis} faltaKpi={m.faltaKpi} faltaAreaKpi={m.faltaAreaKpi}
            cadenas={m.cadenas} faltaCadena={m.faltaCadena} procesos={m.procesos} />
  );
}
