import type ExcelJS from "exceljs";

/**
 * VERTIMIENTO · EL EXCEL PARA ENTREGAR — con el mismo diseño de los de casco: banda negra con el título en amarillo, la
 * línea roja, encabezados grafito (amarillos los que son FÓRMULA), lo leído de CONTROL en azul, totales en crema, filtros y
 * paneles fijos. Lo calculado (pendiente, HL, avance, %) va como fórmula para que se pueda revisar y recalcule solo.
 *
 * Hojas: Resumen · Pendiente por SKU · Por ubicación · Productividad (día y turno, con isotanques) · Vertido · Traslados ·
 * Cargado. Es una función pura: recibe los datos y devuelve el libro.
 */
const NEGRO = "FF111111", AMARILLO = "FFFFC400", CREMA = "FFFFF6D6", GRIS_T = "FF5B5B5B", ROJO = "FFD71920";
const LINEA = "FFBDBDBD", AZUL = "FF1F4E9E", ROJO_F = "FFFDE7EB", ROJO_T = "FFA4102A", ORO = "FFB58200";
const borde = { style: "thin" as const, color: { argb: LINEA } };
const BORDES = { top: borde, left: borde, bottom: borde, right: borde };
const relleno = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
const F_CJ = "#,##0.0;[Red]-#,##0.0;-", F_HL = "#,##0.00;[Red]-#,##0.00;-", F_PCT = "0%", F_N = "#,##0;[Red]-#,##0;-";
const letra = (n: number) => { let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s };
const fechaLarga = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export type DatosLibroVert = {
  hoy: string;
  pendiente: { sku: string; descripcion: string; familia: string; inicial: number; bajas: number; vertido: number; de_mas: number; hl_caja: number | null }[];
  ubicaciones: { sku: string; ubicacion: string; cajas: number; hl_caja: number | null }[];
  vertidos: { fecha: string; creado_en: string; turno: number; quien: string; sku: string; descripcion: string | null; cajas: number; unidades: number | null; hl: number | null; isotanques: number; habia: number; de_mas: number; motivo: string | null; revisado: boolean; nota_revision: string | null }[];
  traslados: { fecha: string; creado_en: string; turno: number; quien: string; sku: string; descripcion: string | null; desde: string; hasta: string; cajas: number; unidades: number | null }[];
  entradas: { tipo: string; fecha: string; almacen: string | null; ubicacion: string | null; documento: string | null; sku: string; descripcion: string | null; cajas: number; hl: number | null; texto: string | null; destino: string; regla: string | null; archivo: string }[];
};

type Col = { k: string; h: string; w: number; fmt?: string; texto?: boolean; calc?: (fila: number, L: Record<string, string>) => string; dato?: boolean; suma?: boolean };

function banda(ws: ExcelJS.Worksheet, ancho: number, titulo: string, sub: string) {
  ws.mergeCells(1, 1, 1, ancho);
  const t = ws.getCell(1, 1);
  t.value = titulo; t.font = { bold: true, size: 17, color: { argb: AMARILLO } }; t.fill = relleno(NEGRO);
  t.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(1).height = 34;
  ws.mergeCells(2, 1, 2, ancho);
  const s = ws.getCell(2, 1);
  s.value = sub; s.font = { size: 11, color: { argb: "FFFFFFFF" } }; s.fill = relleno(NEGRO);
  s.alignment = { vertical: "middle", horizontal: "left", wrapText: true, indent: 1 };
  ws.getRow(2).height = 34;
  for (let c = 1; c <= ancho; c++) ws.getCell(3, c).fill = relleno(ROJO);
  ws.getRow(3).height = 4;
}

