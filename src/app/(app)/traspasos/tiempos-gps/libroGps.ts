/**
 * TIEMPOS GPS EN EXCEL — con el diseño de los libros de CONTROL (banda negra con el ojo ámbar, raya ámbar, logo,
 * fichas de KPI, tablas con filtro y totales que siguen al filtro).
 *
 *   RESUMEN       las fichas y las tablas por zona y por placa. Todo son FÓRMULAS sobre «Movimientos»: filtras,
 *                 borras o cambias una fila allá y cambia aquí.
 *   MOVIMIENTOS   una fila por estancia en zona, tramo y parada en vía, con lo que duró frente a lo normal.
 *   PUNTOS GPS    cada posición tal como llegó, con su vínculo al mapa.
 *   ALERTAS       los avisos que se mandaron a los celulares.
 *
 * Sale lo que está filtrado en la pantalla. Las barras del Resumen son texto (█): se ven igual en Excel, en el
 * visor del correo y en el teléfono.
 */
import type ExcelJS from "exceljs";
import type { MovBD } from "./BaseDatos";

export type PuntoLibro = { placa: string; lat: number; lng: number; precision: number | null; velocidad: number | null; rumbo: number | null; en: string };
export type AvisoLibro = { tipo: string; placa: string | null; titulo: string; cuerpo: string; enviadas: number; en: string };

const TINTA = "FF111111", BANDA = "FFFFC20E", BLANCO = "FFFFFFFF", GRIS = "FF6B6B6B", GRIS_CLARO = "FFB9B9B9";
const FONDO = "FFF6F6F4", RAYA = "FFE3E3E0", ENLACE = "FF1A4FA0", ROJO = "FFC0392B";
const EVENTO: Record<MovBD["tipo"], { t: string; fondo: string; tinta: string }> = {
  zona: { t: "En zona", fondo: "FFE7F5FF", tinta: "FF1864AB" },
  transito: { t: "Tránsito", fondo: "FFF1F3F5", tinta: "FF495057" },
  via: { t: "Parado en vía", fondo: "FFFFF4E6", tinta: "FFC2410C" },
};
const AVISO: Record<string, string> = { llego: "Llegó", salio: "Salió", entra: "Entró", sale: "Salió", espera: "Espera larga", parado: "Parado en vía", tramo: "Tramo largo", senal: "Sin señal" };
const HM = "[h]:mm";

const relleno = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const letra = (size: number, color: string, bold = false, italic = false): Partial<ExcelJS.Font> => ({ name: "Calibri", size, bold, italic, color: { argb: color } });
const raya = (argb = RAYA): ExcelJS.Border => ({ style: "thin", color: { argb } });
const col = (n: number) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) } return s };
/** La hora de Colombia escrita como fecha de Excel (Excel no sabe de zonas). */
const aFecha = (iso: string | null | undefined) => (iso ? new Date(Date.parse(iso) - 5 * 3_600_000) : null);
const aDias = (s: number | null | undefined) => (s == null ? null : s / 86400);
const barra = (v: number, max: number, largo = 11) => (v > 0 && max > 0 ? "█".repeat(Math.max(1, Math.round((v / max) * largo))) : "");
const hmTxt = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;

/** La banda negra de arriba de cada hoja: ojo ámbar, título y de qué es; abajo la raya ámbar. */
function banda(h: ExcelJS.Worksheet, ancho: number, titulo: string, sub: string, logoId: number | null) {
  h.views = [{ showGridLines: false }];
  for (let f = 1; f <= 5; f++) { const r = h.getRow(f); for (let c = 1; c <= ancho; c++) r.getCell(c).fill = relleno(TINTA) }
  h.getRow(1).height = 10; h.getRow(2).height = 16; h.getRow(3).height = 30; h.getRow(4).height = 16; h.getRow(5).height = 10;
  const ojo = h.getCell(2, 2); ojo.value = "TRASPASOS  ·  TIEMPOS GPS  ·  SEGUIMIENTO DE FLOTA"; ojo.font = letra(8.5, BANDA, true);
  const t = h.getCell(3, 2); t.value = titulo; t.font = letra(20, BLANCO, true); t.alignment = { vertical: "middle" };
  const s = h.getCell(4, 2); s.value = sub; s.font = letra(9, GRIS_CLARO);
  const r6 = h.getRow(6); r6.height = 5;
  for (let c = 1; c <= ancho; c++) r6.getCell(c).fill = relleno(BANDA);
  if (logoId != null) h.addImage(logoId, { tl: { col: ancho - 1.15, row: 1.1 } as ExcelJS.Anchor, ext: { width: 46, height: 46 }, editAs: "oneCell" });
}

