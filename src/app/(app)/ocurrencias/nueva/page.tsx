import { createClient } from "@/lib/supabase/server";
import { misPermisos } from "@/lib/permisos";
import { leerMaestro, procesosGestion } from "@/modulos/ocurrencias/datos";
import { hoyBogota } from "@/modulos/ocurrencias/tipos";
import { Falta } from "../comunes";
import { Nueva, type Estad, type DeDisparador } from "./Nueva";

export const dynamic = "force-dynamic";

/** NUEVA OCURRENCIA: dónde → falla conocida → plan de reacción → ¿funcionó? (como SPLAN). */
export default async function PaginaNueva({ searchParams }: { searchParams: Promise<{ disparador?: string }> }) {
  const sp = await searchParams;
  const p = await misPermisos();
  if (!p.puedeEditar("/ocurrencias")) return <Falta ojo="OCURRENCIAS · NUEVA" falta={false} error="Para registrar ocurrencias necesitas la pantalla Ocurrencias en «editar»." />;
  const supabase = await createClient();
  const [m, procesos, est] = await Promise.all([
    leerMaestro(p.manda), procesosGestion(),
    supabase.from("oc_ocurrencias").select("falla_id, etapa, investigar").neq("etapa", "anulada").limit(10000),
  ]);
  if (m.error) return <Falta ojo="OCURRENCIAS · NUEVA" falta={m.falta} error={m.error} />;

  /* Cuántas veces salió cada falla, cuántas se investigaron y cuántas de esas se cerraron. */
  const estad: Record<string, Estad> = {};
  for (const x of (est.data ?? []) as { falla_id: string | null; etapa: string; investigar: boolean }[]) {
    if (!x.falla_id) continue;
    const e = (estad[x.falla_id] ??= { veces: 0, investigadas: 0, cerradas: 0 });
    e.veces++;
    if (x.investigar) { e.investigadas++; if (x.etapa === "cerrada") e.cerradas++ }
  }

  /* Si viene de un disparador de Gestión, se llena solo lo que ya se sabe. */
  let disp: DeDisparador | null = null;
  if (sp.disparador) {
    const { data: d } = await supabase.from("gestion_disparadores").select("id, fecha, turno_id, proceso_id, indicador_id, valor, meta, regla").eq("id", sp.disparador).maybeSingle();
    if (d) {
      const [i, t, pr] = await Promise.all([
        supabase.from("gestion_indicadores").select("nombre, unidad, proceso_id").eq("id", d.indicador_id).maybeSingle(),
        d.turno_id ? supabase.from("gestion_turnos").select("nombre").eq("id", d.turno_id).maybeSingle() : Promise.resolve({ data: null }),
        supabase.from("gestion_procesos").select("nombre").eq("id", d.proceso_id ?? "").maybeSingle(),
      ]);
      const ind = i.data as { nombre: string; unidad: string | null; proceso_id: string | null } | null;
      let proceso = (pr.data as { nombre: string } | null)?.nombre ?? null;
      if (!proceso && ind?.proceso_id) proceso = ((await supabase.from("gestion_procesos").select("nombre").eq("id", ind.proceso_id).maybeSingle()).data as { nombre: string } | null)?.nombre ?? null;
      /* El KPI del disparador: el indicador si ya es KPI, o su padre si es un PI. */
      const { data: ik } = await supabase.from("gestion_indicadores").select("id, tipo, padre_id").eq("id", d.indicador_id).maybeSingle();
      const kx = ik as { id: string; tipo: string | null; padre_id: string | null } | null;
      const kpi_id = kx ? (String(kx.tipo ?? "").toLowerCase() === "kpi" ? kx.id : kx.padre_id) : null;
      /* EL ÁREA DEL PLAN DE REACCIÓN que ya se usó para este mismo indicador (en una ocurrencia anterior). */
      const { data: otros } = await supabase.from("gestion_disparadores").select("id").eq("indicador_id", d.indicador_id).limit(500);
      const ids = ((otros ?? []) as { id: string }[]).map((x) => x.id).filter((x) => x !== d.id);
      const { data: prev } = ids.length
        ? await supabase.from("oc_ocurrencias").select("area_id, creado_en").in("disparador_id", ids).neq("etapa", "anulada").order("creado_en", { ascending: false }).limit(1)
        : { data: [] };
      const area_id = ((prev ?? []) as { area_id: string | null }[])[0]?.area_id ?? null;
      disp = {
        id: d.id as string, area_id, fecha: d.fecha as string, turno: (t.data as { nombre: string } | null)?.nombre ?? null, proceso, kpi_id,
        texto: `${ind?.nombre ?? "Indicador"}: ${d.valor}${ind?.unidad ? " " + ind.unidad : ""}${d.meta ? ` (meta ${d.meta})` : ""}`,
      };
    }
  }

  return (
    <Nueva hoy={hoyBogota()} areas={m.areas.filter((a) => a.activo)} fallas={m.fallas.filter((f) => f.activo)}
           procesos={procesos} turnos={m.turnos} estad={estad} disp={disp} kpis={m.kpis} personas={m.usuarios} />
  );
}