/** Escribe una tabla con encabezado en `fila0`; devuelve la primera y la última fila de datos y la de totales. */
function tabla(ws: ExcelJS.Worksheet, fila0: number, cols: Col[], datos: Record<string, ExcelJS.CellValue>[], totalTxt = "TOTAL", col0 = 1) {
  const L: Record<string, string> = {};
  cols.forEach((c, i) => { L[c.k] = letra(col0 + i) });
  const e = ws.getRow(fila0);
  e.height = 40;
  cols.forEach((c, i) => {
    const cell = e.getCell(col0 + i);
    cell.value = c.h; cell.font = { bold: true, size: 10.5, color: { argb: c.calc ? NEGRO : "FFFFFFFF" } };
    cell.fill = relleno(c.calc ? AMARILLO : "FF3A3A3A");
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true }; cell.border = BORDES;
  });
  const p = fila0 + 1, u = fila0 + Math.max(datos.length, 1);
  if (!datos.length) {
    ws.mergeCells(p, col0, p, col0 + cols.length - 1);
    const c = ws.getCell(p, col0);
    c.value = "Todavía no hay registros."; c.font = { italic: true, color: { argb: GRIS_T } };
  }
  datos.forEach((d, i) => {
    const fila = p + i, row = ws.getRow(fila);
    row.height = 19;
    cols.forEach((c, j) => {
      const cell = row.getCell(col0 + j);
      cell.value = c.calc ? { formula: c.calc(fila, L) } : (d[c.k] ?? null);
      cell.border = BORDES;
      cell.font = { size: 11, color: { argb: c.dato && typeof d[c.k] === "number" ? AZUL : NEGRO } };
      if (c.fmt) cell.numFmt = c.fmt;
      if (c.texto) cell.numFmt = "@";
      cell.alignment = { vertical: "middle", horizontal: c.texto || typeof d[c.k] === "string" ? "left" : "right" };
    });
  });
  let tot = 0;
  if (datos.length && cols.some((c) => c.suma)) {
    tot = u + 1;
    const t = ws.getRow(tot);
    t.height = 22;
    cols.forEach((c, j) => {
      const cell = t.getCell(col0 + j);
      cell.fill = relleno(CREMA); cell.border = BORDES; cell.font = { bold: true, size: 11 };
      cell.alignment = { vertical: "middle", horizontal: c.texto ? "left" : "right" };
      if (c.fmt) cell.numFmt = c.fmt;
      if (c.suma) cell.value = { formula: `SUM(${L[c.k]}${p}:${L[c.k]}${u})` };
    });
    t.getCell(col0).value = totalTxt;
  }
  return { p, u, tot, L };
}

function hoja(wb: ExcelJS.Workbook, nombre: string, color: string, cols: Col[], titulo: string, sub: string, datos: Record<string, ExcelJS.CellValue>[], fijas = 1) {
  const ws = wb.addWorksheet(nombre, { views: [{ showGridLines: false }], properties: { tabColor: { argb: color } } });
  ws.columns = cols.map((c) => ({ width: c.w }));
  banda(ws, cols.length, titulo, sub);
  const r = tabla(ws, 4, cols, datos);
  if (datos.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: r.u, column: cols.length } };
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return { ws, ...r };
}

