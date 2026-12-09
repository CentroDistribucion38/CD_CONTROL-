/**
 * LOS MOVIMIENTOS DE CARNAVAL (AG07) EN EXCEL — con el diseño de los libros de CONTROL: banda negra con el ojo ámbar,
 * raya ámbar y logo; fichas; tablas con filtro, panel congelado y totales que siguen al filtro.
 *
 *   RESUMEN          fichas (ingreso, trasiego, neto, unidades) y los cuadros por día y por código. Son FÓRMULAS
 *                    sobre las hojas de detalle: filtras o borras allá y cambia aquí.
 *   INGRESO PELDAR   fecha de recibo, remisión, placa, código, pallets, unidades, si se corrigió y cuándo se cargó.
 *   TRASIEGO         fecha, turno, código, pallets y a dónde fue.
 *   ANULADOS         lo que se anuló, con su motivo (no suma en nada).
 *
 * Sale lo que está filtrado en la pantalla (código, fechas, remisión o placa).
 */
import type ExcelJS from "exceljs";

export type FilaMov = {
  fecha: string; tipo: "INICIAL" | "INGRESO" | "TRASIEGO" | "AJUSTE"; codigo: string; descripcion: string;
  pallets: number; und: number | null; remision: string | null; placa: string | null; nota: string | null;
  anulado: boolean; anulado_motivo: string | null; creado_en: string; corregido: boolean;
};

const TINTA = "FF111111", BANDA = "FFFFC20E", BLANCO = "FFFFFFFF", GRIS = "FF6B6B6B", GRIS_CLARO = "FFB9B9B9";
const FONDO = "FFF6F6F4", RAYA = "FFE3E3E0", VERDE = "FF2B8A3E", NARANJA = "FFC2410C", ROJO = "FFC0392B";
const NUM = "#,##0", SIGNO = '+#,##0;-#,##0;0';
const relleno = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const letra = (size: number, color: string, bold = false, italic = false): Partial<ExcelJS.Font> => ({ name: "Calibri", size, bold, italic, color: { argb: color } });
const raya = (argb = RAYA): ExcelJS.Border => ({ style: "thin", color: { argb } });
const col = (n: number) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) } return s };
const dia = (f: string) => new Date(`${f.slice(0, 10)}T00:00:00Z`);
const hora = (iso: string) => new Date(Date.parse(iso) - 5 * 3_600_000);
const turnoDe = (nota: string | null) => /TURNO\s*([ABC])/i.exec(nota ?? "")?.[1]?.toUpperCase() ?? "";
const fx = (formula: string, result: unknown) => ({ formula, result }) as ExcelJS.CellValue;

function banda(h: ExcelJS.Worksheet, ancho: number, titulo: string, sub: string, logoId: number | null) {
  h.views = [{ showGridLines: false }];
  for (let f = 1; f <= 5; f++) { const r = h.getRow(f); for (let c = 1; c <= ancho; c++) r.getCell(c).fill = relleno(TINTA) }
  h.getRow(1).height = 10; h.getRow(2).height = 16; h.getRow(3).height = 30; h.getRow(4).height = 16; h.getRow(5).height = 10;
  const ojo = h.getCell(2, 2); ojo.value = "INVENTARIO  ·  BALANCE  ·  AG07 CARNAVAL"; ojo.font = letra(8.5, BANDA, true);
  const t = h.getCell(3, 2); t.value = titulo; t.font = letra(20, BLANCO, true); t.alignment = { vertical: "middle" };
  const s = h.getCell(4, 2); s.value = sub; s.font = letra(9, GRIS_CLARO);
  const r6 = h.getRow(6); r6.height = 5;
  for (let c = 1; c <= ancho; c++) r6.getCell(c).fill = relleno(BANDA);
  if (logoId != null) h.addImage(logoId, { tl: { col: ancho - 1.15, row: 1.1 } as ExcelJS.Anchor, ext: { width: 46, height: 46 }, editAs: "oneCell" });
}

