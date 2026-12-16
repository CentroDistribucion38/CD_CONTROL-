/**
 * TRÁNSITOS · EL EXCEL — el «TRANSITOS.xlsm» de siempre, pero armado por la app con todo ya cruzado.
 *
 * Las hojas van en el orden del proceso: lo que se manda primero (RESUMEN y PT, como el correo), luego el cruce
 * completo (TRANSITOS), el cruce de stock (ZEXI), las dos transacciones tal como se cargaron (DATOS ZLTIC y
 * ENTRADA ZCR1), lo agregado a mano y los maestros (ETA y MAESTRO). Con los colores de la app: cabecera ámbar con
 * letra negra, ATRASADO en rojo suave y A TIEMPO en verde suave; tablas de Excel con filtro y la fila de títulos fija.
 *
 * Es puro: recibe los datos ya leídos y devuelve el archivo. Se arma en el navegador (exceljs se carga al pedirlo).
 */
import ExcelJS from "exceljs";
import type { CausalNov, CruceZexi, ManualTr, MaterialTr, CentroTr, TipoNov, Transito } from "./datos";
import { seccionesCorreo, textoSeccion } from "./secciones";
import { ordenTransito, posNum } from "./orden";
import { horasAg40, msAg40, nivelAg40, primeraAg40, semaforoDe, tiempoAg40, type Semaforo } from "./ag40";

export type FilaZcr1Base = {
  placa: string | null; f_entrada: string | null; doc_exter: string | null; documento: string | null; caj_ent: number | null; f_salida: string | null;
  documento2: string | null; caj_sal: number | null; tv: string | null; no_entrada: string | null; no_salida: string | null; h_llegada: string | null;
  h_entrada: string | null; h_salida: string | null; supervisor: string | null; supervisor2: string | null; tde: string | null;
};
export type FilaZexiBase = { material: string; descripcion: string | null; centro: string | null; almacen: string | null; libre: number; control_cal: number; bloqueado: number; total: number; umb: string | null };
export type DatosLibro = {
  hoy: string; transitos: Transito[]; tipos: TipoNov[]; causales?: CausalNov[]; cruce: CruceZexi[]; zcr1: FilaZcr1Base[]; zexi: FilaZexiBase[];
  centros: CentroTr[]; materiales: MaterialTr[]; manual: ManualTr[];
  correo: { saludo: string; texto_pt: string; ag40_alerta_h?: number | null; ag40_rojo_h?: number | null };
};

