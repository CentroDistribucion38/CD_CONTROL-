import { createClient } from "@/lib/supabase/server";
import { todas } from "@/modulos/inventario/paginas";
import { ordenTransito } from "./orden";

/**
 * TRÁNSITOS · LO QUE SE LEE DE LA BASE. El cruce sale de la vista v_tr_transitos (ZLTIC de hoy + centros/ETA +
 * maestro + la entrada de portería por la factura + la novedad asignada). Todo por páginas.
 */
export type Transito = {
  id: number; material: string; descripcion: string | null; entrega: string; pos: string; fecha_sm: string | null; factura: string | null;
  destino: string | null; alm_origen: string | null; origen: string | null; lote: string | null; cantidad: number; umb: string | null;
  pedido: string | null; alm_destino: string | null; centro_destino: string | null; placa: string | null;
  cd: string | null; eta_dias: number | null; arribo: string | null; dias_transito: number | null;
  f_entrada: string | null; h_entrada: string | null; placa_entrada: string | null; f_salida: string | null;
  estado: "A TIEMPO" | "ATRASADO" | "SIN ETA"; grupo: string | null; familia: string | null; estibas: number | null;
  tipo_id: string | null; tipo: string | null; causal_id: string | null; causal: string | null; observacion: string | null;
  actualizado_por_nombre: string | null; actualizado_en: string | null;
  /** NOVEDADES: lo que en realidad llegó (sin el SQL de Novedades, no viene). */
  cantidad_real?: number | null; real_por_nombre?: string | null; real_en?: string | null;
  /** AG40: la entrada al AG40 según la MB51 (mov. 101, fecha y hora de entrada; hora de Colombia) — sin el SQL, no viene. */
  ag40_en?: string | null; ag40_doc?: string | null; ag40_cantidad?: number | null; ag40_almacen?: string | null;
  /** PLACAS DE TRASPASO: a dónde va la entrega según Traspasos (ver traspasos-tr.ts). Automático: no se guarda. */
  obs_traspaso?: string | null;
  /** NOVEDADES: el renglón no viene de la ZLTIC, se agregó a mano (tr_nov_manual); `grupo` = el camión. */
  manual?: { id: string; grupo: string };
};
export type TipoNov = { id: string; nombre: string; orden: number; activo: boolean; correos?: string[]; detalle?: "entrega" | "item"; texto?: string;
  /** false = esta novedad no sale en el correo (sí en Tránsitos y en las barras del Resumen). */ en_correo?: boolean;
  /** true = sale en la pantalla Novedades (pendiente de ingreso, facturación…). */ en_novedades?: boolean };
/** `correos_pt`: a quién se le asigna la tabla de producto en tránsito (sus @ en el correo y van al Para). */
/** `*_zexi`: el 2.º correo, la relación ZLTIC contra ZEXI AG40 (sus Para, CC y texto). */
export type CorreoTr = { para: string[]; cc: string[]; saludo: string; texto_pt: string; correos_pt: string[]; para_zexi: string[]; cc_zexi: string[]; texto_zexi: string;
  /** El correo de NOVEDADES (pendiente de ingreso y facturación con lo que en realidad llegó). */
  para_nov: string[]; cc_nov: string[]; texto_nov: string;
  /** El semáforo del tiempo en AG40: ámbar desde estas horas, rojo desde estas. */
  ag40_alerta_h: number; ag40_rojo_h: number };
export const CORREO_VACIO: CorreoTr = { para: [], cc: [], saludo: "Buen día,", texto_pt: "Producto en tránsito.", correos_pt: [], para_zexi: [], cc_zexi: [],
  texto_zexi: "Resultado de relación de materiales en tránsito contra ZEXI AG40 del día de hoy",
  para_nov: [], cc_nov: [], texto_nov: "Novedades de recibo: pendientes de ingreso y de facturación, con lo que en realidad llegó.",
  ag40_alerta_h: 24, ag40_rojo_h: 48 };
