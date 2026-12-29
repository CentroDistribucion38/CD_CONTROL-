/**
 * TRÁNSITOS · NOVEDADES · LAS CUENTAS DEL TABLERO (sin nada de servidor: sirven en el navegador).
 */

export type FilaHist = {
  id: number; entrega: string; pos: string; material: string | null; descripcion: string | null; factura: string | null;
  alm_origen: string | null; origen: string | null; placa: string | null; cantidad: number | null; cantidad_real: number | null;
  diferencia: number | null; tipo: string | null; causal: string | null; observacion: string | null;
  f_entrada: string | null; h_entrada: string | null; fecha_sm: string | null; manual: boolean;
  primera_vez: string; visto_en: string; cerrada_en: string | null; cierre: string | null; correo_en: string | null; verificador: string | null;
};

/* ============================== LAS CUENTAS (sirven en el navegador y en el servidor) ============================== */

const DIA = 86_400_000;
/** Cuándo entró el camión (hora Colombia); si no se sabe, cuándo salió por primera vez en Novedades. */
export function entradaMs(f: FilaHist): number {
  if (f.f_entrada) return Date.parse(`${f.f_entrada}T${(f.h_entrada ?? "00:00").slice(0, 5)}:00-05:00`);
  return Date.parse(f.primera_vez);
}
/** El día (aaaa-mm-dd, Colombia) con que se filtra el período. */
export const diaDe = (f: FilaHist) => new Date(entradaMs(f) - 5 * 3_600_000).toISOString().slice(0, 10);
export const diasCierre = (f: FilaHist) => (f.cerrada_en ? Math.max(0, (Date.parse(f.cerrada_en) - entradaMs(f)) / DIA) : null);
export const diasCorreo = (f: FilaHist) => (f.correo_en ? Math.max(0, (Date.parse(f.correo_en) - entradaMs(f)) / DIA) : null);
export const edad = (f: FilaHist, ahora: number) => Math.max(0, (ahora - entradaMs(f)) / DIA);
export const origenDe = (f: FilaHist) => (f.origen ?? f.alm_origen ?? "").trim() || "Sin origen";
export const causalDe = (f: FilaHist) => (f.causal ? f.causal : f.tipo ?? "Sin causal");
const prom = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export type Barra = { nombre: string; valor: number; nota?: string };
/** Ordena de mayor a menor y deja a lo sumo `max` barras (el resto se junta en «Otros», siempre al final). */
export function pareto(m: Map<string, number>, max = 10, notas?: Map<string, string>): Barra[] {
  const xs = [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"));
  const top = xs.slice(0, max).map(([nombre, valor]) => ({ nombre, valor, nota: notas?.get(nombre) }));
  const resto = xs.slice(max).reduce((a, [, v]) => a + v, 0);
  return resto ? [...top, { nombre: `Otros (${xs.length - max})`, valor: resto }] : top;
}

export type FilaRanking = {
  origen: string; entregas: number; renglones: number; conDif: number; faltante: number; sobrante: number;
  abiertas: number; diasCierre: number | null; diasCorreo: number | null;
};

export function cuentas(filas: FilaHist[], ahora: number) {
  const cuenta = (llave: (f: FilaHist) => string) => { const m = new Map<string, number>(); for (const f of filas) m.set(llave(f), (m.get(llave(f)) ?? 0) + 1); return m };
  const porOrigen = new Map<string, FilaHist[]>();
  for (const f of filas) porOrigen.set(origenDe(f), [...(porOrigen.get(origenDe(f)) ?? []), f]);

  const ranking: FilaRanking[] = [...porOrigen].map(([origen, fs]) => ({
    origen, entregas: new Set(fs.map((f) => f.entrega)).size, renglones: fs.length,
    conDif: fs.filter((f) => (f.diferencia ?? 0) !== 0).length,
    faltante: fs.reduce((a, f) => a + Math.max(0, -(f.diferencia ?? 0)), 0),
    sobrante: fs.reduce((a, f) => a + Math.max(0, f.diferencia ?? 0), 0),
    abiertas: fs.filter((f) => !f.cerrada_en).length,
    diasCierre: prom(fs.map(diasCierre).filter((x): x is number => x != null)),
    diasCorreo: prom(fs.map(diasCorreo).filter((x): x is number => x != null)),
  })).sort((a, b) => b.entregas - a.entregas || b.renglones - a.renglones || a.origen.localeCompare(b.origen, "es"));

  /* Materiales: el código como nombre y la descripción como nota. */
  const notasMat = new Map<string, string>();
  for (const f of filas) if (f.material && !notasMat.has(f.material)) notasMat.set(f.material, f.descripcion ?? "");

  /* Tiempo para cerrar por origen (solo lo cerrado) y edad de lo abierto. */
  const tiempo: Barra[] = ranking.filter((r) => r.diasCierre != null)
    .map((r) => ({ nombre: r.origen, valor: Math.round((r.diasCierre ?? 0) * 10) / 10, nota: `${porOrigen.get(r.origen)!.filter((f) => f.cerrada_en).length} cerradas` }))
    .sort((a, b) => b.valor - a.valor);

  /* Semana a semana (lunes de la semana de entrada), las últimas 12. */
  const semana = new Map<string, number>();
  for (const f of filas) {
    const d = new Date(`${diaDe(f)}T12:00:00Z`); const lunes = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DIA);
    const k = lunes.toISOString().slice(0, 10); semana.set(k, (semana.get(k) ?? 0) + 1);
  }
  const semanas = [...semana].sort((a, b) => a[0].localeCompare(b[0])).slice(-12).map(([k, v]) => ({ nombre: `${k.slice(8, 10)}/${k.slice(5, 7)}`, valor: v }));

  const cerradas = filas.filter((f) => f.cerrada_en);
  return {
    renglones: filas.length,
    entregas: new Set(filas.map((f) => f.entrega)).size,
    conDif: filas.filter((f) => (f.diferencia ?? 0) !== 0).length,
    abiertas: filas.length - cerradas.length,
    cerradas: cerradas.length,
    diasCierre: prom(cerradas.map(diasCierre).filter((x): x is number => x != null)),
    diasCorreo: prom(filas.map(diasCorreo).filter((x): x is number => x != null)),
    edadAbiertas: prom(filas.filter((f) => !f.cerrada_en).map((f) => edad(f, ahora))),
    ranking,
    /* POR ORIGEN SE CUENTAN DOCUMENTOS (entregas), no renglones: «debe ser origen por número de documento». */
    origen: pareto(new Map([...porOrigen].map(([o, fs]) => [o, new Set(fs.map((f) => f.entrega)).size])), 10),
    causal: pareto(cuenta(causalDe), 10),
    material: pareto(cuenta((f) => f.material ?? "—"), 8, notasMat),
    tiempo,
    semanas,
  };
}
export type Cuentas = ReturnType<typeof cuentas>;
