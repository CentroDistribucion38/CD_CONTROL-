"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { misPermisos } from "@/lib/permisos";
import {
  OPERADORES, dispara, estadoDe, inicioPeriodo, nombreComparable, partirId, textoDisparo, textoMeta,
  type Disparador, type Estado, type Indicador, type Op, type Resultado, type Turno,
} from "@/modulos/gestion/semaforo";

const RUTAS = ["/gestion", "/gestion/resultados", "/gestion/disparadores", "/gestion/maestro"];
const refrescar = () => RUTAS.forEach((r) => revalidatePath(r));
const esDia = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const SQL = "Falta correr supabase/modulos/gestion.sql en Supabase.";
const msj = (m: string) => (/does not exist|schema cache|Could not find/i.test(m) ? SQL : /row-level security/i.test(m) ? "No tienes permiso para guardar aquí." : m);

/* ====================================================================================================
   RESULTADO POR TURNO
   ==================================================================================================== */
export type FilaResultado = { indicador_id: string; valor: number | null; comentario: string | null };

/**
 * Guarda los resultados de un turno (o los de valor único). Un renglón sin número que ya tenía resultado lo borra.
 * Después de guardar se revisa, indicador por indicador, si SALTA EL DISPARADOR según su propia regla.
 */
export async function guardarResultados(fecha: string, turnoId: string | null, filas: FilaResultado[]) {
  if (!esDia(fecha)) return { error: "Día inválido." };
  const permisos = await misPermisos();
  if (!permisos.puedeEditar("/gestion/resultados")) return { error: "No tienes permiso para capturar resultados." };
  const lista = filas.filter((f) => f.indicador_id);
  if (!lista.length) return { error: "No hay nada que guardar." };

  const supabase = await createClient();
  /* Un renglón puede ser el PI en OTRA área que también lo usa (id `${pi}~${area}`): se guarda en el PI de verdad,
     marcado con esa área. En su propia área va sin área (proceso_id null), como siempre. */
  const ids = [...new Set(lista.map((f) => partirId(f.indicador_id).id))];
  const [ind, tur] = await Promise.all([
    supabase.from("gestion_indicadores").select("*").in("id", ids),
    supabase.from("gestion_turnos").select("*"),
  ]);
  if (ind.error) return { error: msj(ind.error.message) };
  const indicadores = new Map((ind.data ?? []).map((x) => [x.id as string, x as unknown as Indicador]));
  const turnos = new Map(((tur.data ?? []) as Turno[]).map((t) => [t.id, t]));
  const num = (v: unknown) => (v == null ? null : Number(v));

  let guardados = 0;
  const tocados: string[] = [];
  for (const f of lista) {
    const partes = partirId(f.indicador_id);
    const raw = indicadores.get(partes.id);
    const area = partes.area && raw && partes.area !== raw.proceso_id ? partes.area : null;
    /* Un KPI no se captura: solo agrupa a sus PI (la meta y los números van en ellos). */
    if (!raw || raw.tipo === "kpi") continue;
    const i: Indicador = {
      ...raw, meta_valor: Number(raw.meta_valor), amarillo_valor: num(raw.amarillo_valor), rojo_valor: num(raw.rojo_valor),
      decimales: Number(raw.decimales), disparo_consecutivos: Number(raw.disparo_consecutivos),
    };
    /* El día del resultado: el mismo día, o el primer día de su semana / mes. */
    const dia = inicioPeriodo(fecha, i.frecuencia);
    /* El turno solo cuenta si el indicador se captura por turno. */
    const turno = i.captura === "turnos" && i.frecuencia === "dia" ? turnoId : null;
    if (i.captura === "turnos" && i.frecuencia === "dia" && !turno) continue;

    /* select("*") y el área se filtra aquí: así sigue andando aunque falte correr el SQL de áreas. */
    let q = supabase.from("gestion_resultados").select("*").eq("indicador_id", i.id).eq("fecha", dia);
    q = turno ? q.eq("turno_id", turno) : q.is("turno_id", null);
    const yaTodos = await q;
    if (yaTodos.error) return { error: msj(yaTodos.error.message) };
    const ya = { data: ((yaTodos.data ?? []) as { id: string; proceso_id?: string | null }[]).find((x) => (x.proceso_id ?? null) === area) ?? null };

    if (f.valor == null || !Number.isFinite(f.valor)) {
      if (ya.data) {
        const b = await supabase.from("gestion_resultados").delete().eq("id", ya.data.id);
        if (b.error) return { error: msj(b.error.message) };
        guardados++; tocados.push(f.indicador_id);
      }
      continue;
    }
    const fila = {
      valor: f.valor, estado: estadoDe(i, f.valor), comentario: (f.comentario ?? "").trim() || null,
      capturado_en: new Date().toISOString(),
    };
    const r = ya.data
      ? await supabase.from("gestion_resultados").update(fila).eq("id", ya.data.id).select("id").single()
      : await supabase.from("gestion_resultados").insert({ indicador_id: i.id, fecha: dia, turno_id: turno, ...(area ? { proceso_id: area } : {}), ...fila }).select("id").single();
    if (r.error) return { error: msj(r.error.message) };
    guardados++; tocados.push(f.indicador_id);
  }

  /* ¿SALTÓ ALGÚN DISPARADOR? Se miran los resultados más recientes de cada indicador tocado. */
  let disparados = 0;
  for (const renglon of new Set(tocados)) {
    const { id, area: a0 } = partirId(renglon);
    const raw = indicadores.get(id)!;
    const area = a0 && a0 !== raw.proceso_id ? a0 : null;
    const i: Indicador = { ...raw, meta_valor: Number(raw.meta_valor), amarillo_valor: num(raw.amarillo_valor), rojo_valor: num(raw.rojo_valor),
      decimales: Number(raw.decimales), disparo_consecutivos: Number(raw.disparo_consecutivos) };
    if (!i.disparo_activo) continue;
    const rec0 = await supabase.from("gestion_resultados").select("*").eq("indicador_id", id).order("fecha", { ascending: false }).limit(400);
    if (rec0.error) return { error: msj(rec0.error.message) };
    const rec = { data: (rec0.data ?? []).filter((x) => ((x as { proceso_id?: string | null }).proceso_id ?? null) === area).slice(0, 60) };
    /* Más nuevo primero: por día y, dentro del día, por el orden del turno. */
    const orden = (r: Resultado) => (r.turno_id ? turnos.get(r.turno_id)?.orden ?? 0 : 0);
    const rs = ((rec.data ?? []) as Resultado[]).sort((a, b) => (a.fecha === b.fecha ? orden(b) - orden(a) : a.fecha < b.fecha ? 1 : -1));
    if (!dispara(i, rs.map((r) => r.estado as Estado))) continue;
    const ultimo = rs[0];
    const dis = await supabase.from("gestion_disparadores").insert({
      indicador_id: id, ...(area ? { proceso_id: area } : {}), resultado_id: ultimo.id, fecha: ultimo.fecha, turno_id: ultimo.turno_id, valor: ultimo.valor,
      meta: textoMeta(i), regla: textoDisparo(i),
    });
    /* 23505 = ya hay uno activo para este indicador: no se abre otro encima. */
    if (dis.error && !/duplicate|23505|unique/i.test(dis.error.message)) return { error: msj(dis.error.message) };
    if (!dis.error) disparados++;
  }

  refrescar();
  return { ok: true, guardados, disparados };
}

