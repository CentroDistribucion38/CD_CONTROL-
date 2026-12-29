/**
 * EL CRUCE ZEXI EN EXCEL — con el diseño de los libros de CONTROL: banda negra con el ojo ámbar, raya ámbar y logo;
 * fichas; tablas con filtro, panel congelado y totales que siguen al filtro.
 *
 *   RESUMEN          fichas (materiales, cuadran, por revisar, diferencia neta) y el cuadro por estado. Son FÓRMULAS
 *                    sobre «Cruce ZEXI»: filtras o cambias allá y cambia aquí.
 *   CRUCE ZEXI       un renglón por material: ZEXI (libre, calidad, bloqueado), ZLTIC, lo agregado a mano, la
 *                    diferencia y el estado. Lo que cuadra con un movimiento de la MB51 del día sale «CUADRA», con el
 *                    documento en «Referencia MB51».
 *   AGREGADO A MANO  lo que se sumó a mano a la ZEXI o a la ZLTIC, con quién y cuándo.
 *
 * Sale lo que está filtrado en la pantalla.
 */
import type ExcelJS from "exceljs";

export type FilaLibroZexi = {
  material: string; descripcion: string; grupo: string; familia: string; centro: string; almacen: string; umb: string;
  libre: number; calidad: number; bloqueado: number; zexi: number; manualZexi: number; zltic: number; manualZltic: number;
  renglones: number; facturas: number; diferencia: number;
  /** «CUADRA» (también lo que cuadra con la MB51), «DIFERENCIA», «SOLO ZEXI», «SOLO ZLTIC». */
  estado: string;
  /** El documento de la MB51 que explica la diferencia (vacío si no aplica). */
  referencia: string;
};
export type ManualLibroZexi = { material: string; descripcion: string; lado: string; cantidad: number; observacion: string; quien: string; cuando: string };

const TINTA = "FF111111", BANDA = "FFFFC20E", BLANCO = "FFFFFFFF", GRIS = "FF6B6B6B", GRIS_CLARO = "FFB9B9B9";
const FONDO = "FFF6F6F4", RAYA = "FFE3E3E0", VERDE = "FF2B8A3E", NARANJA = "FFC2410C", ROJO = "FFC0392B";
const NUM = "#,##0;-#,##0;0", NUMD = "#,##0.###;-#,##0.###;0", SIGNO = '+#,##0.###;[Red]-#,##0.###;0';
const relleno = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const letra = (size: number, color: string, bold = false, italic = false): Partial<ExcelJS.Font> => ({ name: "Calibri", size, bold, italic, color: { argb: color } });
const raya = (argb = RAYA): ExcelJS.Border => ({ style: "thin", color: { argb } });
const col = (n: number) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) } return s };
const fx = (formula: string, result: unknown) => ({ formula, result }) as ExcelJS.CellValue;
const hora = (iso: string) => new Date(Date.parse(iso) - 5 * 3_600_000);
const COLOR_ESTADO: Record<string, string> = { CUADRA: VERDE, DIFERENCIA: ROJO, "SOLO ZEXI": NARANJA, "SOLO ZLTIC": NARANJA };

function banda(h: ExcelJS.Worksheet, ancho: number, titulo: string, sub: string, logoId: number | null) {
  h.views = [{ showGridLines: false }];
  for (let f = 1; f <= 5; f++) { const r = h.getRow(f); for (let c = 1; c <= ancho; c++) r.getCell(c).fill = relleno(TINTA) }
  h.getRow(1).height = 10; h.getRow(2).height = 16; h.getRow(3).height = 30; h.getRow(4).height = 16; h.getRow(5).height = 10;
  const ojo = h.getCell(2, 2); ojo.value = "INVENTARIO  ·  TRÁNSITOS  ·  CRUCE ZEXI"; ojo.font = letra(8.5, BANDA, true);
  const t = h.getCell(3, 2); t.value = titulo; t.font = letra(20, BLANCO, true); t.alignment = { vertical: "middle" };
  const s = h.getCell(4, 2); s.value = sub; s.font = letra(9, GRIS_CLARO);
  const r6 = h.getRow(6); r6.height = 5;
  for (let c = 1; c <= ancho; c++) r6.getCell(c).fill = relleno(BANDA);
  if (logoId != null) h.addImage(logoId, { tl: { col: ancho - 1.15, row: 1.1 } as ExcelJS.Anchor, ext: { width: 46, height: 46 }, editAs: "oneCell" });
}