/** Para y CC, saludo y texto del producto en tránsito del correo de «Tránsitos abiertos» (si no se ha corrido el SQL, vacío). */
export async function leerCorreo(): Promise<CorreoTr> {
  const sb = await createClient();
  /* select * y no la lista de columnas: si todavía no se corrió el SQL de `correos_pt`, lo demás se sigue leyendo. */
  const { data } = await sb.from("tr_correo").select("*").eq("id", 1).maybeSingle();
  const d = (data ?? {}) as Partial<CorreoTr> & { id?: number };
  delete d.id;
  return data ? { ...CORREO_VACIO, ...d, correos_pt: d.correos_pt ?? [], para_zexi: d.para_zexi ?? [], cc_zexi: d.cc_zexi ?? [], texto_zexi: d.texto_zexi ?? CORREO_VACIO.texto_zexi,
    para_nov: d.para_nov ?? [], cc_nov: d.cc_nov ?? [], texto_nov: d.texto_nov ?? CORREO_VACIO.texto_nov,
    ag40_alerta_h: d.ag40_alerta_h ?? 24, ag40_rojo_h: d.ag40_rojo_h ?? 48 } : CORREO_VACIO;
}
/** `correos` y `texto`: si la causal tiene su propio «Avisar a», sus renglones salen en su propia tabla del correo. */
export type CausalNov = { id: string; tipo_id: string; nombre: string; orden: number; activo: boolean; correos?: string[]; texto?: string | null;
  /** false = esta causal no sale en Novedades aunque su tipo sí (sin definir = sí). */ en_novedades?: boolean };
export type CargaTr = { id: string; tipo: "zltic" | "zcr1" | "zexi" | "mb51"; archivo: string | null; filas: number; nuevas: number; creado_en: string; quien: string };
export type CentroTr = { centro: string; cd: string; eta_dias: number };
export type MaterialTr = { material: string; descripcion: string | null; unidades_estiba: number | null; familia: string | null; grupo: string | null };

const falta = (m?: string | null) => !!m && /does not exist|schema cache|relation .* does not exist|Could not find/i.test(m);
export const hoyBogota = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota" }).format(new Date());

export async function leerListas(): Promise<{ falta: boolean; tipos: TipoNov[]; causales: CausalNov[] }> {
  const sb = await createClient();
  const [t, c] = await Promise.all([
    sb.from("tr_tipos").select("*").order("orden").order("nombre"),
    sb.from("tr_causales").select("*").order("orden").order("nombre"),
  ]);
  return { falta: falta(t.error?.message) || falta(c.error?.message), tipos: (t.data ?? []) as TipoNov[], causales: (c.data ?? []) as CausalNov[] };
}

export async function leerTransitos(): Promise<{ falta: boolean; error: string | null; filas: Transito[] }> {
  const sb = await createClient();
  const r = await todas<Transito>((d, h) => sb.from("v_tr_transitos").select("*").order("fecha_sm").order("placa").order("entrega").order("pos").order("id").range(d, h));
  if (r.error) return { falta: falta(r.error), error: falta(r.error) ? null : r.error, filas: [] };
  return { falta: false, error: null, filas: r.data.map((x) => ({ ...x, cantidad: Number(x.cantidad), estibas: x.estibas == null ? null : Number(x.estibas),
    cantidad_real: x.cantidad_real == null ? null : Number(x.cantidad_real), ag40_cantidad: x.ag40_cantidad == null ? null : Number(x.ag40_cantidad) })).sort(ordenTransito) };
}

/** Los camiones agregados a mano en Novedades. null = falta correr el SQL TR-novedades-a-mano.sql. */
export async function leerNovManual(): Promise<import("./novedades").NovManual[] | null> {
  const sb = await createClient();
  const { data, error } = await sb.from("tr_nov_manual").select("*").order("creado_en").order("id").limit(5000);
  if (error) return null;
  return (data ?? []).map((x) => ({ ...x, cantidad: Number(x.cantidad) || 0, cantidad_real: x.cantidad_real == null ? null : Number(x.cantidad_real) })) as import("./novedades").NovManual[];
}

