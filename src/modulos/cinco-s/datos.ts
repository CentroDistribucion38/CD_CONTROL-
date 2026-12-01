/**
 * 5S — LO QUE SE LEE DE LA BASE (servidor). Una lectura arma el maestro (reglas, áreas, responsables, checklist);
 * otra, las inspecciones. Si falta correr el SQL, se dice con `falta` y la pantalla lo explica.
 */
import { createClient } from "@/lib/supabase/server";
import { FORMATO_5S, type Accion5S, type Area5S, type Envio5S, type Formato5S, type Hallazgo5S, type Inspeccion5S, type ItemInspeccion, type Programada5S, type Punto5S, type Responsable5S, type Seccion5S, type UsuarioApp, type Zona5S } from "./cinco-s";

export type Maestro5S = {
  falta: boolean; error: string | null;
  meta: number; areas: Area5S[]; responsables: Responsable5S[]; puntos: Punto5S[]; zonas: Zona5S[];
  /** Qué se evalúa (5S, PTL…). Sin el SQL del paso 6 viene solo 5S, como antes. */
  formatos: Formato5S[];
};

const esFalta = (e: { message: string; code?: string }) =>
  e.code === "42P01" || /does not exist|no existe|schema cache/i.test(e.message);

export async function leerMaestro5S(): Promise<Maestro5S> {
  const sb = await createClient();
  const [r, a, s, p, z, fo, se] = await Promise.all([
    sb.from("s5_reglas").select("meta").eq("id", 1).maybeSingle(),
    sb.from("s5_areas").select("*").order("orden").order("nombre"),
    sb.from("s5_responsables").select("*").order("nombre"),
    sb.from("s5_puntos").select("*").order("orden"),
    /* Las zonas son del paso 2: si su SQL no se ha corrido, no hay zonas y todo lo demás sigue. */
    sb.from("s5_zonas").select("*").order("orden").order("nombre"),
    /* Formatos y secciones son del paso 6 (2026-11-cinco-s-6-formatos.sql). */
    sb.from("s5_formatos").select("*").order("orden").order("nombre"),
    sb.from("s5_secciones").select("*").order("orden"),
  ]);
  const e = a.error ?? p.error ?? s.error ?? r.error;
  if (e) return { falta: esFalta(e), error: esFalta(e) ? null : e.message, meta: 90, areas: [], responsables: [], puntos: [], zonas: [], formatos: [FORMATO_5S] };
  const secciones = (se.error ? [] : se.data ?? []) as (Seccion5S & { formato_id: string; activa: boolean })[];
  const formatos: Formato5S[] = fo.error || !fo.data?.length ? [FORMATO_5S]
    : (fo.data as Omit<Formato5S, "secciones">[]).map((f) => ({
        ...f, meta: f.meta == null ? null : Number(f.meta),
        secciones: secciones.filter((x) => x.formato_id === f.id && x.activa !== false)
          .map(({ clave, nombre, corto, que, jp, orden }) => ({ clave, nombre, corto, que, jp, orden })),
      }));
  return {
    falta: false, error: null,
    meta: Number(r.data?.meta ?? 90),
    areas: ((a.data ?? []) as Area5S[]).map((x) => ({ ...x, meta: x.meta == null ? null : Number(x.meta) })),
    responsables: (s.data ?? []) as Responsable5S[],
    puntos: ((p.data ?? []) as Punto5S[]).map((x) => ({ ...x, peso: Number(x.peso) })),
    zonas: z.error ? [] : (z.data ?? []) as Zona5S[],
    formatos,
  };
}

/** Solo los formatos con sus secciones (para el informe de una inspección). Sin el SQL del paso 6: solo 5S. */
export async function leerFormatos5S(): Promise<Formato5S[]> {
  const sb = await createClient();
  const [fo, se] = await Promise.all([
    sb.from("s5_formatos").select("*").order("orden"),
    sb.from("s5_secciones").select("*").order("orden"),
  ]);
  if (fo.error || !fo.data?.length) return [FORMATO_5S];
  const secciones = (se.data ?? []) as (Seccion5S & { formato_id: string; activa: boolean })[];
  return (fo.data as Omit<Formato5S, "secciones">[]).map((f) => ({
    ...f, meta: f.meta == null ? null : Number(f.meta),
    secciones: secciones.filter((x) => x.formato_id === f.id).map(({ clave, nombre, corto, que, jp, orden }) => ({ clave, nombre, corto, que, jp, orden })),
  }));
}

