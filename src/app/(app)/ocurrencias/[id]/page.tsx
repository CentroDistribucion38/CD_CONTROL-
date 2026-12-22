import { notFound } from "next/navigation";
import { misPermisos } from "@/lib/permisos";
import { leerUna } from "@/modulos/ocurrencias/datos";
import { hoyBogota } from "@/modulos/ocurrencias/tipos";
import { Falta } from "../comunes";
import { Investigacion } from "./Investigacion";

export const dynamic = "force-dynamic";

/** UNA OCURRENCIA: su resumen y, si se investiga, el 5W con su relevo. */
export default async function PaginaOcurrencia({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = await misPermisos();
  if (!p.puedeVer("/ocurrencias")) return <Falta ojo="OCURRENCIAS" falta={false} error="No tienes la pantalla Ocurrencias." />;
  const d = await leerUna(id, p.manda);
  if (d.error) return <Falta ojo="OCURRENCIAS" falta={d.falta} error={d.error} />;
  if (!d.ocurrencia) notFound();
  const o = d.ocurrencia;
  return (
    <Investigacion
      key={`${o.id}-${d.analisis?.actualizado_en ?? ""}`}
      hoy={hoyBogota()} o={o} a={d.analisis} acciones={d.acciones} cambios={d.cambios} firmas={d.firmas ?? {}}
      falla={o.falla_id ? d.fallas.find((f) => f.id === o.falla_id) ?? null : null}
      area={d.areas.find((x) => x.id === o.area_id)?.nombre ?? null}
      usuarios={d.usuarios} reuniones={d.reuniones.filter((r) => r.activo).map((r) => r.nombre)}
      misRoles={d.misRoles} yo={d.yo} puede={p.puedeEditar("/ocurrencias")} manda={p.manda} kpis={d.kpis}
    />
  );
}