type Col = { t: string; w: number; num?: boolean; fmt?: string };
/** Una hoja de detalle: banda, cabecera en fila 8, datos desde la 9, fila de totales (SUBTOTAL) y filtro. */
function detalle(wb: ExcelJS.Workbook, nombre: string, color: string, titulo: string, sub: string, cols: Col[], filas: ExcelJS.CellValue[][],
  pinta: (row: ExcelJS.Row, i: number) => void, totales: Record<number, "cuenta" | "suma">, logoId: number | null) {
  const h = wb.addWorksheet(nombre, { properties: { tabColor: { argb: color } } });
  h.columns = cols.map((c) => ({ width: c.w }));
  banda(h, cols.length, titulo, sub, logoId);
  const cab = h.getRow(8); cab.height = 30;
  cols.forEach((c, i) => {
    const q = cab.getCell(i + 1); q.value = c.t; q.font = letra(9, BLANCO, true); q.fill = relleno(TINTA);
    q.alignment = { vertical: "middle", horizontal: c.num ? "right" : "left", wrapText: true, indent: 1 };
    q.border = { bottom: { style: "medium", color: { argb: BANDA } } };
  });
  filas.forEach((v, i) => {
    const row = h.getRow(9 + i); row.height = 18;
    v.forEach((x, k) => {
      const q = row.getCell(k + 1); q.value = x ?? null;
      if (cols[k].fmt) q.numFmt = cols[k].fmt!;
      q.font = letra(9.5, TINTA); q.alignment = { vertical: "middle", horizontal: cols[k].num ? "right" : "left", indent: 1 };
      q.border = { bottom: raya() };
      if (i % 2 === 1) q.fill = relleno(FONDO);
    });
    pinta(row, i);
  });
  const ult = 8 + filas.length;
  if (!filas.length) { h.mergeCells(9, 1, 9, cols.length); h.getCell(9, 1).value = "Nada con estos filtros."; h.getCell(9, 1).font = letra(9, GRIS, false, true) }
  else {
    const tot = h.getRow(ult + 1); tot.height = 22;
    for (let k = 1; k <= cols.length; k++) { const q = tot.getCell(k); q.fill = relleno(BANDA); q.font = letra(10, TINTA, true); q.border = { top: { style: "medium", color: { argb: TINTA } } } }
    for (const [c, tipo] of Object.entries(totales)) {
      const n = Number(c), L = col(n), q = tot.getCell(n);
      q.value = tipo === "cuenta" ? fx(`"TOTAL · "&SUBTOTAL(103,${L}9:${L}${ult})&" filas"`, `TOTAL · ${filas.length} filas`)
        : fx(`SUBTOTAL(109,${L}9:${L}${ult})`, filas.reduce((s, f) => s + (Number(f[n - 1]) || 0), 0));
      if (tipo !== "cuenta") q.numFmt = cols[n - 1].fmt ?? NUM;
      q.alignment = { horizontal: tipo === "cuenta" ? "left" : "right", indent: 1 };
    }
  }
  h.autoFilter = { from: { row: 8, column: 1 }, to: { row: Math.max(9, ult), column: cols.length } };
  h.views = [{ state: "frozen", ySplit: 8, xSplit: 2, showGridLines: false }];
  h.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, printTitlesRow: "8:8" };
  return { h, ult };
}

