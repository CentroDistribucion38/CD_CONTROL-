import type { CausalNov, TipoNov, Transito } from "./datos";

/**
 * LAS TABLAS DEL CORREO DE TRÁNSITOS Y A QUIÉN VA CADA UNA. Lo usan el Resumen (pantalla y copiar) y el Excel.
 *
 * Una tabla por TIPO de novedad. Pero si una CAUSAL tiene su propio «Avisar a» en el Maestro (p. ej. Revisión › Maquila
 * es con Frideth), sus renglones salen en su PROPIA tabla —«REVISIÓN · MAQUILA»— dirigida a esa persona, justo después
 * de la del tipo; el resto del tipo sigue con las personas del tipo.
 */

/** «Janyjav.Ochoa.O@ab-inbev.com» → «Janyjav Ochoa»: las partes del usuario del correo, sin las iniciales sueltas.
 *  null si el correo no es de una persona con nombre y apellido: un buzón («EntradaInsumos.BasculaBarranquilla») o
 *  un usuario pegado («cruedapr») no se pueden nombrar con @ sin inventar el nombre. */
export function nombreDeCorreo(correo: string): string | null {
  const partes = correo.split("@")[0].split(/[._-]+/).filter((p) => p.length > 1);
  if (partes.length < 2 || partes.some((p) => !/^[A-Za-zÁÉÍÓÚÑáéíóúñ][a-záéíóúñ]+$/.test(p))) return null;
  return partes.map((p) => p[0].toUpperCase() + p.slice(1).toLowerCase()).join(" ");
}

/**
 * EL TEXTO DE CADA TABLA CON SU PERSONA. Lo que se escribió en «Texto en el correo» manda tal cual. Las personas de
 * «Avisar a» que el texto todavía no nombra se ponen adelante con su @ («@Jessica Prada @Laura Gonzalez …»), así cada
 * tabla sale dirigida a quien le toca aunque no tenga texto escrito.
 */
export function textoSeccion(t: { texto?: string | null; correos?: string[] | null }) {
  const texto = (t.texto ?? "").trim();
  const sinTilde = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const yaDice = sinTilde(texto);
  const faltan = [...new Set((t.correos ?? []).map(nombreDeCorreo).filter((n): n is string => !!n))]
    .filter((n) => !yaDice.includes(sinTilde(n.split(" ")[0])));
  return [faltan.map((n) => `@${n}`).join(" "), texto].filter(Boolean).join(" ");
}

/** El texto del tipo sin sus @menciones («@Darwim Jose Ortiz … favor confirmar…» → «favor confirmar…»): para una
 *  causal con sus propias personas que no tiene texto propio. */
export function sinMenciones(texto: string) {
  return texto.replace(/@\p{Lu}[\p{L}.]*(?:\s+\p{Lu}[\p{L}.]*)*/gu, "").replace(/\s{2,}/g, " ").trim();
}

export type SeccionCorreo = { id: string; tipo: TipoNov; filas: Transito[]; fueraCorreo?: boolean };

/** Las tablas en el orden del maestro, con las de causal propia justo después de su tipo. Sin renglones = no sale. */
/** `conFueraCorreo`: también las de «Sale en el correo: No» (Cerrado, San Andrés…), marcadas `fueraCorreo` (el ojo abierto del Resumen). */
/** ORIGEN BARRANQUILLA (CD Barranquilla: AV03 / AG01): traspasos nuestros. Lo que tenga novedad de TRANSPORTE sale en su
 *  propia tabla al final, «Gestión interna · origen Barranquilla», sin personas a quién avisar: no es de transporte. */
export const ID_INTERNA = "interna-barranquilla";
const nrm = (x: string | null | undefined) => (x ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
export const esOrigenBarranquilla = (f: { cd?: string | null }) => nrm(f.cd) === "barranquilla";

export function seccionesCorreo(tipos: TipoNov[], causales: CausalNov[], todasFilas: Transito[], conFueraCorreo = false): SeccionCorreo[] {
  const out: SeccionCorreo[] = [];
  const deTransporte = new Set(tipos.filter((t) => nrm(t.nombre).includes("transporte")).map((t) => t.id));
  const internas = todasFilas.filter((f) => esOrigenBarranquilla(f) && !!f.tipo_id && deTransporte.has(f.tipo_id));
  const quitadas = new Set(internas);
  const filas = internas.length ? todasFilas.filter((f) => !quitadas.has(f)) : todasFilas;
  for (const t of [...tipos].sort((a, b) => a.orden - b.orden)) {
    if (t.en_correo === false) {                               // «Sale en el correo: No» (p. ej. San Andrés, Cerrado)
      if (conFueraCorreo) out.push({ id: t.id, tipo: { ...t, correos: t.correos ?? [], detalle: t.detalle ?? "entrega" }, filas: filas.filter((f) => f.tipo_id === t.id), fueraCorreo: true });
      continue;
    }
    const base: TipoNov = { ...t, correos: t.correos ?? [], detalle: t.detalle ?? "entrega" };
    const fs = filas.filter((f) => f.tipo_id === t.id);
    const propias = causales.filter((c) => c.tipo_id === t.id && (c.correos ?? []).length > 0).sort((a, b) => a.orden - b.orden);
    /* El renglón es de la causal por su id o, si no, por el NOMBRE de la causal (sin tildes ni mayúsculas): así no se
       escapa uno que quedó con otra causal del mismo nombre (una repetida o una de antes de renombrar). */
    const n = (x: string | null | undefined) => (x ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const deCausal = (f: Transito, c: CausalNov) => f.causal_id === c.id || (!!f.causal && n(f.causal) === n(c.nombre));
    const aparte = (f: Transito) => propias.some((c) => deCausal(f, c));
    out.push({ id: t.id, tipo: base, filas: fs.filter((f) => !aparte(f)) });
    for (const c of propias) {
      out.push({
        id: `${t.id}:${c.id}`,
        tipo: { ...base, id: `${t.id}:${c.id}`, nombre: `${t.nombre} · ${c.nombre}`, correos: c.correos ?? [], texto: (c.texto ?? "").trim() || sinMenciones(t.texto ?? "") },
        filas: fs.filter((f) => deCausal(f, c) && propias.find((x) => deCausal(f, x)) === c),
      });
    }
  }
  const t0 = tipos.find((t) => internas[0] && t.id === internas[0].tipo_id);
  if (internas.length && t0) out.push({
    id: ID_INTERNA,
    tipo: { ...t0, id: ID_INTERNA, nombre: "Gestión interna · origen Barranquilla", correos: [], detalle: t0.detalle ?? "entrega",
      texto: "Traspasos internos de origen Barranquilla: gestión nuestra, no de transporte." },
    filas: internas,
  });
  return out.filter((s) => s.filas.length);
}
