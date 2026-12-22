import "../../inventario/fefo.css";
import "../gestion.css";
import "./disparadores.css";
import { misPermisos } from "@/lib/permisos";
import { leerAnalisis, leerGestion } from "@/modulos/gestion/datos";
import { hoyBogota } from "@/modulos/gestion/semaforo";
import { createClient } from "@/lib/supabase/server";
import { Falta } from "../comunes";
import { Disparadores } from "./Disparadores";

export const dynamic = "force-dynamic";

/**
 * GESTIÓN · DISPARADORES — del disparador al cierre.
 *
 * Lo que saltó porque un indicador no cumplió la meta según SU regla queda PENDIENTE. De ahí: se toma (EN ANÁLISIS),
 * se hace el 5 Why hasta la causa raíz, se arma el plan de acción y se CIERRA cuando todas las acciones están hechas.
 * Si no procede, se descarta con su motivo.
 */
export default async function DisparadoresPage() {
  const hoy = hoyBogota();
  const [datos, permisos, an] = await Promise.all([leerGestion(hoy, hoy), misPermisos(), leerAnalisis()]);
  if (datos.error) return <Falta ojo="GESTIÓN · DISPARADORES" falta={datos.falta} error={datos.error} />;

  /* LAS OCURRENCIAS: el disparador que ya se resolvió en Ocurrencias se ve con su OC y su etapa (no como pendiente). */
  const enOc: Record<string, { id: string; codigo: string; etapa: string }> = {};
  if (permisos.puedeVer("/ocurrencias")) {
    const { data: oc } = await (await createClient()).from("oc_ocurrencias").select("id, codigo, etapa, disparador_id")
      .not("disparador_id", "is", null).neq("etapa", "anulada").limit(3000);
    for (const x of (oc ?? []) as { id: string; codigo: string; etapa: string; disparador_id: string }[]) enOc[x.disparador_id] = { id: x.id, codigo: x.codigo, etapa: x.etapa };
  }

  return (
    <div className="fe gs">
      <Disparadores
        turnos={datos.turnos} procesos={datos.procesos} indicadores={datos.indicadores} disparadores={datos.disparadores}
        analisis={an.analisis} acciones={an.acciones} faltaSql={an.falta} hoy={hoy}
        puedeEditar={permisos.puedeEditar("/gestion/disparadores")}
        enOcurrencias={enOc} puedeOc={permisos.puedeEditar("/ocurrencias")}
      />
    </div>
  );
}
