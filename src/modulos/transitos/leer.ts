/**
 * TRÁNSITOS · LEER LOS ARCHIVOS DE SAP.
 *
 * ZLTIC («Listado de tránsitos intercompañías»): SAP la baja como .XLS pero por dentro es TEXTO (UTF-16, separado por
 * tabuladores) con una cabecera de MANDANTE / USUARIO / PAG. que se repite en cada página. Se toma cada renglón que
 * empieza con un material y trae entrega, fecha de salida de mercancía y cantidad. Si alguien la guarda como .xlsx de
 * verdad, se lee por los nombres de las columnas.
 *
 * ZCR1 (entradas de portería): un .xlsx con PLACA, F. ENTRADA, DOC.EXTER, DOCUMENTO, CAJ ENT, F. SALIDA, DOCUMENTO,
 * CAJ SAL, TV, NO ENTRADA, NO SALIDA, H. LLEGADA., H. ENTRADA., H. SALIDA., SUPERVISOR, SUPERVISOR, TDE… Las dos
 * columnas que se llaman igual se distinguen por el orden (la primera DOCUMENTO es la factura que entra; la segunda,
 * la que sale). También sirve la hoja «ENTRADA ZCR1» del archivo de tránsitos de siempre (DOCUMENTO2, SUPERVISOR3).
 *
 * Es puro: recibe los bytes y devuelve las filas listas para la base.
 */
import * as XLSX from "xlsx";

export type FilaZltic = {
  material: string; descripcion: string; entrega: string; pos: string; fecha_sm: string | null; factura: string;
  destino: string; alm_origen: string; origen: string; lote: string; cantidad: number; umb: string; pedido: string;
  alm_destino: string; centro_destino: string; placa: string;
};
export type FilaZcr1 = {
  placa: string; f_entrada: string | null; doc_exter: string; documento: string; caj_ent: number | null; f_salida: string | null;
  documento2: string; caj_sal: number | null; tv: string; no_entrada: string; no_salida: string;
  h_llegada: string | null; h_entrada: string | null; h_salida: string | null; supervisor: string; supervisor2: string; tde: string;
};
export type Lectura<T> = { filas: T[]; descartadas: number; aviso: string | null; fechaArchivo: string | null };

