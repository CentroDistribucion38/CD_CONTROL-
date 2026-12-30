import { createClient } from "@/lib/supabase/server";
import { usuarioActual } from "@/lib/sesion";
import type {
  Accion, Analisis, Area, Cadena, Cambio, Falla, Kpi, Ocurrencia, Persona, Reunion, RolOc, TurnoDef,
} from "./tipos";

/**
 * LO QUE LEE EL MÓDULO DE OCURRENCIAS. Es poco (decenas o cientos de filas al mes), así que cada pantalla lee lo
 * que necesita completo y arma sus cuentas en el navegador. Si falta correr el SQL, se devuelve `falta`.
 */
export type Maestro = {
  areas: Area[]; fallas: Falla[]; reuniones: Reunion[]; personas: Persona[];
  /** Todas las personas activas de CONTROL, para escoger responsables. */
  usuarios: { id: string; nombre: string }[];
  turnos: TurnoDef[];
  /** Los KPI de Gestión con su Interventor ABI. `faltaKpi`: todavía no se corrió el SQL del interventor por KPI. */
  kpis: Kpi[]; faltaKpi: boolean;
  /** Todavía no se corrió el SQL del área del plan por KPI. */
  faltaAreaKpi: boolean;
  /** La cadena de relevos de cada área de Gestión. `faltaCadena`: todavía no se corrió su SQL. */
  cadenas: Cadena[]; faltaCadena: boolean;
  /** Las áreas de Gestión (activas, en su orden). */
  procesos: string[];
  /** Los roles de quien mira (quien manda los tiene todos). */
  misRoles: RolOc[]; yo: { id: string; nombre: string } | null;
};
export type Datos = Maestro & {
  ocurrencias: Ocurrencia[]; analisis: Analisis[]; acciones: Accion[]; cambios: Cambio[];
  falta: boolean; error: string | null;
};

const faltaSql = (m: string) => /does not exist|schema cache|Could not find/i.test(m);
const lista = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

async function maestro(supabase: Awaited<ReturnType<typeof createClient>>, manda: boolean) {
  const yo = await usuarioActual();
  const [a, f, r, p, u, t, k, ki, ca, pr] = await Promise.all([
    supabase.from("oc_areas").select("*").order("orden").order("nombre"),
    supabase.from("oc_fallas").select("*").order("orden").limit(5000),
    supabase.from("oc_reuniones").select("*").order("orden").order("nombre"),
    supabase.from("oc_personas").select("usuario_id, roles"),
    supabase.from("perfiles").select("id, nombre, usuario, activo").order("nombre").limit(2000),
    supabase.from("gestion_turnos").select("nombre, hora_ini, hora_fin, activo").order("orden"),
    supabase.from("gestion_indicadores").select("id, codigo, nombre, tipo, activo, orden").order("orden").order("codigo"),
    supabase.from("oc_kpi_interventor").select("*"),
    supabase.from("oc_cadena_area").select("area, lider_id, coordinador_id, interventor_id"),
    supabase.from("gestion_procesos").select("nombre, activo, orden").order("orden"),
  ]);
  /* El interventor por KPI es aparte: si su SQL no se ha corrido, el módulo sigue andando como antes. */
  const filasKi = (ki.error ? [] : ki.data ?? []) as { kpi_id: string; interventor_id: string | null; area_id?: string | null }[];
  const asig = new Map(filasKi.map((x) => [x.kpi_id, x]));
  /* Sin filas no se puede saber si la columna existe: se da por corrida (guardar avisa si falta). */
  const faltaAreaKpi = !ki.error && filasKi.length > 0 && !("area_id" in filasKi[0]);
  const kpis: Kpi[] = ((k.data ?? []) as { id: string; codigo: string; nombre: string; tipo: string; activo: boolean }[])
    .filter((x) => String(x.tipo).toLowerCase() === "kpi" && x.activo !== false)
    .map((x) => ({ id: x.id, codigo: x.codigo, nombre: x.nombre, interventor_id: asig.get(x.id)?.interventor_id ?? null, area_id: asig.get(x.id)?.area_id ?? null }));
  const err = a.error ?? f.error ?? r.error ?? p.error;
  const perfiles = (u.data ?? []) as { id: string; nombre: string | null; usuario: string | null; activo: boolean }[];
  const nombreDe = new Map(perfiles.map((x) => [x.id, (x.nombre || x.usuario || "").trim()]));
  const roles = new Map(((p.data ?? []) as { usuario_id: string; roles: RolOc[] }[]).map((x) => [x.usuario_id, lista<RolOc>(x.roles)]));
  const todos: RolOc[] = ["lider", "coordinador", "interventor", "aprobador"];
  return {
    err,
    m: {
      areas: (a.data ?? []) as Area[],
      fallas: ((f.data ?? []) as Falla[]).map((x) => ({ ...x, plan: lista<string>(x.plan) })),
      reuniones: (r.data ?? []) as Reunion[],
      personas: [...roles].map(([id, rs]) => ({ id, roles: rs, nombre: nombreDe.get(id) ?? "", usuario: perfiles.find((x) => x.id === id)?.usuario ?? "" }))
        .sort((x, y) => x.nombre.localeCompare(y.nombre, "es")),
      usuarios: perfiles.filter((x) => x.activo).map((x) => ({ id: x.id, nombre: (x.nombre || x.usuario || "").trim() }))
        .filter((x) => x.nombre),
      turnos: ((t.data ?? []) as (TurnoDef & { activo: boolean })[]).filter((x) => x.activo !== false),
      kpis, faltaKpi: !!ki.error, faltaAreaKpi,
      /* La cadena es aparte: sin su SQL, el relevo sigue por roles como antes. */
      cadenas: (ca.error ? [] : ca.data ?? []) as Cadena[], faltaCadena: !!ca.error,
      procesos: ((pr.data ?? []) as { nombre: string; activo: boolean }[]).filter((x) => x.activo !== false).map((x) => x.nombre),
      misRoles: manda ? todos : (yo ? roles.get(yo.id) ?? [] : []),
      yo: yo ? { id: yo.id, nombre: nombreDe.get(yo.id) || yo.email || "" } : null,
    } satisfies Maestro,
  };
}

