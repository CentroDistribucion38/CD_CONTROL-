/**
 * VERTIMIENTO · LEER EL EXCEL (inventario inicial y baja).
 *
 * «Yo importo el inventario inicial, allí tiene toda la info; y cargo la baja con sus exclusiones, como en casco.»
 *
 * Los dos se leen igual: se busca la fila de encabezados (la que tiene el código y la cantidad) y de ahí para abajo.
 * Los nombres de columna se reconocen por cómo los llama SAP o el Excel de siempre (Material / SKU / Código,
 * Cantidad / Cajas / Libre utilización, Almacén, Ubicación, Texto cab.documento…), sin importar tildes ni mayúsculas.
 *
 * LA CANTIDAD VA EN CAJAS. Si el archivo trae «Unidad de medida» y dice unidades (UN, BOT, UND), se pasa a cajas con
 * las unidades por caja del maestro. El signo no importa: la baja de SAP viene negativa y aquí se toma el valor.
 *
 * QUÉ HACE CADA FILA DE LA BAJA lo deciden las REGLAS DE TEXTOS (vert_reglas), como en casco: se revisan en orden y
 * gana la primera que cuadra. Si ninguna cuadra, la fila SUMA al pendiente. La nota «NO HAGA NADA» en cualquier celda
 * la deja en solo registro. El inventario inicial no pasa por las reglas: todo suma.
 */
import { cuadraPatron, fechaDeCelda } from "@/modulos/casco/baja";

export type DestinoVert = "pendiente" | "excluida" | "registro";
export type ReglaVert = { id?: string; patron: string; busca: "texto" | "texto_desc"; destino: DestinoVert; orden: number; activo: boolean; nota?: string | null };
export const NOMBRE_DESTINO_VERT: Record<DestinoVert, string> = { pendiente: "Suma al pendiente", excluida: "Excluida", registro: "Solo registro" };
export const REGLAS_VERT_BASE: ReglaVert[] = [
  { patron: "ROTURA MAQUINA", busca: "texto", destino: "excluida", orden: 10, activo: true },
  { patron: "AJUSTE INV", busca: "texto", destino: "registro", orden: 20, activo: true },
];

export type ProductoVert = { sku: string; nombre: string; unidades_por_caja: number | null };

export type FilaVert = {
  fila: number;
  fecha: string | null;
  almacen: string | null;
  ubicacion: string | null;
  documento: string | null;
  sku: string;
  descripcion: string;
  cajas: number;
  /** El HL por caja que trae el propio archivo (columna «HL»): se usa si el maestro no lo sabe. */
  hlCaja: number | null;
  /** Lo que venía en el archivo y en qué unidad, para mostrarlo si se convirtió. */
  cantidadArchivo: number;
  unidad: string | null;
  texto: string | null;
  destino: DestinoVert;
  regla: string | null;
  llave: string | null;
  problema: string | null;
};
export type LecturaVert = { hoja: string | null; filas: FilaVert[]; descartadas: { fila: number; motivo: string }[]; error: string | null };

const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const texto = (v: unknown) => { const t = String(v ?? "").trim(); return t || null };
const numero = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = String(v ?? "").trim().replace(/\s/g, "");
  if (!t) return null;
  const limpio = /^-?\d{1,3}([.,]\d{3})+$/.test(t) ? t.replace(/[.,]/g, "") : t.replace(",", ".");
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
};
const NO_HAGA_NADA = /(no haga nada|no hacer nada|no hace nada|solo registro|quede en el registro|queda en el registro)/;
const ES_UNIDAD = /^(un|und|unid|unidad|unidades|bot|botella|botellas|ea|pz)$/;

/** La primera regla activa que cuadra con el texto (y la descripción, si la regla mira ahí). */
export function reglaVert(textoDoc: string, descripcion: string, reglas: ReglaVert[]): ReglaVert | null {
  for (const r of [...reglas].filter((x) => x.activo && x.patron.trim()).sort((a, b) => a.orden - b.orden)) {
    if (cuadraPatron(r.busca === "texto_desc" ? `${textoDoc} ${descripcion}` : textoDoc, r.patron)) return r;
  }
  return null;
}

