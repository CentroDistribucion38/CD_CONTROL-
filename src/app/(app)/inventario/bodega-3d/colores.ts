/* Los colores de la Bodega 3D: los usan la escena y la leyenda, y tienen que ser los mismos. */
export const COLOR_FRANJA: Record<string, string> = {
  vencido: "#7f1d1d", pasado: "#e03131", semana: "#f76707", quince: "#f2a900", mes: "#ffd43b", ok: "#2f9e44", sinfecha: "#adb5bd",
};
export const colorOcupacion = (r: number | null) =>
  r == null ? "#adb5bd" : r > 1.0001 ? "#e03131" : r >= 0.85 ? "#f2a900" : r >= 0.5 ? "#2f9e44" : "#8ce99a";
/** Lo que hay en una zona de sobreocupación (rosado en el layout). */
export const COLOR_SOBRE = "#e64980";
export const colorConteo = (d: number | null) =>
  d == null ? "#868e96" : d <= 1 ? "#2f9e44" : d <= 7 ? "#94c11f" : d <= 14 ? "#f2a900" : "#e03131";
/* Por SKU: una paleta de colores de producto (no arcoíris chillón), siempre el mismo color para el mismo SKU. */
const PALETA = ["#c9861a", "#2b8a9e", "#5c7cfa", "#2f9e44", "#d6336c", "#845ef7", "#e8590c", "#0ca678", "#a07a4a", "#1c7ed6", "#ae3ec9", "#5f8a2b", "#c2255c", "#3b5bdb", "#d9480f", "#087f5b"];
export const colorSku = (sku: string) => {
  let h = 0;
  for (const ch of sku) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETA[h % PALETA.length];
};

/* MIXEO de un lado: un solo SKU (puro), dos, o tres o más. */
export const colorMixeo = (n: number) => (n <= 1 ? "#2f9e44" : n === 2 ? "#f2a900" : "#e03131");