/** Las inspecciones, de la más nueva a la más vieja (hasta 2000: un año largo de auditorías semanales por área). */
export async function leerInspecciones5S(): Promise<{ falta: boolean; error: string | null; filas: Inspeccion5S[] }> {
  const sb = await createClient();
  const { data, error } = await sb.from("v_s5_inspecciones").select("*")
    .order("fecha", { ascending: false }).order("creado", { ascending: false }).limit(2000);
  if (error) return { falta: esFalta(error), error: esFalta(error) ? null : error.message, filas: [] };
  return {
    falta: false, error: null,
    filas: ((data ?? []) as Inspeccion5S[]).map((x) => ({
      ...x, cumplimiento: Number(x.cumplimiento), meta: Number(x.meta),
      por_s: Object.fromEntries(Object.entries(x.por_s ?? {}).map(([k, v]) => [k, v == null ? null : Number(v)])),
    })),
  };
}

/** El nombre de quien entró: es el auditor de lo que inspeccione. */
/** Los usuarios activos de CONTROL (nombre o, si no tiene, el usuario) con su cargo, para escoger responsable o auditor. */
export async function leerUsuarios5S(): Promise<UsuarioApp[]> {
  const sb = await createClient();
  const [{ data }, cg] = await Promise.all([
    sb.from("perfiles").select("id, nombre, usuario").eq("activo", true).order("nombre"),
    /* El cargo que se le escribió en una inspección (paso 10; sin su SQL, ninguno). */
    sb.from("s5_cargos_usuario").select("perfil_id, cargo"),
  ]);
  const cargo = new Map(((cg.error ? [] : cg.data) ?? []).map((x) => [x.perfil_id as string, x.cargo as string]));
  return ((data ?? []) as { id: string; nombre: string | null; usuario: string | null }[])
    .map((u) => ({ id: u.id, nombre: (u.nombre ?? "").trim() || (u.usuario ?? "").trim(), cargo: cargo.get(u.id) ?? null }))
    .filter((u) => u.nombre);
}

/** El id de quien entró (para saber su cargo de auditor). */
export async function miId(): Promise<string | null> {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  return user?.id ?? null;
}

export async function miNombre(): Promise<string> {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return "";
  const { data } = await sb.from("perfiles").select("nombre, usuario").eq("id", user.id).maybeSingle();
  return (data?.nombre || data?.usuario || "").trim();
}

/** El cronograma con su estado calculado. `falta` = no se ha corrido el SQL del paso 2. */
export async function leerCronograma5S(): Promise<{ falta: boolean; error: string | null; filas: Programada5S[] }> {
  const sb = await createClient();
  const { data, error } = await sb.from("v_s5_cronograma").select("*").order("desde").limit(3000);
  if (error) return { falta: esFalta(error), error: esFalta(error) ? null : error.message, filas: [] };
  return {
    falta: false, error: null,
    filas: ((data ?? []) as Programada5S[]).map((x) => ({
      ...x, cumplimiento: x.cumplimiento == null ? null : Number(x.cumplimiento), meta: x.meta == null ? null : Number(x.meta),
    })),
  };
}

/** Los puntos que no cumplieron (para «lo que más se repite» del Tablero). */
export async function leerNoCumple5S(): Promise<{ inspeccion_id: string; s: string; pregunta: string; zona: string | null; severidad: string | null }[]> {
  const sb = await createClient();
  const { data, error } = await sb.from("s5_inspeccion_puntos").select("*").eq("resultado", "no_cumple").limit(5000);
  if (error) return [];
  return (data ?? []).map((x) => ({ inspeccion_id: x.inspeccion_id, s: x.s, pregunta: x.pregunta, zona: x.zona ?? null, severidad: x.severidad }));
}

/** Los hallazgos con su plan y estado (paso 3). `falta` = no se ha corrido 2026-11-cinco-s-3.sql. */
export async function leerHallazgos5S(): Promise<{ falta: boolean; error: string | null; filas: Hallazgo5S[] }> {
  const sb = await createClient();
  const { data, error } = await sb.from("v_s5_hallazgos").select("*")
    .order("fecha", { ascending: false }).order("orden").limit(3000);
  if (error) return { falta: esFalta(error), error: esFalta(error) ? null : error.message, filas: [] };
  return { falta: false, error: null, filas: (data ?? []) as Hallazgo5S[] };
}

