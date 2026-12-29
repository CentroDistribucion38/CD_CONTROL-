/**
 * EL TABLERO DE NOVEDADES EN EXCEL — con el diseño de los libros de CONTROL (banda negra con el ojo ámbar, raya ámbar y
 * logo; fichas; tablas con filtro y totales). Sin paneles inmovilizados.
 *
 *   RESUMEN      fichas, ranking por origen y los Pareto (origen, causal, material) con su % y % acumulado, y el tiempo
 *                para cerrar por origen.
 *   NOVEDADES    una fila por renglón del período: entrega, origen, material, facturado, real, diferencia, tipo, causal,
 *                entrada, cierre, correo, verificador y los días.
 */
import type ExcelJS from "exceljs";
import { causalDe, diasCierre, diasCorreo, origenDe, type Barra, type Cuentas, type FilaHist } from "./historial-cuentas";

const TINTA = "FF111111", BANDA = "FFFFC20E", BLANCO = "FFFFFFFF", GRIS = "FF6B6B6B", GRIS_CLARO = "FFB9B9B9";
const FONDO = "FFF6F6F4", RAYA = "FFE3E3E0", VERDE = "FF2B8A3E", ROJO = "FFC0392B";
const NUM = "#,##0;-#,##0;0", SIGNO = '+#,##0.###;[Red]-#,##0.###;0', PCT = "0%", D1 = '0.0" d"';
const relleno = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const letra = (size: number, color: string, bold = false, italic = false): Partial<ExcelJS.Font> => ({ name: "Calibri", size, bold, italic, color: { argb: color } });
const raya = (argb = RAYA): ExcelJS.Border => ({ style: "thin", color: { argb } });
const fecha = (iso: string | null) => (iso ? new Date(Date.parse(iso) - 5 * 3_600_000) : null);

function banda(h: ExcelJS.Worksheet, ancho: number, titulo: string, sub: string, logoId: number | null) {
  h.views = [{ showGridLines: false }];
  for (let f = 1; f <= 5; f++) { const r = h.getRow(f); for (let c = 1; c <= ancho; c++) r.getCell(c).fill = relleno(TINTA) }
  h.getRow(1).height = 10; h.getRow(2).height = 16; h.getRow(3).height = 30; h.getRow(4).height = 16; h.getRow(5).height = 10;
  const ojo = h.getCell(2, 2); ojo.value = "INVENTARIO  ·  TRÁNSITOS  ·  NOVEDADES"; ojo.font = letra(8.5, BANDA, true);
  const t = h.getCell(3, 2); t.value = titulo; t.font = letra(20, BLANCO, true); t.alignment = { vertical: "middle" };
  const s = h.getCell(4, 2); s.value = sub; s.font = letra(9, GRIS_CLARO);
  const r6 = h.getRow(6); r6.height = 5;
  for (let c = 1; c <= ancho; c++) r6.getCell(c).fill = relleno(BANDA);
  if (logoId != null) h.addImage(logoId, { tl: { col: ancho - 1.15, row: 1.1 } as ExcelJS.Anchor, ext: { width: 46, height: 46 }, editAs: "oneCell" });
}

type ColT = { t: string; num?: boolean; fmt?: string };
/** Una tabla dentro del Resumen: título, cabecera ámbar y filas. Devuelve la fila siguiente libre. */
function tabla(h: ExcelJS.Worksheet, f0: number, c0: number, titulo: string, cols: ColT[], filas: (string | number | null)[][], rojo?: number): number {
  const t = h.getCell(f0, c0); t.value = titulo; t.font = letra(11, TINTA, true);
  const cab = h.getRow(f0 + 1); cab.height = 20;
  cols.forEach((c, i) => {
    const q = cab.getCell(c0 + i); q.value = c.t; q.font = letra(8.5, TINTA, true); q.fill = relleno(BANDA);
    q.alignment = { vertical: "middle", horizontal: c.num ? "right" : "left", indent: 1 };
    q.border = { bottom: { style: "medium", color: { argb: TINTA } } };
  });
  filas.forEach((v, i) => {
    const row = h.getRow(f0 + 2 + i); row.height = 17;
    v.forEach((x, k) => {
      const q = row.getCell(c0 + k); q.value = x;
      if (cols[k].fmt) q.numFmt = cols[k].fmt!;
      q.font = letra(9.5, k === rojo && Number(x) ? ROJO : TINTA, k === 0 || k === 1);
      q.alignment = { vertical: "middle", horizontal: cols[k].num ? "right" : "left", indent: 1 };
      q.border = { bottom: raya() };
      if (i % 2 === 1) q.fill = relleno(FONDO);
    });
  });
  if (!filas.length) { const q = h.getCell(f0 + 2, c0); q.value = "Sin datos en este período."; q.font = letra(9, GRIS, false, true) }
  return f0 + 3 + Math.max(1, filas.length);
}
const filasPareto = (xs: Barra[]) => {
  const total = xs.reduce((a, b) => a + b.valor, 0); let corrido = 0;
  return xs.map((b) => { corrido += b.valor; return [b.nota ? `${b.nombre} · ${b.nota}` : b.nombre, b.valor, total ? b.valor / total : 0, total ? corrido / total : 0] });
};

