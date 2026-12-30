/**
 * LA PLANTILLA DE LA PROYECCIÓN DE BAJA — se arma en el navegador al tocar «Descargar plantilla», con el diseño de los
 * libros de CONTROL (banda negra, título ámbar, logo, raya ámbar, tabla con filtro). Sin paneles inmovilizados.
 *
 *   PROYECCION     CODIGO y CANTIDAD (en unidades), una fila por material, desde la fila 7.
 *   INSTRUCCIONES  cómo se sube y qué hace el Balance con ella.
 */
import type ExcelJS from "exceljs";

const NEGRO = "FF111111", AMBAR = "FFFFC000", CREMA = "FFFFFBEF", LINEA = "FFD9D9D9", GRIS = "FF5B5B5B";
const relleno = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
const borde = { style: "thin" as const, color: { argb: LINEA } };
const FILAS = 300;

function banda(ws: ExcelJS.Worksheet, hasta: number, titulo: string, sub: string, logo: number | null) {
  for (let r = 1; r <= 4; r++) for (let c = 1; c <= hasta; c++) ws.getCell(r, c).fill = relleno(NEGRO);
  for (let c = 1; c <= hasta; c++) ws.getCell(5, c).fill = relleno(AMBAR);
  ws.getRow(1).height = 10; ws.getRow(2).height = 26; ws.getRow(3).height = 16; ws.getRow(4).height = 8; ws.getRow(5).height = 4;
  const t = ws.getCell(2, 2); t.value = titulo; t.font = { bold: true, size: 16, color: { argb: AMBAR } };
  const s = ws.getCell(3, 2); s.value = sub; s.font = { size: 9, color: { argb: "FFFFFFFF" } };
  if (logo != null) ws.addImage(logo, { tl: { col: 0.15, row: 0.35 } as ExcelJS.Anchor, ext: { width: 34, height: 34 }, editAs: "oneCell" });
}

export async function descargarPlantillaProyeccion() {
  const { default: Excel } = await import("exceljs");
  const wb = new Excel.Workbook();
  wb.creator = "CONTROL · Balance"; wb.created = new Date();
  let logo: number | null = null;
  try {
    const r = await fetch("/marca/logo-b-hd.png");
    if (r.ok) logo = wb.addImage({ buffer: (await r.arrayBuffer()) as unknown as ExcelJS.Buffer, extension: "png" });
  } catch { /* sin logo */ }

  /* ---------- PROYECCION ---------- */
  const ws = wb.addWorksheet("PROYECCION", { views: [{ showGridLines: false }], properties: { tabColor: { argb: AMBAR } } });
  ws.columns = [{ width: 6 }, { width: 16 }, { width: 16 }, { width: 70 }];
  banda(ws, 4, "Proyección de baja", "Balance · CONTROL CD38 · se sube en Inventario › Balance › pestaña de Baja › Proyección de baja", logo);
  const nota = ws.getCell(6, 4); nota.value = "↳ Una fila por material. La descripción y las unidades por caja las pone el sistema.";
  nota.font = { italic: true, size: 9, color: { argb: GRIS } };
  ["CODIGO", "CANTIDAD"].forEach((h, i) => {
    const c = ws.getCell(6, 2 + i);
    c.value = h; c.font = { bold: true, size: 11, color: { argb: NEGRO } }; c.fill = relleno(AMBAR);
    c.alignment = { horizontal: "center", vertical: "middle" };
    c.border = { top: borde, left: borde, right: borde, bottom: { style: "medium", color: { argb: NEGRO } } };
  });
  ws.getRow(6).height = 22;
  for (let r = 7; r < 7 + FILAS; r++) {
    for (let k = 0; k < 2; k++) {
      const c = ws.getCell(r, 2 + k);
      c.border = { top: borde, left: borde, bottom: borde, right: borde };
      if (r % 2 === 0) c.fill = relleno(CREMA);
      if (k === 0) c.numFmt = "@";
      else {
        c.numFmt = "#,##0"; c.alignment = { horizontal: "right" };
        c.dataValidation = { type: "decimal", operator: "greaterThan", formulae: [0], allowBlank: true, showErrorMessage: true, errorStyle: "warning",
          errorTitle: "Cantidad", error: "Va la cantidad proyectada en UNIDADES (botellas), mayor que cero." };
      }
    }
  }
  ws.autoFilter = { from: { row: 6, column: 2 }, to: { row: 6 + FILAS, column: 3 } };

  /* ---------- INSTRUCCIONES ---------- */
  const wi = wb.addWorksheet("INSTRUCCIONES", { views: [{ showGridLines: false }] });
  wi.columns = [{ width: 6 }, { width: 20 }, { width: 90 }];
  banda(wi, 3, "Cómo usar la plantilla", "Proyección de baja · Balance", logo);
  const pasos: [string, string][] = [
    ["1 · Llenar", "En la hoja PROYECCION, una fila por material: CODIGO y CANTIDAD (en unidades). Nada más."],
    ["2 · Subir", "CONTROL › Inventario › Balance de materiales › pestaña Baja · Bodega 38 o Baja · Fábrica › botón «Proyección de baja». Escoges desde qué día queda vigente y la subes."],
    ["3 · Descuenta solo", "Desde ese día, el Balance la descuenta del pendiente por baja: primero de Baja · Bodega 38 (AG22); lo que falte, de Baja · Fábrica (AG18). Nunca descuenta más de lo pendiente."],
    ["4 · Avisa", "Cuando el pendiente por baja de un material supera su proyección, el Balance avisa: la cantidad inicial ya no se puede seguir proyectando."],
    ["5 · Cambiarla o quitarla", "Subir otra proyección reemplaza la vigente desde el día que escojas; los días anteriores quedan como estaban. «Quitar» deja el Balance como era antes de la proyección."],
  ];
  pasos.forEach(([a, b], i) => {
    const r = 7 + i * 2;
    const ca = wi.getCell(r, 2); ca.value = a; ca.font = { bold: true, size: 11, color: { argb: NEGRO } };
    ca.border = { left: { style: "thick", color: { argb: AMBAR } } };
    const cb = wi.getCell(r, 3); cb.value = b; cb.font = { size: 10, color: { argb: "FF333333" } }; cb.alignment = { wrapText: true, vertical: "top" };
    wi.getRow(r).height = 30;
  });

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url; a.download = "Proyeccion_de_baja_plantilla.xlsx";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