/* ====================================================================================================
   DISPARADORES
   ==================================================================================================== */
/** Un disparador que no procede (se cargó mal, ya se resolvió, no aplica) se descarta con su motivo. */
export async function descartarDisparador(id: string, motivo: string) {
  const permisos = await misPermisos();
  if (!permisos.puedeEditar("/gestion/disparadores")) return { error: "No tienes permiso para gestionar disparadores." };
  const nota = (motivo ?? "").trim();
  if (nota.length < 5) return { error: "Cuenta por qué se descarta (mínimo unas palabras)." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase.from("gestion_disparadores")
    .update({ estado: "descartado", nota, cerrado_en: new Date().toISOString(), cerrado_por: user?.id ?? null })
    .eq("id", id).eq("estado", "activo");
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/* ====================================================================================================
   MAESTRO · turnos, procesos e indicadores
   ==================================================================================================== */
async function puedeMaestro() {
  const permisos = await misPermisos();
  return permisos.puedeEditar("/gestion/maestro");
}

export async function guardarTurno(t: { id?: string; nombre: string; hora_ini: string; hora_fin: string; orden: number; activo: boolean }) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para editar el Maestro." };
  const nombre = t.nombre.trim();
  if (!nombre) return { error: "Ponle nombre al turno." };
  if (!/^\d{2}:\d{2}/.test(t.hora_ini) || !/^\d{2}:\d{2}/.test(t.hora_fin)) return { error: "Las horas deben ser HH:MM." };
  const supabase = await createClient();
  const fila = { nombre, hora_ini: t.hora_ini, hora_fin: t.hora_fin, orden: Number(t.orden) || 0, activo: !!t.activo };
  const { error } = t.id ? await supabase.from("gestion_turnos").update(fila).eq("id", t.id) : await supabase.from("gestion_turnos").insert(fila);
  if (error) return { error: /duplicate|unique/i.test(error.message) ? "Ya hay un turno con ese nombre." : msj(error.message) };
  refrescar();
  return { ok: true };
}

export async function guardarProceso(p: { id?: string; nombre: string; orden: number; activo: boolean }) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para editar el Maestro." };
  const nombre = p.nombre.trim();
  if (!nombre) return { error: "Ponle nombre al proceso." };
  const supabase = await createClient();
  const fila = { nombre, orden: Number(p.orden) || 0, activo: !!p.activo };
  const { error } = p.id ? await supabase.from("gestion_procesos").update(fila).eq("id", p.id) : await supabase.from("gestion_procesos").insert(fila);
  if (error) return { error: /duplicate|unique/i.test(error.message) ? "Ya hay un proceso con ese nombre." : msj(error.message) };
  refrescar();
  return { ok: true };
}