type Col = { t: string; w: number; num?: boolean; fmt?: string };
/** Una hoja de detalle: banda, cabecera en fila 8, datos desde la 9, fila de totales (SUBTOTAL) y filtro. */
function detalle(wb: ExcelJS.Workbook, nombre: string, color: string, titulo: string, sub: string, cols: Col[], filas: ExcelJS.CellValue[][],
  pinta: (row: ExcelJS.Row, i: number) => void, totales: Record<number, string>) {
  const h = wb.addWorksheet(nombre, { properties: { tabColor: { argb: color } } });
  h.columns = cols.map((c) => ({ width: c.w }));
  banda(h, cols.length, titulo, sub, null);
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
    tot.getCell(1).value = "TOTAL (lo filtrado)";
    for (const [c, tipo] of Object.entries(totales)) {
      const n = Number(c), L = col(n);
      const q = tot.getCell(n);
      q.value = tipo === "cuenta" ? fx(`"TOTAL · "&SUBTOTAL(103,${L}9:${L}${ult})&" filas"`, `TOTAL · ${filas.length} filas`)
        : fx(`SUBTOTAL(109,${L}9:${L}${ult})`, filas.reduce((s, f) => s + (Number(f[n - 1]) || 0), 0));
      if (tipo !== "cuenta") q.numFmt = cols[n - 1].fmt ?? NUM;
      q.alignment = { horizontal: tipo === "cuenta" ? "left" : "right", indent: 1 };
    }
  }
  h.autoFilter = { from: { row: 8, column: 1 }, to: { row: Math.max(9, ult), column: cols.length } };
  h.views = [{ state: "frozen", ySplit: 8, showGridLines: false }];
  h.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, printTitlesRow: "8:8" };
  return { h, ult };
}