export async function leerCargas(): Promise<CargaTr[]> {
  const sb = await createClient();
  const { data } = await sb.from("tr_cargas").select("id, tipo, archivo, filas, nuevas, creado_en, creado_por").order("creado_en", { ascending: false }).limit(30);
  const filas = (data ?? []) as (Omit<CargaTr, "quien"> & { creado_por: string | null })[];
  const ids = [...new Set(filas.map((f) => f.creado_por).filter(Boolean))] as string[];
  const nombres = new Map<string, string>();
  if (ids.length) {
    const { data: p } = await sb.from("perfiles").select("id, nombre, usuario").in("id", ids);
    for (const x of (p ?? []) as { id: string; nombre: string | null; usuario: string | null }[]) nombres.set(x.id, x.nombre || x.usuario || "—");
  }
  return filas.map((f) => ({ ...f, quien: (f.creado_por && nombres.get(f.creado_por)) || "—" }));
}

export async function contarZcr1(): Promise<{ total: number; ultima: string | null }> {
  const sb = await createClient();
  const [c, u] = await Promise.all([
    sb.from("tr_zcr1").select("id", { count: "exact", head: true }),
    sb.from("tr_zcr1").select("f_entrada").order("f_entrada", { ascending: false, nullsFirst: false }).limit(1),
  ]);
  return { total: c.count ?? 0, ultima: ((u.data ?? [])[0] as { f_entrada: string | null } | undefined)?.f_entrada ?? null };
}

export async function leerMaestroTr(): Promise<{ centros: CentroTr[]; materiales: MaterialTr[] }> {
  const sb = await createClient();
  const [c, m] = await Promise.all([
    sb.from("tr_centros").select("centro, cd, eta_dias").order("centro"),
    todas<MaterialTr>((d, h) => sb.from("tr_materiales").select("material, descripcion, unidades_estiba, familia, grupo").order("material").range(d, h)),
  ]);
  return { centros: (c.data ?? []) as CentroTr[], materiales: m.data.map((x) => ({ ...x, unidades_estiba: x.unidades_estiba == null ? null : Number(x.unidades_estiba) })) };
}

/** El maestro de Verificación (recibo_materiales): cada material con su BOOM (canasta con envase) y lo que amarra el boom:
 *  la caja, cuántos envases lleva cada caja y cuántas cajas trae una estiba. Para «Llegó otro material» por boom. */
export type MaterialRecibo = {
  codigo: string; boom: string | null; descripcion: string; familia: string; cajas_estiba: number | null;
  boom_caja: string | null; boom_unidades: number | null;
};
/** null = no se pudo leer (falta el permiso de lectura para Tránsitos: TRANSITOS-boom-novedades.sql). */
export async function leerMaterialesRecibo(): Promise<MaterialRecibo[] | null> {
  const sb = await createClient();
  const { data, error } = await sb.from("recibo_materiales").select("codigo, boom, descripcion, familia, cajas_estiba, boom_caja, boom_unidades").eq("activo", true).order("orden");
  if (error) return null;
  const filas = (data ?? []).map((x) => ({ ...x, cajas_estiba: x.cajas_estiba == null ? null : Number(x.cajas_estiba), boom_unidades: x.boom_unidades == null ? null : Number(x.boom_unidades) })) as MaterialRecibo[];
  return filas.length ? filas : null;
}

export type CruceZexi = {
  material: string; descripcion: string | null; centro: string | null; almacen: string | null; umb: string | null;
  libre: number; control_cal: number; bloqueado: number; zexi: number; transitos: number; renglones: number; facturas: number;
  diferencia: number; estado: "CUADRA" | "DIFERENCIA" | "SOLO ZEXI" | "SOLO ZLTIC"; grupo: string | null; familia: string | null;
  manual_zexi: number; manual_zltic: number; manuales: number;
};
export type ManualTr = {
  id: string; material: string; descripcion: string | null; cantidad: number; lado: "zltic" | "zexi"; observacion: string | null;
  creado_por_nombre: string | null; creado_en: string;
};
/** Lo agregado a mano en el cruce ZEXI (más reciente primero). */
export async function leerManualTr(): Promise<ManualTr[]> {
  const sb = await createClient();
  const { data } = await sb.from("tr_manual").select("id, material, descripcion, cantidad, lado, observacion, creado_por_nombre, creado_en").order("creado_en", { ascending: false }).limit(1000);
  return ((data ?? []) as ManualTr[]).map((x) => ({ ...x, cantidad: Number(x.cantidad) }));
}
export async function leerCruceZexi(): Promise<{ falta: boolean; error: string | null; filas: CruceZexi[] }> {
  const sb = await createClient();
  const r = await todas<CruceZexi>((d, h) => sb.from("v_tr_zexi").select("*").order("material").range(d, h));
  if (r.error) return { falta: falta(r.error), error: falta(r.error) ? null : r.error, filas: [] };
  const N = (v: unknown) => Number(v ?? 0);
  return { falta: false, error: null, filas: r.data.map((x) => ({ ...x, libre: N(x.libre), control_cal: N(x.control_cal), bloqueado: N(x.bloqueado), zexi: N(x.zexi), transitos: N(x.transitos), diferencia: N(x.diferencia), manual_zexi: N(x.manual_zexi), manual_zltic: N(x.manual_zltic), manuales: N(x.manuales) })) };
}