export async function armarLibroCruceZexi(d: { filas: FilaLibroZexi[]; manuales: ManualLibroZexi[]; fuentes: string; filtro: string }): Promise<Blob> {
  const { default: Excel } = await import("exceljs");
  const wb = new Excel.Workbook();
  wb.creator = "CONTROL · Cruce ZEXI"; wb.created = new Date();
  wb.calcProperties = { fullCalcOnLoad: true };
  let logoId: number | null = null;
  try { const r = await fetch("/marca/logo-b.png"); if (r.ok) logoId = wb.addImage({ buffer: (await r.arrayBuffer()) as unknown as ExcelJS.Buffer, extension: "png" }) } catch { /* sin logo */ }

  const ahora = new Date().toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const sub = `${d.fuentes}${d.filtro ? ` · ${d.filtro}` : ""} · exportado el ${ahora}`;
  const ultC = 8 + Math.max(1, d.filas.length);
  const R = (c: string) => `'Cruce ZEXI'!$${c}$9:$${c}$${ultC}`;
  /* Columnas de «Cruce ZEXI» (para las fórmulas del Resumen): Q = diferencia, R = estado. */
  const cuantos = (e: string) => d.filas.filter((f) => f.estado === e).length;
  const conRef = d.filas.filter((f) => f.referencia).length;

  /* ======================= RESUMEN ======================= */
  {
    const h = wb.addWorksheet("Resumen", { properties: { tabColor: { argb: BANDA } } });
    h.columns = [2, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 2].map((w) => ({ width: w }));
    banda(h, 12, "Cruce ZEXI", sub, logoId);
    const nCuadra = cuantos("CUADRA"), nTotal = d.filas.length;
    const dif = d.filas.reduce((s, f) => s + f.diferencia, 0);
    const fichas: { rot: string; res: number; fx: string; pie: string; color: string; amarilla?: boolean; fmt?: string }[] = [
      { rot: "MATERIALES", res: nTotal, fx: `COUNTA(${R("A")})`, pie: "en el cruce", color: TINTA, amarilla: true },
      { rot: "CUADRAN", res: nCuadra, fx: `COUNTIF(${R("R")},"CUADRA")`, pie: conRef ? `${conRef} con un movimiento de la MB51` : "ZEXI = ZLTIC", color: VERDE },
      { rot: "POR REVISAR", res: nTotal - nCuadra, fx: `COUNTA(${R("A")})-COUNTIF(${R("R")},"CUADRA")`, pie: "diferencia o solo en un lado", color: nTotal - nCuadra ? ROJO : VERDE },
      { rot: "% QUE CUADRA", res: nTotal ? nCuadra / nTotal : 0, fx: `IFERROR(COUNTIF(${R("R")},"CUADRA")/COUNTA(${R("A")}),0)`, pie: "materiales que cuadran", color: TINTA, fmt: "0%" },
      { rot: "DIFERENCIA NETA", res: dif, fx: `SUM(${R("Q")})`, pie: "ZEXI − ZLTIC (unidades)", color: dif ? ROJO : VERDE, fmt: SIGNO },
    ];
    const pares: [number, number][] = [[2, 3], [4, 5], [6, 7], [8, 9], [10, 11]];
    h.getRow(8).height = 16; h.getRow(9).height = 34; h.getRow(10).height = 16;
    fichas.forEach((f, i) => {
      const [c1, c2] = pares[i];
      for (const fila of [8, 9, 10]) {
        h.mergeCells(fila, c1, fila, c2);
        const cel = h.getCell(fila, c1);
        cel.fill = relleno(f.amarilla ? BANDA : FONDO); cel.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
        cel.border = { left: { style: "thick", color: { argb: BLANCO } } };
      }
      h.getCell(8, c1).value = f.rot; h.getCell(8, c1).font = letra(8, f.amarilla ? TINTA : GRIS, true);
      h.getCell(8, c1).border = { top: { style: "medium", color: { argb: f.color } }, left: { style: "thick", color: { argb: BLANCO } } };
      const n = h.getCell(9, c1); n.value = fx(f.fx, f.res); n.numFmt = f.fmt ?? NUM;
      n.font = letra(22, f.color, true);
      h.getCell(10, c1).value = f.pie; h.getCell(10, c1).font = letra(8.5, f.amarilla ? TINTA : GRIS);
    });

    /* POR ESTADO. */
    let fila = 12;
    h.mergeCells(fila, 2, fila, 11);
    const tt = h.getCell(fila, 2); tt.value = "POR ESTADO · cuántos materiales y cuánta diferencia"; tt.font = letra(11, TINTA, true); tt.border = { bottom: { style: "medium", color: { argb: BANDA } } };
    h.getRow(fila).height = 22; fila++;
    const cab = ["Estado", "", "Materiales", "Diferencia", "Qué quiere decir"];
    const r = h.getRow(fila); r.height = 20;
    cab.forEach((c, i) => { const q = r.getCell(2 + i); q.value = c; q.font = letra(8.5, BLANCO, true); q.fill = relleno(TINTA); q.alignment = { vertical: "middle", horizontal: i === 2 || i === 3 ? "right" : "left", indent: 1 } });
    h.mergeCells(fila, 6, fila, 11); fila++;
    const ESTADOS: [string, string][] = [
      ["CUADRA", "La ZEXI y la ZLTIC dan lo mismo, o la diferencia es un movimiento de la MB51 hecho mientras se bajaban (ver «Referencia MB51»)."],
      ["DIFERENCIA", "Están en las dos, pero no dan lo mismo: revisar."],
      ["SOLO ZEXI", "Hay stock en el almacén de tránsito que la ZLTIC no explica."],
      ["SOLO ZLTIC", "La ZLTIC trae tránsito que no está en el stock."],
    ];
    ESTADOS.forEach(([e, dice], k) => {
      const rr = h.getRow(fila); rr.height = 30;
      const n = d.filas.filter((f) => f.estado === e), s = n.reduce((a, f) => a + f.diferencia, 0);
      const vals: ExcelJS.CellValue[] = [e, null, fx(`COUNTIF(${R("R")},"${e}")`, n.length), fx(`SUMIF(${R("R")},"${e}",${R("Q")})`, s), dice];
      vals.forEach((v, i) => {
        const q = rr.getCell(2 + i); q.value = v; q.font = letra(9.5, i === 0 ? COLOR_ESTADO[e] : TINTA, i === 0);
        q.alignment = { vertical: "middle", horizontal: i === 2 || i === 3 ? "right" : "left", indent: 1, wrapText: i === 4 };
        q.border = { bottom: raya() }; if (k % 2 === 1) q.fill = relleno(FONDO);
        if (i === 2) q.numFmt = NUM; if (i === 3) q.numFmt = SIGNO;
      });
      h.mergeCells(fila, 6, fila, 11);
      fila++;
    });
    fila++;
    h.mergeCells(fila, 2, fila, 11);
    const nn = h.getCell(fila, 2); nn.value = "Diferencia = ZEXI − ZLTIC. Las fichas y este cuadro son fórmulas sobre la hoja «Cruce ZEXI».";
    nn.font = letra(8.5, GRIS, false, true);
    h.pageSetup = { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  }

  /* ======================= CRUCE ZEXI ======================= */
  detalle(wb, "Cruce ZEXI", TINTA, `Cruce ZEXI · ${d.filas.length} materiales`, sub,
    [{ t: "Material", w: 11 }, { t: "Descripción", w: 32 }, { t: "Grupo", w: 9 }, { t: "Familia", w: 10 }, { t: "Centro", w: 8 }, { t: "Almacén", w: 9 },
      { t: "Libre", w: 12, num: true, fmt: NUMD }, { t: "Control calidad", w: 11, num: true, fmt: NUMD }, { t: "Bloqueado", w: 11, num: true, fmt: NUMD },
      { t: "ZEXI total", w: 13, num: true, fmt: NUMD }, { t: "Manual ZEXI", w: 11, num: true, fmt: NUMD }, { t: "ZLTIC (tránsitos)", w: 13, num: true, fmt: NUMD },
      { t: "Manual ZLTIC", w: 11, num: true, fmt: NUMD }, { t: "Renglones", w: 10, num: true, fmt: NUM }, { t: "Facturas", w: 9, num: true, fmt: NUM },
      { t: "UMB", w: 7 }, { t: "Diferencia", w: 12, num: true, fmt: SIGNO }, { t: "Estado", w: 13 }, { t: "Referencia MB51", w: 46 }],
    d.filas.map((f) => [f.material, f.descripcion, f.grupo, f.familia, f.centro, f.almacen, f.libre, f.calidad, f.bloqueado, f.zexi, f.manualZexi, f.zltic,
      f.manualZltic, f.renglones, f.facturas, f.umb, f.diferencia, f.estado, f.referencia]),
    (row) => {
      row.getCell(1).font = letra(9.5, TINTA, true);
      row.getCell(10).font = letra(9.5, TINTA, true); row.getCell(12).font = letra(9.5, TINTA, true);
      const dif = Number(row.getCell(17).value) || 0;
      row.getCell(17).font = letra(10, dif ? ROJO : GRIS, true);
      const e = String(row.getCell(18).value ?? "");
      row.getCell(18).font = letra(9.5, COLOR_ESTADO[e] ?? TINTA, true);
      row.getCell(19).font = letra(9, GRIS);
    },
    { 1: "cuenta", 7: "suma", 8: "suma", 9: "suma", 10: "suma", 11: "suma", 12: "suma", 13: "suma", 14: "suma", 15: "suma", 17: "suma" }, logoId);

  /* ======================= AGREGADO A MANO ======================= */
  detalle(wb, "Agregado a mano", NARANJA, `Agregado a mano · ${d.manuales.length}`, sub,
    [{ t: "Material", w: 11 }, { t: "Descripción", w: 32 }, { t: "Lado", w: 12 }, { t: "Cantidad", w: 12, num: true, fmt: SIGNO }, { t: "Observación", w: 40 },
      { t: "Quién", w: 20 }, { t: "Cuándo", w: 17, fmt: "dd/mm/yy h:mm AM/PM" }],
    d.manuales.map((m) => [m.material, m.descripcion, m.lado, m.cantidad, m.observacion, m.quien, m.cuando ? hora(m.cuando) : null]),
    (row) => { row.getCell(1).font = letra(9.5, TINTA, true); row.getCell(4).font = letra(10, NARANJA, true) },
    { 1: "cuenta", 4: "suma" }, logoId);

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
