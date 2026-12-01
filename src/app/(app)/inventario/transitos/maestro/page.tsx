import { misPermisos } from "@/lib/permisos";
import { createClient } from "@/lib/supabase/server";
import { todas } from "@/modulos/inventario/paginas";
import { leerCorreo, leerListas, leerMaestroTr } from "@/modulos/transitos/datos";
import "../../fefo.css";
import "../transitos.css";
import { FaltaSql } from "../FaltaSql";
import { Maestro } from "./Maestro";

export const dynamic = "force-dynamic";

/** INVENTARIO · TRÁNSITOS · MAESTRO — tipos y causales de novedad, centros con su ETA y materiales. */
export default async function MaestroTransitosPage() {
  const sb = await createClient();
  const [permisos, listas, maestro, nov, correo] = await Promise.all([
    misPermisos(), leerListas(), leerMaestroTr(),
    todas<{ tipo_id: string }>((d, h) => sb.from("tr_novedades").select("tipo_id").range(d, h)),
    leerCorreo(),
  ]);
  if (listas.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS · MAESTRO" />;
  const usados: Record<string, number> = {};
  for (const n of nov.data) usados[n.tipo_id] = (usados[n.tipo_id] ?? 0) + 1;
  return (
    <div className="fe tr">
      <Maestro tipos={listas.tipos} causales={listas.causales} centros={maestro.centros} materiales={maestro.materiales}
               usados={usados} correo={correo} puedeEditar={permisos.puedeEditar("/inventario/transitos/maestro")} />
    </div>
  );
}
