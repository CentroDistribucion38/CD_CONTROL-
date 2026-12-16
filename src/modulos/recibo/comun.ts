/**
 * RECIBO — lo que comparten las pantallas (servidor y celular): los tipos, los nombres y cómo se numera el camión.
 *
 * EL CAMIÓN ES UN SIDER: dos lados (conductor y ayudante), cada uno con dos niveles (arriba y abajo) y N estibas a
 * lo largo (9 en el sider de 36). Se numera COMO EN EL FORMATO DE PAPEL:
 *   lado conductor · arriba 1…N · abajo N+1…2N
 *   lado ayudante  · abajo 2N+1…3N · arriba 3N+1…4N
 * La estiba se guarda por su lugar (lado, nivel, columna) y no por el número: si se agregan columnas con «+» el
 * número de las del lado ayudante corre, pero cada estiba sigue en su sitio.
 */

/** VERIFICACIÓN tiene dos ramas que comparten el camión: lo que LLEGA (recibo) y lo que SALE (despacho). */
export type TipoVerif = "recibo" | "despacho";
export const RUTAS = {
  recibo: { base: "/verificacion/recibo", torre: "/verificacion/recibo/llegadas", maestro: "/verificacion/recibo/maestro", factura: null },
  despacho: { base: "/verificacion/despacho", torre: "/verificacion/despacho/cargues", maestro: "/verificacion/despacho/maestro", factura: "/verificacion/despacho/factura" },
} as const;
export const esTipo = (t: unknown): t is TipoVerif => t === "recibo" || t === "despacho";

export type Familia = "envase" | "cajas" | "retornable" | "lata" | "pet";
export const FAMILIAS: { k: Familia | "canasta"; nombre: string }[] = [
  { k: "envase", nombre: "Envase vacío" },
  { k: "cajas", nombre: "Cajas vacías" },
  { k: "canasta", nombre: "Canasta con envase" },
  { k: "retornable", nombre: "Producto retornable" },
  { k: "lata", nombre: "Producto TW · lata" },
  { k: "pet", nombre: "Producto PET" },
];
/** El producto lleva fecha de vencimiento; el envase y las cajas no. */
export const LLEVA_VENCE = (f: string | null | undefined) => f === "retornable" || f === "lata" || f === "pet";

export type Material = {
  codigo: string; boom: string | null; descripcion: string; familia: Familia;
  cajas_estiba: number | null; activo: boolean; orden: number;
  /** LO QUE AMARRA EL BOOM (la canasta): una caja + los envases que lleva. Por cada canasta: 1 caja y
      `boom_unidades` envases. En una fila de envase el envase es ella misma; en una de caja, la caja. */
  boom_caja?: string | null; boom_envase?: string | null; boom_unidades?: number | null;
};

/** Lo que amarra el boom de un material: [código, cantidad por canasta]. Sin nada configurado = el material ×1. */
export function partesBoom(m: Material): [string, number][] {
  const caja = m.boom_caja || (m.familia === "cajas" ? m.codigo : null);
  const envase = m.boom_envase || (m.familia === "envase" ? m.codigo : null);
  const out: [string, number][] = [];
  if (caja) out.push([caja, 1]);
  if (envase) out.push([envase, Number(m.boom_unidades) > 0 ? Number(m.boom_unidades) : 1]);
  return out.length ? out : [[m.codigo, 1]];
}

/** EL CÓDIGO DE LA ESTIBA DE MADERA: cada estiba verificada en el camión es una estiba que llegó. */
export const ESTIBA_MADERA = "3500163";

export type LineaResumen = { codigo: string; descripcion: string; cantidad: number; estibas: number; de: string[] };
/**
 * EL RESUMEN DE TODO LO QUE LLEGÓ, por SKU (como el documento de SAP): cada canasta (boom) se abre en su caja y
 * sus envases según el maestro; el ENVASE siempre llega en su caja: entran las cajas y los envases (Envase Flint
 * 750R: 138 cajas 3500374 y 138 × 16 = 2.208 envases); lo demás va con la cantidad que se contó; y al final las
 * estibas de madera del vehículo. Orden: envase, caja, estiba.
 */
