import { franja, peor } from "../riesgo";
import { llave, type DatoModulo, type FotoBodega, type LadoModulo, type MaterialEnModulo } from "./tipos";

/* Suma la foto (un renglón por material y ubicación) por módulo del maestro. Va aparte del servidor para poder probarla sola. */
export type Fila = {
  conteo: string; t_recorrido: string; ubicacion_id: string; ubicacion: string | null; calle: string | null; modulo: string | null;
  codigo: string; material: string; tipo_material: string; familia: string | null;
  estibas_eq: number | string | null; total_cajas: number | string | null;
  vencimiento: string | null; dias_para_vencer: number | null; dias_para_salir: number | null;
  averia: boolean; pnc: boolean; conto: string | null; contado_en: string | null;
  lado?: string | null;
};

type Ubi = { id: string; bodega_id: string; clave: string; calle: string | null; modulo: string | null; lado?: string | null; capacidad: number | null; familia: string | null };

/** NO SON DE LA AG22: EXPORTACIÓN (AG17), BTS (AG16), FÁBRICA (AG18) y CARNAVAL (AG07) son almacenes aparte aunque se cuenten en el
    mismo recorrido; no van en la Bodega 3D ni en «fuera del plano». */
const OTRO_ALMACEN = /^(EXPORTACI[OÓ]N|BTS|F[AÁ]BRICA|CARNAVAL)/i;

/** El lado de una ubicación: la columna `lado` del maestro o, si no la tiene, el final de la clave (E10_DER). */
const ladoDe = (lado: string | null | undefined, clave: string | null | undefined): "IZQ" | "DER" | null => {
  const x = (lado ?? "").toUpperCase().trim() || (/_(IZQ|DER)$/i.exec(clave ?? "")?.[1] ?? "").toUpperCase();
  return x === "IZQ" || x === "DER" ? x : null;
};

/** Sumar un renglón a la lista de materiales (la del módulo o la de un lado). */
function sumar(lista: MaterialEnModulo[], l: Fila, est: number, cj: number) {
  const fr = l.tipo_material === "ENVASE" ? "sinfecha" : franja(l);
  let mat = lista.find((x) => x.sku === l.codigo);
  if (!mat) {
    mat = { sku: l.codigo, nombre: l.material, tipo: l.tipo_material, familia: l.familia, estibas: 0, cajas: 0,
      franja: fr, vence: null, diasSalir: null, averia: false, pnc: false };
    lista.push(mat);
  }
  mat.estibas += est; mat.cajas += cj;
  mat.franja = peor(mat.franja, fr);
  const v = l.vencimiento ? l.vencimiento.slice(0, 10) : null;
  if (v && (!mat.vence || v < mat.vence)) mat.vence = v;
  if (l.dias_para_salir != null && (mat.diasSalir == null || l.dias_para_salir < mat.diasSalir)) mat.diasSalir = l.dias_para_salir;
  mat.averia ||= !!l.averia; mat.pnc ||= !!l.pnc;
}
const ordenar = (xs: MaterialEnModulo[]) => {
  /* Primero lo que debe salir primero (FEFO), y lo grande antes que lo chico. */
  xs.sort((a, b) => (a.diasSalir ?? 9e9) - (b.diasSalir ?? 9e9) || b.estibas - a.estibas);
  for (const x of xs) x.estibas = Math.round(x.estibas * 10) / 10;
};
const num = (x: unknown) => { const n = Number(x); return Number.isFinite(n) ? n : 0 };

