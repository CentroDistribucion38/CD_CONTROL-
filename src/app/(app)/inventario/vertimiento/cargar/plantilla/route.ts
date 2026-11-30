import ExcelJS from "exceljs";
import { misPermisos } from "@/lib/permisos";

export const dynamic = "force-dynamic";

/**
 * VERTIMIENTO · LAS PLANTILLAS, con diseño (como la de casco › Registrar).
 *
 *  ?tipo=inicial  El inventario por verter: Ubicación (lista), Material, Descripción y UNIDADES. La unidad ya viene puesta
 *                 (UN); el sistema la pasa a cajas y HL con el maestro.
 *  ?tipo=baja     Las mismas 14 columnas y el mismo orden del Excel que baja de SAP, con la cantidad en UNIDADES y en
 *                 NEGATIVO. Lo que se lee es el NOMBRE de cada encabezado: lo que hay que escribir se marca con color.
 *
 *   Gris     = ya viene puesto.      Amarillo = lo que se escribe.
 */
const NEGRO = "FF111111", AMARILLO = "FFFFC400", CREMA = "FFFFF6D6", GRIS = "FFEDEDED", GRIS_T = "FF5B5B5B", ROJO = "FFD71920", LINEA = "FFBDBDBD";
const borde = { style: "thin" as const, color: { argb: LINEA } };
const BORDES = { top: borde, left: borde, bottom: borde, right: borde };
const relleno = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
const UBICACIONES = ["BODEGA 38", "BTS", "CARNAVAL", "EXPORTACIÓN"];

type Col = { h: string; w: number; escribe: boolean; fmt?: string; derecha?: boolean; texto?: boolean; fijo?: (dia: Date) => ExcelJS.CellValue; validar?: ExcelJS.DataValidation };

const INICIAL: Col[] = [
  { h: "Ubicación", w: 16, escribe: true, validar: { type: "list", allowBlank: true, formulae: [`"${UBICACIONES.join(",")}"`], showErrorMessage: true, errorStyle: "warning", errorTitle: "Ubicación", error: "Esa ubicación no es de la lista (BODEGA 38, BTS, CARNAVAL, EXPORTACIÓN). ¿Seguro?" } },
  { h: "Material", w: 12, escribe: true, texto: true },
  { h: "Texto breve de material", w: 40, escribe: true },
  { h: "Unidades", w: 13, escribe: true, fmt: "#,##0", derecha: true,
    validar: { type: "decimal", operator: "greaterThan", formulae: [0], allowBlank: true, showErrorMessage: true, errorStyle: "warning", errorTitle: "Unidades", error: "Van las UNIDADES (botellas o latas) por verter, en positivo." } },
  { h: "Unidad medida base", w: 14, escribe: false, fijo: () => "UN" },
];
const BAJA: Col[] = [
  { h: "Fe.contabilización", w: 18, escribe: false, fmt: "dd/mm/yyyy", fijo: (d) => d },
  { h: "Fecha de entrada", w: 16, escribe: false, fmt: "dd/mm/yyyy", fijo: (d) => d },
  { h: "Centro", w: 9, escribe: false, fijo: () => "AG01" },
  { h: "Almacén", w: 11, escribe: true },
  { h: "Posición", w: 10, escribe: false, fijo: () => "0" },
  { h: "Documento material", w: 20, escribe: true, texto: true },
  { h: "Material", w: 12, escribe: true, texto: true },
  { h: "Texto breve de material", w: 36, escribe: true },
  { h: "Cantidad", w: 13, escribe: true, fmt: "#,##0;[Red]-#,##0", derecha: true,
    validar: { type: "decimal", operator: "lessThan", formulae: [0], allowBlank: true, showErrorMessage: true, errorStyle: "warning", errorTitle: "Cantidad", error: "Una baja es una salida de SAP: la cantidad va en UNIDADES y en NEGATIVO (por ejemplo -1200)." } },
  { h: "Unidad medida base", w: 14, escribe: false, fijo: () => "UN" },
  { h: "Importe ML", w: 12, escribe: false, fmt: "#,##0.00", derecha: true, fijo: () => 0 },
  { h: "Texto cab.documento", w: 32, escribe: true },
  { h: "Nombre del usuario", w: 18, escribe: true },
  { h: "Clase de movimiento", w: 14, escribe: true },
];
const FILAS = 80;
const ENC = 4;