export function resumenRecibo(estibas: { codigo: string; boom: boolean; cajas: number; descripcion?: string | null; parte?: number }[], materiales: Material[]): LineaResumen[] {
  const por = new Map(materiales.map((m) => [m.codigo, m]));
  const r = new Map<string, LineaResumen>();
  const sumar = (codigo: string, cant: number, est: number, de: string, desc?: string | null) => {
    const l = r.get(codigo) ?? { codigo, descripcion: por.get(codigo)?.descripcion ?? desc ?? "", cantidad: 0, estibas: 0, de: [] };
    l.cantidad += cant; l.estibas += est;
    if (de && !l.de.includes(de)) l.de.push(de);
    r.set(codigo, l);
  };
  let madera = 0;
  for (const e of estibas) {
    const cajas = Number(e.cajas) || 0;
    if (e.codigo === ESTIBA_MADERA && !e.boom) { madera += cajas; continue }   // estibas vacías apiladas
    if ((e.parte ?? 1) === 1) madera += 1;   // una estiba mixta es UNA estiba de madera
    const m = por.get(e.codigo);
    if (e.boom && m) for (const [c, k] of partesBoom(m)) sumar(c, cajas * k, 1, `boom ${m.boom ?? ""}`.trim());
    else if (m && m.familia === "envase") {
      /* EL ENVASE SIEMPRE LLEGA EN SU CAJA: entran las cajas y los envases (cajas × unidades por caja del maestro). */
      const u = Number(m.boom_unidades) > 0 ? Number(m.boom_unidades) : 1;
      for (const [c, k] of partesBoom(m)) sumar(c, cajas * k, 1, c === m.codigo ? `${u} por caja${m.boom_caja ? "" : " · falta su caja en el Maestro"}` : `cajas del ${m.codigo}`);
    }
    else sumar(e.codigo, cajas, 1, "", e.descripcion);
  }
  /* En el orden del documento: envase, caja y al final la estiba de madera. */
  const rango = (c: string) => { const f = por.get(c)?.familia; return f === "envase" ? 0 : f === "cajas" ? 1 : 2 };
  const lista = [...r.values()].sort((a, b) => rango(a.codigo) - rango(b.codigo) || a.codigo.localeCompare(b.codigo, "es", { numeric: true }));
  if (madera) lista.push({ codigo: ESTIBA_MADERA, descripcion: por.get(ESTIBA_MADERA)?.descripcion ?? "Estiba Cerv. Madera", cantidad: madera, estibas: 0, de: ["estibas del vehículo"] });
  return lista;
}
/** El producto terminado que se despacha: el factor es lo que trae una estiba completa (plancha × alto). */
export type Producto = {
  codigo: string; descripcion: string; familia: string | null; unidades: number | null; plancha: number | null;
  alto: number | null; factor: number | null; tipo: string | null; activo: boolean;
};
/** Lo que el verificador puede escoger en la hoja, venga del área de trabajo (recibo) o del producto (despacho). */
export type Item = { codigo: string; boom: string | null; descripcion: string; familia: string; cajas_estiba: number | null };

export type Origen = { codigo: string; nombre: string; activo: boolean; orden: number };
export type Transportadora = { nombre: string; activo: boolean };
export type TipoVh = { clave: string; nombre: string; columnas: number; activo: boolean; orden: number };
export type Placa = { placa: string; transportadora: string | null; tipo_vh: string | null; activo: boolean; columnas?: number | null };