export async function leerMaestro(manda: boolean): Promise<Maestro & { falta: boolean; error: string | null; cambios: Cambio[] }> {
  const supabase = await createClient();
  const [{ err, m }, c] = await Promise.all([
    maestro(supabase, manda),
    supabase.from("oc_cambios_plan").select("*").order("solicitado_en", { ascending: false }).limit(300),
  ]);
  const e = err ?? c.error;
  return { ...m, cambios: ((c.data ?? []) as Cambio[]).map(cambio), falta: !!e && faltaSql(e.message), error: e?.message ?? null };
}

const cambio = (x: Cambio): Cambio => ({ ...x, plan_propuesto: lista<string>(x.plan_propuesto), plan_antes: x.plan_antes ? lista<string>(x.plan_antes) : null });
const analisis = (x: Analisis): Analisis => ({ ...x, porques: lista<string>(x.porques), evidencias: lista(x.evidencias), relevos: lista(x.relevos) });
const accion = (x: Accion): Accion => ({ ...x, evidencias: lista(x.evidencias), historial: lista(x.historial) });

/** Todo el módulo: el maestro, las ocurrencias (desde una fecha), sus 5W, sus acciones y los cambios de plan. */
export async function leerOcurrencias(manda: boolean, desde?: string): Promise<Datos> {
  const supabase = await createClient();
  let qo = supabase.from("oc_ocurrencias").select("*").order("creado_en", { ascending: false }).limit(3000);
  if (desde) qo = qo.gte("fecha", desde);
  const [{ err, m }, o, an, ac, c] = await Promise.all([
    maestro(supabase, manda), qo,
    supabase.from("oc_analisis").select("*").limit(3000),
    supabase.from("oc_acciones").select("*").order("fecha_limite").limit(5000),
    supabase.from("oc_cambios_plan").select("*").order("solicitado_en", { ascending: false }).limit(300),
  ]);
  const e = err ?? o.error ?? an.error ?? ac.error ?? c.error;
  if (e) {
    return { ...m, ocurrencias: [], analisis: [], acciones: [], cambios: [], falta: faltaSql(e.message), error: e.message };
  }
  return {
    ...m,
    ocurrencias: ((o.data ?? []) as Ocurrencia[]).map((x) => ({ ...x, plan_aplicado: x.plan_aplicado ? lista<string>(x.plan_aplicado) : null })),
    analisis: ((an.data ?? []) as Analisis[]).map(analisis),
    acciones: ((ac.data ?? []) as Accion[]).map(accion),
    cambios: ((c.data ?? []) as Cambio[]).map(cambio),
    falta: false, error: null,
  };
}

