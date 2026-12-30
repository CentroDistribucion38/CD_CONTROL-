/**
 * OCURRENCIAS — los tipos y las reglas que comparten pantallas y acciones.
 *
 * El flujo (como SPLAN): ocurrencia → falla conocida → plan de reacción → ¿funcionó?
 *   · funcionó → va al visto bueno del Interventor ABI de su KPI, que la cierra (o la manda a investigar);
 *   · funcionó con ajuste → la propuesta de cambio del plan va a aprobación y la ocurrencia queda abierta en 5W;
 *   · no funcionó o falla nueva → se investiga con el 5W.
 * El 5W va en relevo: Líder OL → Coordinador OL → Interventor ABI (valida) → Líder (cierra y califica). Cada área de
 * Gestión puede tener su propia cadena de personas (oc_cadena_area).
 */

export const SQL_OCURRENCIAS = "supabase/migraciones/2026-12-ocurrencias.sql";
export const SQL_INTERVENTOR_KPI = "supabase/migraciones/2026-12-ocurrencias-interventor-kpi.sql";

/** Un KPI de Gestión con su Interventor ABI (null = cualquiera con el rol de Interventor). */
/** area_id: el área del plan de reacción de ese KPI (con ella, una ocurrencia que viene de un disparador se llena sola). */
export type Kpi = { id: string; codigo: string; nombre: string; interventor_id: string | null; area_id: string | null };
export const SQL_AREA_KPI = "supabase/migraciones/2026-12-ocurrencias-area-por-kpi.sql";

/** ¿Le toca a esta persona la estación del Interventor de esta ocurrencia? El KPI con interventor asignado solo es
 *  de esa persona; sin KPI o sin asignar, de cualquiera con el rol. Quien manda puede siempre. */
export function esSuInterventor(kpiId: string | null, kpis: Kpi[], yo: string | null, misRoles: RolOc[], manda = false): boolean {
  if (manda) return true;
  const asignado = kpiId ? kpis.find((k) => k.id === kpiId)?.interventor_id ?? null : null;
  if (asignado) return !!yo && asignado === yo;
  return misRoles.includes("interventor");
}

export type Area = { id: string; nombre: string; orden: number; activo: boolean };
export type Falla = {
  id: string; area_id: string; fallo: string; causa: string; verificacion: string;
  plan: string[]; version: number; orden: number; activo: boolean; actualizado_en: string;
};
export type Reunion = { id: string; nombre: string; orden: number; activo: boolean };
export type RolOc = "lider" | "coordinador" | "interventor" | "aprobador";
export const ROLES: { k: RolOc; nombre: string; que: string }[] = [
  { k: "lider", nombre: "Líder OL", que: "Abre el 5W, escribe los porqués y al final cierra y califica (1 a 5)" },
  { k: "coordinador", nombre: "Coordinador OL", que: "Revisa el 5W: lo pasa a ABI o lo devuelve" },
  { k: "interventor", nombre: "Interventor ABI", que: "Valida el 5W o lo reversa al Líder" },
  { k: "aprobador", nombre: "Aprueba planes", que: "Aprueba o rechaza los cambios a los planes de reacción" },
];
export type Persona = { id: string; nombre: string; usuario: string; roles: RolOc[] };

export type Resultado = "funciono" | "ajustar" | "no_funciono" | "nueva";
export const RESULTADO: Record<Resultado, string> = {
  funciono: "El plan funcionó",
  ajustar: "Funcionó con ajuste",
  no_funciono: "El plan no funcionó",
  nueva: "Falla nueva",
};
/** abierta = el plan funcionó y espera el visto bueno del Interventor ABI para cerrarse. */
export type Etapa = "abierta" | "investigacion" | "cerrada" | "anulada";

export type Ocurrencia = {
  id: string; codigo: string; fecha: string; turno: string | null; area_id: string | null; proceso: string | null;
  equipo: string | null; descripcion: string; disparador_id: string | null; falla_id: string | null;
  falla_nueva: string | null; plan_version: number | null; plan_aplicado: string[] | null;
  resultado: Resultado | null; investigar: boolean; etapa: Etapa;
  /** El KPI de la ocurrencia (del disparador, o escogido al abrirla). */
  kpi_id?: string | null;
  creado_por: string | null; creado_nombre: string | null; creado_en: string; cerrado_en: string | null;
  anulado_motivo: string | null;
};

export type Evidencia = { ruta: string; nombre: string; tipo: string; bytes: number; en: string };
export type Relevo = { de: number; a: number; en: string; por: string | null; nombre: string | null; nota?: string | null; que: string };

/** Las estaciones del relevo del 5W. */
export const PASOS: { n: number; rol: RolOc | null; quien: string; que: string }[] = [
  { n: 1, rol: "lider", quien: "Líder OL", que: "Arma el 5W" },
  { n: 2, rol: "coordinador", quien: "Coordinador OL", que: "Revisa" },
  { n: 3, rol: "interventor", quien: "Interventor ABI", que: "Valida" },
  { n: 4, rol: "lider", quien: "Líder OL", que: "Cierra y califica" },
  { n: 5, rol: null, quien: "Cerrado", que: "Ocurrencia cerrada" },
];

/** Las etapas del 5W, en el orden del proceso. */
export const ETAPAS_5W = [
  { n: 1, nombre: "Apertura", que: "Qué pasó, dónde y cuándo" },
  { n: 2, nombre: "Análisis · 5 porqués", que: "De 3 a 5 porqués encadenados" },
  { n: 3, nombre: "Causa raíz", que: "A dónde llevan los porqués" },
  { n: 4, nombre: "Evidencias", que: "Fotos y soportes" },
  { n: 5, nombre: "Acciones preventivas", que: "Para que no vuelva a pasar" },
] as const;