/** Cuánto hay guardado hoy de cada transacción (para las tarjetas de «Cargar»). `mb51` es null si falta su SQL. */
export async function contarTr(): Promise<{ falta: boolean; zltic: number; zcr1: number; zexi: number; mb51: number | null; ultimaZcr1: string | null }> {
  const sb = await createClient();
  const [a, b, c, d] = await Promise.all([
    sb.from("tr_zltic").select("id", { count: "exact", head: true }),
    contarZcr1(),
    sb.from("tr_zexi").select("id", { count: "exact", head: true }),
    sb.from("tr_mb51").select("id", { count: "exact", head: true }),
  ]);
  return { falta: falta(a.error?.message) || falta(c.error?.message), zltic: a.count ?? 0, zcr1: b.total, zexi: c.count ?? 0,
    mb51: d.error ? null : d.count ?? 0, ultimaZcr1: b.ultima };
}

/** Las entregas de la ZLTIC de hoy (una vez cada una, en orden), con cuáles ya tienen entrada al AG40 en la MB51:
 *  para copiarlas y pegarlas en la «Referencia» de la MB51 en SAP. */
export async function leerEntregasZltic(): Promise<{ entregas: string[]; conAg40: string[] }> {
  const sb = await createClient();
  const r = await todas<{ entrega: string; ag40_en?: string | null }>((d, h) => sb.from("v_tr_transitos").select("entrega, ag40_en").order("entrega").order("id").range(d, h));
  let filas = r.data;
  /* Sin el SQL de la MB51 la vista no trae ag40_en: se leen solo las entregas. */
  if (r.error) filas = (await todas<{ entrega: string }>((d, h) => sb.from("tr_zltic").select("entrega").order("entrega").order("id").range(d, h))).data;
  const entregas = [...new Set(filas.map((f) => f.entrega).filter(Boolean))];
  const conAg40 = [...new Set(filas.filter((f) => (f as { ag40_en?: string | null }).ag40_en).map((f) => f.entrega))];
  return { entregas, conAg40 };
}

/** Lo justo para cruzar con el T1: cada posición en tránsito con su novedad, y el id de «Pendiente ingreso SAP». */
export async function leerParaT1(): Promise<{ filas: import("./t1").TransitoT1[]; pendienteId: string | null; tipos: { id: string; nombre: string }[] }> {
  const sb = await createClient();
  const [r, t] = await Promise.all([
    todas<import("./t1").TransitoT1>((d, h) => sb.from("v_tr_transitos").select("entrega, pos, placa, cd, fecha_sm, tipo_id, tipo, causal_id, causal, observacion, cantidad").order("entrega").order("pos").order("id").range(d, h)),
    sb.from("tr_tipos").select("id, nombre, activo, orden").order("orden").order("nombre"),
  ]);
  const limpio = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  const tipos = ((t.data ?? []) as { id: string; nombre: string; activo: boolean }[]).filter((x) => x.activo !== false).map(({ id, nombre }) => ({ id, nombre }));
  const pend = tipos.find((x) => limpio(x.nombre).startsWith("pendienteingreso"));
  /* Una vez cada posición (la vista puede traer varias filas por posición si hay varios lotes). */
  const vistas = new Set<string>();
  const filas = (r.error ? [] : r.data).filter((f) => { const k = `${f.entrega}|${f.pos}`; if (vistas.has(k)) return false; vistas.add(k); return true });
  return { filas, pendienteId: pend?.id ?? null, tipos };
}