/** Una ocurrencia con todo lo suyo (para el 5W). */
export async function leerUna(id: string, manda: boolean) {
  const supabase = await createClient();
  const [{ err, m }, o, an, ac, c] = await Promise.all([
    maestro(supabase, manda),
    supabase.from("oc_ocurrencias").select("*").eq("id", id).maybeSingle(),
    supabase.from("oc_analisis").select("*").eq("ocurrencia_id", id).maybeSingle(),
    supabase.from("oc_acciones").select("*").eq("ocurrencia_id", id).order("creado_en"),
    supabase.from("oc_cambios_plan").select("*").eq("ocurrencia_id", id).order("solicitado_en"),
  ]);
  const e = err ?? o.error ?? an.error ?? ac.error ?? c.error;
  if (e) return { ...m, ocurrencia: null, analisis: null, acciones: [] as Accion[], cambios: [] as Cambio[], firmas: {} as Record<string, string>, falta: faltaSql(e.message), error: e.message };
  /* Las fotos son privadas: se firman por un rato para poder verlas. */
  const a = an.data ? analisis(an.data as Analisis) : null;
  const firmas: Record<string, string> = {};
  if (a?.evidencias.length) {
    const { data } = await supabase.storage.from("ocurrencias").createSignedUrls(a.evidencias.map((x) => x.ruta), 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) firmas[s.path] = s.signedUrl;
  }
  const accs = ((ac.data ?? []) as Accion[]).map(accion);
  const rutasAcc = accs.flatMap((x) => x.evidencias.map((v) => v.ruta));
  if (rutasAcc.length) {
    const { data } = await supabase.storage.from("ocurrencias").createSignedUrls(rutasAcc, 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) firmas[s.path] = s.signedUrl;
  }
  return {
    ...m,
    ocurrencia: o.data ? ({ ...(o.data as Ocurrencia), plan_aplicado: (o.data as Ocurrencia).plan_aplicado ? lista<string>((o.data as Ocurrencia).plan_aplicado) : null }) : null,
    analisis: a, acciones: accs, cambios: ((c.data ?? []) as Cambio[]).map(cambio), firmas,
    falta: false, error: null,
  };
}

/** Los disparadores ACTIVOS de Gestión que todavía no tienen ocurrencia: para abrirla desde ahí. */
export async function disparadoresSinOcurrencia(): Promise<{ id: string; fecha: string; indicador: string; area: string | null; valor: number; meta: string | null }[]> {
  const supabase = await createClient();
  const [d, i, p, o] = await Promise.all([
    supabase.from("gestion_disparadores").select("id, indicador_id, fecha, proceso_id, valor, meta").eq("estado", "activo").limit(500),
    supabase.from("gestion_indicadores").select("id, nombre, proceso_id"),
    supabase.from("gestion_procesos").select("id, nombre"),
    supabase.from("oc_ocurrencias").select("disparador_id").not("disparador_id", "is", null).neq("etapa", "anulada"),
  ]);
  if (d.error || i.error || o.error) return [];
  const ya = new Set(((o.data ?? []) as { disparador_id: string }[]).map((x) => x.disparador_id));
  const ind = new Map(((i.data ?? []) as { id: string; nombre: string; proceso_id: string | null }[]).map((x) => [x.id, x]));
  const pro = new Map(((p.data ?? []) as { id: string; nombre: string }[]).map((x) => [x.id, x.nombre]));
  return ((d.data ?? []) as { id: string; indicador_id: string; fecha: string; proceso_id: string | null; valor: number; meta: string | null }[])
    .filter((x) => !ya.has(x.id))
    .map((x) => {
      const n = ind.get(x.indicador_id);
      return { id: x.id, fecha: x.fecha, indicador: n?.nombre ?? "Indicador", area: pro.get(x.proceso_id ?? n?.proceso_id ?? "") ?? null, valor: Number(x.valor), meta: x.meta };
    })
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}

/** Los procesos (áreas) de Gestión: dónde pasó la ocurrencia. */
export async function procesosGestion(): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("gestion_procesos").select("nombre, activo, orden").order("orden");
  return ((data ?? []) as { nombre: string; activo: boolean }[]).filter((x) => x.activo !== false).map((x) => x.nombre);
}