export type FormIndicador = Omit<Indicador, "id" | "orden" | "activo"> & { id?: string; orden?: number; activo?: boolean };

const opOk = (o: unknown): o is Op => OPERADORES.some((x) => x.k === o);


export async function guardarIndicador(f: FormIndicador) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para editar el Maestro." };
  const nombre = f.nombre.trim();
  if (!nombre) return { error: "Ponle nombre al indicador." };
  if (f.tipo !== "kpi" && f.tipo !== "pi") return { error: "El tipo es KPI o PI." };
  /* UN KPI ES SOLO SU NOMBRE: agrupa a sus PI, que son los que llevan meta, captura y disparador. */
  if (f.tipo === "kpi") f = {
    ...f, padre_id: null, proceso_id: null, unidad: "", decimales: 0, meta_op: ">=", meta_valor: 0, frecuencia: "dia", captura: "unico", turnos: [],
    responsable: null, disparo_activo: false, disparo_consecutivos: 1,
  };
  if (!opOk(f.meta_op) || !Number.isFinite(Number(f.meta_valor))) return { error: "La meta necesita operador y número." };
  if (f.tipo === "pi" && !f.padre_id) return { error: "Un PI cuelga de un KPI: escoge cuál." };
  /* Lo que no es diario no se captura por turno. */
  const captura = f.frecuencia === "dia" ? f.captura : "unico";

  if (f.id) f = { ...f, id: partirId(f.id).id };
  const supabase = await createClient();
  /* SIN DUPLICADOS: no se crea otro indicador con el mismo nombre (sin contar mayúsculas, tildes ni espacios).
     Si ya existe, se usa ese en las áreas que lo necesiten («Áreas que usan este PI»). */
  {
    const { data: todos } = await supabase.from("gestion_indicadores").select("id, codigo, nombre, tipo").eq("tipo", f.tipo).limit(5000);
    const igual = (todos ?? []).find((x) => x.id !== f.id && nombreComparable(String(x.nombre)) === nombreComparable(nombre));
    if (igual) return { error: `Ya existe ${igual.codigo} «${igual.nombre}». Úsalo en tu área en vez de crear otro igual.`, existe: igual.id as string };
  }
  if (f.tipo === "pi") {
    const { data: padre } = await supabase.from("gestion_indicadores").select("tipo").eq("id", f.padre_id!).maybeSingle();
    if (!padre || padre.tipo !== "kpi") return { error: "El padre de un PI tiene que ser un KPI." };
  }
  /* El código: el que escribió, o el siguiente de su tipo (KPI-001, PI-001…). */
  let codigo = (f.codigo ?? "").trim().toUpperCase();
  if (!codigo) {
    const pref = f.tipo === "kpi" ? "KPI" : "PI";
    const { data } = await supabase.from("gestion_indicadores").select("codigo").ilike("codigo", `${pref}-%`).limit(2000);
    const mayor = (data ?? []).reduce((m, r) => { const k = Number(String(r.codigo).slice(pref.length + 1)); return Number.isFinite(k) && k > m ? k : m }, 0);
    codigo = `${pref}-${String(mayor + 1).padStart(3, "0")}`;
  }
  const fila = {
    codigo, nombre, tipo: f.tipo, padre_id: f.padre_id || null, proceso_id: f.proceso_id || null,
    nivel_reunion: f.nivel_reunion === 2 ? 2 : 1, unidad: (f.unidad ?? "").trim(), decimales: Math.min(4, Math.max(0, Number(f.decimales) || 0)),
    meta_op: f.meta_op, meta_valor: Number(f.meta_valor),
    amarillo_op: null, amarillo_valor: null, rojo_op: null, rojo_valor: null,
    frecuencia: f.frecuencia, captura, turnos: captura === "turnos" ? f.turnos : [],
    responsable: (f.responsable ?? "").trim() || null,
    disparo_activo: !!f.disparo_activo, disparo_en: "rojo",
    disparo_consecutivos: Math.min(30, Math.max(1, Number(f.disparo_consecutivos) || 1)),
    ...(f.orden != null ? { orden: Number(f.orden) || 0 } : {}),
    ...(f.activo != null ? { activo: !!f.activo } : {}),
  };
  const { data, error } = f.id
    ? await supabase.from("gestion_indicadores").update(fila).eq("id", f.id).select("id").single()
    : await supabase.from("gestion_indicadores").insert(fila).select("id").single();
  if (error) return { error: /duplicate|unique/i.test(error.message) ? `Ya existe un indicador con el código ${codigo}.` : msj(error.message) };
  refrescar();
  return { ok: true, id: data.id as string };
}