/** LA MB51 DEL DÍA del Cruce ZEXI: los movimientos de hoy del almacén de tránsito y el rango de horas en que se bajaron
 *  la ZLTIC y la ZEXI. `falta` = no se ha corrido el SQL 2026-12-transitos-mb51-dia.sql. */
/**
 * PARA CUADRAR POR ENTREGA (explicar.ts › explicarPorEntrega): lo que trae la ZLTIC por entrega y material, y los
 * movimientos de los almacenes de tránsito de la MB51 que se sube en Cargar (días atrás). null si falta algo.
 */
export async function leerAg40Entregas(almacenes: string[] = ["AG40"]): Promise<import("./explicar").Ag40Entregas | null> {
  const sb = await createClient();
  const [z, m] = await Promise.all([
    todas<{ entrega: string; material: string; cantidad: number }>((d, h) => sb.from("tr_zltic").select("entrega, material, cantidad").order("id").range(d, h)),
    todas<Record<string, unknown>>((d, h) => sb.from("tr_mb51").select("documento, posicion, material, texto, cantidad, um, almacen, centro, clase, referencia, usuario, fecha_contab, hora_entrada")
      .in("almacen", almacenes.length ? almacenes : ["AG40"]).order("id").range(d, h)),
  ]);
  if (z.error || m.error) return null;
  const s = (v: unknown) => (v == null ? "" : String(v));
  /* La MB51 de Cargar viene SIN SIGNO (todo positivo): en el almacén de tránsito, el Z11 (sale al destino) y el 102
     (anula el 101) son salidas; el 101 y el Z12 (anula el Z11) son entradas. */
  const SALEN = new Set(["Z11", "102"]);
  const conSigno = (q: unknown, clase: string) => Math.abs(Number(q) || 0) * (SALEN.has(clase.trim().toUpperCase()) ? -1 : 1);
  return {
    zltic: z.data.map((x) => ({ entrega: s(x.entrega), material: s(x.material), cantidad: Number(x.cantidad) || 0 })),
    movs: m.data.map((x) => ({ documento: s(x.documento), posicion: s(x.posicion), material: s(x.material), texto: s(x.texto), cantidad: conSigno(x.cantidad, s(x.clase)),
      um: s(x.um), almacen: s(x.almacen), centro: s(x.centro), clase: s(x.clase), referencia: s(x.referencia), usuario: s(x.usuario),
      hora: x.hora_entrada == null ? null : s(x.hora_entrada), fecha: x.fecha_contab == null ? null : s(x.fecha_contab).slice(0, 10) })),
  };
}

export type RangoMb51 = { desde: string; hasta: string; archivo: string | null; filas: number; subido_por_nombre: string | null; subido_en: string };
export async function leerMb51Dia(dia: string): Promise<{ falta: boolean; movs: import("./explicar").MovDia[]; rango: RangoMb51 | null }> {
  const sb = await createClient();
  const [r, m] = await Promise.all([
    sb.from("tr_mb51_dia_rango").select("desde, hasta, archivo, filas, subido_por_nombre, subido_en").eq("fecha", dia).maybeSingle(),
    todas<import("./explicar").MovDia>((d, h) => sb.from("tr_mb51_dia").select("documento, posicion, material, texto, cantidad, um, almacen, centro, clase, referencia, usuario, hora").eq("fecha", dia).order("id").range(d, h)),
  ]);
  if (falta(r.error?.message) || falta(m.error)) return { falta: true, movs: [], rango: null };
  const s = (v: unknown) => (v == null ? "" : String(v));
  return {
    falta: false, rango: (r.data as RangoMb51 | null) ?? null,
    movs: m.data.map((x) => ({ ...x, fecha: dia, cantidad: Number(x.cantidad), posicion: s(x.posicion), texto: s(x.texto), um: s(x.um), almacen: s(x.almacen), centro: s(x.centro), clase: s(x.clase), referencia: s(x.referencia), usuario: s(x.usuario) })),
  };
}
