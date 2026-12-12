/* =====================================================================
   BODEGA 3D · AG22 BODEGA 38 — los tipos que comparten el servidor y la escena.

   EL PLANO sale del Excel del layout (hoja «LAYOUT BAQ ACTUALIZADO»), con
   scripts/plano-ag22/generar.py: cada celda con número es una posición de
   estiba a piso y el número es su altura máxima (4, 3,5 en lata, 2 en PET).
   LO QUE HAY ENCIMA sale del inventario: la misma foto del Tablero (lo
   último contado en cada ubicación), sumada por módulo.
   ===================================================================== */
import type { Franja } from "../riesgo";

/** Una posición de estiba a piso: x, z, ancho, fondo (metros) y altura máxima en estibas. */
export type Celda = [number, number, number, number, number];

export type ModuloPlano = {
  /** Como lo rotula el plano: «A1», «B30», «ES4», «P23», «A TUNEL», «ALAR P». */
  id: string;
  /** La calle del maestro: A, B, C, D, E, EST (el «ES» del plano), P, H, BAHIA o ALAR. */
  calle: string;
  num: number;
  suf: string;
  /** Módulo con nombre en vez de número (TUNEL, H, TANDEM, PASILLO, JAULA, P, TRASPASO, 31-1…). */
  mod?: string;
  /** Zona de sobreocupación (rosado en el layout): solo se usa cuando la bodega está llena. No suma capacidad. */
  sobre?: boolean;
  /** No está en el layout: se puso por lógica (p. ej. B TUNEL en el hueco donde el layout pone A TUNEL). */
  aprox?: boolean;
  /** El color del plano (sin «#»). */
  color: string;
  celdas: Celda[];
};

export type Plano = {
  version: number;
  fuente: string;
  ancho: number;
  fondo: number;
  modulos: ModuloPlano[];
  /** Posiciones dibujadas en el plano que no tienen rótulo de módulo (patios, plazoleta). */
  grupos: { color: string; celdas: Celda[] }[];
  /** El piso pintado del plano: x, z, ancho, fondo, color. */
  piso: [number, number, number, number, string][];
  /** Los textos del plano (zonas, bahías, porterías): x, z, texto. */
  textos: [number, number, string][];
};

/** Un material dentro de un módulo, ya sumado (todas sus ubicaciones y lados). */
export type MaterialEnModulo = {
  sku: string;
  nombre: string;
  /** PRODUCTO o ENVASE. */
  tipo: string;
  familia: string | null;
  /** Estibas equivalentes (lo que ocupa en el piso). */
  estibas: number;
  cajas: number;
  /** La peor franja FEFO de sus renglones. */
  franja: Franja;
  /** El vencimiento más próximo (AAAA-MM-DD), si tiene. */
  vence: string | null;
  diasSalir: number | null;
  averia: boolean;
  pnc: boolean;
};

/** Un lado de un módulo (la ubicación _DER o _IZQ del maestro): lo que tiene ese lado solo. */
export type LadoModulo = {
  lado: "IZQ" | "DER";
  /** La ubicación del maestro, p. ej. «E10_DER». */
  ubicacion: string;
  capacidad: number | null;
  estibas: number;
  /** Ordenados como los del módulo (FEFO). Más de un SKU = lado mixeado. */
  materiales: MaterialEnModulo[];
};

/** Lo que dice el inventario de un módulo del maestro (sus dos lados juntos). */
export type DatoModulo = {
  /** calle|módulo, p. ej. «B|30», «EST|4», «C|28A». */
  clave: string;
  /** Las ubicaciones del maestro que lo forman (B30_DER, B30_IZQ). */
  ubicaciones: string[];
  /** Capacidad del maestro en estibas (suma de lados); null si el maestro no la tiene. */
  capacidad: number | null;
  familiaMaestro: string | null;
  estibas: number;
  cajas: number;
  materiales: MaterialEnModulo[];
  /** Cada lado por aparte (vacío si el maestro no separa el módulo en _DER e _IZQ). */
  lados: LadoModulo[];
  /** Cuándo se contó por última vez (ISO) y quién; de la foto o, si no salió en ella, del maestro de «sin contar». */
  contado: string | null;
  quien: string | null;
  /** Días desde el último conteo; null = nunca. */
  dias: number | null;
};

export type FotoBodega = {
  bodega: string | null;
  /** El recorrido más nuevo y el más viejo que aportan a la foto (AAAA-MM-DD). */
  desde: string | null;
  hasta: string | null;
  recorridos: number;
  modulos: Record<string, DatoModulo>;
  /** Lo contado en ubicaciones que no están en el plano (FÁBRICA, BAHÍA, CARPA, EXPORTACIÓN…). */
  fuera: { calle: string; estibas: number; cajas: number; ubicaciones: number }[];
  falta: boolean;
  /** EL DÍA QUE SE ESTÁ VIENDO (AAAA-MM-DD, hora de Colombia): la foto es lo contado ese día. */
  dia?: string | null;
  /** El día que se pidió, si no tenía conteos y se mostró otro (p. ej. hoy temprano, antes del primer recorrido cerrado). */
  pedido?: string | null;
  /** Los días con conteos cerrados (últimos 120), para escoger otro. */
  dias?: { dia: string; recorridos: number; ubicaciones: number }[];
  /** Lo que respondió la base si no se pudo leer (solo lo ve quien manda: la pantalla está en pruebas). */
  error?: string;
};

/** La llave común entre el plano y el maestro: «B|30», «EST|4», «C|28A», «A|TUNEL», «ALAR|BAHIA 6», «P|31-1». */
export const llave = (calle: string | null | undefined, modulo: string | number | null | undefined): string | null => {
  if (!calle || modulo == null) return null;
  const t = String(modulo).trim();
  const m = /^0*(\d+)([A-Z]?)$/i.exec(t);
  if (m) return `${calle.trim().toUpperCase()}|${Number(m[1])}${m[2].toUpperCase()}`;
  const nombre = t.toUpperCase().replace(/[\s_]+/g, " ").trim();   // «BAHIA_6» y «BAHIA 6» son la misma
  return nombre ? `${calle.trim().toUpperCase()}|${nombre}` : null;
};
/** La llave de un módulo del plano. */
export const llaveDe = (m: Pick<ModuloPlano, "calle" | "num" | "suf" | "mod">) => llave(m.calle, m.mod ?? `${m.num}${m.suf}`);