/** Cabecera de tabla (fila `f`): tinta con letra blanca, y la fila de grupos encima si se pide. */
function cabecera(h: ExcelJS.Worksheet, f: number, cols: { t: string; num?: boolean }[]) {
  const cab = h.getRow(f); cab.height = 30;
  cols.forEach((c, i) => {
    const q = cab.getCell(i + 1); q.value = c.t; q.font = letra(9, BLANCO, true); q.fill = relleno(TINTA);
    q.alignment = { vertical: "middle", horizontal: c.num ? "right" : "left", wrapText: true, indent: 1 };
  });
}

export async function armarLibroGps(d: {
  movs: MovBD[]; puntos: PuntoLibro[]; avisos: AvisoLibro[];
  periodo: string; filtros: string; normalesZona: Map<string, number | null>;
}): Promise<Blob> {
  const { default: Excel } = await import("exceljs");
  const wb = new Excel.Workbook();
  wb.creator = "CONTROL · Tiempos GPS"; wb.created = new Date();
  wb.calcProperties = { fullCalcOnLoad: true };
  let logoId: number | null = null;
  try {
    const r = await fetch("/marca/logo-b.png");
    if (r.ok) logoId = wb.addImage({ buffer: (await r.arrayBuffer()) as unknown as ExcelJS.Buffer, extension: "png" });
  } catch { /* sin logo */ }

  const ahora = new Date().toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const sub = `${d.periodo}${d.filtros ? ` · ${d.filtros}` : ""} · exportado el ${ahora}`;
  const movs = [...d.movs].sort((a, b) => b.ini.localeCompare(a.ini));

  /* ======================= LAS COLUMNAS DE MOVIMIENTOS ======================= */
  type ColM = { k: string; t: string; w: number; g: string; num?: boolean; fmt?: string };
  const G1 = "CUÁNDO", G2 = "QUIÉN Y QUÉ", G3 = "CUÁNTO DURÓ", G4 = "QUIÉN MANDA";
  const CM: ColM[] = [
    { k: "fecha", t: "Fecha", w: 11, g: G1, fmt: "dd/mm/yy" },
    { k: "entra", t: "Entra", w: 10, g: G1, fmt: "h:mm AM/PM" },
    { k: "sale", t: "Sale", w: 10, g: G1, fmt: "h:mm AM/PM" },
    { k: "placa", t: "Placa", w: 11, g: G2 },
    { k: "evento", t: "Evento", w: 14, g: G2 },
    { k: "donde", t: "Dónde", w: 28, g: G2 },
    { k: "duro", t: "Duró (h:mm)", w: 11, g: G3, num: true, fmt: HM },
    { k: "min", t: "Minutos", w: 9, g: G3, num: true, fmt: "#,##0" },
    { k: "normal", t: "Normal (h:mm)", w: 11, g: G3, num: true, fmt: HM },
    { k: "dif", t: "Diferencia (min)", w: 12, g: G3, num: true, fmt: '+#,##0;-#,##0;0' },
    { k: "paso", t: "Pasó de lo normal", w: 12, g: G3 },
    { k: "manda", t: "Lo manda", w: 18, g: G4 },
  ];
  const pos = (k: string) => CM.findIndex((c) => c.k === k) + 1;
  const ultM = 8 + Math.max(1, movs.length);
  const RG = (k: string) => `Movimientos!$${col(pos(k))}$9:$${col(pos(k))}$${ultM}`;
  const crit = (t: string) => `"${t.replace(/"/g, '""').replace(/[*?~]/g, "~$&")}"`;

  /* ======================= 1 · RESUMEN ======================= */
  {
    const h = wb.addWorksheet("Resumen", { properties: { tabColor: { argb: BANDA } } });
    const W = 12;
    h.columns = [2, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 2].map((w) => ({ width: w }));
    banda(h, W, "Tiempos por zona y por placa", sub, logoId);

    const z = movs.filter((m) => m.tipo === "zona"), t = movs.filter((m) => m.tipo === "transito"), v = movs.filter((m) => m.tipo === "via");
    const suma = (a: MovBD[]) => a.reduce((s, m) => s + m.segundos, 0);
    const largas = z.filter((m) => m.larga).length;
    const fichas: { rot: string; res: number; fmt: string; pie: string; fx: string; pieFx: string; amarilla?: boolean; roja?: boolean }[] = [
      { rot: "MOVIMIENTOS", res: movs.length, fmt: "#,##0", pie: `${new Set(movs.map((m) => m.placa)).size} placas`, amarilla: true,
        fx: `COUNTA(${RG("placa")})`, pieFx: `SUMPRODUCT((${RG("placa")}<>"")/COUNTIF(${RG("placa")},${RG("placa")}&""))&" placas"` },
      { rot: "HORAS EN ZONAS", res: aDias(suma(z))!, fmt: HM, pie: `${z.length} visitas`, fx: `SUMIFS(${RG("duro")},${RG("evento")},"En zona")`, pieFx: `COUNTIF(${RG("evento")},"En zona")&" visitas"` },
      { rot: "HORAS EN TRÁNSITO", res: aDias(suma(t))!, fmt: HM, pie: `${t.length} tramos`, fx: `SUMIFS(${RG("duro")},${RG("evento")},"Tránsito")`, pieFx: `COUNTIF(${RG("evento")},"Tránsito")&" tramos"` },
      { rot: "PARADO EN VÍA", res: aDias(suma(v))!, fmt: HM, pie: `${v.length} paradas`, fx: `SUMIFS(${RG("duro")},${RG("evento")},"Parado en vía")`, pieFx: `COUNTIF(${RG("evento")},"Parado en vía")&" paradas"` },
      { rot: "PASÓ DE LO NORMAL", res: largas, fmt: "#,##0", pie: `de ${z.length} visitas`, roja: largas > 0,
        fx: `COUNTIFS(${RG("evento")},"En zona",${RG("paso")},"Sí")`, pieFx: `"de "&COUNTIF(${RG("evento")},"En zona")&" visitas"` },
    ];
    const pares: [number, number][] = [[2, 3], [4, 5], [6, 7], [8, 9], [10, 11]];
    h.getRow(8).height = 16; h.getRow(9).height = 34; h.getRow(10).height = 16;
    fichas.forEach((f, i) => {
      const [c1, c2] = pares[i];
      for (const fila of [8, 9, 10]) {
        h.mergeCells(fila, c1, fila, c2);
        const cel = h.getCell(fila, c1);
        cel.fill = relleno(f.amarilla ? BANDA : FONDO);
        cel.border = { left: { style: "thick", color: { argb: BLANCO } } };
        cel.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
      }
      h.getCell(8, c1).value = f.rot; h.getCell(8, c1).font = letra(8, f.amarilla ? TINTA : GRIS, true);
      h.getCell(8, c1).border = { top: { style: "medium", color: { argb: f.roja ? ROJO : TINTA } }, left: { style: "thick", color: { argb: BLANCO } } };
      const n = h.getCell(9, c1); n.value = { formula: f.fx, result: f.res }; n.numFmt = f.fmt; n.font = letra(22, f.roja ? ROJO : TINTA, true);
      h.getCell(10, c1).value = { formula: f.pieFx, result: f.pie }; h.getCell(10, c1).font = letra(8.5, f.amarilla ? TINTA : GRIS);
    });

    /* ---- Tabla de 5 columnas dobles (B..K): título, cabecera y filas con fórmulas sobre Movimientos. ---- */
    let fila = 12;
    const tabla = (titulo: string, cab: string[], filas: { valores: unknown[]; fmts: (string | undefined)[]; rojo?: boolean; barra?: string; color?: string }[], nota?: string) => {
      h.mergeCells(fila, 2, fila, 11);
      const tt = h.getCell(fila, 2); tt.value = titulo; tt.font = letra(11, TINTA, true);
      tt.border = { bottom: { style: "medium", color: { argb: BANDA } } }; h.getRow(fila).height = 22;
      fila++;
      const r = h.getRow(fila); r.height = 20;
      cab.forEach((c, i) => {
        const q = r.getCell(2 + i); q.value = c; q.font = letra(8.5, BLANCO, true); q.fill = relleno(TINTA);
        q.alignment = { vertical: "middle", horizontal: i === 0 || i >= 6 ? "left" : "right", indent: 1 };
      });
      fila++;
      filas.forEach((x, k) => {
        const rr = h.getRow(fila); rr.height = 18;
        x.valores.forEach((v, i) => {
          const q = rr.getCell(2 + i); q.value = v as ExcelJS.CellValue; if (x.fmts[i]) q.numFmt = x.fmts[i]!;
          q.font = letra(9.5, i === 0 ? TINTA : x.rojo && i === 2 ? ROJO : TINTA, i === 0 || i === 2);
          q.alignment = { vertical: "middle", horizontal: i === 0 || i >= 6 ? "left" : "right", indent: 1 };
          q.border = { bottom: raya() };
          if (k % 2 === 1) q.fill = relleno(FONDO);
        });
        if (x.color) rr.getCell(2).border = { left: { style: "thick", color: { argb: x.color } }, bottom: raya() };
        if (x.barra != null) { const b = rr.getCell(2 + 7); b.alignment = { vertical: "middle", horizontal: "left", indent: 1 }; b.font = { name: "Calibri", size: 9, color: { argb: x.rojo ? ROJO : "FF2F9E44" } } }
        fila++;
      });
      if (!filas.length) { h.mergeCells(fila, 2, fila, 11); h.getCell(fila, 2).value = "Sin datos con estos filtros."; h.getCell(fila, 2).font = letra(9, GRIS, false, true); fila++ }
      if (nota) { h.mergeCells(fila, 2, fila, 11); const nn = h.getCell(fila, 2); nn.value = nota; nn.font = letra(8.5, GRIS, false, true); nn.alignment = { wrapText: true }; h.getRow(fila).height = 24; fila++ }
      fila++;
    };

    /* POR ZONA: visitas, promedio, normal, cuántas se pasaron y la barra del promedio. */
    const zonasN = [...new Set(z.map((m) => m.zona!))];
    const datosZ = zonasN.map((nm) => {
      const a = z.filter((m) => m.zona === nm);
      const prom = suma(a) / a.length;
      const normal = d.normalesZona.get(nm) ?? 45 * 60;
      return { nm, n: a.length, prom, normal, largas: a.filter((m) => m.larga).length, color: a[0]?.colorDonde };
    }).sort((a, b) => b.prom - a.prom);
    const maxZ = Math.max(1, ...datosZ.map((x) => x.prom));
    tabla("POR ZONA · cuánto se queda un camión en cada una", ["Zona", "Visitas", "Promedio", "Normal", "Pasaron", "Total", "", "Promedio frente a los demás", "", ""],
      datosZ.map((x) => {
        const c = crit(x.nm);
        return {
          color: x.color ? "FF" + x.color.replace("#", "").toUpperCase() : undefined, rojo: x.prom > Math.max(x.normal * 1.5, x.normal + 600), barra: "",
          valores: [x.nm,
            { formula: `COUNTIFS(${RG("evento")},"En zona",${RG("donde")},${c})`, result: x.n },
            { formula: `IFERROR(AVERAGEIFS(${RG("duro")},${RG("evento")},"En zona",${RG("donde")},${c}),0)`, result: aDias(x.prom) },
            aDias(x.normal),
            { formula: `COUNTIFS(${RG("evento")},"En zona",${RG("donde")},${c},${RG("paso")},"Sí")`, result: x.largas },
            { formula: `SUMIFS(${RG("duro")},${RG("evento")},"En zona",${RG("donde")},${c})`, result: aDias(x.prom * x.n) },
            null, barra(x.prom, maxZ) + "  " + hmTxt(x.prom)],
          fmts: [undefined, "#,##0", HM, HM, "#,##0", HM, undefined, undefined],
        };
      }),
      "Normal: lo de los últimos 14 días en esa zona (sin historia, el tope es 45 min). «Pasaron»: visitas que duraron más de 1,5 veces lo normal.");

    /* POR PLACA: cuánto en zonas, en tránsito, parado en vía y cuántas veces se pasó. */
    const placasN = [...new Set(movs.map((m) => m.placa))].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
    const datosP = placasN.map((p) => {
      const a = movs.filter((m) => m.placa === p);
      return { p, zs: suma(a.filter((m) => m.tipo === "zona")), ts: suma(a.filter((m) => m.tipo === "transito")), vs: suma(a.filter((m) => m.tipo === "via")),
        n: a.filter((m) => m.tipo === "zona").length, largas: a.filter((m) => m.larga).length, color: a[0]?.color, manda: a[0]?.quien?.split("@")[0] ?? "—" };
    });
    const maxP = Math.max(1, ...datosP.map((x) => x.zs + x.ts + x.vs));
    tabla("POR PLACA · en qué se le va el tiempo", ["Placa", "Visitas", "En zonas", "En tránsito", "Parado en vía", "Pasó", "", "Tiempo total", "", "Lo manda"],
      datosP.map((x) => {
        const c = crit(x.p);
        return {
          color: x.color ? "FF" + x.color.replace("#", "").toUpperCase() : undefined, rojo: false, barra: "",
          valores: [x.p,
            { formula: `COUNTIFS(${RG("placa")},${c},${RG("evento")},"En zona")`, result: x.n },
            { formula: `SUMIFS(${RG("duro")},${RG("placa")},${c},${RG("evento")},"En zona")`, result: aDias(x.zs) },
            { formula: `SUMIFS(${RG("duro")},${RG("placa")},${c},${RG("evento")},"Tránsito")`, result: aDias(x.ts) },
            { formula: `SUMIFS(${RG("duro")},${RG("placa")},${c},${RG("evento")},"Parado en vía")`, result: aDias(x.vs) },
            { formula: `COUNTIFS(${RG("placa")},${c},${RG("paso")},"Sí")`, result: x.largas },
            null, barra(x.zs + x.ts + x.vs, maxP) + "  " + hmTxt(x.zs + x.ts + x.vs), null, x.manda],
          fmts: [undefined, "#,##0", HM, HM, HM, "#,##0", undefined, undefined, undefined, undefined],
        };
      }));
    h.pageSetup = { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0, footer: 0 } };
  }

  /* ======================= 2 · MOVIMIENTOS ======================= */
  {
    const h = wb.addWorksheet("Movimientos", { properties: { tabColor: { argb: TINTA } } });
    const N = CM.length;
    h.columns = CM.map((c) => ({ width: c.w }));
    banda(h, N, `Movimientos · ${movs.length}`, sub, null);
    /* Fila 7: a qué grupo pertenece cada columna. */
    let c = 1;
    while (c <= N) {
      const g = CM[c - 1].g; let f = c; while (f + 1 <= N && CM[f].g === g) f++;
      if (f > c) h.mergeCells(7, c, 7, f);
      const cel = h.getCell(7, c); cel.value = g; cel.font = letra(8.5, TINTA, true); cel.alignment = { vertical: "middle", indent: 1 };
      for (let k = c; k <= f; k++) { const q = h.getCell(7, k); q.fill = relleno(g === G3 ? BANDA : FONDO); q.border = { top: { style: "medium", color: { argb: TINTA } }, left: k === c ? { style: "thin", color: { argb: TINTA } } : undefined } }
      c = f + 1;
    }
    h.getRow(7).height = 20;
    cabecera(h, 8, CM);
    movs.forEach((m, i) => {
      const fila = 9 + i, row = h.getRow(fila); row.height = 18;
      const ev = EVENTO[m.tipo];
      const vals: Record<string, ExcelJS.CellValue> = {
        fecha: aFecha(m.ini), entra: aFecha(m.ini), sale: m.fin ? aFecha(m.fin) : "sigue", placa: m.placa, evento: ev.t, donde: m.donde,
        duro: aDias(m.segundos), min: { formula: `ROUND(${col(pos("duro"))}${fila}*1440,0)`, result: Math.round(m.segundos / 60) },
        normal: aDias(m.normal),
        dif: m.normal ? { formula: `IF(ISNUMBER(${col(pos("normal"))}${fila}),ROUND((${col(pos("duro"))}${fila}-${col(pos("normal"))}${fila})*1440,0),"")`, result: Math.round((m.segundos - m.normal) / 60) } : null,
        paso: m.larga ? "Sí" : "", manda: m.quien?.split("@")[0] ?? "",
      };
      CM.forEach((cc, ci) => {
        const cel = row.getCell(ci + 1); cel.value = vals[cc.k] ?? null;
        if (cc.fmt) cel.numFmt = cc.fmt;
        cel.font = letra(9.5, TINTA, cc.k === "placa" || cc.k === "duro");
        cel.alignment = { vertical: "middle", horizontal: cc.num ? "right" : "left", indent: 1 };
        cel.border = { bottom: raya() };
        if (m.larga) cel.fill = relleno("FFFDECEA"); else if (i % 2 === 1) cel.fill = relleno(FONDO);
      });
      const e = row.getCell(pos("evento")); e.fill = relleno(ev.fondo); e.font = letra(8.5, ev.tinta, true);
      if (m.color) row.getCell(pos("placa")).border = { left: { style: "thick", color: { argb: "FF" + m.color.replace("#", "").toUpperCase() } }, bottom: raya() };
      if (m.larga) { row.getCell(pos("duro")).font = letra(9.5, ROJO, true); row.getCell(pos("dif")).font = letra(9.5, ROJO, true); row.getCell(pos("paso")).font = letra(9.5, ROJO, true); row.getCell(1).border = { left: { style: "thick", color: { argb: ROJO } }, bottom: raya() } }
      if (!m.fin) row.getCell(pos("sale")).font = letra(9.5, "FF1B7A3A", true, true);
    });
    const ult = 8 + movs.length;
    /* Totales que siguen al filtro (SUBTOTAL 109). */
    const tot = h.getRow(ult + 1); tot.height = 22;
    for (let k = 1; k <= N; k++) { const q = tot.getCell(k); q.fill = relleno(BANDA); q.font = letra(9.5, TINTA, true); q.border = { top: { style: "medium", color: { argb: TINTA } } } }
    tot.getCell(1).value = "TOTAL (lo filtrado)";
    if (movs.length) {
      tot.getCell(pos("duro")).value = { formula: `SUBTOTAL(109,${col(pos("duro"))}9:${col(pos("duro"))}${ult})`, result: movs.reduce((s, m) => s + m.segundos, 0) / 86400 };
      tot.getCell(pos("duro")).numFmt = HM;
      tot.getCell(pos("min")).value = { formula: `SUBTOTAL(109,${col(pos("min"))}9:${col(pos("min"))}${ult})`, result: movs.reduce((s, m) => s + Math.round(m.segundos / 60), 0) };
      tot.getCell(pos("min")).numFmt = "#,##0";
      tot.getCell(pos("placa")).value = { formula: `SUBTOTAL(103,${col(pos("placa"))}9:${col(pos("placa"))}${ult})&" filas"`, result: `${movs.length} filas` };
      for (const k of ["duro", "min"]) tot.getCell(pos(k)).alignment = { horizontal: "right", indent: 1 };
    }
    h.autoFilter = { from: { row: 8, column: 1 }, to: { row: Math.max(9, ult), column: N } };
    h.views = [{ state: "frozen", xSplit: 4, ySplit: 8, showGridLines: false }];
    h.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, printTitlesRow: "8:8" };
  }

  /* ======================= 3 · PUNTOS GPS ======================= */
  {
    const h = wb.addWorksheet("Puntos GPS", { properties: { tabColor: { argb: "FF2F9E44" } } });
    const CP = [{ t: "Fecha y hora", w: 17 }, { t: "Placa", w: 11 }, { t: "Latitud", w: 12, num: true }, { t: "Longitud", w: 12, num: true },
      { t: "Velocidad (km/h)", w: 11, num: true }, { t: "Precisión (m)", w: 11, num: true }, { t: "Rumbo (°)", w: 9, num: true }, { t: "Mapa", w: 12 }];
    h.columns = CP.map((c) => ({ width: c.w }));
    banda(h, CP.length, `Puntos GPS · ${d.puntos.length.toLocaleString("es-CO")}`, sub, null);
    cabecera(h, 8, CP);
    d.puntos.forEach((p, i) => {
      const row = h.getRow(9 + i); row.height = 16;
      const v: ExcelJS.CellValue[] = [aFecha(p.en), p.placa, p.lat, p.lng, p.velocidad == null ? null : Math.round(p.velocidad * 3.6),
        p.precision == null ? null : Math.round(p.precision), p.rumbo == null ? null : Math.round(p.rumbo),
        { formula: `HYPERLINK("https://www.google.com/maps?q=${p.lat},${p.lng}","Ver ↗")`, result: "Ver ↗" }];
      v.forEach((x, k) => {
        const q = row.getCell(k + 1); q.value = x; q.font = letra(9.5, k === 7 ? ENLACE : TINTA, k === 1);
        q.alignment = { vertical: "middle", horizontal: CP[k].num ? "right" : "left", indent: 1 }; q.border = { bottom: raya() };
        if (i % 2 === 1) q.fill = relleno(FONDO);
      });
      row.getCell(1).numFmt = "dd/mm/yy h:mm:ss AM/PM"; row.getCell(3).numFmt = "0.000000"; row.getCell(4).numFmt = "0.000000";
      if ((p.precision ?? 0) > 30) row.getCell(6).font = letra(9.5, "FFB35C00", true);
    });
    if (!d.puntos.length) { h.mergeCells(9, 1, 9, CP.length); h.getCell(9, 1).value = "Sin puntos GPS con estos filtros."; h.getCell(9, 1).font = letra(9, GRIS, false, true) }
    h.autoFilter = { from: { row: 8, column: 1 }, to: { row: Math.max(9, 8 + d.puntos.length), column: CP.length } };
    h.views = [{ state: "frozen", ySplit: 8, showGridLines: false }];
  }

  /* ======================= 4 · ALERTAS ======================= */
  {
    const h = wb.addWorksheet("Alertas", { properties: { tabColor: { argb: ROJO } } });
    const CA = [{ t: "Fecha y hora", w: 17 }, { t: "Placa", w: 11 }, { t: "Tipo", w: 14 }, { t: "Aviso", w: 34 }, { t: "Detalle", w: 54 }, { t: "Celulares", w: 10, num: true }];
    h.columns = CA.map((c) => ({ width: c.w }));
    banda(h, CA.length, `Alertas · ${d.avisos.length}`, sub, null);
    cabecera(h, 8, CA);
    d.avisos.forEach((a, i) => {
      const row = h.getRow(9 + i); row.height = 30;
      const v: ExcelJS.CellValue[] = [aFecha(a.en), a.placa ?? "", AVISO[a.tipo] ?? a.tipo, a.titulo, a.cuerpo, a.enviadas];
      v.forEach((x, k) => {
        const q = row.getCell(k + 1); q.value = x; q.font = letra(9.5, TINTA, k === 1 || k === 3);
        q.alignment = { vertical: "middle", horizontal: CA[k].num ? "right" : "left", indent: 1, wrapText: k === 4 }; q.border = { bottom: raya() };
        if (i % 2 === 1) q.fill = relleno(FONDO);
      });
      row.getCell(1).numFmt = "dd/mm/yy h:mm AM/PM";
      const mala = ["espera", "tramo", "senal", "parado"].includes(a.tipo);
      row.getCell(3).fill = relleno(mala ? "FFFDECEA" : "FFEBFBEE"); row.getCell(3).font = letra(8.5, mala ? ROJO : "FF2B8A3E", true);
    });
    if (!d.avisos.length) { h.mergeCells(9, 1, 9, CA.length); h.getCell(9, 1).value = "No se mandaron alertas con estos filtros."; h.getCell(9, 1).font = letra(9, GRIS, false, true) }
    h.autoFilter = { from: { row: 8, column: 1 }, to: { row: Math.max(9, 8 + d.avisos.length), column: CA.length } };
    h.views = [{ state: "frozen", ySplit: 8, showGridLines: false }];
  }

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