export async function armarLibroCarnaval(d: { filas: FilaMov[]; que: "INGRESO" | "TRASIEGO" | "LOS_DOS"; filtros: string }): Promise<Blob> {
  const { default: Excel } = await import("exceljs");
  const wb = new Excel.Workbook();
  wb.creator = "CONTROL · Carnaval AG07"; wb.created = new Date();
  wb.calcProperties = { fullCalcOnLoad: true };
  let logoId: number | null = null;
  try { const r = await fetch("/marca/logo-b.png"); if (r.ok) logoId = wb.addImage({ buffer: (await r.arrayBuffer()) as unknown as ExcelJS.Buffer, extension: "png" }) } catch { /* sin logo */ }

  const conIng = d.que !== "TRASIEGO", conTra = d.que !== "INGRESO";
  const vivas = d.filas.filter((f) => !f.anulado);
  const ing = vivas.filter((f) => f.tipo === "INGRESO").sort((a, b) => b.fecha.localeCompare(a.fecha) || (a.remision ?? "").localeCompare(b.remision ?? ""));
  const tra = vivas.filter((f) => f.tipo === "TRASIEGO").sort((a, b) => b.fecha.localeCompare(a.fecha) || turnoDe(a.nota).localeCompare(turnoDe(b.nota)));
  const anul = d.filas.filter((f) => f.anulado && (f.tipo === "INGRESO" ? conIng : f.tipo === "TRASIEGO" ? conTra : false));
  const ahora = new Date().toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const que = d.que === "INGRESO" ? "Ingreso Peldar" : d.que === "TRASIEGO" ? "Trasiego" : "Ingreso Peldar y trasiego";
  const sub = `${que}${d.filtros ? ` · ${d.filtros}` : ""} · exportado el ${ahora}`;

  /* Rango de cada hoja (para las fórmulas del Resumen). */
  const ultI = 8 + Math.max(1, ing.length), ultT = 8 + Math.max(1, tra.length);
  const RI = (c: string) => `'Ingreso Peldar'!$${c}$9:$${c}$${ultI}`;
  const RT = (c: string) => `Trasiego!$${c}$9:$${c}$${ultT}`;
  const suma = (a: FilaMov[], k: "pallets" | "und") => a.reduce((s, f) => s + (Number(f[k]) || 0), 0);

  /* ======================= RESUMEN ======================= */
  {
    const h = wb.addWorksheet("Resumen", { properties: { tabColor: { argb: BANDA } } });
    h.columns = [2, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 2].map((w) => ({ width: w }));
    banda(h, 12, "Movimientos de Carnaval", sub, logoId);
    const fichas: { rot: string; res: number; fx: string | null; pie: string; color: string; amarilla?: boolean; fmt?: string }[] = [
      { rot: "MOVIMIENTOS", res: (conIng ? ing.length : 0) + (conTra ? tra.length : 0), fx: [conIng ? `COUNTA(${RI("D")})` : "", conTra ? `COUNTA(${RT("C")})` : ""].filter(Boolean).join("+") || null, pie: anul.length ? `${anul.length} anulados aparte` : "sin anulados", color: TINTA, amarilla: true },
      { rot: "INGRESO PELDAR", res: conIng ? suma(ing, "pallets") : 0, fx: conIng ? `SUM(${RI("F")})` : null, pie: conIng ? `${ing.length} remisiones · pallets` : "no se exportó", color: VERDE, fmt: SIGNO },
      { rot: "TRASIEGO", res: conTra ? suma(tra, "pallets") : 0, fx: conTra ? `SUM(${RT("E")})` : null, pie: conTra ? `${tra.length} registros · pallets` : "no se exportó", color: NARANJA, fmt: SIGNO },
      { rot: "NETO", res: (conIng ? suma(ing, "pallets") : 0) + (conTra ? suma(tra, "pallets") : 0), fx: [conIng ? `SUM(${RI("F")})` : "", conTra ? `SUM(${RT("E")})` : ""].filter(Boolean).join("+") || null, pie: "pallets", color: TINTA, fmt: SIGNO },
      { rot: "UNIDADES PELDAR", res: conIng ? suma(ing, "und") : 0, fx: conIng ? `SUM(${RI("G")})` : null, pie: "lo que dice el archivo", color: GRIS },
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
      const n = h.getCell(9, c1); n.value = f.fx ? fx(f.fx, f.res) : f.res; n.numFmt = f.fmt ?? NUM;
      n.font = letra(22, f.color === GRIS ? TINTA : f.color, true);
      h.getCell(10, c1).value = f.pie; h.getCell(10, c1).font = letra(8.5, f.amarilla ? TINTA : GRIS);
    });

    let fila = 12;
    const tabla = (titulo: string, cab: string[], filas: { v: unknown[]; fmt: (string | undefined)[] }[], nota?: string) => {
      h.mergeCells(fila, 2, fila, 11);
      const tt = h.getCell(fila, 2); tt.value = titulo; tt.font = letra(11, TINTA, true); tt.border = { bottom: { style: "medium", color: { argb: BANDA } } };
      h.getRow(fila).height = 22; fila++;
      const r = h.getRow(fila); r.height = 20;
      cab.forEach((c, i) => { const q = r.getCell(2 + i); q.value = c; q.font = letra(8.5, BLANCO, true); q.fill = relleno(TINTA); q.alignment = { vertical: "middle", horizontal: i < 2 ? "left" : "right", indent: 1 } });
      fila++;
      filas.forEach((x, k) => {
        const rr = h.getRow(fila); rr.height = 18;
        x.v.forEach((v, i) => {
          const q = rr.getCell(2 + i); q.value = v as ExcelJS.CellValue; if (x.fmt[i]) q.numFmt = x.fmt[i]!;
          q.font = letra(9.5, TINTA, i === 0); q.alignment = { vertical: "middle", horizontal: i < 2 ? "left" : "right", indent: 1 }; q.border = { bottom: raya() };
          if (k % 2 === 1) q.fill = relleno(FONDO);
        });
        fila++;
      });
      if (!filas.length) { h.mergeCells(fila, 2, fila, 11); h.getCell(fila, 2).value = "Nada con estos filtros."; h.getCell(fila, 2).font = letra(9, GRIS, false, true); fila++ }
      if (nota) { h.mergeCells(fila, 2, fila, 11); const nn = h.getCell(fila, 2); nn.value = nota; nn.font = letra(8.5, GRIS, false, true); fila++ }
      fila++;
    };

    /* POR DÍA: ingreso, trasiego y neto. */
    const dias = [...new Set([...(conIng ? ing : []), ...(conTra ? tra : [])].map((f) => f.fecha.slice(0, 10)))].sort().reverse();
    tabla("POR DÍA · lo que entró, lo que salió y el neto", ["Día", "", "Ingreso", "Trasiego", "Neto", "Remisiones", "Turnos"], dias.map((x) => {
      const fi = ing.filter((f) => f.fecha.startsWith(x)), ft = tra.filter((f) => f.fecha.startsWith(x));
      const dd = `DATE(${x.slice(0, 4)},${Number(x.slice(5, 7))},${Number(x.slice(8, 10))})`;
      const fI = conIng ? `SUMIFS(${RI("F")},${RI("A")},${dd})` : "0", fT = conTra ? `SUMIFS(${RT("E")},${RT("A")},${dd})` : "0";
      const pi = conIng ? suma(fi, "pallets") : 0, pt = conTra ? suma(ft, "pallets") : 0;
      return { v: [dia(x), null, fx(fI, pi), fx(fT, pt), fx(`${fI}+${fT}`, pi + pt), conIng ? fx(`COUNTIFS(${RI("A")},${dd})`, fi.length) : 0, [...new Set(ft.map((f) => turnoDe(f.nota)).filter(Boolean))].sort().join(" · ")],
        fmt: ["ddd dd/mm/yy", undefined, SIGNO, SIGNO, SIGNO, NUM, undefined] };
    }));

    /* POR CÓDIGO. */
    const cods = [...new Set([...(conIng ? ing : []), ...(conTra ? tra : [])].map((f) => f.codigo))].sort();
    const desc = new Map(d.filas.map((f) => [f.codigo, f.descripcion]));
    tabla("POR CÓDIGO · cuánto entró y salió de cada envase", ["Código", "Descripción", "Ingreso", "Trasiego", "Neto", "Unidades"], cods.map((c) => {
      const fi = ing.filter((f) => f.codigo === c), ft = tra.filter((f) => f.codigo === c);
      const fI = conIng ? `SUMIFS(${RI("F")},${RI("D")},"${c}")` : "0", fT = conTra ? `SUMIFS(${RT("E")},${RT("C")},"${c}")` : "0";
      const pi = conIng ? suma(fi, "pallets") : 0, pt = conTra ? suma(ft, "pallets") : 0;
      return { v: [c, desc.get(c) ?? "", fx(fI, pi), fx(fT, pt), fx(`${fI}+${fT}`, pi + pt), conIng ? fx(`SUMIFS(${RI("G")},${RI("D")},"${c}")`, suma(fi, "und")) : 0],
        fmt: [undefined, undefined, SIGNO, SIGNO, SIGNO, NUM] };
    }), "El ingreso suma; el trasiego resta. Los anulados no suman: van en su propia hoja.");
    h.getColumn(3).width = 30;
    h.pageSetup = { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  }

  /* ======================= INGRESO PELDAR ======================= */
  if (conIng) {
    detalle(wb, "Ingreso Peldar", VERDE, `Ingreso Peldar · ${ing.length}`, sub,
      [{ t: "Fecha de recibo", w: 13, fmt: "dd/mm/yy" }, { t: "Remisión", w: 13 }, { t: "Placa", w: 10 }, { t: "Código", w: 10 }, { t: "Descripción", w: 32 },
        { t: "Pallets", w: 9, num: true, fmt: NUM }, { t: "Unidades", w: 12, num: true, fmt: NUM }, { t: "Corregido", w: 10 }, { t: "Cargado el", w: 16, fmt: "dd/mm/yy h:mm AM/PM" }, { t: "Nota", w: 22 }],
      ing.map((f) => [dia(f.fecha), f.remision ?? "", f.placa ?? "", f.codigo, f.descripcion, f.pallets, f.und, f.corregido ? "Sí" : "", hora(f.creado_en), f.nota ?? ""]),
      (row) => { row.getCell(4).font = letra(9.5, TINTA, true); row.getCell(6).font = letra(10, VERDE, true); if (row.getCell(8).value === "Sí") row.getCell(8).font = letra(9.5, NARANJA, true) },
      { 1: "cuenta", 6: "suma", 7: "suma" });
  }

  /* ======================= TRASIEGO ======================= */
  if (conTra) {
    detalle(wb, "Trasiego", NARANJA, `Trasiego · ${tra.length}`, sub,
      [{ t: "Fecha", w: 13, fmt: "dd/mm/yy" }, { t: "Turno", w: 8 }, { t: "Código", w: 10 }, { t: "Descripción", w: 32 }, { t: "Pallets", w: 9, num: true, fmt: SIGNO },
        { t: "A dónde fue / nota", w: 28 }, { t: "Corregido", w: 10 }, { t: "Registrado el", w: 16, fmt: "dd/mm/yy h:mm AM/PM" }],
      tra.map((f) => [dia(f.fecha), turnoDe(f.nota), f.codigo, f.descripcion, f.pallets, f.nota ?? "", f.corregido ? "Sí" : "", hora(f.creado_en)]),
      (row) => { row.getCell(2).alignment = { horizontal: "center", vertical: "middle" }; row.getCell(2).font = letra(9.5, TINTA, true); row.getCell(3).font = letra(9.5, TINTA, true); row.getCell(5).font = letra(10, NARANJA, true) },
      { 1: "cuenta", 5: "suma" });
  }

  /* ======================= ANULADOS ======================= */
  detalle(wb, "Anulados", ROJO, `Anulados · ${anul.length}`, `No suman en nada · ${sub}`,
    [{ t: "Fecha", w: 13, fmt: "dd/mm/yy" }, { t: "Movimiento", w: 15 }, { t: "Código", w: 10 }, { t: "Descripción", w: 32 }, { t: "Pallets", w: 9, num: true, fmt: SIGNO },
      { t: "Remisión · placa", w: 22 }, { t: "Motivo", w: 34 }],
    anul.map((f) => [dia(f.fecha), f.tipo === "INGRESO" ? "Ingreso Peldar" : "Trasiego", f.codigo, f.descripcion, f.pallets, [f.remision, f.placa].filter(Boolean).join(" · "), f.anulado_motivo ?? ""]),
    (row) => { for (let k = 1; k <= 7; k++) row.getCell(k).font = letra(9.5, GRIS, false, k !== 7) },
    { 1: "cuenta" });

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