export type EstadoViaje = "por_verificar" | "verificando" | "cerrado" | "facturado" | "anulado";
export type Chequeo = { cajas: boolean; destino: boolean; cnt: boolean; sku: boolean };
export type Viaje = {
  id: string; tipo: TipoVerif; placa: string; origen: string; documento: string; transportadora: string | null; destino: string | null;
  estibas_madera: number | null; estibas_pt: number | null;
  factura: string | null; factura_chequeo: Chequeo | null; factura_obs: string | null; facturado_por: string | null; facturado_en: string | null;
  tipo_vh: string; columnas: number; verificador: string | null; estado: EstadoViaje; observacion: string | null;
  llego_en: string; verificado_por: string | null; iniciado_en: string | null; cerrado_en: string | null;
  /** Calculados al leer. */
  estibas?: number; novedades?: number; verificador_nombre?: string | null; facturador_nombre?: string | null;
  /** Despacho: las líneas del formato (SKU, estibas, factor, cajas cubicadas, FV). */
  lineas?: LineaDespacho[] | null;
};

export type Lado = "conductor" | "ayudante";
export type Nivel = "arriba" | "abajo";
export type Estiba = {
  id: string; viaje_id: string; lado: Lado; nivel: Nivel; columna: number;
  codigo: string; boom: boolean; descripcion: string | null; familia: string | null;
  cajas: number; rotura: number; falta: number; revision: number; sucio: number;
  vence: string | null; fuera_maestro: boolean;
  /** ESTIBA MIXTA: cada SKU de una misma posición es una parte (1, 2…). La parte 1 es la estiba en sí. */
  parte?: number;
};
/** Las partes de cada posición, en orden: «conductor-arriba-3» → [SKU 1, SKU 2…]. */
export function porPosicion<T extends { lado: Lado; nivel: Nivel; columna: number; parte?: number }>(estibas: T[]) {
  const m = new Map<string, T[]>();
  for (const e of estibas) { const k = llave(e.lado, e.nivel, e.columna); const a = m.get(k); a ? a.push(e) : m.set(k, [e]) }
  for (const a of m.values()) a.sort((x, y) => (x.parte ?? 1) - (y.parte ?? 1));
  return m;
}

/** Una foto del soporte del vehículo, con su enlace firmado (dura una hora). */
export type FotoRecibo = { id: string; ruta: string; etiqueta: string; tomada_en: string | null; url: string | null };
/** Qué se le toma al vehículo: con eso la foto dice sola qué muestra. */
export const ETIQUETAS_FOTO = ["Placa", "Vehículo", "Carga", "Novedad", "Documento"] as const;

export const ESTADOS: Record<EstadoViaje, string> = {
  por_verificar: "Por verificar", verificando: "Verificando", cerrado: "Verificado", facturado: "Facturado", anulado: "Anulado",
};

/** El lugar de una estiba como texto: «conductor-arriba-3». */
export const llave = (lado: Lado, nivel: Nivel, columna: number) => `${lado}-${nivel}-${columna}`;
export function deLlave(k: string): { lado: Lado; nivel: Nivel; columna: number } {
  const [lado, nivel, c] = k.split("-");
  return { lado: lado as Lado, nivel: nivel as Nivel, columna: Number(c) };
}

/** El número que se ve en el camión (como en el papel). */
export function numero(lado: Lado, nivel: Nivel, columna: number, n: number): number {
  if (lado === "conductor") return nivel === "arriba" ? columna : n + columna;
  return nivel === "abajo" ? 2 * n + columna : 3 * n + columna;
}

export const novedadDe = (e: Pick<Estiba, "rotura" | "falta" | "revision" | "sucio">) =>
  (Number(e.rotura) || 0) + (Number(e.falta) || 0) + (Number(e.revision) || 0) + (Number(e.sucio) || 0);