export function armarFoto(filas: Fila[], ubicaciones: Ubi[], bodega: { id: string; codigo: string } | null): FotoBodega {
  /* EL ESQUELETO: todos los módulos del maestro de esta bodega, aunque estén vacíos. Un módulo vacío también es un dato. */
  const modulos: Record<string, DatoModulo> = {};
  const deUbi = new Map<string, string>();     // ubicación id → llave
  const ladoUbi = new Map<string, LadoModulo>(); // ubicación id → su lado
  for (const u of ubicaciones) {
    if (bodega && u.bodega_id !== bodega.id) continue;
    if (OTRO_ALMACEN.test(u.calle ?? "") || OTRO_ALMACEN.test(u.clave)) continue;
    const k = llave(u.calle, u.modulo);
    if (!k) continue;
    deUbi.set(u.id, k);
    const d = modulos[k] ?? (modulos[k] = {
      clave: k, ubicaciones: [], capacidad: null, familiaMaestro: u.familia ?? null,
      estibas: 0, cajas: 0, materiales: [], lados: [], contado: null, quien: null, dias: null,
    });
    d.ubicaciones.push(u.clave);
    const ld = ladoDe(u.lado, u.clave);
    if (ld) {
      const x = d.lados.find((y) => y.lado === ld) ?? (d.lados.push({ lado: ld, ubicacion: u.clave, capacidad: null, estibas: 0, materiales: [] }), d.lados[d.lados.length - 1]);
      if (u.capacidad != null && Number(u.capacidad) > 0) x.capacidad = (x.capacidad ?? 0) + Number(u.capacidad);
      ladoUbi.set(u.id, x);
    }
    if (u.capacidad != null && Number(u.capacidad) > 0) d.capacidad = (d.capacidad ?? 0) + Number(u.capacidad);
    if (!d.familiaMaestro && u.familia) d.familiaMaestro = u.familia;
  }

  /* LO CONTADO, encima. Lo que no cae en un módulo (FÁBRICA, BAHÍA, CARPA…) se junta por calle para decirlo aparte. */
  const fuera = new Map<string, { calle: string; estibas: number; cajas: number; ubis: Set<string> }>();
  const recorridos = new Set<string>();
  let desde: string | null = null, hasta: string | null = null;
  for (const l of filas) {
    if (OTRO_ALMACEN.test(l.calle ?? "") || OTRO_ALMACEN.test(l.ubicacion ?? "")) continue;
    const t = l.t_recorrido?.slice(0, 10) ?? null;
    if (t) { if (!desde || t < desde) desde = t; if (!hasta || t > hasta) hasta = t }
    recorridos.add(l.conteo);
    const k = deUbi.get(l.ubicacion_id) ?? llave(l.calle, l.modulo);
    const est = num(l.estibas_eq), cj = num(l.total_cajas);
    const d = k ? modulos[k] : undefined;
    if (!d) {
      const c = (l.calle ?? l.ubicacion ?? "Sin ubicación").toUpperCase();
      const f = fuera.get(c) ?? fuera.set(c, { calle: c, estibas: 0, cajas: 0, ubis: new Set() }).get(c)!;
      f.estibas += est; f.cajas += cj; f.ubis.add(l.ubicacion ?? c);
      continue;
    }
    d.estibas += est; d.cajas += cj;
    sumar(d.materiales, l, est, cj);
    const ld = ladoUbi.get(l.ubicacion_id);
    if (ld) { ld.estibas += est; sumar(ld.materiales, l, est, cj) }
    const cuando = l.contado_en ?? l.t_recorrido ?? null;
    if (cuando && (!d.contado || cuando > d.contado)) { d.contado = cuando; d.quien = l.conto ?? null }
  }

  const hoy = Date.now();
  for (const d of Object.values(modulos)) {
    d.dias = d.contado ? Math.max(0, Math.floor((hoy - Date.parse(d.contado)) / 86_400_000)) : null;
    ordenar(d.materiales);
    d.estibas = Math.round(d.estibas * 10) / 10;
    d.lados.sort((a, b) => (a.lado === "IZQ" ? 0 : 1) - (b.lado === "IZQ" ? 0 : 1));
    for (const x of d.lados) { ordenar(x.materiales); x.estibas = Math.round(x.estibas * 10) / 10 }
  }

  return {
    bodega: bodega?.codigo ?? null, desde, hasta, recorridos: recorridos.size, modulos, falta: false,
    fuera: [...fuera.values()].map((f) => ({ calle: f.calle, estibas: Math.round(f.estibas * 10) / 10, cajas: Math.round(f.cajas), ubicaciones: f.ubis.size }))
      .sort((a, b) => b.estibas - a.estibas),
  };
}