export type Analisis = {
  ocurrencia_id: string; problema: string; porques: string[]; causa_raiz: string; evidencias: Evidencia[];
  etapa: number; paso: number; relevos: Relevo[]; calificacion: number | null; calificado_nombre: string | null;
  revision: string | null; lider_id: string | null; lider_nombre: string | null; actualizado_en: string;
};

export type EstadoAccion = "abierta" | "hecha" | "cancelada";
export type Accion = {
  id: string; ocurrencia_id: string; tipo: "correctiva" | "preventiva"; accion: string;
  responsable_id: string | null; responsable: string; reunion: string | null;
  fecha_inicio: string; fecha_limite: string; estado: EstadoAccion; hecha_en: string | null; cierre: string | null;
  evidencias: Evidencia[]; historial: { en: string; nombre: string | null; cambio: string }[];
  creado_en: string; editado_en: string | null;
};

export type Cambio = {
  id: string; tipo: "modificar" | "nueva"; falla_id: string | null; ocurrencia_id: string | null; area_id: string | null;
  fallo: string; causa: string; verificacion: string; plan_antes: string[] | null; plan_propuesto: string[];
  motivo: string; estado: "pendiente" | "aprobado" | "rechazado";
  solicitado_nombre: string | null; solicitado_en: string; revisado_nombre: string | null; revisado_en: string | null;
  nota_revision: string | null;
};

/** Mínimo de porqués para poder enviar el 5W (se puede llegar a 5). */
export const MIN_PORQUES = 3;
export const MAX_PORQUES = 5;

/** Hoy en Bogotá, AAAA-MM-DD. */
export function hoyBogota(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
}
export function sumarDias(d: string, n: number): string {
  const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10);
}

/** El turno de una hora de Bogotá, con los turnos de Gestión (C cruza la medianoche). */
export type TurnoDef = { nombre: string; hora_ini: string; hora_fin: string };
export function turnoDeHora(turnos: TurnoDef[], ahora = new Date()): string | null {
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hour12: false }).format(ahora);
  const m = (t: string) => { const [h, mi] = t.slice(0, 5).split(":").map(Number); return h * 60 + (mi || 0) };
  const x = m(hm);
  for (const t of turnos) {
    if (!t.hora_ini || !t.hora_fin) continue;
    const a = m(t.hora_ini), b = m(t.hora_fin);
    if (a < b ? x >= a && x < b : x >= a || x < b) return t.nombre;
  }
  return null;
}

/** Día corto en español: «21 dic». */
export function diaCorto(d: string | null | undefined): string {
  if (!d) return "—";
  const x = new Date(d.length > 10 ? d : d + "T12:00:00Z");
  return new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", timeZone: "America/Bogota" }).format(x).replace(".", "");
}
export function horaCorta(d: string | null | undefined): string {
  if (!d) return "";
  return new Intl.DateTimeFormat("es-CO", { hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" }).format(new Date(d));
}
export const pct = (v: number | null) => (v == null ? "—" : `${String(Math.round(v * 10) / 10).replace(".", ",")} %`);

/** Una acción vencida: abierta y con el plazo ya pasado. */
export const vencida = (a: Pick<Accion, "estado" | "fecha_limite">, hoy: string) => a.estado === "abierta" && a.fecha_limite < hoy;

/** Las áreas de Gestión en su orden, más las que tenga alguna ocurrencia y ya no estén en el maestro (para no perderlas). */
export function areasDe(procesos: string[], ocurrencias: { proceso: string | null }[]): string[] {
  const extra = [...new Set(ocurrencias.map((o) => o.proceso ?? "").filter((x) => x && !procesos.includes(x)))].sort((a, b) => a.localeCompare(b, "es"));
  return [...procesos, ...extra];
}

/**
 * LA CADENA DE RELEVOS DE UN ÁREA (30 dic 2026: «hay que hacer la cadena de relevos»): quién es el Líder OL, el
 * Coordinador OL y el Interventor ABI del área de Gestión donde pasó la ocurrencia (o.proceso).
 */
export type Cadena = { area: string; lider_id: string | null; coordinador_id: string | null; interventor_id: string | null };
export const SQL_CADENA = "supabase/migraciones/2026-12-ocurrencias-cadena-por-area.sql";
export type RolCadena = "lider" | "coordinador" | "interventor";

/** La persona de la cadena del área para ese puesto (null si el área no tiene cadena o el puesto está vacío). */
export function deLaCadena(rol: RolCadena, area: string | null, cadenas: Cadena[]): string | null {
  const c = area ? cadenas.find((x) => x.area === area) : null;
  if (!c) return null;
  return rol === "lider" ? c.lider_id : rol === "coordinador" ? c.coordinador_id : c.interventor_id;
}

/**
 * ¿LE TOCA a quien mira este puesto del relevo? Si la cadena del área tiene a alguien en ese puesto, solo a esa
 * persona (o a quien manda). Si no, como antes: el interventor asignado al KPI o cualquiera con el rol.
 */
export function leToca(rol: RolCadena, o: { proceso: string | null; kpi_id?: string | null }, cadenas: Cadena[], kpis: Kpi[],
  yo: string | null, misRoles: RolOc[], manda = false): boolean {
  if (manda) return true;
  const asignado = deLaCadena(rol, o.proceso, cadenas);
  if (asignado) return !!yo && asignado === yo;
  if (rol === "interventor") return esSuInterventor(o.kpi_id ?? null, kpis, yo, misRoles);
  return misRoles.includes(rol);
}
