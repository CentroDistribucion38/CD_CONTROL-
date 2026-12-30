"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { misPermisos } from "@/lib/permisos";
import { MAX_PORQUES, MIN_PORQUES, PASOS, SQL_AREA_KPI, SQL_CADENA, type Evidencia, type RolCadena, type Relevo, type Resultado, type RolOc } from "@/modulos/ocurrencias/tipos";

/**
 * OCURRENCIAS · lo que se guarda. Cada acción vuelve a preguntar el permiso y, en el 5W, la estación del relevo:
 * no basta con que la pantalla esconda un botón.
 */
const RUTA = "/ocurrencias";
const refrescar = () => revalidatePath("/ocurrencias", "layout");
const fechaOk = (f: string | null | undefined) => !!f && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(f + "T12:00:00Z"));
const msj = (m: string) => /does not exist|schema cache|Could not find/i.test(m)
  ? "Falta crear Ocurrencias en Supabase: corre supabase/migraciones/2026-12-ocurrencias.sql."
  : m;
const limpio = (t: unknown, max = 2000) => String(t ?? "").replace(/\s+\n/g, "\n").trim().slice(0, max);
const SQL_KPI = "supabase/migraciones/2026-12-ocurrencias-interventor-kpi.sql";
const faltaKpi = (m: string) => /kpi_id|oc_kpi_interventor/.test(m) && /does not exist|schema cache|Could not find/i.test(m);
const pasos = (p: unknown) => (Array.isArray(p) ? p : []).map((x) => limpio(x, 600)).filter(Boolean).slice(0, 15);

type Resp = { ok?: boolean; error?: string };
type Ctx = {
  supabase: Awaited<ReturnType<typeof createClient>>; uid: string; nombre: string; manda: boolean;
  roles: RolOc[]; puede: (ruta: string) => boolean;
};