/**
 * LIGAR PI A UN KPI (desde la ficha del KPI): los PI escogidos pasan a colgar de él. Cada PI conserva su área: el
 * KPI es de todas y sale en cada área que tenga PI suyos. Un PI siempre cuelga de un KPI: para quitarlo de uno se liga a otro.
 */
export async function ligarPis(kpiId: string, pis: string[]) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para editar el Maestro." };
  const ids = [...new Set(pis.filter(Boolean))];
  if (!ids.length) return { ok: true };
  const supabase = await createClient();
  const { data: kpi, error: e0 } = await supabase.from("gestion_indicadores").select("tipo").eq("id", kpiId).maybeSingle();
  if (e0) return { error: msj(e0.message) };
  if (!kpi || kpi.tipo !== "kpi") return { error: "Solo se ligan PI a un KPI." };
  const { error } = await supabase.from("gestion_indicadores")
    .update({ padre_id: kpiId }).in("id", ids).eq("tipo", "pi");   // el PI conserva su área: el KPI es de todas
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/** SACAR PI DE LA BOLSA DEL KPI: el PI queda sin KPI (sigue en su área, con su historia); se puede meter en otra bolsa. */
export async function sacarPis(kpiId: string, pis: string[]) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para editar el Maestro." };
  const ids = [...new Set(pis.filter(Boolean))];
  if (!ids.length) return { ok: true };
  const supabase = await createClient();
  const { error } = await supabase.from("gestion_indicadores")
    .update({ padre_id: null }).in("id", ids).eq("tipo", "pi").eq("padre_id", kpiId);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/** Desactivar no borra: sus resultados y disparadores se conservan, solo deja de pedirse. */
