/**
 * LEER UNA CANTIDAD COMO LA ESCRIBE O LA COPIA LA GENTE: de SAP, de Excel o a mano.
 *
 *   SAP (copiado de la pantalla)  3,520,000   → 3520000     (comas de miles)
 *   SAP con decimales             3,555.200   → 3555.2      (el último signo es el decimal)
 *   Excel / Colombia              1.234.567,5 → 1234567.5
 *   Colombia                      73.872      → 73872       (punto de miles)
 *   a mano                        1,5 · 2.5   → 1.5 · 2.5
 *
 * Regla: si trae coma y punto, el que va de último es el decimal. Si trae el mismo signo varias veces, son miles.
 * Si trae un solo signo seguido de exactamente tres cifras (3,520 · 73.872), son miles —en la ZLTIC las cantidades
 * van en unidades y así las copia SAP—; con otra cantidad de cifras (1,5 · 2.75) es el decimal.
 * Devuelve null si no es un número.
 */
export function leerCantidad(entrada: string): number | null {
  let t = entrada.trim().replace(/[\s ']/g, "");
  if (!t) return null;
  let signo = 1;
  if (/^\(.*\)$/.test(t)) { signo = -1; t = t.slice(1, -1) }          // (150) de Excel contable
  if (t.endsWith("-")) { signo = -signo; t = t.slice(0, -1) }          // 150- como lo muestra SAP
  if (t.startsWith("-")) { signo = -signo; t = t.slice(1) }
  if (!/^[\d.,]+$/.test(t) || !/\d/.test(t)) return null;
  const comas = (t.match(/,/g) ?? []).length, puntos = (t.match(/\./g) ?? []).length;
  let limpio: string;
  if (comas && puntos) {
    const dec = t.lastIndexOf(",") > t.lastIndexOf(".") ? "," : ".";
    const miles = dec === "," ? "." : ",";
    if ((t.match(new RegExp(`\\${dec}`, "g")) ?? []).length > 1) return null;
    limpio = t.split(miles).join("").replace(dec, ".");
  } else if (comas + puntos === 0) {
    limpio = t;
  } else {
    const s = comas ? "," : ".";
    const partes = t.split(s);
    const sonMiles = partes.length > 2 || /^\d{1,3}$/.test(partes[0]) && partes[1].length === 3;
    if (partes.length > 2 && !partes.slice(1).every((p) => p.length === 3)) return null;
    limpio = sonMiles ? partes.join("") : `${partes[0]}.${partes[1]}`;
  }
  const n = Number(limpio);
  return Number.isFinite(n) ? signo * n : null;
}