/** La hoja que se lee: la que se llama como el tipo («Baja», «Inventario»…) o, si no, la primera. */
export function hojaVert(nombres: string[], tipo: "inicial" | "baja"): string | null {
  return hojasVert(nombres, tipo)[0] ?? null;
}
/**
 * EN QUÉ ORDEN SE PRUEBAN LAS HOJAS. El libro de siempre («INVENTARIO BAJA - POR VERTER») trae la tabla limpia en
 * «BASE TD», el resumen con subtotales en «GENERAL», la dinámica en «TD» y el histórico en «DIARIO …»: se prueba primero la
 * base, después la que se llama como el tipo, después el resto; gana la primera que tenga el código y la cantidad.
 */
export function hojasVert(nombres: string[], tipo: "inicial" | "baja"): string[] {
  const peso = (n: string) => {
    const t = norm(n);
    if (/^(td|diario|codigo|codigos|maestro|isotanque)/.test(t)) return 9;
    if (tipo === "inicial" && /base/.test(t)) return 0;
    if ((tipo === "baja" ? /baja/ : /(inv|inicial|stock|exist|general)/).test(t)) return 1;
    return 5;
  };
  return [...nombres].sort((a, b) => peso(a) - peso(b));
}

export function leerVert(matriz: unknown[][], hoja: string | null, tipo: "inicial" | "baja", productos: ProductoVert[], reglas: ReglaVert[]): LecturaVert {
  const vacio = (error: string): LecturaVert => ({ hoja, filas: [], descartadas: [], error });
  const esCod = (t: string) => ["material", "sku", "codigo", "cod", "cod.", "codigo sap", "cod material", "codigo material", "articulo"].includes(t);
  const esUnid = (t: string) => t === "unidades" || t === "cantidad unidades" || t === "cantidad en unidades" || t === "und";
  const esCant = (t: string) => esUnid(t) || t === "cantidad" || t === "cajas" || t === "cant" || t === "cant." || t.startsWith("libre utiliz") || t === "inventario" || t === "stock" || t === "saldo" || t.startsWith("cantidad ");
  let h = -1;
  for (let i = 0; i < Math.min(matriz.length, 25); i++) {
    const c = (matriz[i] ?? []).map(norm);
    if (c.some(esCod) && c.some(esCant)) { h = i; break }
  }
  if (h < 0) return vacio("No encontré los encabezados del código (Material / SKU / Código) y de la cantidad (Cantidad / Cajas). ¿Es la hoja correcta?");
  const enc = (matriz[h] ?? []).map(norm);
  const col = (...opc: ((t: string) => boolean)[]) => { for (const o of opc) { const i = enc.findIndex(o); if (i >= 0) return i } return -1 };
  const cSku = col(esCod);
  /* SAP BAJA EN UNIDADES. Si el libro trae «UNIDADES», esa es la cantidad que manda (se pasa a cajas con el maestro; si el
     maestro no sabe cuántas van por caja, se usa la columna «CAJAS» del mismo libro). */
  const cUnid = col(esUnid);
  const cCajas = col((t) => t === "cajas");
  const cCant = cUnid >= 0 ? cUnid : col((t) => t === "cajas", (t) => t === "cantidad", esCant);
  const cDesc = col((t) => t === "texto breve de material", (t) => t.startsWith("descrip"), (t) => t === "nombre", (t) => t === "texto breve", (t) => t === "comentario");
  const cUni = col((t) => t.startsWith("unidad medida") || t.startsWith("unidad de medida") || t === "um" || t === "umb" || t === "unidad");
  const cFecha = col((t) => t.startsWith("fe.contab") || t === "fecha de contabilizacion", (t) => t === "fecha", (t) => t === "fecha de entrada");
  const cAlm = col((t) => t === "almacen" || t === "alm" || t === "alm." || t === "bodega");
  const cUbi = col((t) => t === "ubicacion" || t === "ubic" || t === "posicion" || t === "calle" || t === "sitio");
  const cDoc = col((t) => t === "documento material" || t === "documento" || t === "doc. material" || t === "doc material" || t === "numero de baja" || t === "no. de baja" || t === "n° de baja" || t === "baja");
  const cHl = col((t) => t === "hl" || t === "hectolitros" || t === "hl total" || t === "total hl");
  const cTexto = col((t) => t.startsWith("texto cab"), (t) => t === "texto" || t === "motivo" || t === "observacion");
  if (tipo === "baja" && cTexto < 0) return vacio("Falta la columna «Texto cab.documento» (o «Texto»): sin ella no se pueden aplicar las reglas de la baja.");

  const porSku = new Map(productos.map((p) => [p.sku, p]));
  const filas: FilaVert[] = [];
  const descartadas: { fila: number; motivo: string }[] = [];
  const vistas = new Map<string, number>();
  for (let i = h + 1; i < matriz.length; i++) {
    const f = matriz[i] ?? [];
    if (!f.some((c) => String(c ?? "").trim() !== "")) continue;
    const skuCrudo = texto(f[cSku]);
    const cant = numero(f[cCant]);
    if (!skuCrudo && cant == null) continue;
    if (!skuCrudo) { descartadas.push({ fila: i + 1, motivo: "sin código" }); continue }
    if (/^total/i.test(skuCrudo)) continue;
    if (cant == null) { descartadas.push({ fila: i + 1, motivo: `${skuCrudo}: sin cantidad` }); continue }
    if (cant === 0) continue;
    const sku = skuCrudo.replace(/\.0+$/, "");
    const p = porSku.get(sku);
    /* ¿La cantidad viene en unidades? Sí si la columna es «UNIDADES», si la unidad de medida dice UN/BOT…, o si es una baja de
       SAP sin columna de unidad (SAP la baja en unidades). */
    const unidad = cUnid === cCant ? "UN" : cUni >= 0 ? texto(f[cUni]) : tipo === "baja" ? "UN" : null;
    let cajas = Math.abs(cant);
    let problema: string | null = null;
    if (unidad && ES_UNIDAD.test(norm(unidad))) {
      const cjLibro = cCajas >= 0 && cCajas !== cCant ? numero(f[cCajas]) : null;
      if (p?.unidades_por_caja) cajas = Math.abs(cant) / p.unidades_por_caja;
      else if (cjLibro) cajas = Math.abs(cjLibro);
      else problema = "Viene en unidades y el maestro no trae unidades por caja";
    }
    const hlFila = cHl >= 0 ? numero(f[cHl]) : null;
    const hlCaja = hlFila && cajas ? Math.abs(hlFila) / cajas : null;
    if (!p) problema = problema ?? (hlCaja ? "No está en el maestro de materiales: se usa el HL del archivo" : "No está en el maestro de materiales (no tendrá HL)");
    const desc = (cDesc >= 0 ? texto(f[cDesc]) : null) ?? p?.nombre ?? "";
    const tx = cTexto >= 0 ? texto(f[cTexto]) : null;
    let destino: DestinoVert = "pendiente";
    let regla: string | null = null;
    if (tipo === "baja") {
      if (f.some((c) => typeof c === "string" && NO_HAGA_NADA.test(norm(c)))) { destino = "registro"; regla = "NO HAGA NADA" }
      else {
        const r = reglaVert(tx ?? "", desc, reglas);
        if (r) { destino = r.destino; regla = r.patron.trim().toUpperCase() }
      }
    }
    const fecha = cFecha >= 0 ? fechaDeCelda(f[cFecha]) : null;
    const doc = cDoc >= 0 ? texto(f[cDoc]) : null;
    /* LA BAJA NO ENTRA DOS VECES: la llave es el documento, el código, la cantidad, la fecha y el texto. Si el mismo
       archivo trae dos filas idénticas, la segunda lleva «#2» para que no se tome por repetida. */
    let llave: string | null = null;
    if (tipo === "baja") {
      const base = [doc ?? "", sku, String(Math.abs(cant)), fecha ?? "", norm(tx)].join("|");
      const n = (vistas.get(base) ?? 0) + 1; vistas.set(base, n);
      llave = n > 1 ? `${base}#${n}` : base;
    }
    filas.push({
      /* Sin columna «Almacén», la «UBICACIÓN» del Excel (BODEGA 38, BTS, EXPORTACIÓN, CARNAVAL) es el almacén de origen. */
      fila: i + 1, fecha, almacen: cAlm >= 0 ? texto(f[cAlm]) : cUbi >= 0 ? texto(f[cUbi]) : null, ubicacion: cAlm >= 0 && cUbi >= 0 ? texto(f[cUbi]) : null,
      documento: doc, sku, descripcion: desc, cajas: Math.round(cajas * 1e6) / 1e6, hlCaja, cantidadArchivo: cant, unidad,
      texto: tx, destino, regla, llave, problema,
    });
  }
  if (!filas.length) return { hoja, filas, descartadas, error: "La hoja no trae filas con código y cantidad." };
  return { hoja, filas, descartadas, error: null };
}