export async function armarLibroTableroNov(d: { filas: FilaHist[]; c: Cuentas; periodo: string; filtro: string }): Promise<Blob> {
  const { default: Excel } = await import("exceljs");
  const wb = new Excel.Workbook();
  wb.creator = "CONTROL · Tablero de novedades"; wb.created = new Date();
  let logoId: number | null = null;
  try { const r = await fetch("/marca/logo-b.png"); if (r.ok) logoId = wb.addImage({ buffer: (await r.arrayBuffer()) as unknown as ExcelJS.Buffer, extension: "png" }) } catch { /* sin logo */ }
  const ahora = new Date().toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const sub = `${d.periodo}${d.filtro ? ` · ${d.filtro}` : ""} · exportado el ${ahora}`;
  const c = d.c;

  /* ======================= RESUMEN ======================= */
  {
    const h = wb.addWorksheet("Resumen", { properties: { tabColor: { argb: BANDA } } });
    h.columns = [2, 30, 12, 12, 12, 12, 12, 12, 12, 13, 13, 2].map((w) => ({ width: w }));
    banda(h, 12, "Tablero de novedades", sub, logoId);
    const fichas: [string, number | null, string, string, string?][] = [
      ["NOVEDADES", c.renglones, NUM, `${c.entregas} entregas`],
      ["CON DIFERENCIA", c.conDif, NUM, "lo que llegó no es lo facturado", c.conDif ? ROJO : VERDE],
      ["ABIERTAS", c.abiertas, NUM, `${c.cerradas} cerradas`],
      ["DÍAS PARA CERRAR", c.diasCierre, D1, "promedio desde la entrada"],
      ["DÍAS AL CORREO", c.diasCorreo, D1, "promedio desde la entrada"],
    ];
    const pares: [number, number][] = [[2, 2], [3, 4], [5, 6], [7, 8], [9, 10]];
    h.getRow(8).height = 16; h.getRow(9).height = 34; h.getRow(10).height = 16;
    fichas.forEach(([rot, v, fmt, pie, color], i) => {
      const [c1, c2] = pares[i];
      for (const fila of [8, 9, 10]) {
        if (c2 > c1) h.mergeCells(fila, c1, fila, c2);
        const cel = h.getCell(fila, c1); cel.fill = relleno(i === 0 ? BANDA : FONDO);
        cel.alignment = { vertical: "middle", horizontal: "left", indent: 1 }; cel.border = { left: { style: "thick", color: { argb: BLANCO } } };
      }
      h.getCell(8, c1).value = rot; h.getCell(8, c1).font = letra(8, i === 0 ? TINTA : GRIS, true);
      const n = h.getCell(9, c1); n.value = v == null ? "—" : v; n.numFmt = fmt; n.font = letra(22, color ?? TINTA, true);
      h.getCell(10, c1).value = pie; h.getCell(10, c1).font = letra(8.5, i === 0 ? TINTA : GRIS);
    });
    let f = 12;
    f = tabla(h, f, 2, "Ranking por origen",
      [{ t: "ORIGEN" }, { t: "ENTREGAS", num: true, fmt: NUM }, { t: "RENGLONES", num: true, fmt: NUM }, { t: "CON DIF.", num: true, fmt: NUM },
       { t: "FALTANTE", num: true, fmt: NUM }, { t: "SOBRANTE", num: true, fmt: NUM }, { t: "ABIERTAS", num: true, fmt: NUM },
       { t: "DÍAS A CERRAR", num: true, fmt: D1 }, { t: "DÍAS AL CORREO", num: true, fmt: D1 }],
      c.ranking.map((r) => [r.origen, r.entregas, r.renglones, r.conDif, r.faltante, r.sobrante, r.abiertas, r.diasCierre, r.diasCorreo]), 4);
    const colsP: ColT[] = [{ t: "" }, { t: "RENGLONES", num: true, fmt: NUM }, { t: "%", num: true, fmt: PCT }, { t: "% ACUMULADO", num: true, fmt: PCT }];
    f = tabla(h, f + 1, 2, "Pareto por origen (entregas)", [{ ...colsP[0], t: "ORIGEN" }, { ...colsP[1], t: "ENTREGAS" }, ...colsP.slice(2)], filasPareto(c.origen));
    f = tabla(h, f + 1, 2, "Pareto por causal", [{ ...colsP[0], t: "CAUSAL" }, ...colsP.slice(1)], filasPareto(c.causal));
    f = tabla(h, f + 1, 2, "Pareto por material", [{ ...colsP[0], t: "MATERIAL" }, ...colsP.slice(1)], filasPareto(c.material));
    tabla(h, f + 1, 2, "Tiempo para cerrar, por origen", [{ t: "ORIGEN" }, { t: "DÍAS", num: true, fmt: D1 }, { t: "CERRADAS" }],
      c.tiempo.map((b) => [b.nombre, b.valor, b.nota ?? ""]));
    h.pageSetup = { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  }

  /* ======================= NOVEDADES (detalle) ======================= */
  {
    const cols: { t: string; w: number; num?: boolean; fmt?: string }[] = [
      { t: "ENTREGA", w: 14 }, { t: "FACTURA", w: 13 }, { t: "ORIGEN", w: 14 }, { t: "MATERIAL", w: 11 }, { t: "DESCRIPCIÓN", w: 32 },
      { t: "FACTURADO", w: 12, num: true, fmt: NUM }, { t: "REAL", w: 11, num: true, fmt: NUM }, { t: "DIFERENCIA", w: 12, num: true, fmt: SIGNO },
      { t: "TIPO", w: 14 }, { t: "CAUSAL", w: 16 }, { t: "ENTRADA", w: 16, fmt: "dd/mm/yyyy hh:mm" }, { t: "ESTADO", w: 11 },
      { t: "CERRADA", w: 16, fmt: "dd/mm/yyyy hh:mm" }, { t: "CÓMO SE CERRÓ", w: 20 }, { t: "CORREO", w: 16, fmt: "dd/mm/yyyy hh:mm" },
      { t: "VERIFICADOR", w: 20 }, { t: "DÍAS A CERRAR", w: 11, num: true, fmt: D1 }, { t: "DÍAS AL CORREO", w: 11, num: true, fmt: D1 },
      { t: "OBSERVACIÓN", w: 40 },
    ];
    const h = wb.addWorksheet("Novedades", { properties: { tabColor: { argb: TINTA } } });
    h.columns = cols.map((x) => ({ width: x.w }));
    banda(h, cols.length, "Novedades del período", sub, logoId);
    const cab = h.getRow(8); cab.height = 30;
    cols.forEach((x, i) => {
      const q = cab.getCell(i + 1); q.value = x.t; q.font = letra(9, BLANCO, true); q.fill = relleno(TINTA);
      q.alignment = { vertical: "middle", horizontal: x.num ? "right" : "left", wrapText: true, indent: 1 };
      q.border = { bottom: { style: "medium", color: { argb: BANDA } } };
    });
    const filas = [...d.filas].sort((a, b) => (a.f_entrada ?? a.primera_vez).localeCompare(b.f_entrada ?? b.primera_vez) || a.entrega.localeCompare(b.entrega));
    filas.forEach((r, i) => {
      const ent = r.f_entrada ? new Date(Date.parse(`${r.f_entrada}T${(r.h_entrada ?? "00:00").slice(0, 5)}:00Z`)) : fecha(r.primera_vez);
      const v = [r.entrega, r.factura, origenDe(r), r.material, r.descripcion, r.cantidad, r.cantidad_real, r.diferencia, r.tipo, causalDe(r),
        ent, r.cerrada_en ? "CERRADA" : "ABIERTA", fecha(r.cerrada_en), r.cierre, fecha(r.correo_en), r.verificador, diasCierre(r), diasCorreo(r), r.observacion];
      const row = h.getRow(9 + i); row.height = 18;
      v.forEach((x, k) => {
        const q = row.getCell(k + 1); q.value = (x ?? null) as ExcelJS.CellValue;
        if (cols[k].fmt) q.numFmt = cols[k].fmt!;
        q.font = letra(9.5, k === 11 ? (r.cerrada_en ? VERDE : ROJO) : TINTA, k === 0 || k === 11);
        q.alignment = { vertical: "middle", horizontal: cols[k].num ? "right" : "left", indent: 1 };
        q.border = { bottom: raya() };
        if (i % 2 === 1) q.fill = relleno(FONDO);
      });
    });
    const ult = 8 + filas.length;
    if (filas.length) {
      const tot = h.getRow(ult + 1); tot.height = 22;
      for (let k = 1; k <= cols.length; k++) { const q = tot.getCell(k); q.fill = relleno(BANDA); q.font = letra(10, TINTA, true); q.border = { top: { style: "medium", color: { argb: TINTA } } } }
      tot.getCell(1).value = { formula: `"TOTAL · "&SUBTOTAL(103,A9:A${ult})&" renglones"`, result: `TOTAL · ${filas.length} renglones` } as ExcelJS.CellValue;
      for (const k of [6, 7, 8]) {
        const L = String.fromCharCode(64 + k);
        tot.getCell(k).value = { formula: `SUBTOTAL(109,${L}9:${L}${ult})`, result: filas.reduce((a, r) => a + (Number([r.cantidad, r.cantidad_real, r.diferencia][k - 6]) || 0), 0) } as ExcelJS.CellValue;
        tot.getCell(k).numFmt = cols[k - 1].fmt!; tot.getCell(k).alignment = { horizontal: "right", indent: 1 };
      }
    }
    h.autoFilter = { from: { row: 8, column: 1 }, to: { row: Math.max(9, ult), column: cols.length } };
    h.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, printTitlesRow: "8:8" };
  }

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