/** Sin tildes, minúsculas, sin espacios dobles: «costeñita» = «COSTENITA». */
export const plano = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** La placa como se guarda: mayúsculas y sin espacios ni guiones («xke-636» → «XKE636»). */
export const limpiarPlaca = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** Una placa de vehículo de carga: tres letras y tres números, siempre (XKE636). */
export const PLACA_OK = /^[A-Z]{3}\d{3}$/;
/** Mientras se escribe: las tres primeras solo letras, las tres últimas solo números, máximo 6. */
export function teclearPlaca(t: string) {
  const s = t.toUpperCase().replace(/[^A-Z0-9]/g, "");
  let out = "";
  for (const ch of s) {
    if (out.length < 3 ? /[A-Z]/.test(ch) : /\d/.test(ch)) out += ch;
    if (out.length === 6) break;
  }
  return out;
}
/** La placa como se lee: «XKE 636». */
export const verPlaca = (p: string) => (/^[A-Z]{3}\d{3}$/.test(p) ? `${p.slice(0, 3)} ${p.slice(3)}` : p);

export const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
export const hora = (iso: string | null) => (iso
  ? new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso))
  : "—");
export const diaHora = (iso: string | null) => (iso
  ? new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso))
  : "—");


/** UNA LÍNEA DEL FORMATO DE VERIFICACIÓN DE DESPACHO: cajas cubicadas = estibas × factor (se puede corregir). */
export type LineaDespacho = { sku: string; descripcion: string; estibas: number; factor: number | null; cajas: number; vence: string | null };

/* UN COLOR POR SKU en el camión (pantalla y orden impresa): el mismo código, el mismo color; códigos distintos, colores
   distintos, en el orden de las posiciones (1, 2, 3…) para que no cambien mientras se llena. Tono claro de fondo, borde y letra oscura. */
export const COLORES_SKU: { f: string; b: string; t: string }[] = [
  { f: "#DCEBFF", b: "#3B7DD8", t: "#0B3A7A" }, { f: "#DDF5E4", b: "#2E9E5B", t: "#0C4F2A" }, { f: "#FFE6CC", b: "#E07B12", t: "#6E3500" },
  { f: "#EEDDFF", b: "#8A4FD6", t: "#43167F" }, { f: "#D6F4F4", b: "#1A9C9C", t: "#064E4E" }, { f: "#FFDDEB", b: "#D24C87", t: "#6E0E3B" },
  { f: "#F2EFC8", b: "#9A8A12", t: "#4A4100" }, { f: "#E3E6EA", b: "#5C6773", t: "#232A31" }, { f: "#FFE1DA", b: "#C95A3B", t: "#5E200E" },
  { f: "#DDE5FF", b: "#4A5FC9", t: "#18256E" }, { f: "#E2F6CF", b: "#5E9E1F", t: "#294B05" }, { f: "#F9DDF6", b: "#B043A6", t: "#561250" },
];
export function coloresSku(porLugar: Map<string, { codigo: string; boom: boolean }[]>, n: number) {
  const m = new Map<string, number>();
  const ks = [...porLugar.keys()].sort((a, b) => {
    const [la, na, ca] = a.split("-"), [lb, nb, cb] = b.split("-");
    return numero(la as Lado, na as Nivel, Number(ca), n) - numero(lb as Lado, nb as Nivel, Number(cb), n);
  });
  for (const k of ks) for (const e of porLugar.get(k) ?? []) { const c = `${e.codigo}|${e.boom}`; if (!m.has(c)) m.set(c, m.size) }
  return (e: { codigo: string; boom: boolean }) => COLORES_SKU[(m.get(`${e.codigo}|${e.boom}`) ?? 0) % COLORES_SKU.length];
}
/** El estilo de una posición llena: el color de su SKU (mixta: los colores partidos en diagonal). Con novedad, el borde rojo lo pone el CSS. */
export function estiloSku(cs: { f: string; b: string; t: string }[], conNovedad: boolean) {
  if (!cs.length) return undefined;
  return {
    background: cs.length > 1 ? `linear-gradient(135deg, ${cs.map((x, i) => `${x.f} ${(i * 100) / cs.length}% ${((i + 1) * 100) / cs.length}%`).join(", ")})` : cs[0].f,
    ...(conNovedad ? {} : { borderColor: cs[0].b }), color: cs[0].t,
  };
}