export async function activarIndicador(id: string, activo: boolean) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para editar el Maestro." };
  id = partirId(id).id;   // un PI en otra área se cambia en el PI de verdad (es uno solo)
  const supabase = await createClient();
  const { error } = await supabase.from("gestion_indicadores").update({ activo }).eq("id", id);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/**
 * ELIMINAR UN INDICADOR (desde su ficha en el tablero). Solo si no tiene historia: ni resultados, ni disparadores, ni PI
 * colgando. Si la tiene, se desactiva (sale del tablero y se conserva todo); la ventana lo ofrece.
 */
export async function eliminarIndicador(id: string) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para cambiar indicadores (hace falta Maestro de Gestión en editar)." };
  const supabase = await createClient();
  /* «Eliminar» el PI en OTRA área que lo usa = esa área deja de usarlo (el PI y lo capturado se conservan). */
  const partes = partirId(id);
  if (partes.area) {
    const { data, error: e1 } = await supabase.from("gestion_indicadores").select("procesos").eq("id", partes.id).maybeSingle();
    if (e1) return { error: msj(e1.message) };
    const { error: e2 } = await supabase.from("gestion_indicadores").update({ procesos: ((data?.procesos ?? []) as string[]).filter((x) => x !== partes.area) }).eq("id", partes.id);
    if (e2) return { error: msj(e2.message) };
    refrescar();
    return { ok: true };
  }
  const [r, d, h] = await Promise.all([
    supabase.from("gestion_resultados").select("id", { count: "exact", head: true }).eq("indicador_id", id),
    supabase.from("gestion_disparadores").select("id", { count: "exact", head: true }).eq("indicador_id", id),
    supabase.from("gestion_indicadores").select("id", { count: "exact", head: true }).eq("padre_id", id),
  ]);
  const e0 = r.error ?? d.error ?? h.error;
  if (e0) return { error: msj(e0.message) };
  if (h.count) return { error: `Tiene ${h.count} PI colgando: pásalos a otro KPI o elimínalos primero.`, conHistoria: true };
  if (r.count || d.count) return { error: `Tiene ${r.count ?? 0} resultado${r.count === 1 ? "" : "s"} y ${d.count ?? 0} disparador${d.count === 1 ? "" : "es"}: desactívalo para conservar su historia.`, conHistoria: true };
  const { error } = await supabase.from("gestion_indicadores").delete().eq("id", id);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/**
 * DESDE EL TABLERO: cambiar el nombre, la meta y el disparador («no cumple N turnos») de un indicador sin ir al Maestro.
 * Lo puede quien edite el Tablero o el Maestro. Lo ya capturado conserva su color: la meta nueva cuenta del próximo
 * resultado en adelante.
 */
