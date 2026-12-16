/**
 * TRÁNSITOS · EL EXCEL DE NOVEDADES — una hoja NOVEDADES como tabla de Excel (cabecera ámbar, filtro, títulos fijos),
 * con las columnas en el orden del correo: NoENTREGA, FACTURA, MATERIAL, DESCRIPCIÓN, CANTIDAD, CANTIDAD REAL,
 * DIFERENCIA (fórmula: si se corrige lo real en el Excel, se recalcula), FECHA ENTRADA, HORA, TIPO, CAUSAL, OBSERVACIÓN.
 */
import ExcelJS from "exceljs";
import type { Transito } from "./datos";
import { hojaTabla, type Col } from "./libro";
import { horaCorta } from "./novedades";

const fecha = (iso: string | null | undefined) => iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`) : null;

export async function armarLibroNovedades(filas: Transito[]): Promise<ArrayBuffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = "CONTROL · CD38";
  libro.created = new Date();
  const cols: Col[] = [
    { t: "NoENTREGA", w: 13, al: "center" }, { t: "FACTURA", w: 13, al: "center" }, { t: "MATERIAL", w: 11, al: "center" },
    { t: "DESCRIPCIÓN", w: 38 }, { t: "CANTIDAD", w: 11, f: "#,##0.###" }, { t: "CANTIDAD REAL", w: 14, f: "#,##0.###" },
    { t: "DIFERENCIA", w: 12, f: "#,##0.###;[Red]-#,##0.###" }, { t: "FECHA ENTRADA", w: 14, f: "dd/mm/yyyy", al: "center" },
    { t: "HORA", w: 8, al: "center" }, { t: "TIPO", w: 22 }, { t: "CAUSAL", w: 16 }, { t: "OBSERVACIÓN", w: 44 },
  ];
  const datos = filas.map((f) => [
    f.entrega, f.factura ?? "", f.material, f.descripcion ?? "", f.cantidad, f.cantidad_real ?? null, null,
    fecha(f.f_entrada), horaCorta(f.h_entrada), f.tipo ?? "", f.causal ?? "", f.observacion ?? "",
  ]);
  hojaTabla(libro, "NOVEDADES", cols, datos, {
    tabla: "Novedades",
    /* DIFERENCIA = lo real menos lo facturado; vacía mientras no se ponga lo real. */
    formulas: [{ col: 6, f: (r) => `IF(F${r}="","",F${r}-E${r})`, resultado: (fila) => fila[5] == null || fila[5] === "" ? "" : Number(fila[5]) - Number(fila[4]) }],
  });
  return libro.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