export async function construirLibroVert(d: DatosLibroVert): Promise<ExcelJS.Workbook> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "CONTROL · Vertimiento"; wb.created = new Date();
  const hl = (c: number, h: number | null) => (h ? c * h : 0);

  /* ---- cuentas para el resumen ---- */
  const enBts = new Map<string, number>(), fuera = new Map<string, number>();
  for (const u of d.ubicaciones) (u.ubicacion === "BTS" ? enBts : fuera).set(u.sku, ((u.ubicacion === "BTS" ? enBts : fuera).get(u.sku) ?? 0) + u.cajas);
  const T = d.pendiente.reduce((t, p) => {
    const pend = Math.max(p.inicial + p.bajas - (p.vertido - p.de_mas), 0);
    t.ini += hl(p.inicial, p.hl_caja); t.baj += hl(p.bajas, p.hl_caja); t.ver += hl(p.vertido - p.de_mas, p.hl_caja); t.pend += hl(pend, p.hl_caja);
    t.iniC += p.inicial; t.bajC += p.bajas; t.verC += p.vertido - p.de_mas; t.pendC += pend; t.mas += p.de_mas;
    return t;
  }, { ini: 0, baj: 0, ver: 0, pend: 0, iniC: 0, bajC: 0, verC: 0, pendC: 0, mas: 0 });

  /* ==================== RESUMEN ==================== */
  const ws = wb.addWorksheet("Resumen", { views: [{ showGridLines: false }], properties: { tabColor: { argb: NEGRO } } });
  ws.columns = [{ width: 30 }, { width: 14 }, { width: 14 }, { width: 11 }, { width: 3 }, { width: 24 }, { width: 14 }, { width: 14 }, { width: 11 }];
  banda(ws, 9, `Vertimiento en BTS · corte del ${fechaLarga(d.hoy)}`,
    `Pendiente: ${T.pend.toLocaleString("es-CO", { maximumFractionDigits: 1 })} HL (${T.pendC.toLocaleString("es-CO", { maximumFractionDigits: 0 })} cajas). ` +
    `Azul = lo que dice CONTROL · amarillo = fórmula. El HL sale del maestro (unidades por caja × HL o contenido).`);
  const kp = tabla(ws, 5, [
    { k: "c", h: "Concepto", w: 30, texto: true }, { k: "cj", h: "Cajas", w: 14, fmt: F_CJ, dato: true }, { k: "hl", h: "HL", w: 14, fmt: F_HL, dato: true },
  ], [
    { c: "Inventario inicial", cj: T.iniC, hl: T.ini },
    { c: "+ Bajas que suman", cj: T.bajC, hl: T.baj },
    { c: "− Vertido (sin lo de más)", cj: T.verC, hl: T.ver },
  ]);
  const fP = kp.u + 1, rP = ws.getRow(fP);
  rP.height = 24;
  [["Pendiente por verter", null], [null, `ROUND(B${kp.p}+B${kp.p + 1}-B${kp.p + 2},1)`], [null, `ROUND(C${kp.p}+C${kp.p + 1}-C${kp.p + 2},2)`]].forEach(([txt, f], i) => {
    const c = rP.getCell(i + 1);
    c.value = txt ?? { formula: f as string }; c.fill = relleno(AMARILLO); c.border = BORDES; c.font = { bold: true, size: 12 };
    c.numFmt = i === 1 ? F_CJ : i === 2 ? F_HL : "@"; c.alignment = { vertical: "middle", horizontal: i ? "right" : "left" };
  });
  const extra = [
    ["   · de eso, listo en BTS", [...enBts.values()].reduce((a, b) => a + b, 0), d.ubicaciones.filter((u) => u.ubicacion === "BTS").reduce((t, u) => t + hl(u.cajas, u.hl_caja), 0)],
    ["   · por traer a BTS", [...fuera.values()].reduce((a, b) => a + b, 0), d.ubicaciones.filter((u) => u.ubicacion !== "BTS").reduce((t, u) => t + hl(u.cajas, u.hl_caja), 0)],
    ["Vertido de más (en seguimiento)", T.mas, null],
    ["De más sin revisar", d.vertidos.filter((v) => v.de_mas > 0 && !v.revisado).length, null],
  ] as const;
  extra.forEach(([txt, cj, h], i) => {
    const r = ws.getRow(fP + 1 + i);
    r.getCell(1).value = txt; r.getCell(2).value = cj; r.getCell(3).value = h;
    [1, 2, 3].forEach((k) => { const c = r.getCell(k); c.border = BORDES; c.font = { size: 11, color: { argb: k > 1 ? AZUL : NEGRO } }; c.numFmt = k === 1 ? "@" : i === 3 ? F_N : k === 2 ? F_CJ : F_HL; c.alignment = { horizontal: k > 1 ? "right" : "left" } });
  });

  /* por ubicación y por familia, a la derecha */
  const porUb = new Map<string, { cj: number; hl: number; skus: Set<string> }>();
  for (const u of d.ubicaciones) { const x = porUb.get(u.ubicacion) ?? { cj: 0, hl: 0, skus: new Set<string>() }; x.cj += u.cajas; x.hl += hl(u.cajas, u.hl_caja); x.skus.add(u.sku); porUb.set(u.ubicacion, x) }
  const ub = [...porUb.entries()].sort((a, b) => b[1].hl - a[1].hl).map(([k, x]) => ({ u: k, n: x.skus.size, cj: x.cj, hl: x.hl }));
  const tu = tabla(ws, 5, [
    { k: "u", h: "Dónde está lo que falta", w: 24, texto: true }, { k: "cj", h: "Cajas", w: 14, fmt: F_CJ, dato: true, suma: true },
    { k: "hl", h: "HL", w: 14, fmt: F_HL, dato: true, suma: true },
    { k: "pct", h: "% del HL", w: 11, fmt: F_PCT, calc: (f, L) => `IFERROR(${L.hl}${f}/SUM(${L.hl}$6:${L.hl}$${5 + Math.max(ub.length, 1)}),0)` },
  ], ub, "TOTAL", 6);
  const porFam = new Map<string, { cj: number; hl: number }>();
  for (const p of d.pendiente) { const pend = Math.max(p.inicial + p.bajas - (p.vertido - p.de_mas), 0); if (pend <= 0) continue; const x = porFam.get(p.familia) ?? { cj: 0, hl: 0 }; x.cj += pend; x.hl += hl(pend, p.hl_caja); porFam.set(p.familia, x) }
  const fam = [...porFam.entries()].sort((a, b) => b[1].hl - a[1].hl).map(([k, x]) => ({ f: k, cj: x.cj, hl: x.hl }));
  const f0 = Math.max((tu.tot || tu.u) + 2, fP + extra.length + 2);
  tabla(ws, f0, [
    { k: "f", h: "Por familia", w: 24, texto: true }, { k: "cj", h: "Cajas", w: 14, fmt: F_CJ, dato: true, suma: true },
    { k: "hl", h: "HL", w: 14, fmt: F_HL, dato: true, suma: true },
    { k: "pct", h: "% del HL", w: 11, fmt: F_PCT, calc: (f, L) => `IFERROR(${L.hl}${f}/SUM(${L.hl}$${f0 + 1}:${L.hl}$${f0 + Math.max(fam.length, 1)}),0)` },
  ], fam, "TOTAL", 6);
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  /* ==================== PENDIENTE POR SKU ==================== */
  const pend = [...d.pendiente].map((p) => ({ ...p, bts: enBts.get(p.sku) ?? 0, fue: fuera.get(p.sku) ?? 0, pend: Math.max(p.inicial + p.bajas - (p.vertido - p.de_mas), 0) }))
    .sort((a, b) => hl(b.pend, b.hl_caja) - hl(a.pend, a.hl_caja) || a.sku.localeCompare(b.sku));
  const hp = hoja(wb, "Pendiente por SKU", AMARILLO, [
    { k: "sku", h: "Material", w: 11, texto: true }, { k: "descripcion", h: "Descripción", w: 36, texto: true }, { k: "familia", h: "Familia", w: 14, texto: true },
    { k: "inicial", h: "Inventario inicial (cj)", w: 12, fmt: F_CJ, dato: true, suma: true },
    { k: "bajas", h: "+ Bajas (cj)", w: 11, fmt: F_CJ, dato: true, suma: true },
    { k: "vertido", h: "− Vertido (cj)", w: 11, fmt: F_CJ, dato: true, suma: true },
    { k: "de_mas", h: "De más (cj)", w: 10, fmt: F_CJ, dato: true, suma: true },
    { k: "pend", h: "Pendiente (cj)", w: 12, fmt: F_CJ, suma: true, calc: (f, L) => `MAX(${L.inicial}${f}+${L.bajas}${f}-(${L.vertido}${f}-${L.de_mas}${f}),0)` },
    { k: "bts", h: "En BTS (cj)", w: 11, fmt: F_CJ, dato: true, suma: true },
    { k: "fue", h: "Por traer (cj)", w: 11, fmt: F_CJ, dato: true, suma: true },
    { k: "hl_caja", h: "HL por caja", w: 10, fmt: "0.0000", dato: true },
    { k: "hlp", h: "Pendiente (HL)", w: 12, fmt: F_HL, suma: true, calc: (f, L) => `ROUND(${L.pend}${f}*N(${L.hl_caja}${f}),2)` },
    { k: "av", h: "Avance", w: 10, fmt: F_PCT, calc: (f, L) => `IF(${L.inicial}${f}+${L.bajas}${f}>0,1-${L.pend}${f}/(${L.inicial}${f}+${L.bajas}${f}),"")` },
  ], "Pendiente por verter, SKU por SKU", `Corte del ${fechaLarga(d.hoy)}. Pendiente = inicial + bajas − (vertido − lo de más). «En BTS» está listo para verter; «Por traer» sigue en BODEGA 38, CARNAVAL o EXPORTACIÓN.`,
  pend.map((p) => ({ sku: p.sku, descripcion: p.descripcion, familia: p.familia, inicial: p.inicial, bajas: p.bajas, vertido: p.vertido, de_mas: p.de_mas, bts: p.bts, fue: p.fue, hl_caja: p.hl_caja })), 2);
  if (pend.length) {
    hp.ws.addConditionalFormatting({ ref: `${hp.L.av}${hp.p}:${hp.L.av}${hp.u}`, rules: [{ type: "dataBar", priority: 1, cfvo: [{ type: "num", value: 0 }, { type: "num", value: 1 }], color: { argb: ORO }, gradient: false } as unknown as ExcelJS.ConditionalFormattingRule] });
    hp.ws.addConditionalFormatting({ ref: `${hp.L.de_mas}${hp.p}:${hp.L.de_mas}${hp.u}`, rules: [{ type: "cellIs", operator: "greaterThan", formulae: [0], priority: 2, style: { font: { bold: true, color: { argb: ROJO_T } }, fill: { type: "pattern", pattern: "solid", bgColor: { argb: ROJO_F } } } }] });
  }

  /* ==================== POR UBICACIÓN ==================== */
  const nom = new Map(d.pendiente.map((p) => [p.sku, p.descripcion]));
  hoja(wb, "Por ubicación", ORO, [
    { k: "ubicacion", h: "Ubicación", w: 16, texto: true }, { k: "sku", h: "Material", w: 11, texto: true }, { k: "descripcion", h: "Descripción", w: 36, texto: true },
    { k: "cajas", h: "Cajas", w: 12, fmt: F_CJ, dato: true, suma: true }, { k: "hl_caja", h: "HL por caja", w: 10, fmt: "0.0000", dato: true },
    { k: "hl", h: "HL", w: 12, fmt: F_HL, suma: true, calc: (f, L) => `ROUND(${L.cajas}${f}*N(${L.hl_caja}${f}),2)` },
  ], "Dónde está lo que falta por verter", "Lo cargado en cada ubicación, más lo que llegó por traslado, menos lo que salió y menos lo vertido en BTS.",
  [...d.ubicaciones].sort((a, b) => a.ubicacion.localeCompare(b.ubicacion) || hl(b.cajas, b.hl_caja) - hl(a.cajas, a.hl_caja))
    .map((u) => ({ ubicacion: u.ubicacion, sku: u.sku, descripcion: nom.get(u.sku) ?? "", cajas: u.cajas, hl_caja: u.hl_caja })), 1);

  /* ==================== PRODUCTIVIDAD ==================== */
  const dias = new Map<string, { t: Record<number, number>; iso: number }>();
  for (const v of d.vertidos) { const x = dias.get(v.fecha) ?? { t: { 1: 0, 2: 0, 3: 0 }, iso: 0 }; x.t[[1, 2, 3].includes(v.turno) ? v.turno : 1] += v.hl ?? 0; x.iso += v.isotanques ?? 0; dias.set(v.fecha, x) }
  hoja(wb, "Productividad", GRIS_T, [
    { k: "fecha", h: "Fecha", w: 13, fmt: "dd/mm/yyyy" },
    { k: "t1", h: "Turno 1 (HL)", w: 12, fmt: F_HL, dato: true, suma: true }, { k: "t2", h: "Turno 2 (HL)", w: 12, fmt: F_HL, dato: true, suma: true },
    { k: "t3", h: "Turno 3 (HL)", w: 12, fmt: F_HL, dato: true, suma: true },
    { k: "tot", h: "Total del día (HL)", w: 13, fmt: F_HL, suma: true, calc: (f, L) => `${L.t1}${f}+${L.t2}${f}+${L.t3}${f}` },
    { k: "iso", h: "Isotanques", w: 11, fmt: "#,##0.0;-#,##0.0;-", dato: true, suma: true },
  ], "HL vertido por día y turno", "Turno del CD: 1 (6–14), 2 (14–22), 3 (22–6). Los isotanques son los que el operario anotó al registrar.",
  [...dias.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([f, x]) => ({ fecha: new Date(f + "T12:00:00Z"), t1: x.t[1], t2: x.t[2], t3: x.t[3], iso: x.iso })), 1);

  /* ==================== VERTIDO ==================== */
  const hv = hoja(wb, "Vertido", AMARILLO, [
    { k: "fecha", h: "Fecha", w: 12, fmt: "dd/mm/yyyy" }, { k: "hora", h: "Hora", w: 8, texto: true }, { k: "turno", h: "Turno", w: 7, fmt: "0" },
    { k: "quien", h: "Quién", w: 22, texto: true }, { k: "sku", h: "Material", w: 11, texto: true }, { k: "descripcion", h: "Descripción", w: 34, texto: true },
    { k: "cajas", h: "Cajas", w: 10, fmt: F_CJ, dato: true, suma: true }, { k: "unidades", h: "Unidades", w: 10, fmt: F_N, dato: true, suma: true },
    { k: "hl", h: "HL", w: 10, fmt: F_HL, dato: true, suma: true }, { k: "iso", h: "Isotanques", w: 10, fmt: "#,##0.0;-#,##0.0;-", dato: true, suma: true },
    { k: "habia", h: "Había en BTS (cj)", w: 11, fmt: F_CJ, dato: true }, { k: "de_mas", h: "De más (cj)", w: 10, fmt: F_CJ, dato: true, suma: true },
    { k: "motivo", h: "Motivo de lo de más", w: 30, texto: true }, { k: "seg", h: "Seguimiento", w: 26, texto: true },
  ], "Lo vertido en BTS, registro por registro", "Cada registro del operario. «De más» es lo que se vertió por encima de lo que había en BTS: queda abierto hasta que alguien lo revisa en Control.",
  d.vertidos.map((v) => ({
    fecha: new Date(v.fecha + "T12:00:00Z"), hora: new Date(v.creado_en).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" }), turno: v.turno,
    quien: v.quien, sku: v.sku, descripcion: v.descripcion ?? "", cajas: v.cajas, unidades: v.unidades, hl: v.hl, iso: v.isotanques || null, habia: v.habia,
    de_mas: v.de_mas || null, motivo: v.de_mas > 0 ? v.motivo ?? "" : "", seg: v.de_mas > 0 ? (v.revisado ? `Revisado${v.nota_revision ? ` · ${v.nota_revision}` : ""}` : "Abierto") : "",
  })), 5);
  if (d.vertidos.length) hv.ws.addConditionalFormatting({ ref: `${hv.L.de_mas}${hv.p}:${hv.L.seg}${hv.u}`, rules: [{ type: "expression", formulae: [`$${hv.L.de_mas}${hv.p}>0`], priority: 1, style: { font: { bold: true, color: { argb: ROJO_T } }, fill: { type: "pattern", pattern: "solid", bgColor: { argb: ROJO_F } } } }] });

  /* ==================== TRASLADOS ==================== */
  hoja(wb, "Traslados", ORO, [
    { k: "fecha", h: "Fecha", w: 12, fmt: "dd/mm/yyyy" }, { k: "hora", h: "Hora", w: 8, texto: true }, { k: "turno", h: "Turno", w: 7, fmt: "0" },
    { k: "quien", h: "Quién", w: 22, texto: true }, { k: "sku", h: "Material", w: 11, texto: true }, { k: "descripcion", h: "Descripción", w: 34, texto: true },
    { k: "desde", h: "Desde", w: 14, texto: true }, { k: "hasta", h: "Hasta", w: 9, texto: true },
    { k: "cajas", h: "Cajas", w: 10, fmt: F_CJ, dato: true, suma: true }, { k: "unidades", h: "Unidades", w: 10, fmt: F_N, dato: true, suma: true },
  ], "Lo que se pasó a BTS", "Cada «Pasar a BTS»: de qué ubicación salió, cuánto y quién lo registró.",
  d.traslados.map((t) => ({
    fecha: new Date(t.fecha + "T12:00:00Z"), hora: new Date(t.creado_en).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" }), turno: t.turno,
    quien: t.quien, sku: t.sku, descripcion: t.descripcion ?? "", desde: t.desde, hasta: t.hasta, cajas: t.cajas, unidades: t.unidades,
  })), 5);

  /* ==================== CARGADO ==================== */
  const VA: Record<string, string> = { pendiente: "Suma al pendiente", excluida: "Excluida", registro: "Solo registro" };
  hoja(wb, "Cargado", GRIS_T, [
    { k: "tipo", h: "Tipo", w: 16, texto: true }, { k: "fecha", h: "Fecha", w: 12, fmt: "dd/mm/yyyy" }, { k: "ub", h: "Ubicación", w: 14, texto: true },
    { k: "documento", h: "Documento", w: 14, texto: true }, { k: "sku", h: "Material", w: 11, texto: true }, { k: "descripcion", h: "Descripción", w: 34, texto: true },
    { k: "cajas", h: "Cajas", w: 10, fmt: F_CJ, dato: true, suma: true }, { k: "hl", h: "HL", w: 10, fmt: F_HL, dato: true, suma: true },
    { k: "texto", h: "Texto cab.documento", w: 30, texto: true }, { k: "va", h: "Va a", w: 16, texto: true }, { k: "regla", h: "Por la regla", w: 20, texto: true },
    { k: "archivo", h: "Archivo", w: 32, texto: true },
  ], "Todo lo cargado: inventario inicial y bajas", "Fila por fila, con la regla de textos que decidió a dónde va cada baja y el archivo del que salió.",
  d.entradas.map((e) => ({
    tipo: e.tipo === "baja" ? "Baja" : "Inventario inicial", fecha: new Date(e.fecha + "T12:00:00Z"), ub: e.almacen ?? e.ubicacion ?? "", documento: e.documento ?? "",
    sku: e.sku, descripcion: e.descripcion ?? "", cajas: e.cajas, hl: e.hl, texto: e.texto ?? "", va: VA[e.destino] ?? e.destino, regla: e.regla ?? "", archivo: e.archivo,
  })), 5);

  return wb;
}