export async function cambiarDesdeTablero(id: string, f: { nombre: string; meta_op: Op; meta_valor: number; disparo_activo: boolean; disparo_consecutivos: number }) {
  id = partirId(id).id;   // un PI en otra área se cambia en el PI de verdad (es uno solo)
  /* Solo Maestro en editar: es lo que deja escribir la base (RLS de gestion_indicadores). */
  if (!(await puedeMaestro())) return { error: "No tienes permiso para cambiar indicadores (hace falta Maestro de Gestión en editar)." };
  const nombre = (f.nombre ?? "").trim();
  if (!nombre) return { error: "Ponle nombre al indicador." };
  if (!opOk(f.meta_op) || !Number.isFinite(Number(f.meta_valor))) return { error: "La meta necesita operador y número." };
  const n = Math.round(Number(f.disparo_consecutivos));
  if (!Number.isFinite(n) || n < 1 || n > 30) return { error: "El disparador va de 1 a 30 turnos seguidos." };
  const supabase = await createClient();
  const { error } = await supabase.from("gestion_indicadores")
    .update({ nombre, meta_op: f.meta_op, meta_valor: Number(f.meta_valor), disparo_activo: !!f.disparo_activo, disparo_consecutivos: n })
    .eq("id", id);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

/* ====================================================================================================
   ÁREAS (gestion_procesos) desde el tablero: agregar, renombrar, ordenar, activar y eliminar.
   ==================================================================================================== */
/** Varias áreas a la vez (las de la ventana «Áreas»): las que tienen id se corrigen, las demás se crean. */
export async function guardarAreas(lista: { id?: string; nombre: string; orden: number; activo: boolean }[]) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para editar las áreas (hace falta Maestro de Gestión en editar)." };
  const limpias = lista.map((a) => ({ ...a, nombre: (a.nombre ?? "").trim() }));
  if (limpias.some((a) => !a.nombre)) return { error: "Hay un área sin nombre." };
  const vistos = new Set<string>();
  for (const a of limpias) {
    const k = a.nombre.toLowerCase();
    if (vistos.has(k)) return { error: `«${a.nombre}» está dos veces.` };
    vistos.add(k);
  }
  const supabase = await createClient();
  /* Primero las que cambian de nombre (por si dos se intercambian), luego las nuevas. */
  for (const a of limpias.filter((x) => x.id)) {
    const { error } = await supabase.from("gestion_procesos").update({ nombre: a.nombre, orden: a.orden, activo: a.activo }).eq("id", a.id!);
    if (error) return { error: /duplicate|unique/i.test(error.message) ? `Ya hay un área «${a.nombre}».` : msj(error.message) };
  }
  const nuevas = limpias.filter((x) => !x.id).map((a) => ({ nombre: a.nombre, orden: a.orden, activo: a.activo }));
  if (nuevas.length) {
    const { error } = await supabase.from("gestion_procesos").insert(nuevas);
    if (error) return { error: /duplicate|unique/i.test(error.message) ? "Una de las áreas nuevas ya existe." : msj(error.message) };
  }
  refrescar();
  return { ok: true };
}

/** Eliminar un área. Solo si ningún indicador cuelga de ella: si tiene, se desactiva o se le cambian los indicadores. */
export async function eliminarArea(id: string) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para editar las áreas (hace falta Maestro de Gestión en editar)." };
  const supabase = await createClient();
  const { count, error: e0 } = await supabase.from("gestion_indicadores").select("id", { count: "exact", head: true }).eq("proceso_id", id);
  if (e0) return { error: msj(e0.message) };
  if (count) return { error: `Esa área tiene ${count} indicador${count === 1 ? "" : "es"}. Desactívala, o pásalos a otra área en Maestro, y después elimínala.` };
  const { error } = await supabase.from("gestion_procesos").delete().eq("id", id);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}

export type DisparadorFila = Disparador;

/**
 * LAS ÁREAS QUE USAN UN PI (sin copiarlo). «Que de los que tengo pueda usarlo para otros procesos porque ya están
 * creados»: el PI sigue siendo uno (su código, su meta), y cada área de la lista lo ve en su tablero y captura su dato.
 */
export async function areasDePi(id: string, areas: string[]) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para cambiar indicadores (hace falta Maestro de Gestión en editar)." };
  const real = partirId(id).id;
  const supabase = await createClient();
  const { data, error: e0 } = await supabase.from("gestion_indicadores").select("tipo, proceso_id").eq("id", real).maybeSingle();
  if (e0) return { error: msj(e0.message) };
  if (!data || data.tipo !== "pi") return { error: "Solo un PI se usa en varias áreas." };
  const lista = [...new Set(areas.filter((a) => a && a !== data.proceso_id))];
  const { error } = await supabase.from("gestion_indicadores").update({ procesos: lista }).eq("id", real);
  if (error) return { error: /procesos/.test(error.message) ? "Falta correr en Supabase el SQL 2026-12-gestion-pi-areas.sql." : msj(error.message) };
  refrescar();
  return { ok: true };
}