async function ctx(ruta: string | null = RUTA): Promise<{ error: string } | Ctx> {
  const permisos = await misPermisos();
  if (ruta && !permisos.puedeEditar(ruta)) return { error: "No tienes permiso para guardar en Ocurrencias." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Tu sesión se cerró. Vuelve a entrar." };
  const [{ data: p }, { data: r }] = await Promise.all([
    supabase.from("perfiles").select("nombre, usuario").eq("id", user.id).maybeSingle(),
    supabase.from("oc_personas").select("roles").eq("usuario_id", user.id).maybeSingle(),
  ]);
  const nombre = ((p as { nombre?: string; usuario?: string } | null)?.nombre || (p as { usuario?: string } | null)?.usuario || user.email || "").trim();
  const roles = permisos.manda ? (["lider", "coordinador", "interventor", "aprobador"] as RolOc[])
    : (((r as { roles?: RolOc[] } | null)?.roles ?? []) as RolOc[]);
  return { supabase, uid: user.id, nombre, manda: permisos.manda, roles, puede: permisos.puedeEditar };
}

/** EL KPI DE UN INDICADOR DE GESTIÓN: si ya es KPI, él mismo; si es un PI, su padre. */
async function kpiDeIndicador(c: Ctx, indicadorId: string | null): Promise<string | null> {
  if (!indicadorId) return null;
  const { data } = await c.supabase.from("gestion_indicadores").select("id, tipo, padre_id").eq("id", indicadorId).maybeSingle();
  if (!data) return null;
  const x = data as { id: string; tipo: string | null; padre_id: string | null };
  return String(x.tipo ?? "").toLowerCase() === "kpi" ? x.id : x.padre_id;
}

/**
 * ¿LE TOCA a esta persona ese puesto del relevo en esta ocurrencia? Primero la cadena del área de Gestión donde pasó
 * (si tiene a alguien en ese puesto, solo esa persona); si no, como antes: el interventor del KPI o el rol.
 * Sin el SQL de la cadena corrido, la consulta falla y se sigue por roles.
 */
async function toca(c: Ctx, ocurrenciaId: string, rol: RolCadena): Promise<string | null> {
  if (c.manda) return null;
  const { data: o } = await c.supabase.from("oc_ocurrencias").select("proceso").eq("id", ocurrenciaId).maybeSingle();
  const area = ((o as { proceso?: string | null } | null)?.proceso ?? "").trim();
  if (area) {
    const { data: k, error } = await c.supabase.from("oc_cadena_area").select("lider_id, coordinador_id, interventor_id").eq("area", area).maybeSingle();
    const fila = error ? null : (k as { lider_id: string | null; coordinador_id: string | null; interventor_id: string | null } | null);
    const asignado = fila ? (rol === "lider" ? fila.lider_id : rol === "coordinador" ? fila.coordinador_id : fila.interventor_id) : null;
    if (asignado) {
      if (asignado === c.uid) return null;
      const { data: p } = await c.supabase.from("perfiles").select("nombre, usuario").eq("id", asignado).maybeSingle();
      const n = ((p as { nombre?: string; usuario?: string } | null)?.nombre || (p as { usuario?: string } | null)?.usuario || "la persona asignada").trim();
      const quien = PASOS.find((x) => x.rol === rol)?.quien ?? rol;
      return `En la cadena de relevos de ${area}, el ${quien} es ${n}: este paso le toca a esa persona.`;
    }
  }
  if (rol === "interventor") return puedeInterventor(c, ocurrenciaId);
  return c.roles.includes(rol) ? null : `Este paso le toca al ${PASOS.find((x) => x.rol === rol)?.quien ?? rol}.`;
}

/** ¿Puede esta persona hacer lo del Interventor ABI en esta ocurrencia? Con KPI asignado, solo SU interventor. */
async function puedeInterventor(c: Ctx, ocurrenciaId: string): Promise<string | null> {
  if (c.manda) return null;
  const { data: o, error } = await c.supabase.from("oc_ocurrencias").select("kpi_id").eq("id", ocurrenciaId).maybeSingle();
  const kpi = error ? null : ((o as { kpi_id?: string | null } | null)?.kpi_id ?? null);
  if (kpi) {
    const { data: a, error: e2 } = await c.supabase.from("oc_kpi_interventor").select("interventor_id").eq("kpi_id", kpi).maybeSingle();
    const asignado = e2 ? null : ((a as { interventor_id?: string } | null)?.interventor_id ?? null);
    if (asignado) {
      if (asignado === c.uid) return null;
      const { data: p } = await c.supabase.from("perfiles").select("nombre, usuario").eq("id", asignado).maybeSingle();
      const n = ((p as { nombre?: string; usuario?: string } | null)?.nombre || (p as { usuario?: string } | null)?.usuario || "el interventor asignado").trim();
      return `Esta ocurrencia es del KPI que tiene asignado ${n}: solo esa persona la puede mover.`;
    }
  }
  return c.roles.includes("interventor") ? null : "Este paso le toca al Interventor ABI.";
}

/* =====================================================================
   1. ABRIR LA OCURRENCIA (todo el paso de SPLAN en una sola llamada)
   ===================================================================== */
export async function crearOcurrencia(f: {
  fecha: string; turno: string | null; area_id: string; proceso: string | null; equipo: string | null;
  descripcion: string; disparador_id: string | null;
  falla_id: string | null; falla_nueva: string | null;
  resultado: Resultado; investigar: boolean;
  /** El KPI escogido a mano; si viene de un disparador, se saca solo de su indicador. */
  kpi_id?: string | null;
  /** Cuando el plan se debe ajustar (o la falla es nueva): lo que se propone, que va a aprobación. */
  propuesta?: { plan: string[]; verificacion?: string; motivo: string; causa?: string } | null;
}): Promise<Resp & { id?: string; codigo?: string }> {
  const c = await ctx(); if ("error" in c) return c;
  if (!fechaOk(f.fecha)) return { error: "La fecha no es válida." };
  if (!f.area_id) return { error: "Escoge el área." };
  const descripcion = limpio(f.descripcion, 1500);
  if (descripcion.length < 5) return { error: "Cuenta en una frase qué pasó." };
  const nueva = f.resultado === "nueva";
  if (!nueva && !f.falla_id) return { error: "Escoge la falla conocida." };
  if (nueva && limpio(f.falla_nueva, 300).length < 4) return { error: "Escribe cuál es la falla nueva." };
  /* Lo que no funcionó, una falla nueva o un plan que hay que mejorar se investiga siempre. Lo que funcionó tal cual
     no se cierra solo: va al visto bueno del Interventor ABI (etapa «abierta»), salvo que se pida investigarlo. */
  const investigar = f.resultado === "no_funciono" || f.resultado === "ajustar" || nueva ? true : !!f.investigar;
  let kpi_id: string | null = f.kpi_id || null;
  if (f.disparador_id) {
    const { data: d } = await c.supabase.from("gestion_disparadores").select("indicador_id").eq("id", f.disparador_id).maybeSingle();
    kpi_id = (await kpiDeIndicador(c, (d as { indicador_id?: string } | null)?.indicador_id ?? null)) ?? kpi_id;
  }

  let plan: string[] | null = null, version: number | null = null, falla: { fallo: string; causa: string; verificacion: string } | null = null;
  if (f.falla_id) {
    const { data, error } = await c.supabase.from("oc_fallas").select("fallo, causa, verificacion, plan, version").eq("id", f.falla_id).maybeSingle();
    if (error) return { error: msj(error.message) };
    if (!data) return { error: "Esa falla ya no está en el maestro." };
    plan = (data.plan as string[]) ?? []; version = data.version as number; falla = { fallo: String(data.fallo ?? ""), causa: String(data.causa ?? ""), verificacion: String(data.verificacion ?? "") };
  }
  const prop = f.propuesta;
  if (f.resultado === "ajustar") {
    if (!prop || pasos(prop.plan).length === 0) return { error: "Escribe cómo debe quedar el plan de reacción." };
  }

  const fila = {
    fecha: f.fecha, turno: f.turno || null, area_id: f.area_id, proceso: f.proceso || null, equipo: limpio(f.equipo, 120) || null,
    descripcion, disparador_id: f.disparador_id || null,
    falla_id: f.falla_id || null, falla_nueva: nueva ? limpio(f.falla_nueva, 300) : null,
    plan_version: version, plan_aplicado: plan,
    resultado: f.resultado, investigar,
    etapa: investigar ? "investigacion" : "abierta",
    ...(kpi_id ? { kpi_id } : {}),
    creado_por: c.uid, creado_nombre: c.nombre,
  };
  let { data: o, error: e1 } = await c.supabase.from("oc_ocurrencias").insert(fila).select("id, codigo").single();
  /* Si todavía no se corrió el SQL del interventor por KPI, se guarda igual, sin el KPI. */
  if (e1 && kpi_id && faltaKpi(e1.message)) {
    const sinKpi: Record<string, unknown> = { ...fila }; delete sinKpi.kpi_id;
    ({ data: o, error: e1 } = await c.supabase.from("oc_ocurrencias").insert(sinKpi).select("id, codigo").single());
  }
  if (!e1 && !o) return { error: "No se pudo guardar la ocurrencia." };
  if (e1 || !o) return { error: /oc_ocurrencias_disparador/.test(e1?.message ?? "") ? "Ese disparador ya tiene su ocurrencia."
    : msj(e1?.message ?? "") };

  /* EL CAMBIO DEL PLAN VA A APROBACIÓN: no cambia solo. */
  if ((f.resultado === "ajustar" && f.falla_id) || (nueva && prop && pasos(prop.plan).length)) {
    const { error: e2 } = await c.supabase.from("oc_cambios_plan").insert({
      tipo: nueva ? "nueva" : "modificar", falla_id: nueva ? null : f.falla_id, ocurrencia_id: o.id, area_id: f.area_id,
      fallo: nueva ? limpio(f.falla_nueva, 300) : falla?.fallo ?? "",
      causa: nueva ? limpio(prop?.causa, 300) : falla?.causa ?? "",
      verificacion: limpio(prop?.verificacion, 600) || (falla?.verificacion ?? ""),
      plan_antes: nueva ? null : plan, plan_propuesto: pasos(prop?.plan),
      motivo: limpio(prop?.motivo) || (nueva ? "Falla nueva encontrada en una ocurrencia" : `Ajuste propuesto desde la ocurrencia ${o.codigo}`),
      solicitado_por: c.uid, solicitado_nombre: c.nombre,
    });
    if (e2) return { error: `La ocurrencia ${o.codigo} quedó guardada, pero la propuesta del plan no: ${msj(e2.message)}`, id: o.id, codigo: o.codigo };
  }

  if (investigar) {
    const { error: e3 } = await c.supabase.from("oc_analisis").insert({
      ocurrencia_id: o.id, problema: descripcion, lider_id: c.uid, lider_nombre: c.nombre, actualizado_por: c.uid,
      relevos: [{ de: 0, a: 1, en: new Date().toISOString(), por: c.uid, nombre: c.nombre, que: "Abrió la investigación" }],
    });
    if (e3) return { error: `La ocurrencia ${o.codigo} quedó guardada, pero no se pudo abrir el 5W: ${msj(e3.message)}`, id: o.id, codigo: o.codigo };
  }
  refrescar();
  return { ok: true, id: o.id, codigo: o.codigo };
}

/** Investigar una ocurrencia que se había finalizado sin investigar. */
export async function investigarDespues(id: string): Promise<Resp> {
  const c = await ctx(); if ("error" in c) return c;
  const { data: o, error } = await c.supabase.from("oc_ocurrencias").select("descripcion, etapa").eq("id", id).maybeSingle();
  if (error) return { error: msj(error.message) };
  if (!o) return { error: "Esa ocurrencia ya no está." };
  if (o.etapa === "anulada") return { error: "Esa ocurrencia está anulada." };
  const { data: ya } = await c.supabase.from("oc_analisis").select("ocurrencia_id").eq("ocurrencia_id", id).maybeSingle();
  if (!ya) {
    const { error: e } = await c.supabase.from("oc_analisis").insert({
      ocurrencia_id: id, problema: o.descripcion, lider_id: c.uid, lider_nombre: c.nombre, actualizado_por: c.uid,
      relevos: [{ de: 0, a: 1, en: new Date().toISOString(), por: c.uid, nombre: c.nombre, que: "Abrió la investigación" }],
    });
    if (e) return { error: msj(e.message) };
  }
  const { error: e2 } = await c.supabase.from("oc_ocurrencias").update({ investigar: true, etapa: "investigacion", cerrado_en: null, cerrado_por: null }).eq("id", id);
  if (e2) return { error: msj(e2.message) };
  refrescar();
  return { ok: true };
}

export async function anularOcurrencia(id: string, motivo: string): Promise<Resp> {
  const c = await ctx(); if ("error" in c) return c;
  if (limpio(motivo).length < 4) return { error: "Escribe por qué se anula." };
  const { error } = await c.supabase.from("oc_ocurrencias").update({ etapa: "anulada", anulado_motivo: limpio(motivo, 500) }).eq("id", id);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/* =====================================================================
   2. EL 5W: guardar (borrador o seguir) y el relevo
   ===================================================================== */
async function cargar5w(c: Ctx, id: string) {
  const { data, error } = await c.supabase.from("oc_analisis").select("*").eq("ocurrencia_id", id).maybeSingle();
  if (error) return { error: msj(error.message) };
  if (!data) return { error: "Esta ocurrencia no tiene 5W abierto." };
  return { a: data as { paso: number; porques: string[]; causa_raiz: string; problema: string; relevos: Relevo[]; lider_id: string | null; etapa: number } };
}
const tiene = (c: Ctx, r: RolOc) => c.manda || c.roles.includes(r);

/** Guarda lo escrito del 5W. Solo en la estación del Líder (1) y solo él (o quien manda). */
export async function guardar5w(f: { id: string; problema: string; porques: string[]; causa_raiz: string; etapa: number }): Promise<Resp> {
  const c = await ctx(); if ("error" in c) return c;
  const r = await cargar5w(c, f.id); if ("error" in r) return { error: r.error };
  if (r.a.paso !== 1) return { error: "El 5W ya se envió: solo se puede escribir cuando está en manos del Líder OL." };
  { const e = await toca(c, f.id, "lider"); if (e) return { error: e }; }
  const p = (Array.isArray(f.porques) ? f.porques : []).slice(0, MAX_PORQUES).map((x) => limpio(x, 800));
  /* Es una cadena: no se puede responder el 3 sin el 2. */
  for (let k = 1; k < p.length; k++) if (p[k] && !p[k - 1]) return { error: `Responde el porqué ${k} antes del ${k + 1}.` };
  while (p.length && !p[p.length - 1]) p.pop();
  const { error } = await c.supabase.from("oc_analisis").update({
    problema: limpio(f.problema, 1500), porques: p, causa_raiz: limpio(f.causa_raiz, 1500),
    etapa: Math.min(5, Math.max(1, Math.round(Number(f.etapa) || 1))),
    actualizado_en: new Date().toISOString(), actualizado_por: c.uid,
  }).eq("ocurrencia_id", f.id);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

export async function evidencias5w(id: string, evidencias: Evidencia[]): Promise<Resp> {
  const c = await ctx(); if ("error" in c) return c;
  const r = await cargar5w(c, id); if ("error" in r) return { error: r.error };
  if (r.a.paso !== 1 && r.a.paso !== 4) return { error: "Las evidencias se cargan cuando el 5W está en manos del Líder OL." };
  { const e = await toca(c, id, "lider"); if (e) return { error: e }; }
  const ev = (Array.isArray(evidencias) ? evidencias : []).filter((x) => x && typeof x.ruta === "string" && x.ruta.startsWith(id + "/")).slice(0, 30);
  const { error } = await c.supabase.from("oc_analisis").update({ evidencias: ev, actualizado_en: new Date().toISOString(), actualizado_por: c.uid }).eq("ocurrencia_id", id);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/** EL RELEVO. Cada estación solo puede hacer lo suyo. */
export async function relevo(f: { id: string; que: "enviar" | "aprobar" | "devolver" | "validar" | "reversar" | "cerrar"; nota?: string; calificacion?: number }): Promise<Resp> {
  const c = await ctx(); if ("error" in c) return c;
  const r = await cargar5w(c, f.id); if ("error" in r) return { error: r.error };
  const a = r.a;
  const nota = limpio(f.nota, 1000);
  let a2 = a.paso, extra: Record<string, unknown> = {}, que = "";
  const estacion = PASOS.find((x) => x.n === a.paso);
  const deber = (rol: RolCadena) => toca(c, f.id, rol);

  switch (f.que) {
    case "enviar": {
      if (a.paso !== 1) return { error: "El 5W no está en manos del Líder OL." };
      const e = await deber("lider"); if (e) return { error: e };
      const porques = (a.porques ?? []).filter((x) => x?.trim());
      if (!a.problema?.trim()) return { error: "Falta la apertura: qué pasó." };
      if (porques.length < MIN_PORQUES) return { error: `Faltan porqués: van ${porques.length} de al menos ${MIN_PORQUES}.` };
      if (!a.causa_raiz?.trim()) return { error: "Falta la causa raíz." };
      const { count } = await c.supabase.from("oc_acciones").select("id", { count: "exact", head: true }).eq("ocurrencia_id", f.id).eq("tipo", "preventiva").neq("estado", "cancelada");
      if (!count) return { error: "Falta al menos una acción preventiva." };
      a2 = 2; que = "Envió el 5W al Coordinador OL"; extra = { revision: null };
      break;
    }
    case "aprobar": {
      if (a.paso !== 2) return { error: "El 5W no está en revisión del Coordinador OL." };
      const e = await deber("coordinador"); if (e) return { error: e };
      a2 = 3; que = "Aprobó y pasó al Interventor ABI";
      break;
    }
    case "devolver": {
      if (a.paso !== 2) return { error: "El 5W no está en revisión del Coordinador OL." };
      const e = await deber("coordinador"); if (e) return { error: e };
      if (nota.length < 5) return { error: "Escribe qué hay que corregir." };
      a2 = 1; que = "Devolvió al Líder OL"; extra = { revision: nota };
      break;
    }
    case "validar": {
      if (a.paso !== 3) return { error: "El 5W no está con el Interventor ABI." };
      const e = await deber("interventor"); if (e) return { error: e };
      /* LA CALIFICACIÓN VA CON EL CIERRE (30 dic 2026: «la calificación se debe hacer con el cerrado, no en interventor»). */
      a2 = 4; que = "Validó el 5W"; extra = { revision: null };
      break;
    }
    case "reversar": {
      if (a.paso !== 3) return { error: "El 5W no está con el Interventor ABI." };
      const e = await deber("interventor"); if (e) return { error: e };
      if (nota.length < 5) return { error: "Escribe qué está mal para que el Líder lo corrija." };
      a2 = 1; que = "Reversó al Líder OL"; extra = { revision: nota, calificacion: null, calificado_por: null, calificado_nombre: null };
      break;
    }
    case "cerrar": {
      if (a.paso !== 4) return { error: "El 5W todavía no está validado por ABI." };
      const e = await deber("lider"); if (e) return { error: e };
      const cal = Math.round(Number(f.calificacion));
      if (!(cal >= 1 && cal <= 5)) return { error: "Califica el 5W de 1 a 5 estrellas para cerrar." };
      a2 = 5; que = `Cerró y calificó ${cal}/5`; extra = { calificacion: cal, calificado_por: c.uid, calificado_nombre: c.nombre };
      break;
    }
    default: return { error: "Paso desconocido." };
  }
  const relevos = [...(Array.isArray(a.relevos) ? a.relevos : []),
    { de: a.paso, a: a2, en: new Date().toISOString(), por: c.uid, nombre: c.nombre, nota: nota || null, que } satisfies Relevo];
  const { error } = await c.supabase.from("oc_analisis").update({ paso: a2, relevos, ...extra, actualizado_en: new Date().toISOString(), actualizado_por: c.uid }).eq("ocurrencia_id", f.id);
  if (error) return { error: msj(error.message) };
  if (a2 === 5) {
    const { error: e2 } = await c.supabase.from("oc_ocurrencias").update({ etapa: "cerrada", cerrado_en: new Date().toISOString(), cerrado_por: c.uid }).eq("id", f.id);
    if (e2) return { error: msj(e2.message) };
  }
  void estacion;
  refrescar();
  return { ok: true };
}

/**
 * EL VISTO BUENO DEL INTERVENTOR ABI a una ocurrencia cuyo plan funcionó (etapa «abierta»): la cierra, o la manda a
 * investigar con el 5W si ve que hay que mejorar. Solo el interventor del KPI de la ocurrencia (o quien manda).
 */
export async function vistoBueno(f: { id: string; que: "cerrar" | "investigar"; nota?: string }): Promise<Resp> {
  const c = await ctx(); if ("error" in c) return c;
  const { data: o, error } = await c.supabase.from("oc_ocurrencias").select("etapa, descripcion, creado_por, creado_nombre").eq("id", f.id).maybeSingle();
  if (error) return { error: msj(error.message) };
  if (!o) return { error: "Esa ocurrencia ya no está." };
  if (o.etapa !== "abierta") return { error: "Esa ocurrencia ya no está esperando el visto bueno." };
  const e = await toca(c, f.id, "interventor"); if (e) return { error: e };
  if (f.que === "investigar") {
    const nota = limpio(f.nota, 1000);
    if (nota.length < 5) return { error: "Escribe qué hay que mejorar para que se investigue." };
    /* El 5W lo abre el Interventor, pero queda en manos de quien registró la ocurrencia (el Líder OL). */
    const { data: ya } = await c.supabase.from("oc_analisis").select("ocurrencia_id").eq("ocurrencia_id", f.id).maybeSingle();
    if (!ya) {
      const { error: e1 } = await c.supabase.from("oc_analisis").insert({
        ocurrencia_id: f.id, problema: o.descripcion, lider_id: o.creado_por, lider_nombre: o.creado_nombre,
        actualizado_por: c.uid, revision: `Interventor ABI (${c.nombre}): ${nota}`,
        relevos: [{ de: 0, a: 1, en: new Date().toISOString(), por: c.uid, nombre: c.nombre, nota, que: "El Interventor ABI la mandó a investigar" }],
      });
      if (e1) return { error: msj(e1.message) };
    }
    const { error: e3 } = await c.supabase.from("oc_ocurrencias").update({ investigar: true, etapa: "investigacion" }).eq("id", f.id);
    if (e3) return { error: msj(e3.message) };
    refrescar();
    return { ok: true };
  }
  const { error: e2 } = await c.supabase.from("oc_ocurrencias")
    .update({ etapa: "cerrada", cerrado_en: new Date().toISOString(), cerrado_por: c.uid }).eq("id", f.id).eq("etapa", "abierta");
  if (e2) return { error: msj(e2.message) };
  refrescar();
  return { ok: true };
}

/* =====================================================================
   3. LAS ACCIONES
   ===================================================================== */
export async function guardarAccion(f: {
  id?: string | null; ocurrencia_id: string; tipo: "correctiva" | "preventiva"; accion: string;
  responsable_id: string | null; responsable: string; reunion: string | null; fecha_limite: string;
}): Promise<Resp & { id?: string }> {
  const permisos = await misPermisos();
  const ruta = permisos.puedeEditar(RUTA) ? RUTA : "/ocurrencias/acciones";
  const c = await ctx(ruta); if ("error" in c) return c;
  const accion = limpio(f.accion, 1000);
  if (accion.length < 4) return { error: "Describe la acción." };
  if (!f.responsable_id && limpio(f.responsable, 120).length < 3) return { error: "Escoge el responsable." };
  if (!fechaOk(f.fecha_limite)) return { error: "Escoge el plazo." };
  const fila = {
    tipo: f.tipo === "correctiva" ? "correctiva" : "preventiva", accion,
    responsable_id: f.responsable_id || null, responsable: limpio(f.responsable, 120), reunion: limpio(f.reunion, 120) || null,
    fecha_limite: f.fecha_limite,
  };
  if (f.id) {
    const { data: antes, error: e0 } = await c.supabase.from("oc_acciones").select("*").eq("id", f.id).maybeSingle();
    if (e0) return { error: msj(e0.message) };
    if (!antes) return { error: "Esa acción ya no está." };
    const cambios: string[] = [];
    if (antes.accion !== fila.accion) cambios.push("acción");
    if ((antes.responsable_id ?? null) !== fila.responsable_id || antes.responsable !== fila.responsable) cambios.push(`responsable → ${fila.responsable}`);
    if (antes.fecha_limite !== fila.fecha_limite) cambios.push(`plazo ${antes.fecha_limite} → ${fila.fecha_limite}`);
    if (!cambios.length) return { ok: true, id: f.id };
    const historial = [...(Array.isArray(antes.historial) ? antes.historial : []), { en: new Date().toISOString(), nombre: c.nombre, cambio: "Editó: " + cambios.join(" · ") }];
    const { error } = await c.supabase.from("oc_acciones").update({ ...fila, historial, editado_en: new Date().toISOString() }).eq("id", f.id);
    if (error) return { error: msj(error.message) };
    refrescar();
    return { ok: true, id: f.id };
  }
  const { data, error } = await c.supabase.from("oc_acciones").insert({
    ...fila, ocurrencia_id: f.ocurrencia_id, creado_por: c.uid,
    historial: [{ en: new Date().toISOString(), nombre: c.nombre, cambio: "Creó la acción" }],
  }).select("id").single();
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true, id: data.id };
}

export async function estadoAccion(f: { id: string; estado: "abierta" | "hecha" | "cancelada"; cierre?: string; evidencias?: Evidencia[] }): Promise<Resp> {
  const permisos = await misPermisos();
  const ruta = permisos.puedeEditar(RUTA) ? RUTA : "/ocurrencias/acciones";
  const c = await ctx(ruta); if ("error" in c) return c;
  const { data: antes, error: e0 } = await c.supabase.from("oc_acciones").select("estado, historial, ocurrencia_id, evidencias").eq("id", f.id).maybeSingle();
  if (e0) return { error: msj(e0.message) };
  if (!antes) return { error: "Esa acción ya no está." };
  const cierre = limpio(f.cierre, 1000);
  if (f.estado === "cancelada" && cierre.length < 4) return { error: "Escribe por qué se cancela." };
  if (f.estado === "hecha" && cierre.length < 4) return { error: "Cuenta qué se hizo." };
  const ev = f.evidencias ? f.evidencias.filter((x) => x?.ruta?.startsWith(String(antes.ocurrencia_id) + "/")).slice(0, 20) : antes.evidencias;
  const historial = [...(Array.isArray(antes.historial) ? antes.historial : []), {
    en: new Date().toISOString(), nombre: c.nombre,
    cambio: f.estado === "hecha" ? `La dio por hecha: ${cierre}` : f.estado === "cancelada" ? `La canceló: ${cierre}` : "La volvió a abrir",
  }];
  const { error } = await c.supabase.from("oc_acciones").update({
    estado: f.estado, cierre: f.estado === "abierta" ? null : cierre, evidencias: ev,
    hecha_en: f.estado === "hecha" ? new Date().toISOString() : null, historial, editado_en: new Date().toISOString(),
  }).eq("id", f.id);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

export async function borrarAccion(id: string): Promise<Resp> {
  const c = await ctx(); if ("error" in c) return c;
  const { data: a } = await c.supabase.from("oc_acciones").select("ocurrencia_id").eq("id", id).maybeSingle();
  if (!a) return { error: "Esa acción ya no está." };
  const r = await cargar5w(c, String(a.ocurrencia_id));
  if (!("error" in r) && r.a.paso !== 1) return { error: "El 5W ya se envió: la acción no se borra, se cancela con su motivo." };
  const { error } = await c.supabase.from("oc_acciones").delete().eq("id", id);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/* =====================================================================
   4. LOS PLANES DE REACCIÓN: proponer y aprobar cambios; el maestro
   ===================================================================== */
export async function proponerCambio(f: { falla_id: string; plan: string[]; verificacion: string; motivo: string }): Promise<Resp> {
  const c = await ctx(null);
  if ("error" in c) return c;
  if (!c.puede(RUTA) && !c.puede("/ocurrencias/planes")) return { error: "No tienes permiso para proponer cambios." };
  const plan = pasos(f.plan);
  if (!plan.length) return { error: "El plan debe tener al menos un paso." };
  if (limpio(f.motivo).length < 5) return { error: "Escribe por qué se cambia el plan." };
  const { data: x, error: e0 } = await c.supabase.from("oc_fallas").select("area_id, fallo, causa, verificacion, plan").eq("id", f.falla_id).maybeSingle();
  if (e0) return { error: msj(e0.message) };
  if (!x) return { error: "Esa falla ya no está." };
  const { error } = await c.supabase.from("oc_cambios_plan").insert({
    tipo: "modificar", falla_id: f.falla_id, area_id: x.area_id, fallo: x.fallo, causa: x.causa,
    verificacion: limpio(f.verificacion, 600) || x.verificacion, plan_antes: x.plan, plan_propuesto: plan,
    motivo: limpio(f.motivo), solicitado_por: c.uid, solicitado_nombre: c.nombre,
  });
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

export async function revisarCambio(id: string, aprobar: boolean, nota: string): Promise<Resp> {
  const c = await ctx(null); if ("error" in c) return c;
  if (!tiene(c, "aprobador")) return { error: "Solo quien aprueba planes de reacción puede revisar cambios." };
  const { error } = await c.supabase.rpc("oc_revisar_cambio", { p_id: id, p_aprobar: aprobar, p_nota: limpio(nota) || null });
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/** El maestro edita directo (queda la versión). */
export async function guardarFalla(f: { id?: string | null; area_id: string; fallo: string; causa: string; verificacion: string; plan: string[]; activo: boolean }): Promise<Resp> {
  const c = await ctx("/ocurrencias/planes"); if ("error" in c) return c;
  const fallo = limpio(f.fallo, 300);
  if (fallo.length < 3) return { error: "Escribe la falla." };
  if (!f.area_id) return { error: "Escoge el área." };
  const fila = { area_id: f.area_id, fallo, causa: limpio(f.causa, 300), verificacion: limpio(f.verificacion, 600), plan: pasos(f.plan), activo: !!f.activo, actualizado_en: new Date().toISOString(), actualizado_por: c.uid };
  if (f.id) {
    const { data: antes } = await c.supabase.from("oc_fallas").select("plan, version").eq("id", f.id).maybeSingle();
    const cambioPlan = JSON.stringify(antes?.plan ?? []) !== JSON.stringify(fila.plan);
    const { error } = await c.supabase.from("oc_fallas").update({ ...fila, ...(cambioPlan ? { version: Number(antes?.version ?? 1) + 1 } : {}) }).eq("id", f.id);
    if (error) return { error: msj(error.message) };
  } else {
    const { data: mx } = await c.supabase.from("oc_fallas").select("orden").eq("area_id", f.area_id).order("orden", { ascending: false }).limit(1).maybeSingle();
    const { error } = await c.supabase.from("oc_fallas").insert({ ...fila, orden: Number(mx?.orden ?? 0) + 1 });
    if (error) return { error: msj(error.message) };
  }
  refrescar();
  return { ok: true };
}

export async function guardarPersona(usuario_id: string, roles: RolOc[]): Promise<Resp> {
  const c = await ctx("/ocurrencias/planes"); if ("error" in c) return c;
  const ok: RolOc[] = ["lider", "coordinador", "interventor", "aprobador"];
  const rs = [...new Set((roles ?? []).filter((r) => ok.includes(r)))];
  const { error } = rs.length
    ? await c.supabase.from("oc_personas").upsert({ usuario_id, roles: rs, actualizado_en: new Date().toISOString() })
    : await c.supabase.from("oc_personas").delete().eq("usuario_id", usuario_id);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/** EL INTERVENTOR ABI DE UN KPI (null = se quita y queda para cualquiera con el rol). */
export async function guardarKpiInterventor(kpi_id: string, interventor_id: string | null): Promise<Resp> {
  const c = await ctx("/ocurrencias/planes"); if ("error" in c) return c;
  if (!kpi_id) return { error: "Falta el KPI." };
  if (interventor_id) {
    const { data: p } = await c.supabase.from("oc_personas").select("roles").eq("usuario_id", interventor_id).maybeSingle();
    const rs = ((p as { roles?: RolOc[] } | null)?.roles ?? []) as RolOc[];
    if (!rs.includes("interventor")) return { error: "Esa persona no tiene el rol de Interventor ABI. Dáselo primero en Personas y roles." };
  }
  /* Se actualiza solo el interventor: el área del plan del KPI se queda como está. Quitarlo deja la fila con su área
     (si el SQL del área todavía no se corrió, el interventor es obligatorio y quitarlo borra la fila, como antes). */
  let { error } = await c.supabase.from("oc_kpi_interventor").upsert({ kpi_id, interventor_id, actualizado_en: new Date().toISOString(), actualizado_por: c.uid });
  if (error && !interventor_id && /null value|not-null/i.test(error.message)) ({ error } = await c.supabase.from("oc_kpi_interventor").delete().eq("kpi_id", kpi_id));
  if (error) return { error: faltaKpi(error.message) ? `Falta correr ${SQL_KPI} en Supabase.` : msj(error.message) };
  refrescar();
  return { ok: true };
}

/** EL ÁREA DEL PLAN DE REACCIÓN DE UN KPI: con ella, la ocurrencia que viene de un disparador de ese KPI se llena sola. */
export async function guardarKpiArea(kpi_id: string, area_id: string | null): Promise<Resp> {
  const c = await ctx("/ocurrencias/planes"); if ("error" in c) return c;
  if (!kpi_id) return { error: "Falta el KPI." };
  const { error } = await c.supabase.from("oc_kpi_interventor").upsert({ kpi_id, area_id, actualizado_en: new Date().toISOString(), actualizado_por: c.uid });
  if (error) return { error: /area_id|null value|not-null|schema cache/i.test(error.message) ? `Falta correr ${SQL_AREA_KPI} en Supabase.` : msj(error.message) };
  refrescar();
  return { ok: true };
}

export async function guardarReunion(f: { id?: string | null; nombre: string; activo: boolean }): Promise<Resp> {
  const c = await ctx("/ocurrencias/planes"); if ("error" in c) return c;
  const nombre = limpio(f.nombre, 120);
  if (nombre.length < 3) return { error: "Escribe el nombre de la reunión." };
  if (f.id) {
    const { error } = await c.supabase.from("oc_reuniones").update({ nombre, activo: !!f.activo }).eq("id", f.id);
    if (error) return { error: /duplicate|unique/i.test(error.message) ? "Ya existe una reunión con ese nombre." : msj(error.message) };
  } else {
    const { data: mx } = await c.supabase.from("oc_reuniones").select("orden").order("orden", { ascending: false }).limit(1).maybeSingle();
    const { error } = await c.supabase.from("oc_reuniones").insert({ nombre, activo: true, orden: Number(mx?.orden ?? 0) + 1 });
    if (error) return { error: /duplicate|unique/i.test(error.message) ? "Ya existe una reunión con ese nombre." : msj(error.message) };
  }
  refrescar();
  return { ok: true };
}

/** LA CADENA DE RELEVOS DE UN ÁREA: quién es su Líder OL, su Coordinador OL y su Interventor ABI (vacío = por roles). */
export async function guardarCadena(f: { area: string; lider_id: string | null; coordinador_id: string | null; interventor_id: string | null }): Promise<Resp> {
  const c = await ctx("/ocurrencias/planes"); if ("error" in c) return c;
  const area = limpio(f.area, 120);
  if (!area) return { error: "Falta el área." };
  const { error } = await c.supabase.from("oc_cadena_area").upsert({
    area, lider_id: f.lider_id || null, coordinador_id: f.coordinador_id || null, interventor_id: f.interventor_id || null,
    actualizado_en: new Date().toISOString(), actualizado_por: c.uid,
  });
  if (error) return { error: /oc_cadena_area|does not exist|schema cache|Could not find/i.test(error.message) ? `Falta correr ${SQL_CADENA} en Supabase.` : msj(error.message) };
  refrescar();
  return { ok: true };
}
