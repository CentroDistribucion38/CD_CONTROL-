import type { Celda, Plano } from "./tipos";

/* EL PLANO GUARDADO VA COMPACTO (por filas y columnas del Excel) y aquí se abre a metros.
   Así el archivo pesa ~55 KB y no 270: cada bloque guarda sus corridas [fila, col_ini, col_fin, altura×2]
   y el piso sus rectángulos [col_ini, col_fin, fila_ini, fila_fin, color]; `xs`/`zs` son los bordes de
   columnas y filas en metros. Lo genera scripts/plano-ag22/generar.py. */
export type PlanoCrudo = {
  version: number; fuente: string; ancho: number; fondo: number;
  xs: number[]; zs: number[]; colores: string[];
  modulos: { id: string; calle: string; num: number; suf: string; color: string; c: number[]; mod?: string; sobre?: number; aprox?: number }[];
  grupos: { color: string; c: number[] }[];
  piso: number[];
  textos: [number, number, string][];
};

export function abrirPlano(p: PlanoCrudo): Plano {
  const { xs, zs } = p;
  const celdas = (c: number[]): Celda[] => {
    const out: Celda[] = [];
    for (let i = 0; i + 3 < c.length; i += 4) {
      const [r, c0, c1, h2] = [c[i], c[i + 1], c[i + 2], c[i + 3]];
      for (let col = c0; col <= c1; col++) out.push([xs[col - 1], zs[r - 1], +(xs[col] - xs[col - 1]).toFixed(2), +(zs[r] - zs[r - 1]).toFixed(2), h2 / 2]);
    }
    return out;
  };
  const piso: Plano["piso"] = [];
  for (let i = 0; i + 4 < p.piso.length; i += 5) {
    const [c0, c1, r0, r1, ci] = [p.piso[i], p.piso[i + 1], p.piso[i + 2], p.piso[i + 3], p.piso[i + 4]];
    piso.push([xs[c0 - 1], zs[r0 - 1], +(xs[c1] - xs[c0 - 1]).toFixed(2), +(zs[r1] - zs[r0 - 1]).toFixed(2), p.colores[ci]]);
  }
  return {
    version: p.version, fuente: p.fuente, ancho: p.ancho, fondo: p.fondo,
    modulos: p.modulos.map((m) => ({ id: m.id, calle: m.calle, num: m.num, suf: m.suf, color: m.color, celdas: celdas(m.c), ...(m.mod ? { mod: m.mod } : {}), ...(m.sobre ? { sobre: true } : {}), ...(m.aprox ? { aprox: true } : {}) })),
    grupos: p.grupos.map((g) => ({ color: g.color, celdas: celdas(g.c) })),
    piso, textos: p.textos,
  };
}