const limpio = (v: unknown) => String(v ?? "").replace(/ /g, " ").trim();
const sinTilde = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** «24.11.2026», «24/11/2026», una fecha de Excel o un Date → «2026-11-24». */
export function fecha(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  const t = limpio(v);
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

/** «15:18:43», una hora de Excel (fracción del día) o un Date → «15:18:43». */
export function hora(v: unknown): string | null {
  const p = (n: number) => String(n).padStart(2, "0");
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`;
  if (typeof v === "number" && v >= 0 && v < 1) { const s = Math.round(v * 86400); return `${p(Math.floor(s / 3600) % 24)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` }
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(limpio(v));
  return m ? `${p(Number(m[1]))}:${m[2]}:${m[3] ?? "00"}` : null;
}

/** Las cantidades de SAP vienen en formato inglés («28,728.000», «1,000.000-»). */
export function cantidadSap(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let t = limpio(v).replace(/\s/g, "");
  if (!t) return null;
  const neg = t.endsWith("-") || t.startsWith("-");
  t = t.replace(/-/g, "");
  if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else if (/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}
const numeroSimple = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = limpio(v);
  if (!t) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
/** Un código que Excel pudo haber vuelto número («5369925191» o 5369925191). */
const codigo = (v: unknown) => (typeof v === "number" ? String(Math.round(v)) : limpio(v));

/** ¿Es texto (la ZLTIC «.XLS» de SAP) o un libro de Excel de verdad? */
function comoTexto(buf: ArrayBuffer): string | null {
  const b = new Uint8Array(buf);
  if (b[0] === 0x50 && b[1] === 0x4b) return null;                 // PK: .xlsx
  if (b[0] === 0xd0 && b[1] === 0xcf) return null;                 // .xls binario viejo
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder("utf-8").decode(b.subarray(3));
  /* Sin marca: si parece texto con tabuladores, se lee como texto (UTF-16 sin BOM tiene ceros intercalados). */
  if (b.length > 3 && b[1] === 0 && b[3] === 0) return new TextDecoder("utf-16le").decode(b);
  const t = new TextDecoder("utf-8").decode(b.subarray(0, Math.min(b.length, 4000)));
  return /\t/.test(t) && /MATERIAL/i.test(t) ? new TextDecoder("utf-8").decode(b) : null;
}

/* ============================== ZLTIC ============================== */
export function leerZltic(buf: ArrayBuffer): Lectura<FilaZltic> {
  const texto = comoTexto(buf);
  return texto != null ? zlticTexto(texto) : zlticLibro(buf);
}

function zlticTexto(t: string): Lectura<FilaZltic> {
  const lineas = t.split(/\r?\n/);
  const fechaArchivo = fecha(/FECHA\s*:\s*([\d.]+)/.exec(t)?.[1] ?? "");
  if (!lineas.some((l) => /MATERIAL/.test(l) && /ENTREGA/i.test(l))) return { filas: [], descartadas: 0, aviso: "Este archivo no parece una ZLTIC: no tiene la fila de MATERIAL · No ENTREGA.", fechaArchivo };
  const filas: FilaZltic[] = [];
  let descartadas = 0;
  for (const l of lineas) {
    const c = l.split("\t");
    if (!/^\d+$/.test(limpio(c[0]))) continue;              // la cabecera, PAG., líneas vacías
    /* Las columnas de la ZLTIC (ver el encabezado del archivo): 0 material · 2 descripción · 6 entrega · 7 pos ·
       8 fecha S.M. · 9 factura · 11 destino · 12 ALM origen · 14 origen · 15 lote · 16 cantidad · 18 UMB · 19 pedido ·
       20 ALM destino · 21 centro destino · 22 placa. */
    const f = fecha(c[8]), cant = cantidadSap(c[16]);
    if (!limpio(c[6]) || !f || cant == null) { descartadas++; continue }
    filas.push({
      material: limpio(c[0]), descripcion: limpio(c[2]), entrega: limpio(c[6]), pos: limpio(c[7]), fecha_sm: f, factura: limpio(c[9]),
      destino: limpio(c[11]), alm_origen: limpio(c[12]), origen: limpio(c[14]), lote: limpio(c[15]), cantidad: cant, umb: limpio(c[18]),
      pedido: limpio(c[19]), alm_destino: limpio(c[20]), centro_destino: limpio(c[21]), placa: limpio(c[22]),
    });
  }
  return { filas, descartadas, aviso: filas.length ? null : "La ZLTIC no trae renglones de tránsito.", fechaArchivo };
}

/** La ZLTIC guardada como Excel (o la hoja «DATOS ZLTIC» del archivo de siempre): por los nombres de columna. */
function zlticLibro(buf: ArrayBuffer): Lectura<FilaZltic> {
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const hoja = wb.Sheets[wb.SheetNames.find((n) => /ZLTIC/i.test(n)) ?? wb.SheetNames[0]];
  const m = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, raw: true, defval: "" });
  const iCab = m.findIndex((r) => r.some((x) => sinTilde(String(x)) === "MATERIAL") && r.some((x) => /ENTREGA/.test(sinTilde(String(x)))));
  if (iCab < 0) return { filas: [], descartadas: 0, aviso: "No encontré la fila de encabezados (MATERIAL · No ENTREGA).", fechaArchivo: null };
  const cab = m[iCab].map((x) => sinTilde(String(x)));
  const col = (...ns: string[]) => cab.findIndex((h) => ns.includes(h));
  const alms = cab.map((h, i) => (h.startsWith("ALM") ? i : -1)).filter((i) => i >= 0);
  const I = {
    material: col("MATERIAL"), descripcion: col("DESCRIPCION"), entrega: col("NOENTREGA", "ENTREGA"), pos: col("POS"),
    fecha: col("FECHASM", "SM"), factura: col("FACTURA"), destino: col("DESTINO"), origen: col("ORIGEN"), lote: col("LOTE"),
    cantidad: col("CANTIDAD"), umb: col("UMB"), pedido: col("NOPEDIDO", "PEDIDO"), centroDestino: cab.lastIndexOf("DESTINO"), placa: col("PLACA"),
  };
  const filas: FilaZltic[] = [];
  let descartadas = 0;
  for (const r of m.slice(iCab + 1)) {
    const mat = codigo(r[I.material]);
    if (!/^\d+$/.test(mat)) continue;
    const f = fecha(r[I.fecha]), cant = typeof r[I.cantidad] === "number" ? (r[I.cantidad] as number) : cantidadSap(r[I.cantidad]);
    if (!codigo(r[I.entrega]) || cant == null) { descartadas++; continue }
    filas.push({
      material: mat, descripcion: limpio(r[I.descripcion]), entrega: codigo(r[I.entrega]), pos: codigo(r[I.pos]).padStart(3, "0"), fecha_sm: f,
      factura: codigo(r[I.factura]), destino: I.destino >= 0 ? limpio(r[I.destino]) : "", alm_origen: alms[0] != null ? limpio(r[alms[0]]) : "",
      origen: I.origen >= 0 ? codigo(r[I.origen]) : "", lote: I.lote >= 0 ? codigo(r[I.lote]) : "", cantidad: cant, umb: I.umb >= 0 ? limpio(r[I.umb]) : "",
      pedido: I.pedido >= 0 ? codigo(r[I.pedido]) : "", alm_destino: alms[1] != null ? limpio(r[alms[1]]) : "",
      centro_destino: I.centroDestino >= 0 && I.centroDestino !== I.destino ? limpio(r[I.centroDestino]) : "", placa: I.placa >= 0 ? limpio(r[I.placa]) : "",
    });
  }
  return { filas, descartadas, aviso: filas.length ? null : "El archivo no trae renglones de tránsito.", fechaArchivo: null };
}

/* ============================== ZCR1 ============================== */
export function leerZcr1(buf: ArrayBuffer): Lectura<FilaZcr1> {
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const hoja = wb.Sheets[wb.SheetNames.find((n) => /ZCR1/i.test(n)) ?? wb.SheetNames[0]];
  const m = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, raw: true, defval: "" });
  const iCab = m.findIndex((r) => r.some((x) => sinTilde(String(x)) === "PLACA") && r.some((x) => sinTilde(String(x)).startsWith("DOCUMENTO")));
  if (iCab < 0) return { filas: [], descartadas: 0, aviso: "Este archivo no parece una ZCR1: no tiene PLACA · DOCUMENTO.", fechaArchivo: null };
  const cab = m[iCab].map((x) => sinTilde(String(x)));
  const todas = (pref: string) => cab.map((h, i) => (h === pref || h.startsWith(pref) ? i : -1)).filter((i) => i >= 0);
  const una = (...ns: string[]) => cab.findIndex((h) => ns.includes(h));
  const docs = todas("DOCUMENTO"), sups = todas("SUPERVISOR");
  const I = {
    placa: una("PLACA"), fEnt: una("FENTRADA"), docExter: una("DOCEXTER"), cajEnt: una("CAJENT"), fSal: una("FSALIDA"), cajSal: una("CAJSAL"),
    tv: una("TV"), noEnt: una("NOENTRADA"), noSal: una("NOSALIDA"), hLle: una("HLLEGADA"), hEnt: una("HENTRADA"), hSal: una("HSALIDA"), tde: una("TDE"),
  };
  const v = (r: unknown[], i: number) => (i >= 0 ? r[i] : "");
  const filas: FilaZcr1[] = [];
  let descartadas = 0;
  for (const r of m.slice(iCab + 1)) {
    const placa = limpio(v(r, I.placa)), documento = codigo(v(r, docs[0] ?? -1)), documento2 = codigo(v(r, docs[1] ?? -1));
    if (!placa && !documento && !documento2) continue;
    const fEnt = fecha(v(r, I.fEnt));
    if (!fEnt && !documento) { descartadas++; continue }
    filas.push({
      placa, f_entrada: fEnt, doc_exter: limpio(v(r, I.docExter)), documento, caj_ent: numeroSimple(v(r, I.cajEnt)), f_salida: fecha(v(r, I.fSal)),
      documento2, caj_sal: numeroSimple(v(r, I.cajSal)), tv: limpio(v(r, I.tv)), no_entrada: codigo(v(r, I.noEnt)), no_salida: codigo(v(r, I.noSal)),
      h_llegada: hora(v(r, I.hLle)), h_entrada: hora(v(r, I.hEnt)), h_salida: hora(v(r, I.hSal)),
      supervisor: limpio(v(r, sups[0] ?? -1)), supervisor2: limpio(v(r, sups[1] ?? -1)), tde: limpio(v(r, I.tde)),
    });
  }
  return { filas, descartadas, aviso: filas.length ? null : "La ZCR1 no trae entradas.", fechaArchivo: null };
}

/* ============================== ZEXI ============================== */
export type FilaZexi = {
  material: string; descripcion: string; centro: string; almacen: string;
  libre: number; control_cal: number; bloqueado: number; total: number; umb: string;
};
/** ZEXI (stock del almacén de tránsito): Material · descripción · Ce. · Alm. · Libre utiliz. · In control-cal · Bloqueado ·
 *  Total General · UMB. También la hoja «ZEXI» del archivo de siempre. */
export function leerZexi(buf: ArrayBuffer): Lectura<FilaZexi> {
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const hoja = wb.Sheets[wb.SheetNames.find((n) => /ZEXI/i.test(n)) ?? wb.SheetNames[0]];
  const m = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, raw: true, defval: "" });
  const iCab = m.findIndex((r) => r.some((x) => sinTilde(String(x)) === "MATERIAL") && r.some((x) => /TOTAL|LIBRE/.test(sinTilde(String(x)))));
  if (iCab < 0) return { filas: [], descartadas: 0, aviso: "Este archivo no parece una ZEXI: no tiene Material · Total General.", fechaArchivo: null };
  const cab = m[iCab].map((x) => sinTilde(String(x)));
  const col = (pred: (h: string) => boolean) => cab.findIndex(pred);
  const I = {
    material: col((h) => h === "MATERIAL"), descripcion: col((h) => h.startsWith("DESCRIPCION") || h.startsWith("TEXTO")),
    centro: col((h) => h === "CE" || h === "CENTRO"), almacen: col((h) => h === "ALM" || h === "ALMACEN"),
    libre: col((h) => h.startsWith("LIBRE")), control: col((h) => h.includes("CONTROL") || h.includes("CALIDAD")),
    bloqueado: col((h) => h.startsWith("BLOQUEADO")), total: col((h) => h.startsWith("TOTAL")), umb: col((h) => h === "UMB" || h === "UM"),
  };
  const n = (r: unknown[], i: number) => (i < 0 ? 0 : typeof r[i] === "number" ? (r[i] as number) : cantidadSap(r[i]) ?? 0);
  const filas: FilaZexi[] = [];
  let descartadas = 0;
  for (const r of m.slice(iCab + 1)) {
    const mat = codigo(r[I.material]);
    if (!mat) continue;
    if (!/^\d+$/.test(mat)) { descartadas++; continue }
    const libre = n(r, I.libre), control = n(r, I.control), bloq = n(r, I.bloqueado);
    filas.push({
      material: mat, descripcion: I.descripcion >= 0 ? limpio(r[I.descripcion]) : "", centro: I.centro >= 0 ? limpio(r[I.centro]) : "",
      almacen: I.almacen >= 0 ? limpio(r[I.almacen]) : "", libre, control_cal: control, bloqueado: bloq,
      total: I.total >= 0 ? n(r, I.total) : libre + control + bloq, umb: I.umb >= 0 ? limpio(r[I.umb]) : "",
    });
  }
  return { filas, descartadas, aviso: filas.length ? null : "La ZEXI no trae materiales.", fechaArchivo: null };
}

/* ============================== MB51 ============================== */
/** La MB51 (documentos de material) como baja de SAP a Excel: Fe.contabilización, Centro, Documento material,
 *  Posición, Material, Texto breve de material, Ctd.en UM entrada, Un.medida de entrada, Almacén, Clase de movimiento,
 *  Referencia (la ENTREGA), Nombre del usuario, Hora de entrada, Fecha de entrada, Lote. Se leen por el nombre de la
 *  columna, así SAP las baje en otro orden. Las fechas y horas se leen como número de Excel (sin corrimiento de zona). */
export type FilaMb51 = {
  fecha_contab: string | null; centro: string; documento: string; posicion: string; material: string; texto: string;
  cantidad: number; um: string; almacen: string; clase: string; referencia: string; usuario: string;
  fecha_entrada: string | null; hora_entrada: string | null; lote: string;
};
export function leerMb51(buf: ArrayBuffer): Lectura<FilaMb51> {
  const wb = XLSX.read(buf, { type: "array", cellDates: false });
  const hoja = wb.Sheets[wb.SheetNames.find((n) => /MB51/i.test(n)) ?? wb.SheetNames[0]];
  const m = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, raw: true, defval: "" });
  const iCab = m.findIndex((r) => r.some((x) => sinTilde(String(x)) === "MATERIAL") && r.some((x) => /REFERENCIA/.test(sinTilde(String(x)))));
  if (iCab < 0) return { filas: [], descartadas: 0, aviso: "Este archivo no parece una MB51: no tiene las columnas Material y Referencia.", fechaArchivo: null };
  const cab = m[iCab].map((x) => sinTilde(String(x)));
  const col = (...pruebas: ((h: string) => boolean)[]) => { for (const p of pruebas) { const i = cab.findIndex(p); if (i >= 0) return i } return -1 };
  const I = {
    fc: col((h) => h.startsWith("FECONTAB"), (h) => h.includes("CONTABILIZ")),
    centro: col((h) => h === "CENTRO"),
    doc: col((h) => h === "DOCUMENTOMATERIAL", (h) => h.startsWith("DOCUMENTO") && !h.includes("CAB")),
    pos: col((h) => h === "POSICION", (h) => h.startsWith("POS")),
    material: col((h) => h === "MATERIAL"),
    texto: col((h) => h.startsWith("TEXTOBREVE"), (h) => h.includes("DESCRIPCION")),
    cantidad: col((h) => h.startsWith("CTDENUM"), (h) => h.startsWith("CANTIDAD"), (h) => h.startsWith("CTD")),
    um: col((h) => h.startsWith("UNMEDIDA"), (h) => h === "UM" || h === "UMB"),
    almacen: col((h) => h === "ALMACEN", (h) => h.startsWith("ALM")),
    clase: col((h) => h.startsWith("CLASEDEMOV"), (h) => h === "CMV" || h === "CLMOV"),
    ref: col((h) => h === "REFERENCIA", (h) => h.includes("REFERENCIA")),
    usuario: col((h) => h.includes("USUARIO")),
    hora: col((h) => h.startsWith("HORADEENTRADA"), (h) => h.startsWith("HORA")),
    fecha: col((h) => h.startsWith("FECHADEENTRADA"), (h) => h.startsWith("FECHAENTRADA")),
    lote: col((h) => h === "LOTE"),
  };
  /* Sin «Fecha de entrada» sirve la de contabilización (el diseño que se usa para buscar un material la trae). */
  if (I.fecha < 0) I.fecha = I.fc;
  if (I.fecha < 0 || I.clase < 0) return { filas: [], descartadas: 0, aviso: "A la MB51 le faltan columnas: necesita Clase de movimiento y la Fecha de entrada o de contabilización (agrégalas en el diseño de SAP).", fechaArchivo: null };
  const t = (r: unknown[], i: number) => i >= 0 ? limpio(r[i]) : "";
  const filas: FilaMb51[] = [];
  let descartadas = 0;
  for (const r of m.slice(iCab + 1)) {
    const mat = codigo(r[I.material]);
    if (!/^\d+$/.test(mat)) continue;
    const ref = I.ref >= 0 ? codigo(r[I.ref]) : "";
    const fe = fecha(r[I.fecha]);
    const cant = I.cantidad >= 0 ? (typeof r[I.cantidad] === "number" ? (r[I.cantidad] as number) : cantidadSap(r[I.cantidad])) : null;
    if (!ref || !fe || cant == null) { descartadas++; continue }
    filas.push({
      fecha_contab: I.fc >= 0 ? fecha(r[I.fc]) : null, centro: t(r, I.centro), documento: I.doc >= 0 ? codigo(r[I.doc]) : "", posicion: I.pos >= 0 ? codigo(r[I.pos]) : "",
      material: mat, texto: t(r, I.texto), cantidad: Math.abs(cant), um: t(r, I.um), almacen: t(r, I.almacen), clase: I.clase >= 0 ? codigo(r[I.clase]) : "",
      referencia: ref, usuario: t(r, I.usuario), fecha_entrada: fe, hora_entrada: I.hora >= 0 ? hora(r[I.hora]) : null, lote: I.lote >= 0 ? codigo(r[I.lote]) : "",
    });
  }
  return { filas, descartadas, aviso: filas.length ? null : "La MB51 no trae movimientos con referencia (entrega).", fechaArchivo: null };
}

/* ============================== MB51 DEL DÍA (CRUCE ZEXI) ============================== */
/** La MB51 de los movimientos de hoy del almacén de tránsito, para explicar las diferencias del Cruce ZEXI. A
 *  diferencia de la de «Cargar», no exige referencia (un 311 no la trae) y guarda la cantidad CON SU SIGNO
 *  («1,080.000-» = sale del almacén). Solo quedan los de `dia` (fecha de entrada o, si no viene, de contabilización)
 *  y, si se sabe, los de los almacenes de tránsito. */
export type FilaMovDia = {
  documento: string; posicion: string; material: string; texto: string; cantidad: number; um: string;
  almacen: string; centro: string; clase: string; referencia: string; usuario: string; hora: string | null;
};
export type LecturaMovDia = Lectura<FilaMovDia> & { otroDia: number; otroAlmacen: number; sinHora: number };
export function leerMovDia(buf: ArrayBuffer, dia: string, almacenes: string[]): LecturaMovDia {
  const vacio = (aviso: string): LecturaMovDia => ({ filas: [], descartadas: 0, aviso, fechaArchivo: null, otroDia: 0, otroAlmacen: 0, sinHora: 0 });
  const wb = XLSX.read(buf, { type: "array", cellDates: false });
  const hoja = wb.Sheets[wb.SheetNames.find((n) => /MB51/i.test(n)) ?? wb.SheetNames[0]];
  const m = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, raw: true, defval: "" });
  const iCab = m.findIndex((r) => r.some((x) => sinTilde(String(x)) === "MATERIAL") && r.some((x) => /^(DOCUMENTOMATERIAL|DOCMAT|CLASEDEMOV|CMV)/.test(sinTilde(String(x)))));
  if (iCab < 0) return vacio("Este archivo no parece una MB51: no tiene las columnas Material y Documento material (o Clase de movimiento).");
  const cab = m[iCab].map((x) => sinTilde(String(x)));
  const col = (...pruebas: ((h: string) => boolean)[]) => { for (const p of pruebas) { const i = cab.findIndex(p); if (i >= 0) return i } return -1 };
  const I = {
    fc: col((h) => h.startsWith("FECONTAB"), (h) => h.includes("CONTABILIZ")),
    centro: col((h) => h === "CENTRO", (h) => h === "CE"),
    doc: col((h) => h === "DOCUMENTOMATERIAL", (h) => h === "DOCMAT", (h) => h.startsWith("DOCUMENTO") && !h.includes("CAB") && !h.includes("REF")),
    pos: col((h) => h === "POSICION", (h) => h.startsWith("POS")),
    material: col((h) => h === "MATERIAL"),
    texto: col((h) => h.startsWith("TEXTOBREVE"), (h) => h.includes("DESCRIPCION")),
    cantidad: col((h) => h.startsWith("CTDENUM"), (h) => h.startsWith("CANTIDAD"), (h) => h.startsWith("CTD")),
    um: col((h) => h.startsWith("UNMEDIDA"), (h) => h === "UM" || h === "UMB" || h === "UME"),
    almacen: col((h) => h === "ALMACEN", (h) => h === "ALM"),
    clase: col((h) => h.startsWith("CLASEDEMOV"), (h) => h === "CMV" || h === "CLMOV"),
    ref: col((h) => h === "REFERENCIA", (h) => h.includes("REFERENCIA")),
    usuario: col((h) => h.includes("USUARIO")),
    hora: col((h) => h.startsWith("HORADEENTRADA"), (h) => h.startsWith("HORA")),
    fecha: col((h) => h.startsWith("FECHADEENTRADA"), (h) => h.startsWith("FECHAENTRADA")),
  };
  if (I.doc < 0 || I.cantidad < 0) return vacio("A la MB51 le faltan columnas: necesita Documento material y la cantidad.");
  if (I.hora < 0) return vacio("A la MB51 le falta la Hora de entrada: sin ella no se sabe qué pasó mientras bajabas las existencias (agrégala en el diseño de SAP).");
  const alm = new Set(almacenes.map((a) => a.trim().toUpperCase()).filter(Boolean));
  const t = (r: unknown[], i: number) => i >= 0 ? limpio(r[i]) : "";
  const filas: FilaMovDia[] = [];
  let descartadas = 0, otroDia = 0, otroAlmacen = 0, sinHora = 0;
  for (const r of m.slice(iCab + 1)) {
    const mat = codigo(r[I.material]);
    if (!/^\d+$/.test(mat)) continue;
    const cant = typeof r[I.cantidad] === "number" ? (r[I.cantidad] as number) : cantidadSap(r[I.cantidad]);
    const doc = codigo(r[I.doc]);
    if (cant == null || !doc) { descartadas++; continue }
    const fe = (I.fecha >= 0 ? fecha(r[I.fecha]) : null) ?? (I.fc >= 0 ? fecha(r[I.fc]) : null);
    if (fe && fe !== dia) { otroDia++; continue }
    const a = t(r, I.almacen);
    if (alm.size && I.almacen >= 0 && !alm.has(a.toUpperCase())) { otroAlmacen++; continue }
    const h = hora(r[I.hora]);
    if (!h) sinHora++;
    filas.push({
      documento: doc, posicion: I.pos >= 0 ? codigo(r[I.pos]) : "", material: mat, texto: t(r, I.texto), cantidad: cant, um: t(r, I.um),
      almacen: a, centro: t(r, I.centro), clase: I.clase >= 0 ? codigo(r[I.clase]) : "", referencia: I.ref >= 0 ? codigo(r[I.ref]) : "",
      usuario: t(r, I.usuario), hora: h,
    });
  }
  const aviso = filas.length ? null
    : otroDia ? `La MB51 no trae movimientos de hoy (${otroDia} son de otros días).`
    : otroAlmacen ? `La MB51 no trae movimientos de ${[...alm].join(", ")} (${otroAlmacen} son de otros almacenes).`
    : "La MB51 no trae movimientos.";
  return { filas, descartadas, aviso, fechaArchivo: null, otroDia, otroAlmacen, sinHora };
}