/* ---------- estilo ---------- */
const AMB = "FFFFC300", NEG = "FF111111", BLANCO = "FFFFFFFF", LINEA = "FFD0D0D0", SUB = "FFFFF1C2";
const ROJO_F = "FFFBDDE0", ROJO_L = "FFB0001E", VERDE_F = "FFDDF2E5", VERDE_L = "FF0B6B3A", OCRE_F = "FFFFF1C7", OCRE_L = "FF7A5B00";
const FUENTE = "Calibri";
const relleno = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const borde = (argb: string): Partial<ExcelJS.Borders> => ({ top: { style: "thin", color: { argb } }, left: { style: "thin", color: { argb } }, bottom: { style: "thin", color: { argb } }, right: { style: "thin", color: { argb } } });
const fecha = (iso: string | null | undefined) => iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`) : null;
const dmy = (iso: string | null) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";
const ESTADO: Record<string, [string, string]> = { ATRASADO: [ROJO_F, ROJO_L], "A TIEMPO": [VERDE_F, VERDE_L], "SIN ETA": [OCRE_F, OCRE_L], CUADRA: [VERDE_F, VERDE_L], DIFERENCIA: [ROJO_F, ROJO_L], "SOLO ZEXI": [OCRE_F, OCRE_L], "SOLO ZLTIC": [OCRE_F, OCRE_L] };
/** «2026-10-19T12:31:33» (hora de Colombia) → la fecha y hora que Excel muestra tal cual (sin zona). */
const fechaHoraAg40 = (en: string | null | undefined) => {
  const t = msAg40(en);
  return t == null ? null : new Date(t - 5 * 3_600_000);
};
/** Las horas desde esa fecha-hora de Excel hasta ahora (para el resultado ya calculado de la fórmula). */
const horasDesde = (d: Date) => Math.round(((Date.now() - (d.getTime() + 5 * 3_600_000)) / 3_600_000) * 10) / 10;
const obsDe = (f: Pick<Transito, "tipo" | "causal" | "observacion">) =>
  [`${f.tipo ?? ""} ${f.causal ?? ""}`.trim().toUpperCase(), f.observacion?.trim()].filter(Boolean).join(" · ");

export type Col = { t: string; w: number; f?: string; al?: "left" | "center" | "right" };
/** Un número guardado como texto («2922», «4306896302») sale con el triangulito verde de Excel: se pasa a número.
 *  Lo que empieza en cero («0260») se deja como texto para no perder el cero. */
const aNumero = (v: unknown) => typeof v === "string" && /^[1-9]\d{0,14}$/.test(v) ? Number(v) : v;
/** Una fórmula por fila: `{f}` con el número de la fila, y el resultado ya calculado para que se vea antes de recalcular. */
type Formula = { col: number; f: (r: number) => string; resultado?: (fila: unknown[]) => unknown };
const letra = (n: number) => { let s = ""; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s };
/** Una hoja de datos como TABLA de Excel: cabecera ámbar, filtro, fila de títulos fija, formatos por columna. */
export function hojaTabla(libro: ExcelJS.Workbook, nombre: string, cols: Col[], filasEn: unknown[][],
  opciones: { estadoCol?: number; tabla?: string; pestaña?: string; formulas?: Formula[] } = {}) {
  /* SIN CUADRÍCULA: las líneas las ponen los bordes de la tabla, no la rejilla gris de Excel. */
  const ws = libro.addWorksheet(nombre, { views: [{ state: "frozen", ySplit: 1, showGridLines: false }], properties: { tabColor: { argb: opciones.pestaña ?? AMB } },
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:1" } });
  /* TODO EN UNA LÍNEA: el título no se parte en dos renglones; la columna se abre lo que pida el título
     (más el botón del filtro). */
  ws.columns = cols.map((c) => ({ width: Math.max(c.w, Math.ceil(c.t.length * 1.15) + 4) }));
  const filas = filasEn.map((f) => f.map(aNumero));
  /* LAS FÓRMULAS: la celda lleva la fórmula de Excel (con su resultado ya puesto), así que al cambiar una
     fecha o pasar el día, Excel recalcula solo. Referencias A1 normales (B2, R2…), que Excel abre sin repararlas. */
  for (const fm of opciones.formulas ?? []) {
    filas.forEach((f, i) => {
      const v = fm.resultado ? fm.resultado(f) : f[fm.col];
      /* Una fecha como resultado va como número de serie de Excel (días desde 1899-12-30), que es lo que guarda Excel. */
      const result = v instanceof Date ? (v.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000 : v === null || v === "" ? undefined : v;
      f[fm.col] = { formula: fm.f(i + 2), result };
    });
  }
  if (filas.length) {
    ws.addTable({
      name: opciones.tabla ?? nombre.replace(/[^A-Za-z0-9]/g, ""), ref: "A1", headerRow: true,
      style: { theme: "TableStyleLight1", showRowStripes: false },
      columns: cols.map((c) => ({ name: c.t, filterButton: true })), rows: filas,
    });
  } else {
    ws.addRow(cols.map((c) => c.t));
  }
  const cab = ws.getRow(1);
  cab.height = 20;
  cab.eachCell((c) => { c.fill = relleno(AMB); c.font = { name: FUENTE, size: 10, bold: true, color: { argb: NEG } }; c.alignment = { vertical: "middle", horizontal: "center", wrapText: false }; c.border = borde(NEG) });
  for (let r = 2; r <= filas.length + 1; r++) {
    const fila = ws.getRow(r);
    fila.height = 15;
    cols.forEach((c, i) => {
      const cel = fila.getCell(i + 1);
      const esEstado = opciones.estadoCol === i;
      cel.font = { name: FUENTE, size: 10, bold: esEstado, color: { argb: NEG } };
      cel.border = borde(LINEA);
      cel.alignment = { vertical: "middle", horizontal: esEstado ? "center" : c.al ?? (c.f ? "right" : "left"), wrapText: false };
      if (c.f) cel.numFmt = c.f;
    });
  }
  /* EL COLOR DEL ESTADO ES FORMATO CONDICIONAL, no pintado a mano: si la fórmula cambia de A TIEMPO a ATRASADO
     (o alguien escribe otro estado), el color cambia con ella. */
  if (opciones.estadoCol != null && filas.length) {
    const L = letra(opciones.estadoCol), ref = `${L}2:${L}${filas.length + 1}`;
    ws.addConditionalFormatting({
      ref,
      rules: Object.entries(ESTADO).map(([txt, [fondo, tinta]], k) => ({
        type: "expression" as const, priority: k + 1, formulae: [`$${L}2="${txt}"`],
        style: { fill: { type: "pattern" as const, pattern: "solid" as const, bgColor: { argb: fondo } }, font: { bold: true, color: { argb: tinta } } },
      })),
    });
  }
  return ws;
}

/* ---------- RESUMEN y PT: como el correo ---------- */
type Seccion = { tipo: TipoNov; filas: Transito[] };
type Entrega = { entrega: string; factura: string | null; placa: string | null; fecha_sm: string | null; cd: string | null; dias: number | null; obs: string; estado: string; items: number; ag40: string | null };
function porEntrega(fs: Transito[]): Entrega[] {
  const m = new Map<string, Transito[]>();
  for (const f of fs) { if (!m.has(f.entrega)) m.set(f.entrega, []); m.get(f.entrega)!.push(f) }
  return [...m.values()].map((g) => {
    const p = g[0];
    const cuenta = new Map<string, number>();
    for (const f of g) { const t = obsDe(f); cuenta.set(t, (cuenta.get(t) ?? 0) + 1) }
    const obs = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    return {
      entrega: p.entrega, factura: p.factura, placa: p.placa, fecha_sm: p.fecha_sm, cd: p.cd, dias: p.dias_transito, items: g.length, ag40: primeraAg40(g),
      obs: obs + (cuenta.size > 1 ? ` (+${cuenta.size - 1} más)` : ""),
      estado: g.some((f) => f.estado === "ATRASADO") ? "ATRASADO" : g.some((f) => f.estado === "SIN ETA") ? "SIN ETA" : "A TIEMPO",
    };
  }).sort((a, b) => ordenTransito({ ...a, pos: "0" }, { ...b, pos: "0" }));
}

class Pizarra {
  r = 1;
  constructor(public ws: ExcelJS.Worksheet) {}
  titulo(t: string, sub: string) {
    this.r++;
    const a = this.ws.getCell(this.r, 1);
    a.value = t; a.fill = relleno(AMB); a.font = { name: FUENTE, size: 12, bold: true, color: { argb: NEG } }; a.alignment = { vertical: "middle" };
    const b = this.ws.getCell(this.r, 2);
    b.value = sub; b.font = { name: FUENTE, size: 10, bold: true, color: { argb: "FF333333" } }; b.alignment = { vertical: "middle" };
    this.ws.getRow(this.r).height = 22;
    this.r++;
  }
  texto(t: string, negrita = false) {
    if (!t.trim()) return;
    const c = this.ws.getCell(this.r, 1);
    c.value = t.trim(); c.font = { name: FUENTE, size: 11, bold: negrita, color: { argb: NEG } };
    this.r++;
  }
  cabecera(cols: string[]) {
    const fila = this.ws.getRow(this.r);
    cols.forEach((t, i) => { const c = fila.getCell(i + 1); c.value = t; c.fill = relleno(AMB); c.font = { name: FUENTE, size: 10, bold: true, color: { argb: NEG } }; c.border = borde(NEG); c.alignment = { horizontal: "center", vertical: "middle" } });
    fila.height = 20; this.r++;
  }
  fila(vals: { v: unknown; al?: "left" | "center" | "right"; b?: boolean; f?: string; estado?: string; fondo?: string }[]) {
    const fila = this.ws.getRow(this.r);
    vals.forEach((x, i) => {
      const c = fila.getCell(i + 1);
      c.value = x.v as ExcelJS.CellValue;
      c.font = { name: FUENTE, size: 10, bold: !!x.b, color: { argb: NEG } };
      c.border = borde(LINEA); c.alignment = { horizontal: x.al ?? "center", vertical: "middle" };
      if (x.f) c.numFmt = x.f;
      if (x.fondo) c.fill = relleno(x.fondo);
      const e = x.estado ? ESTADO[x.estado] : null;
      if (e) { c.fill = relleno(e[0]); c.font = { name: FUENTE, size: 10, bold: true, color: { argb: e[1] } } }
    });
    this.r++;
  }
  /** Fila de subtotal o total: la etiqueta ocupa `span` columnas y el valor va en la siguiente. */
  suma(etq: string, valor: number, span: number, total: number, fmt: string, fondo: string) {
    this.ws.mergeCells(this.r, 1, this.r, span);
    const a = this.ws.getCell(this.r, 1);
    a.value = etq; a.font = { name: FUENTE, size: 10, bold: true, color: { argb: NEG } }; a.fill = relleno(fondo); a.border = borde(fondo === AMB ? NEG : LINEA);
    const v = this.ws.getCell(this.r, span + 1);
    v.value = valor; v.numFmt = fmt; v.font = { name: FUENTE, size: 10, bold: true, color: { argb: NEG } }; v.fill = relleno(fondo); v.border = borde(fondo === AMB ? NEG : LINEA); v.alignment = { horizontal: "right" };
    for (let i = span + 2; i <= total; i++) { const c = this.ws.getCell(this.r, i); c.fill = relleno(fondo); c.border = borde(fondo === AMB ? NEG : LINEA) }
    this.r++;
  }
  aire() { this.r++ }
}

function tablaPT(p: Pizarra, ts: Transito[], texto: string) {
  const g = new Map<string, { arribo: string | null; cd: string | null; material: string; descripcion: string | null; placa: string | null; estibas: number }>();
  for (const f of ts) {
    if ((f.grupo ?? "").toUpperCase() !== "PT") continue;
    const k = `${f.arribo}|${f.cd}|${f.material}|${f.placa}`;
    const x = g.get(k) ?? { arribo: f.arribo, cd: f.cd, material: f.material, descripcion: f.descripcion, placa: f.placa, estibas: 0 };
    x.estibas += f.estibas ?? 0; g.set(k, x);
  }
  const pt = [...g.values()].sort((a, b) => (a.arribo ?? "9").localeCompare(b.arribo ?? "9") || (a.cd ?? "").localeCompare(b.cd ?? "") || a.material.localeCompare(b.material, "es", { numeric: true }));
  const total = pt.reduce((a, x) => a + x.estibas, 0);
  p.titulo("PRODUCTO EN TRÁNSITO", `${total.toFixed(2).replace(".", ",")} estibas`);
  p.texto(texto);
  p.cabecera(["LLEGADA ESTIMADA", "CD", "MATERIAL", "DESCRIPCIÓN", "PLACA", "ESTIBAS"]);
  for (let i = 0; i < pt.length;) {
    const dia = pt[i].arribo; let sub = 0, primera = true;
    for (; i < pt.length && pt[i].arribo === dia; i++) {
      const x = pt[i]; sub += x.estibas;
      p.fila([{ v: primera ? fecha(x.arribo) : null, b: true, f: "dd/mm/yyyy" }, { v: x.cd, al: "left" }, { v: Number(x.material) || x.material, al: "right" }, { v: x.descripcion, al: "left", b: true }, { v: x.placa }, { v: x.estibas, al: "right", b: true, f: "#,##0.00" }]);
      primera = false;
    }
    p.suma(`SUBTOTAL ${dia ? dmy(dia) : "SIN FECHA"}`, sub, 5, 6, "#,##0.00", SUB);
  }
  p.suma("TOTAL GENERAL", total, 5, 6, "#,##0.00", AMB);
  return pt.length;
}

/* EL TIEMPO EN AG40 en el RESUMEN: al final de cada tabla (así no se corren los anchos de las demás columnas), con el
   color del semáforo; es el tiempo al bajar el Excel. Sin MB51 cargada, no sale. */
type RelojLibro = { ahora: number; sem: Semaforo; hay: boolean };
const NIVEL_A_ESTADO = { bien: "A TIEMPO", ojo: "SIN ETA", mal: "ATRASADO" } as const;
function celdaAg40(en: string | null | undefined, r: RelojLibro) {
  const h = horasAg40(en, r.ahora), nv = nivelAg40(h, r.sem);
  return h == null || !nv ? { v: "—" } : { v: tiempoAg40(h), b: true, estado: NIVEL_A_ESTADO[nv] };
}

function seccion(p: Pizarra, s: Seccion, r: RelojLibro) {
  const ents = porEntrega(s.filas);
  const atr = ents.filter((e) => e.estado === "ATRASADO").length;
  if (s.tipo.detalle === "item") {
    p.titulo(s.tipo.nombre.toUpperCase(), `${s.filas.length} ítems · ${ents.length} entregas`);
    p.texto(textoSeccion(s.tipo));
    p.cabecera(["MATERIAL", "DESCRIPCIÓN", "NoENTREGA", "POS", "FACTURA", "ALM", "ORIGEN", "CANTIDAD", "NoPEDIDO", "NOVEDAD", "ESTADO", ...(r.hay ? ["EN AG40"] : [])]);
    let total = 0;
    for (let i = 0; i < s.filas.length;) {
      const ent = s.filas[i].entrega; let sub = 0;
      for (; i < s.filas.length && s.filas[i].entrega === ent; i++) {
        const f = s.filas[i]; sub += f.cantidad;
        p.fila([{ v: Number(f.material) || f.material, b: true }, { v: f.descripcion, al: "left" }, { v: Number(f.entrega) || f.entrega, b: true }, { v: posNum(f.pos) }, { v: Number(f.factura) || f.factura },
          { v: f.alm_origen }, { v: f.origen }, { v: f.cantidad, al: "right", b: true, f: "#,##0" }, { v: Number(f.pedido) || f.pedido }, { v: obsDe(f), al: "left", b: true }, { v: f.estado, estado: f.estado },
          ...(r.hay ? [celdaAg40(f.ag40_en, r)] : [])]);
      }
      p.suma(`SUBTOTAL ENTREGA ${ent}`, sub, 7, r.hay ? 12 : 11, "#,##0", SUB); total += sub;
    }
    p.suma("TOTAL GENERAL", total, 7, r.hay ? 12 : 11, "#,##0", AMB);
    return;
  }
  p.titulo(s.tipo.nombre.toUpperCase(), `${ents.length} ${ents.length === 1 ? "entrega" : "entregas"}${atr ? ` · ${atr} ${atr === 1 ? "atrasada" : "atrasadas"}` : ""}`);
  p.texto(textoSeccion(s.tipo));
  p.cabecera(["S.M.", "FACTURA", "NoENTREGA", "PLACA", "CD", "DÍAS", "NOVEDAD", "ESTADO", ...(r.hay ? ["EN AG40"] : [])]);
  for (const e of ents) p.fila([{ v: fecha(e.fecha_sm), b: true, f: "dd/mm/yyyy" }, { v: Number(e.factura) || e.factura }, { v: Number(e.entrega) || e.entrega, b: true }, { v: e.placa || "(en blanco)" },
    { v: e.cd, b: true }, { v: e.dias, b: true }, { v: e.obs, al: "left", b: true }, { v: e.estado, estado: e.estado }, ...(r.hay ? [celdaAg40(e.ag40, r)] : [])]);
}

export async function armarLibroTransitos(d: DatosLibro): Promise<ArrayBuffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = "CONTROL · CD38"; libro.created = new Date();
  const ts = [...d.transitos].sort(ordenTransito);
  /* Las mismas tablas del correo: una por tipo y aparte las causales con su propio «Avisar a». */
  const secciones = seccionesCorreo(d.tipos, d.causales ?? [], ts);
  const reloj: RelojLibro = { ahora: Date.now(), sem: semaforoDe(d.correo), hay: ts.some((f) => f.ag40_en) };

  /* 1. RESUMEN — el correo */
  {
    const ws = libro.addWorksheet("RESUMEN", { properties: { tabColor: { argb: AMB } }, views: [{ showGridLines: false }] });
    /* Un solo juego de anchos para tablas distintas (por entrega, por ítem y el PT): cada columna con el ancho de lo
       más largo que le cae (la llegada y el título del PT en la A, descripciones en B y D, novedad en G y J). */
    ws.columns = [26, 30, 14, 36, 16, 10, 44, 13, 13, 44, 12, 12].map((w) => ({ width: w }));
    ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };
    const p = new Pizarra(ws);
    const t = ws.getCell(1, 1); t.value = `TRÁNSITOS ABIERTOS ${dmy(d.hoy)}`; t.font = { name: FUENTE, size: 16, bold: true, color: { argb: NEG } };
    p.r = 2;
    p.texto(d.correo.saludo || "Buen día,");
    secciones.forEach((s, i) => {
      seccion(p, s, reloj); p.aire();
      if (i === 0) { tablaPT(p, ts, d.correo.texto_pt); p.aire() }
    });
    if (!secciones.length) { tablaPT(p, ts, d.correo.texto_pt); p.aire() }
    const sinNov = porEntrega(ts.filter((f) => !f.tipo_id && f.estado === "ATRASADO"));
    if (sinNov.length) {
      p.titulo("ATRASADAS SIN NOVEDAD", `${sinNov.length} entregas · no salen en el correo`);
      p.cabecera(["S.M.", "FACTURA", "NoENTREGA", "PLACA", "CD", "DÍAS", "ÍTEMS", "ESTADO"]);
      for (const e of sinNov) p.fila([{ v: fecha(e.fecha_sm), f: "dd/mm/yyyy" }, { v: Number(e.factura) || e.factura }, { v: Number(e.entrega) || e.entrega, b: true }, { v: e.placa || "(en blanco)" }, { v: e.cd }, { v: e.dias }, { v: e.items }, { v: e.estado, estado: e.estado }]);
    }
  }

  /* 2. PT — producto en tránsito (la tabla dinámica de siempre, ya con subtotales) */
  {
    const ws = libro.addWorksheet("PT", { properties: { tabColor: { argb: AMB } }, views: [{ showGridLines: false }] });
    ws.columns = [26, 22, 12, 40, 12, 12].map((w) => ({ width: w }));
    ws.pageSetup = { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    const p = new Pizarra(ws); p.r = 0;
    tablaPT(p, ts, "");
  }

  /* 3. TRANSITOS — el cruce completo, por ítem */
  hojaTabla(libro, "TRANSITOS", [
    { t: "PLACA", w: 12 }, { t: "S.M.", w: 11, f: "dd/mm/yyyy" }, { t: "NoENTREGA", w: 13, al: "center" }, { t: "POS", w: 6, al: "center" }, { t: "FACTURA", w: 13, al: "center" },
    { t: "MATERIAL", w: 11, al: "center" }, { t: "DESCRIPCIÓN", w: 36 }, { t: "CANTIDAD", w: 11, f: "#,##0" }, { t: "UMB", w: 6, al: "center" }, { t: "ESTIBAS", w: 9, f: "#,##0.00" },
    { t: "ALM ORIGEN", w: 10, al: "center" }, { t: "CD", w: 18 }, { t: "ORIGEN", w: 9, al: "center" }, { t: "ALM DESTINO", w: 11, al: "center" }, { t: "DESTINO", w: 9, al: "center" },
    { t: "LOTE", w: 11 }, { t: "NoPEDIDO", w: 12, al: "center" }, { t: "ETA", w: 6, f: "0" }, { t: "ARRIBO ESTIMADO", w: 12, f: "dd/mm/yyyy" }, { t: "DÍAS EN TRÁNSITO", w: 10, f: "0" },
    { t: "FECHA ENTRADA", w: 12, f: "dd/mm/yyyy" }, { t: "HORA", w: 8, al: "center" }, { t: "FECHA SALIDA", w: 12, f: "dd/mm/yyyy" }, { t: "ESTADO", w: 12, al: "center" },
    { t: "TIPO", w: 18 }, { t: "CAUSAL", w: 20 }, { t: "OBSERVACIÓN", w: 36 }, { t: "GRUPO", w: 8, al: "center" }, { t: "FAMILIA", w: 10 }, { t: "ACTUALIZÓ", w: 18 },
    { t: "ENTRADA AG40", w: 16, f: "dd/mm/yyyy hh:mm", al: "center" }, { t: "HORAS EN AG40", w: 12, f: "#,##0.0" },
  ], ts.map((f) => [
    f.placa ?? "", fecha(f.fecha_sm), Number(f.entrega) || f.entrega, posNum(f.pos), Number(f.factura) || f.factura || "", Number(f.material) || f.material, f.descripcion ?? "",
    f.cantidad, f.umb ?? "", f.estibas, f.alm_origen ?? "", f.cd ?? "", f.origen ?? "", f.alm_destino ?? "", f.centro_destino ?? "", f.lote ?? "", Number(f.pedido) || f.pedido || "",
    f.eta_dias, fecha(f.arribo), f.dias_transito, fecha(f.f_entrada), f.h_entrada?.slice(0, 5) ?? "", fecha(f.f_salida), f.estado,
    f.tipo ?? "", f.causal ?? "", f.observacion ?? "", f.grupo ?? "", f.familia ?? "", f.actualizado_por_nombre ?? "",
    /* La entrada al AG40 con su hora, como la ve Excel (hora de Colombia), y las horas que lleva: fórmula, sigue corriendo. */
    fechaHoraAg40(f.ag40_en), null,
  ]), { estadoCol: 23, tabla: "Transitos", formulas: [
    { col: 31, f: (r) => `IF(AE${r}="","",ROUND((NOW()-AE${r})*24,1))`, resultado: (fila) => fila[30] instanceof Date ? horasDesde(fila[30]) : "" },
    /* Las mismas reglas del cruce de la app (v_tr_transitos): arribo = S.M. + ETA; días = hoy − S.M.;
       A TIEMPO mientras el arribo no haya pasado, ATRASADO después, SIN ETA si falta el CD o la S.M. */
    { col: 18, f: (r) => `IF(OR(B${r}="",R${r}=""),"",B${r}+R${r})` },
    { col: 19, f: (r) => `IF(B${r}="","",TODAY()-B${r})` },
    { col: 23, f: (r) => `IF(OR(B${r}="",R${r}=""),"SIN ETA",IF(B${r}+R${r}>=TODAY(),"A TIEMPO","ATRASADO"))` },
  ] });

  /* 4. ZEXI — el stock del almacén de tránsito contra la ZLTIC. Este archivo se ENVÍA: lo agregado a mano no se ve como
     tal —ni columnas «a mano» ni hoja aparte—; ya va sumado en el total ZEXI (y en libre utilización) y en los tránsitos,
     igual que en el cruce de la app, así que la diferencia es simplemente TOTAL ZEXI − TRÁNSITOS. */
  hojaTabla(libro, "ZEXI", [
    { t: "MATERIAL", w: 11, al: "center" }, { t: "DESCRIPCIÓN", w: 36 }, { t: "CE.", w: 7, al: "center" }, { t: "ALM.", w: 7, al: "center" }, { t: "LIBRE UTILIZ.", w: 12, f: "#,##0" },
    { t: "CONTROL CAL.", w: 11, f: "#,##0" }, { t: "BLOQUEADO", w: 11, f: "#,##0" }, { t: "TOTAL ZEXI", w: 12, f: "#,##0" }, { t: "UMB", w: 6, al: "center" },
    { t: "TRÁNSITOS (ZLTIC)", w: 14, f: "#,##0" }, { t: "RENGLONES", w: 10, f: "0" },
    { t: "DIFERENCIA", w: 12, f: "#,##0;[Red]-#,##0" }, { t: "ESTADO", w: 13, al: "center" }, { t: "GRUPO", w: 8, al: "center" }, { t: "FAMILIA", w: 10 },
  ], [...d.cruce].sort((a, b) => Math.abs(b.diferencia) - Math.abs(a.diferencia) || a.material.localeCompare(b.material)).map((c) => [
    Number(c.material) || c.material, c.descripcion ?? "", c.centro ?? "", c.almacen ?? "", c.libre + (c.manual_zexi || 0), c.control_cal, c.bloqueado, c.zexi, c.umb ?? "",
    c.transitos, c.renglones, c.diferencia, c.estado, c.grupo ?? "", c.familia ?? "",
  ]), { estadoCol: 12, tabla: "Zexi", formulas: [
    /* DIFERENCIA = TOTAL ZEXI − TRÁNSITOS (los dos ya traen lo agregado a mano, como en el cruce de la app). */
    { col: 11, f: (r) => `H${r}-J${r}` },
  ] });

  /* 5. DATOS ZLTIC — la transacción tal como se cargó */
  hojaTabla(libro, "DATOS ZLTIC", [
    { t: "MATERIAL", w: 11, al: "center" }, { t: "DESCRIPCION", w: 36 }, { t: "NoENTREGA", w: 13, al: "center" }, { t: "POS", w: 6, al: "center" }, { t: "FECHA S/M", w: 11, f: "dd/mm/yyyy" },
    { t: "FACTURA", w: 13, al: "center" }, { t: "DESTINO", w: 9, al: "center" }, { t: "ALM", w: 7, al: "center" }, { t: "Origen", w: 9, al: "center" }, { t: "LOTE", w: 11 },
    { t: "CANTIDAD", w: 11, f: "#,##0" }, { t: "UMB", w: 6, al: "center" }, { t: "NoPEDIDO", w: 12, al: "center" }, { t: "ALM.", w: 7, al: "center" }, { t: "CE. DESTINO", w: 9, al: "center" }, { t: "PLACA", w: 12 },
  ], ts.map((f) => [Number(f.material) || f.material, f.descripcion ?? "", Number(f.entrega) || f.entrega, posNum(f.pos), fecha(f.fecha_sm), Number(f.factura) || f.factura || "",
    f.destino ?? "", f.alm_origen ?? "", f.origen ?? "", f.lote ?? "", f.cantidad, f.umb ?? "", Number(f.pedido) || f.pedido || "", f.alm_destino ?? "", f.centro_destino ?? "", f.placa ?? ""]),
  { tabla: "DatosZltic", pestaña: "FF8A8E8A" });

  /* 6. ENTRADA ZCR1 — portería (lo acumulado) */
  hojaTabla(libro, "ENTRADA ZCR1", [
    { t: "PLACA", w: 11 }, { t: "F. ENTRADA", w: 11, f: "dd/mm/yyyy" }, { t: "DOC.EXTER", w: 11 }, { t: "DOCUMENTO", w: 13, al: "center" }, { t: "CAJ ENT", w: 9, f: "#,##0" },
    { t: "F. SALIDA", w: 11, f: "dd/mm/yyyy" }, { t: "DOCUMENTO2", w: 13, al: "center" }, { t: "CAJ SAL", w: 9, f: "#,##0" }, { t: "TV", w: 5, al: "center" }, { t: "NO ENTRADA", w: 12, al: "center" },
    { t: "NO SALIDA", w: 12, al: "center" }, { t: "H. LLEGADA", w: 9, al: "center" }, { t: "H. ENTRADA", w: 9, al: "center" }, { t: "H. SALIDA", w: 9, al: "center" },
    { t: "SUPERVISOR", w: 14 }, { t: "SUPERVISOR2", w: 14 }, { t: "TDE", w: 5, al: "center" },
  ], [...d.zcr1].sort((a, b) => (b.f_entrada ?? "").localeCompare(a.f_entrada ?? "")).map((z) => [
    z.placa ?? "", fecha(z.f_entrada), z.doc_exter ?? "", Number(z.documento) || z.documento || "", z.caj_ent, fecha(z.f_salida), Number(z.documento2) || z.documento2 || "", z.caj_sal, z.tv ?? "",
    Number(z.no_entrada) || z.no_entrada || "", Number(z.no_salida) || z.no_salida || "", z.h_llegada?.slice(0, 8) ?? "", z.h_entrada?.slice(0, 8) ?? "", z.h_salida?.slice(0, 8) ?? "",
    z.supervisor ?? "", z.supervisor2 ?? "", z.tde ?? "",
  ]), { tabla: "EntradaZcr1", pestaña: "FF8A8E8A" });

  /* 7. Lo agregado a mano en el cruce ZEXI */
  /* Lo agregado a mano NO va en hoja aparte: este archivo se envía (ya va sumado en la ZEXI y los tránsitos). */


  /* 8. Los maestros */
  hojaTabla(libro, "ETA", [{ t: "CENTRO", w: 10, al: "center" }, { t: "CENTRO DE DISTRIBUCIÓN", w: 26 }, { t: "ETA (DÍAS)", w: 10, f: "0" }],
    d.centros.map((c) => [c.centro, c.cd, c.eta_dias]), { tabla: "Eta", pestaña: "FF8A8E8A" });
  hojaTabla(libro, "MAESTRO", [{ t: "MATERIAL", w: 11, al: "center" }, { t: "DESCRIPCIÓN", w: 38 }, { t: "UNID. POR ESTIBA", w: 14, f: "#,##0" }, { t: "FAMILIA", w: 12 }, { t: "GRUPO", w: 8, al: "center" }],
    d.materiales.map((m) => [Number(m.material) || m.material, m.descripcion ?? "", m.unidades_estiba, m.familia ?? "", m.grupo ?? ""]), { tabla: "Maestro", pestaña: "FF8A8E8A" });

  /* AL ABRIR, LA HOJA TRANSITOS (no el RESUMEN) y recalculado: las fórmulas usan HOY(). */
  const iTr = libro.worksheets.findIndex((w) => w.name === "TRANSITOS");
  libro.views = [{ x: 0, y: 0, width: 28800, height: 15000, firstSheet: 0, activeTab: Math.max(0, iTr), visibility: "visible" }];
  if (iTr >= 0) { const v = libro.worksheets[iTr].views[0]; if (v) (v as { tabSelected?: boolean }).tabSelected = true }
  libro.calcProperties = { fullCalcOnLoad: true };
  return libro.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