/**
 * UNIR REPETIDOS: los que quedaron creados dos veces (el mismo PI en Reparación de estibas y en T1) pasan a ser UNO.
 * Lo que capturó cada área se conserva y sigue siendo de esa área (ahora dentro del que queda); el repetido se borra.
 * En un KPI, sus PI pasan al KPI que queda. Todo en una sola transacción en Supabase (gestion_unir_indicadores).
 */
export async function unirIndicadores(queda: string, salen: string[]) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para unir indicadores (hace falta Maestro de Gestión en editar)." };
  const lista = [...new Set(salen.map((x) => partirId(x).id))].filter((x) => x && x !== partirId(queda).id);
  if (!lista.length) return { ok: true };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("gestion_unir_indicadores", { p_queda: partirId(queda).id, p_salen: lista });
  if (error) return { error: /gestion_unir_indicadores|could not find|procesos/i.test(error.message) ? "Falta correr en Supabase el SQL 2026-12-gestion-pi-areas.sql (la versión con «unir»)." : msj(error.message) };
  refrescar();
  return { ok: true, ...(data as { unidos?: number; resultados?: number; pis?: number } ?? {}) };
}

/**
 * ELIMINAR VARIOS (Maestro, con casillas). Sin `conHistoria` solo borra los que no tienen nada capturado y devuelve
 * cuáles tienen historia, para que la pantalla pregunte. Con `conHistoria` borra también sus resultados y disparadores.
 * Un KPI que se borra deja a sus PI no escogidos sin KPI (no los borra).
 */
export async function eliminarIndicadores(ids: string[], conHistoria = false) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para eliminar indicadores (hace falta Maestro de Gestión en editar)." };
  const lista = [...new Set(ids.map((x) => partirId(x).id).filter(Boolean))];
  if (!lista.length) return { ok: true, borrados: 0 };
  const supabase = await createClient();
  const [ind, res, dis] = await Promise.all([
    supabase.from("gestion_indicadores").select("id, codigo").in("id", lista),
    supabase.from("gestion_resultados").select("indicador_id").in("indicador_id", lista).limit(50000),
    supabase.from("gestion_disparadores").select("indicador_id").in("indicador_id", lista).limit(50000),
  ]);
  const e0 = ind.error ?? res.error ?? dis.error;
  if (e0) return { error: msj(e0.message) };
  const cuenta = new Map<string, { r: number; d: number }>();
  for (const x of res.data ?? []) { const c = cuenta.get(x.indicador_id) ?? { r: 0, d: 0 }; c.r++; cuenta.set(x.indicador_id, c) }
  for (const x of dis.data ?? []) { const c = cuenta.get(x.indicador_id) ?? { r: 0, d: 0 }; c.d++; cuenta.set(x.indicador_id, c) }
  const historia = (ind.data ?? []).filter((i) => cuenta.has(i.id))
    .map((i) => ({ codigo: i.codigo as string, resultados: cuenta.get(i.id)!.r, disparadores: cuenta.get(i.id)!.d }));
  if (historia.length && !conHistoria) return { ok: false, historia };
  for (let k = 0; k < lista.length; k += 150) {
    const { error } = await supabase.from("gestion_indicadores").delete().in("id", lista.slice(k, k + 150));
    if (error) return { error: msj(error.message) };
  }
  refrescar();
  return { ok: true, borrados: (ind.data ?? []).length };
}

/** Activar o desactivar varios de una vez (Maestro, con casillas). */
export async function activarIndicadores(ids: string[], activo: boolean) {
  if (!(await puedeMaestro())) return { error: "No tienes permiso para editar el Maestro." };
  const lista = [...new Set(ids.map((x) => partirId(x).id).filter(Boolean))];
  if (!lista.length) return { ok: true };
  const supabase = await createClient();
  const { error } = await supabase.from("gestion_indicadores").update({ activo }).in("id", lista);
  if (error) return { error: msj(error.message) };
  refrescar();
  return { ok: true };
}