/**
 * LOS REGISTROS FILTRADOS EN CONTROL («Todos los registros» con sus filtros): Resumen con lo filtrado, Vertido y Traslados.
 * Mismo diseño y mismas columnas que esas hojas del libro completo; sin paneles fijos.
 */
export type RegLibroVert = {
  clase: "vert" | "tras"; fecha: string; creado_en: string; turno: number; quien: string; sku: string; descripcion: string; cajas: number;
  unidades: number | null; hl: number | null; isotanques: number; habia: number; de_mas: number; motivo: string | null; revisado: boolean;
  nota_revision: string | null; desde: string; hasta: string; nota: string | null;
};
export async function construirLibroRegistrosVert(d: { hoy: string; filtros: string; filas: RegLibroVert[] }): Promise<ExcelJS.Workbook> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "CONTROL · Vertimiento"; wb.created = new Date();
  const ver = d.filas.filter((r) => r.clase === "vert"), tra = d.filas.filter((r) => r.clase === "tras");
  const horaDe = (ts: string) => new Date(ts).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" });
  const sub = `Corte del ${fechaLarga(d.hoy)} · ${d.filtros ? `Filtro: ${d.filtros}` : "Sin filtros: todos los registros"}.`;

  /* ---- RESUMEN ---- */
  const ws = wb.addWorksheet("Resumen", { views: [{ showGridLines: false }], properties: { tabColor: { argb: NEGRO } } });
  ws.columns = [{ width: 34 }, { width: 16 }, { width: 3 }, { width: 12 }, { width: 36 }, { width: 13 }, { width: 13 }, { width: 13 }];
  banda(ws, 8, "Registros de vertimiento · lo filtrado en Control", sub);
  const s = (l: RegLibroVert[], f: (r: RegLibroVert) => number) => l.reduce((a, r) => a + f(r), 0);
  tabla(ws, 5, [{ k: "c", h: "Concepto", w: 34, texto: true }, { k: "v", h: "Valor", w: 16, fmt: "#,##0.0;[Red]-#,##0.0;-", dato: true }], [
    { c: "Registros de vertimiento", v: ver.length },
    { c: "Cajas vertidas", v: s(ver, (r) => r.cajas) },
    { c: "HL vertido", v: s(ver, (r) => r.hl ?? 0) },
    { c: "Isotanques", v: s(ver, (r) => r.isotanques) },
    { c: "De más (cajas)", v: s(ver, (r) => r.de_mas) },
    { c: "De más sin revisar (registros)", v: ver.filter((r) => r.de_mas > 0 && !r.revisado).length },
    { c: "Traslados a BTS", v: tra.length },
    { c: "Cajas pasadas a BTS", v: s(tra, (r) => r.cajas) },
  ]);
  const porSku = new Map<string, { n: string; vc: number; vh: number; tc: number }>();
  for (const r of d.filas) { const x = porSku.get(r.sku) ?? { n: r.descripcion, vc: 0, vh: 0, tc: 0 }; if (r.clase === "vert") { x.vc += r.cajas; x.vh += r.hl ?? 0 } else x.tc += r.cajas; porSku.set(r.sku, x) }
  tabla(ws, 5, [
    { k: "sku", h: "Material", w: 12, texto: true }, { k: "n", h: "Descripción", w: 36, texto: true },
    { k: "vc", h: "Vertido (cj)", w: 13, fmt: F_CJ, dato: true, suma: true }, { k: "vh", h: "Vertido (HL)", w: 13, fmt: F_HL, dato: true, suma: true },
    { k: "tc", h: "A BTS (cj)", w: 13, fmt: F_CJ, dato: true, suma: true },
  ], [...porSku].sort((a, b) => b[1].vh - a[1].vh || b[1].tc - a[1].tc).map(([k, x]) => ({ sku: k, n: x.n, vc: x.vc, vh: x.vh, tc: x.tc })), "TOTAL", 4);
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  /* ---- VERTIDO ---- */
  const hv = hoja(wb, "Vertido", AMARILLO, [
    { k: "fecha", h: "Fecha", w: 12, fmt: "dd/mm/yyyy" }, { k: "hora", h: "Hora", w: 8, texto: true }, { k: "turno", h: "Turno", w: 7, fmt: "0" },
    { k: "quien", h: "Quién", w: 22, texto: true }, { k: "sku", h: "Material", w: 11, texto: true }, { k: "descripcion", h: "Descripción", w: 34, texto: true },
    { k: "cajas", h: "Cajas", w: 10, fmt: F_CJ, dato: true, suma: true }, { k: "unidades", h: "Unidades", w: 10, fmt: F_N, dato: true, suma: true },
    { k: "hl", h: "HL", w: 10, fmt: F_HL, dato: true, suma: true }, { k: "iso", h: "Isotanques", w: 10, fmt: "#,##0.0;-#,##0.0;-", dato: true, suma: true },
    { k: "habia", h: "Había en BTS (cj)", w: 11, fmt: F_CJ, dato: true }, { k: "de_mas", h: "De más (cj)", w: 10, fmt: F_CJ, dato: true, suma: true },
    { k: "motivo", h: "Motivo de lo de más", w: 30, texto: true }, { k: "seg", h: "Seguimiento", w: 26, texto: true },
  ], "Lo vertido en BTS · filtrado", sub,
  ver.map((v) => ({
    fecha: new Date(v.fecha + "T12:00:00Z"), hora: horaDe(v.creado_en), turno: v.turno, quien: v.quien, sku: v.sku, descripcion: v.descripcion, cajas: v.cajas,
    unidades: v.unidades, hl: v.hl, iso: v.isotanques || null, habia: v.habia, de_mas: v.de_mas || null, motivo: v.de_mas > 0 ? v.motivo ?? "" : "",
    seg: v.de_mas > 0 ? (v.revisado ? `Revisado${v.nota_revision ? ` · ${v.nota_revision}` : ""}` : "Abierto") : "",
  })));
  if (ver.length) hv.ws.addConditionalFormatting({ ref: `${hv.L.de_mas}${hv.p}:${hv.L.seg}${hv.u}`, rules: [{ type: "expression", formulae: [`$${hv.L.de_mas}${hv.p}>0`], priority: 1, style: { font: { bold: true, color: { argb: ROJO_T } }, fill: { type: "pattern", pattern: "solid", bgColor: { argb: ROJO_F } } } }] });

  /* ---- TRASLADOS ---- */
  hoja(wb, "Traslados", ORO, [
    { k: "fecha", h: "Fecha", w: 12, fmt: "dd/mm/yyyy" }, { k: "hora", h: "Hora", w: 8, texto: true }, { k: "turno", h: "Turno", w: 7, fmt: "0" },
    { k: "quien", h: "Quién", w: 22, texto: true }, { k: "sku", h: "Material", w: 11, texto: true }, { k: "descripcion", h: "Descripción", w: 34, texto: true },
    { k: "desde", h: "Desde", w: 14, texto: true }, { k: "hasta", h: "Hasta", w: 9, texto: true },
    { k: "cajas", h: "Cajas", w: 10, fmt: F_CJ, dato: true, suma: true }, { k: "unidades", h: "Unidades", w: 10, fmt: F_N, dato: true, suma: true },
    { k: "nota", h: "Nota", w: 28, texto: true },
  ], "Lo que se pasó a BTS · filtrado", sub,
  tra.map((t) => ({ fecha: new Date(t.fecha + "T12:00:00Z"), hora: horaDe(t.creado_en), turno: t.turno, quien: t.quien, sku: t.sku, descripcion: t.descripcion, desde: t.desde, hasta: t.hasta, cajas: t.cajas, unidades: t.unidades, nota: t.nota ?? "" })));
  return wb;
}
export async function descargarRegistrosVert(d: { hoy: string; filtros: string; filas: RegLibroVert[] }): Promise<void> {
  const wb = await construirLibroRegistrosVert(d);
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url; a.download = `Vertimiento registros ${d.hoy}.xlsx`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Arma el libro con lo que hay en la base (lo que el usuario puede ver) y lo descarga. */
export async function descargarLibroVert(sb: { from: (t: string) => any }, hoy: string): Promise<void> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const todas = async (t: string, cols: string, orden: string, asc = true) => {
    const out: Record<string, unknown>[] = [];
    for (let i = 0; i < 100000; i += 1000) {
      const { data, error } = await sb.from(t).select(cols).order(orden, { ascending: asc }).range(i, i + 999);
      if (error) { if (t === "vert_traslados" || t === "v_vert_ubicacion") return out; throw error }
      out.push(...(data ?? []));
      if ((data?.length ?? 0) < 1000) break;
    }
    return out;
  };
  const [pend, ubic, vert, tras, ent, cargas] = await Promise.all([
    todas("v_vert_pendiente", "*", "sku"), todas("v_vert_ubicacion", "sku, ubicacion, cajas, hl_caja", "sku"),
    todas("vert_vertidos", "*", "creado_en", false), todas("vert_traslados", "*", "creado_en", false),
    todas("vert_entradas", "carga_id, tipo, fecha, almacen, ubicacion, documento, sku, descripcion, cajas, hl, texto, destino, regla", "fecha", false),
    todas("vert_cargas", "id, archivo", "creado_en"),
  ]);
  const ids = [...new Set([...vert, ...tras].map((x) => String(x.creado_por ?? "")).filter(Boolean))];
  const nombres = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await sb.from("perfiles").select("id, nombre, usuario").in("id", ids.slice(i, i + 100));
    for (const p of (data ?? []) as { id: string; nombre: string | null; usuario: string | null }[]) nombres.set(p.id, p.nombre || p.usuario || "—");
  }
  const N = (v: unknown) => Number(v ?? 0) || 0;
  const arch = new Map(cargas.map((c) => [String(c.id), String(c.archivo)]));
  const wb = await construirLibroVert({
    hoy,
    pendiente: pend.map((p) => ({ sku: String(p.sku), descripcion: String(p.descripcion ?? ""), familia: String(p.familia ?? "Sin familia"), inicial: N(p.inicial), bajas: N(p.bajas), vertido: N(p.vertido), de_mas: N(p.de_mas), hl_caja: p.hl_caja == null ? null : N(p.hl_caja) })),
    ubicaciones: ubic.map((u) => ({ sku: String(u.sku), ubicacion: String(u.ubicacion), cajas: N(u.cajas), hl_caja: u.hl_caja == null ? null : N(u.hl_caja) })).filter((u) => u.cajas > 0.0005),
    vertidos: vert.map((v) => ({ fecha: String(v.fecha), creado_en: String(v.creado_en), turno: N(v.turno), quien: nombres.get(String(v.creado_por ?? "")) ?? "—", sku: String(v.sku), descripcion: (v.descripcion as string) ?? null, cajas: N(v.cajas), unidades: v.unidades == null ? null : N(v.unidades), hl: v.hl == null ? null : N(v.hl), isotanques: N(v.isotanques), habia: N(v.habia), de_mas: N(v.de_mas), motivo: (v.motivo as string) ?? null, revisado: !!v.revisado, nota_revision: (v.nota_revision as string) ?? null })),
    traslados: tras.map((t) => ({ fecha: String(t.fecha), creado_en: String(t.creado_en), turno: N(t.turno), quien: nombres.get(String(t.creado_por ?? "")) ?? "—", sku: String(t.sku), descripcion: (t.descripcion as string) ?? null, desde: String(t.desde), hasta: String(t.hasta), cajas: N(t.cajas), unidades: t.unidades == null ? null : N(t.unidades) })),
    entradas: ent.map((e) => ({ tipo: String(e.tipo), fecha: String(e.fecha), almacen: (e.almacen as string) ?? null, ubicacion: (e.ubicacion as string) ?? null, documento: (e.documento as string) ?? null, sku: String(e.sku), descripcion: (e.descripcion as string) ?? null, cajas: N(e.cajas), hl: e.hl == null ? null : N(e.hl), texto: (e.texto as string) ?? null, destino: String(e.destino), regla: (e.regla as string) ?? null, archivo: arch.get(String(e.carga_id)) ?? "" })),
  });
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url; a.download = `Vertimiento ${hoy}.xlsx`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
