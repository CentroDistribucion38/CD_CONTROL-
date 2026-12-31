/**
 * TEMPORADAS DE LA APP: cuándo la entrada y el sonido se visten de fiesta.
 *
 * NAVIDAD: del 25 de noviembre al 31 de diciembre (el globo de nieve y el villancico).
 * AÑO NUEVO: desde las 12 de la noche, del 1 al 6 de enero (Reyes): fuegos artificiales, la B y el año nuevo.
 * Con la fecha de Colombia, igual en el servidor y en el celular (así la entrada no cambia entre el HTML del
 * servidor y la app). Para cambiar las fechas, solo aquí.
 */
const NAVIDAD_DESDE = "11-25"; // mes-día, incluido
const NAVIDAD_HASTA = "12-31"; // mes-día, incluido
const ANO_NUEVO_DESDE = "01-01"; // mes-día, incluido: arranca a las 12 de la noche
const ANO_NUEVO_HASTA = "01-06"; // mes-día, incluido

function partesBogota(fecha: Date) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(fecha);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return { anio: Number(v("year")), md: `${v("month")}-${v("day")}`, mes: Number(v("month")) };
}

export function esNavidad(fecha: Date = new Date()): boolean {
  const { md } = partesBogota(fecha);
  return md >= NAVIDAD_DESDE && md <= NAVIDAD_HASTA;
}

export function esAnoNuevo(fecha: Date = new Date()): boolean {
  const { md } = partesBogota(fecha);
  return md >= ANO_NUEVO_DESDE && md <= ANO_NUEVO_HASTA;
}

/** El año que se celebra: el que corre (por si algún día la temporada vuelve a empezar en diciembre, ahí sería el siguiente). */
export function anioQueEntra(fecha: Date = new Date()): number {
  const { anio, mes } = partesBogota(fecha);
  return mes === 12 ? anio + 1 : anio;
}