/* ---------- PASO 11: ENVÍOS Y ACCIONES ---------- */

/** Lo que alimenta 5S y PTL › Acciones: los envíos, las acciones y las inspecciones de unos y otras (la base ya
 *  filtra: quien manda ve todo; los demás, lo que les enviaron o les asignaron). `falta` = no se ha corrido el paso 11. */
export async function leerAcciones5S(): Promise<{
  falta: boolean; error: string | null; envios: Envio5S[]; acciones: Accion5S[]; inspecciones: Inspeccion5S[];
  hallazgos: (ItemInspeccion & { inspeccion_id: string })[]; fotos: Record<string, string>; fotosCierre: Record<string, string>;
}> {
  const sb = await createClient();
  const vacio = { envios: [], acciones: [], inspecciones: [], hallazgos: [], fotos: {}, fotosCierre: {} };
  const [e, a] = await Promise.all([
    sb.from("s5_envios").select("*").order("enviado_en", { ascending: false }).limit(2000),
    sb.from("v_s5_acciones").select("*").order("inspeccion_id").order("numero").limit(5000),
  ]);
  const err = e.error ?? a.error;
  if (err) return { falta: esFalta(err), error: esFalta(err) ? null : err.message, ...vacio };
  const envios = (e.data ?? []) as Envio5S[];
  const acciones = ((a.data ?? []) as Accion5S[]).map((x) => ({ ...x, cumplimiento: Number(x.cumplimiento), meta: Number(x.meta), dias: Number(x.dias), cierre_fotos: x.cierre_fotos ?? [] }));
  const ids = [...new Set([...envios.map((x) => x.inspeccion_id), ...acciones.map((x) => x.inspeccion_id)])];
  const inspecciones: Inspeccion5S[] = [];
  const hallazgos: (ItemInspeccion & { inspeccion_id: string })[] = [];
  const fotosAntes: { item_id: string; ruta: string }[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const lote = ids.slice(i, i + 150);
    const [ins, it, ft] = await Promise.all([
      sb.from("v_s5_inspecciones").select("*").in("id", lote),
      sb.from("s5_inspeccion_puntos").select("*").in("inspeccion_id", lote).eq("resultado", "no_cumple"),
      sb.from("s5_fotos").select("item_id, ruta, momento").in("inspeccion_id", lote).order("ruta"),
    ]);
    inspecciones.push(...((ins.data ?? []) as Inspeccion5S[]).map((x) => ({ ...x, cumplimiento: Number(x.cumplimiento), meta: Number(x.meta) })));
    hallazgos.push(...((it.data ?? []) as (ItemInspeccion & { inspeccion_id: string })[]).map((x) => ({ ...x, peso: Number(x.peso) })));
    fotosAntes.push(...((ft.data ?? []) as { item_id: string; ruta: string; momento?: string }[]).filter((f) => f.momento !== "despues"));
  }
  /* Una foto del antes por hallazgo y las del cierre de cada acción, firmadas por una hora. */
  const primera = new Map<string, string>();
  for (const f of fotosAntes) if (!primera.has(f.item_id)) primera.set(f.item_id, f.ruta);
  const rutasCierre = acciones.flatMap((x) => x.cierre_fotos);
  const rutas = [...primera.values(), ...rutasCierre];
  const url = new Map<string, string>();
  for (let i = 0; i < rutas.length; i += 400) {
    const { data } = await sb.storage.from("cinco-s").createSignedUrls(rutas.slice(i, i + 400), 3600);
    for (const x of data ?? []) if (x.path && x.signedUrl) url.set(x.path, x.signedUrl);
  }
  const fotos: Record<string, string> = {};
  for (const [item, ruta] of primera) { const u = url.get(ruta); if (u) fotos[item] = u }
  const fotosCierre: Record<string, string> = {};
  for (const r of rutasCierre) { const u = url.get(r); if (u) fotosCierre[r] = u }
  return { falta: false, error: null, envios, acciones, inspecciones, hallazgos, fotos, fotosCierre };
}
