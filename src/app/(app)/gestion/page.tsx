import "../inventario/fefo.css";
import "./gestion.css";
import "./tablero.css";
import { createClient } from "@/lib/supabase/server";
import { misPermisos } from "@/lib/permisos";
import { leerAnalisis, leerGestion } from "@/modulos/gestion/datos";
import { procesos as procesosRoturas } from "@/modulos/roturas/datos";
import { hoyBogota, inicioPeriodo, sumarDias } from "@/modulos/gestion/semaforo";
import { Falta } from "./comunes";
import { Tablero, type OcTablero } from "./Tablero";

export const dynamic = "force-dynamic";

const esDia = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T12:00:00Z"));
const MAX_DIAS = 31;

/**
 * GESTIÓN · TABLERO.
 *
 * Indicador · Meta · Disparador fijos a la izquierda (se cambian ahí mismo) y, a la derecha, un bloque por día del rango
 * con sus turnos en el orden del Maestro (C · A · B). Debajo, las ocurrencias (disparadores) del rango con su 5W en relevo;
 * en la otra hoja, el plan de acción con todas las acciones correctivas y preventivas.
 * Rango por ?d=AAAA-MM-DD&h=AAAA-MM-DD (por defecto, los últimos 3 días).
 */
export default async function GestionTablero({ searchParams }: { searchParams: Promise<{ d?: string; h?: string; fecha?: string }> }) {
  const sp = await searchParams;
  const hoy = hoyBogota();
  let h = esDia(sp.h) ? sp.h! : esDia(sp.fecha) ? sp.fecha! : hoy;
  if (h > hoy) h = hoy;
  let d = esDia(sp.d) ? sp.d! : sumarDias(h, -2);
  if (d > h) [d, h] = [h, d];
  if (d < sumarDias(h, -(MAX_DIAS - 1))) d = sumarDias(h, -(MAX_DIAS - 1));

  /* Desde el lunes / día 1 del primer día, por si hay indicadores semanales o mensuales. */
  const desde = [d, inicioPeriodo(d, "semana"), inicioPeriodo(d, "mes")].sort()[0];
  const [datos, an, permisos, deRoturas] = await Promise.all([
    leerGestion(desde, h), leerAnalisis(), misPermisos(),
    /* Las áreas que ya usa Roturas (T1, Líneas, Traspaso…), para traerlas de un toque. Si no se pueden leer, nada. */
    procesosRoturas().catch(() => []),
  ]);
  /* Los disparadores que ya se resolvieron en el módulo Ocurrencias. Si su SQL no se ha corrido, no hay ninguno. */
  /* Con su falla y lo que pasó con el plan, para verlas en el tablero. Las que se abrieron sin disparador también salen
     (las de estas fechas y las que siguen abiertas). */
  const enOc: Record<string, OcTablero> = {};
  const ocSueltas: OcTablero[] = [];
  {
    const sb = await createClient();
    const [{ data: oc }, { data: fa }] = await Promise.all([
      sb.from("oc_ocurrencias").select("id, codigo, etapa, disparador_id, fecha, turno, proceso, resultado, falla_id, falla_nueva, descripcion").neq("etapa", "anulada").limit(3000),
      sb.from("oc_fallas").select("id, fallo").limit(5000),
    ]);
    const fallo = new Map(((fa ?? []) as { id: string; fallo: string }[]).map((x) => [x.id, x.fallo]));
    type Fila = { id: string; codigo: string; etapa: string; disparador_id: string | null; fecha: string; turno: string | null; proceso: string | null;
      resultado: string | null; falla_id: string | null; falla_nueva: string | null; descripcion: string };
    for (const x of (oc ?? []) as Fila[]) {
      const o: OcTablero = { id: x.id, codigo: x.codigo, etapa: x.etapa, fecha: x.fecha, turno: x.turno, proceso: x.proceso, resultado: x.resultado,
        falla: (x.falla_id ? fallo.get(x.falla_id) : null) ?? x.falla_nueva ?? null, descripcion: x.descripcion };
      if (x.disparador_id) enOc[x.disparador_id] = o;
      else if ((x.fecha >= d && x.fecha <= h) || x.etapa !== "cerrada") ocSueltas.push(o);
    }
  }
  if (datos.error) return <Falta ojo="GESTIÓN · TABLERO" falta={datos.falta} error={datos.error} />;

  return (
    <div className="fe gs">
      <Tablero
        d={d} h={h} hoy={hoy} maxDias={MAX_DIAS}
        turnos={datos.turnos} procesos={datos.procesos} indicadores={datos.indicadores}
        resultados={datos.resultados} disparadores={datos.disparadores}
        analisis={an.analisis} acciones={an.acciones} faltaSql={an.falta}
        puedeIndicador={permisos.puedeEditar("/gestion/maestro")}
        puedeCapturar={permisos.puedeEditar("/gestion/resultados")}
        areasRoturas={deRoturas.map((p) => p.nombre)}
        puede5w={permisos.puedeEditar("/gestion/disparadores")}
        enOcurrencias={enOc} ocSueltas={ocSueltas} puedeOc={permisos.puedeEditar("/ocurrencias")}
      />
    </div>
  );
}
