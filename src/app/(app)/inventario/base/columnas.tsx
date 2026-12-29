/* LAS COLUMNAS DE «LA BASE» Y SUS FORMATOS (fecha, hora, día), sacados de Base.tsx para que el archivo no crezca sin fin. */
import type { ReactNode } from "react";
import type { Renglon } from "@/modulos/inventario/fefo";

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const TZ = "America/Bogota";

export const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** «1 oct», en hora de Colombia. Los meses van escritos: `toLocaleDateString` de es-CO devuelve «1 de oct» y
 *  «30 de sept», y la maqueta —y el ojo de quien cuadra— quiere «1 oct» y «30 sep». */
export const diaCorto = (iso: string) => {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "numeric" }).formatToParts(new Date(iso));
  return `${Number(p.find((x) => x.type === "day")?.value)} ${MESES[Number(p.find((x) => x.type === "month")?.value) - 1]}`;
};
/** «9:34», 24 horas, en hora de Colombia. */
export const hora = (iso: string | null) => {
  if (!iso) return "";
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "numeric", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(iso));
  return `${Number(p.find((x) => x.type === "hour")?.value)}:${p.find((x) => x.type === "minute")?.value}`;
};
/** «30 sep» de un día AAAA-MM-DD (sin hora: no pasa por el huso). */
export const diaDe = (f: string) => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1]}`;
/** El día de HOY en Colombia, AAAA-MM-DD. */
export const hoyColombia = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
export const ddmm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
export const rangoTexto = (d: string, h: string) => {
  const y = (f: string) => f.slice(0, 4);
  return d === h ? `${diaDe(d)} ${y(d)}` : y(d) === y(h) ? `${diaDe(d)} – ${diaDe(h)} ${y(h)}` : `${diaDe(d)} ${y(d)} – ${diaDe(h)} ${y(h)}`;
};

export const fecha = (s: string | null) =>
  s ? new Date(s + (s.length === 10 ? "T00:00:00" : "")).toLocaleDateString("es-CO") : "";
export const fechaHora = (s: string | null) =>
  s ? new Date(s).toLocaleString("es-CO", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }) : "";
export const siNo = (v: boolean | null) => (v == null ? "" : v ? "Sí" : "No");

/* ---------------------------------------------------------------------
   LAS COLUMNAS, COMO DATOS Y NO COMO JSX

   Escritas a mano en el `<thead>`, otra vez en el `<tbody>` y otra vez en
   el CSV serían TRES listas que hay que acordarse de cambiar juntas — y la
   que se olvida no da error: saca la tabla con una columna corrida, con
   los títulos de una y los datos de la de al lado. Aquí hay una sola
   lista por vista y las tres cosas salen de ella.

   `texto` sirve para la celda Y para el Excel: así lo que se baja es
   exactamente lo que se ve, no una segunda versión con otro formato.
   `valor` solo existe donde ordenar por el texto daría un orden raro —un
   número se ordena como número y una fecha como fecha, no alfabéticamente.
   --------------------------------------------------------------------- */
export type Col<T> = {
  k: string;
  t: string;
  num?: boolean;
  texto: (r: T) => string;
  valor?: (r: T) => number | string;
  pinta?: (r: T) => ReactNode;
};

export const COLUMNAS: Col<Renglon>[] = [
  { k: "calle", t: "Calle", texto: (r) => r.calle ?? "" },
  { k: "modulo", t: "Módulo", texto: (r) => r.modulo ?? "" },
  { k: "lado", t: "Lado", texto: (r) => r.lado ?? "" },
  { k: "ubicacion_combinada", t: "Ubicación", texto: (r) => r.ubicacion_combinada ?? r.ubicacion ?? "",
    pinta: (r) => <>{r.ubicacion_combinada ?? r.ubicacion ?? ""}</> },
  { k: "codigo", t: "Código", texto: (r) => r.codigo },
  { k: "material", t: "Material", texto: (r) => r.material },
  { k: "familia", t: "Familia", texto: (r) => r.familia ?? "" },
  { k: "tipo_material", t: "Tipo", texto: (r) => r.tipo_material },
  { k: "vencimiento", t: "Vence", texto: (r) => fecha(r.vencimiento),
    valor: (r) => (r.vencimiento ? Date.parse(r.vencimiento) : Number.MAX_SAFE_INTEGER) },
  /* LA DE FÁBRICA SIGUE SALIENDO aunque hoy no se teclee: hubo un tramo
     en que se anotaba esa y esos renglones están en la base. Esconder
     una columna con datos dentro es la manera de que alguien jure que
     nunca se anotó. */
  { k: "fabricacion", t: "Se fabricó", texto: (r) => fecha(r.fabricacion),
    valor: (r) => (r.fabricacion ? Date.parse(r.fabricacion) : 0) },
  /* «DÍAS PARA SALIR» ES LA CIFRA DEL FEFO y va marcada: en negativo ya
     se pasó, aunque falten meses para vencer. */
  { k: "dias_para_salir", t: "Días para salir", num: true,
    texto: (r) => (r.dias_para_salir == null ? "" : String(r.dias_para_salir)),
    valor: (r) => r.dias_para_salir ?? Number.MAX_SAFE_INTEGER,
    pinta: (r) => (
      <span className={r.dias_para_salir != null && r.dias_para_salir < 0 ? "ba-mal" : undefined}>
        {r.dias_para_salir ?? "—"}
      </span>
    ) },
  { k: "dias_para_vencer", t: "Días para vencer", num: true,
    texto: (r) => (r.dias_para_vencer == null ? "" : String(r.dias_para_vencer)),
    valor: (r) => r.dias_para_vencer ?? Number.MAX_SAFE_INTEGER },
  { k: "estibas", t: "Estibas", num: true,
    texto: (r) => (r.estibas == null ? "" : String(r.estibas)), valor: (r) => r.estibas ?? -1 },
  { k: "saldo", t: "Saldo", num: true,
    texto: (r) => (r.saldo == null ? "" : String(r.saldo)), valor: (r) => r.saldo ?? -1 },
  { k: "cajas", t: "Cajas sueltas", num: true,
    texto: (r) => (r.cajas == null ? "" : String(r.cajas)), valor: (r) => r.cajas ?? -1 },
  { k: "sueltas", t: "Unid. sueltas", num: true,
    texto: (r) => (Number(r.unidades) ? String(Number(r.unidades)) : ""), valor: (r) => Number(r.unidades) || 0 },
  { k: "total_cajas", t: "Total cajas", num: true,
    texto: (r) => String(r.total_cajas), valor: (r) => Number(r.total_cajas),
    pinta: (r) => <b>{nf.format(Number(r.total_cajas))}</b> },
  { k: "factor_estibado", t: "Factor", num: true,
    texto: (r) => (r.factor_estibado == null ? "" : String(r.factor_estibado)),
    valor: (r) => r.factor_estibado ?? -1 },
  { k: "capacidad", t: "Capacidad", num: true,
    texto: (r) => (r.capacidad == null ? "" : String(r.capacidad)),
    valor: (r) => r.capacidad ?? -1 },
  { k: "rotacion", t: "Rota", texto: (r) => siNo(r.rotacion) },
  { k: "averia", t: "Avería", texto: (r) => siNo(r.averia) },
  { k: "pnc", t: "PNC", texto: (r) => siNo(r.pnc) },
  { k: "estado_envase", t: "Estado envase", texto: (r) => r.estado_envase ?? "" },
  { k: "nota", t: "Observación", texto: (r) => r.nota ?? "" },
  /* DE QUÉ RECORRIDO, QUIÉN Y CUÁNDO VAN AL FINAL. El renglón se lee en
     el orden en que se llena —dónde estoy, qué es, cuándo vence, cuánto
     hay, cómo está— y eso es lo que se compara contra la hoja. Quién lo
     anotó y en qué recorrido es lo que se mira DESPUÉS, cuando un
     renglón no cuadra y hay que ir a preguntar. */
  { k: "conteo", t: "Recorrido", texto: (r) => r.conteo ?? "" },
  { k: "conto", t: "Quién contó", texto: (r) => r.conto ?? "" },
  { k: "contado_en", t: "Cuándo", texto: (r) => fechaHora(r.contado_en),
    valor: (r) => (r.contado_en ? Date.parse(r.contado_en) : 0) },
];