export async function GET(req: Request) {
  const permisos = await misPermisos();
  if (!permisos.puedeVer("/inventario/vertimiento/cargar")) return new Response("Sin permiso", { status: 403 });
  const url = new URL(req.url);
  const tipo = url.searchParams.get("tipo") === "baja" ? "baja" : "inicial";
  const pedida = url.searchParams.get("fecha") ?? "";
  const hoy = /^\d{4}-\d{2}-\d{2}$/.test(pedida) ? pedida : new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota" }).format(new Date());
  const [a, m, d] = hoy.split("-").map(Number);
  const dia = new Date(Date.UTC(a, m - 1, d));
  const largo = `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${a}`;
  const COLS = tipo === "baja" ? BAJA : INICIAL;
  const n = COLS.length;

  const wb = new ExcelJS.Workbook();
  wb.creator = "CONTROL · Vertimiento"; wb.created = new Date();
  const ws = wb.addWorksheet(tipo === "baja" ? "Baja" : "Inventario", { views: [{ state: "frozen", ySplit: ENC, showGridLines: false }], properties: { tabColor: { argb: AMARILLO } } });
  ws.columns = COLS.map((c) => ({ width: c.w }));

  ws.mergeCells(1, 1, 1, n);
  const t = ws.getCell(1, 1);
  t.value = tipo === "baja" ? `VERTIMIENTO · BAJA · plantilla del ${largo}` : `VERTIMIENTO · INVENTARIO INICIAL · ${largo}`;
  t.font = { bold: true, size: 18, color: { argb: AMARILLO } }; t.fill = relleno(NEGRO);
  t.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(1).height = 36;
  ws.mergeCells(2, 1, 2, n);
  const s = ws.getCell(2, 1);
  s.value = tipo === "baja"
    ? "Igual al Excel que baja de SAP. Escribe solo en lo AMARILLO: Almacén, Documento, Material, Cantidad en UNIDADES y en NEGATIVO, y Texto cab.documento (las reglas de textos deciden si suma, se excluye o queda solo en el registro). Súbela en Vertimiento → Registro → Baja."
    : "Escribe solo en lo AMARILLO: la Ubicación (de la lista), el Material y las UNIDADES por verter (botellas o latas). CONTROL las pasa a cajas y HL con el maestro. Súbela en Vertimiento → Registro → Inventario inicial.";
  s.font = { size: 11, color: { argb: "FFFFFFFF" } }; s.fill = relleno(NEGRO);
  s.alignment = { vertical: "middle", horizontal: "left", wrapText: true, indent: 1 };
  ws.getRow(2).height = tipo === "baja" ? 44 : 34;
  for (let c = 1; c <= n; c++) ws.getCell(3, c).fill = relleno(ROJO);
  ws.getRow(3).height = 4;

  const e = ws.getRow(ENC);
  e.height = 30;
  COLS.forEach((c, i) => {
    const cell = e.getCell(i + 1);
    cell.value = c.h;
    cell.font = { bold: true, size: 11, color: { argb: c.escribe ? NEGRO : "FFFFFFFF" } };
    cell.fill = relleno(c.escribe ? AMARILLO : "FF3A3A3A");
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = BORDES;
  });
  for (let r = 0; r < FILAS; r++) {
    const fila = ws.getRow(ENC + 1 + r);
    fila.height = 20;
    COLS.forEach((c, i) => {
      const cell = fila.getCell(i + 1);
      cell.border = BORDES;
      cell.font = { size: 11, color: { argb: c.escribe ? NEGRO : GRIS_T } };
      cell.fill = relleno(c.escribe ? CREMA : GRIS);
      cell.alignment = { vertical: "middle", horizontal: c.derecha ? "right" : "left" };
      if (c.fmt) cell.numFmt = c.fmt;
      if (c.texto) cell.numFmt = "@";
      if (c.fijo) cell.value = c.fijo(dia);
      if (c.validar) cell.dataValidation = c.validar;
    });
  }
  ws.autoFilter = { from: { row: ENC, column: 1 }, to: { row: ENC + FILAS, column: n } };
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Vertimiento_${tipo === "baja" ? "Baja" : "Inventario_inicial"}_plantilla_${hoy}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
