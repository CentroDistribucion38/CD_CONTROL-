import { llaveDe, type DatoModulo, type MaterialEnModulo, type ModuloPlano } from "./tipos";

/* UNIFICAR: lo que el sistema propone mover para juntar cada SKU, dejar lados puros y liberar espacio.
   Se trabaja por LADO (la ubicación del maestro, p. ej. D24_IZQ). Reglas:
   · Solo se mueve un SKU a un lado que ya tiene ese mismo SKU y espacio libre según la capacidad del maestro
     (así no se mezcla nada nuevo).
   · FEFO a piso: lo que se mueve no puede vencer después de lo que ya hay en el destino. Al ir adelante, lo
     más nuevo taparía lo más viejo y lo dejaría atrapado.
   · Las zonas de sobreocupación (rosado del layout) se vacían primero y nunca reciben.
   · Un lado que recibe no se vacía después, y uno que se vacía no recibe: no hay idas y vueltas.
   · Sin «entre calles», cada movimiento se queda en su calle (menos lo que sale de sobreocupación). */

export type MovUnificar = {
  sku: string;
  nombre: string;
  estibas: number;
  /** La ubicación destino (D24_IZQ) y su módulo del plano (D24). */
  destino: string;
  destinoMod: string;
  /** Cómo queda contra lo que ya hay: «antes» vence antes (va adelante), «igual» mismo vencimiento, «sinfecha». */
  fefo: "antes" | "igual" | "sinfecha";
};

export type PlanUnificar = {
  origen: string;
  origenMod: string;
  calle: string;
  /** vaciar: el lado queda libre; puro: le quedan solo estibas de un SKU. */
  accion: "vaciar" | "puro";
  sobre: boolean;
  /** Capacidad del lado que queda libre (si se vacía y el maestro la tiene). */
  libera: number | null;
  estibas: number;
  movs: MovUnificar[];
};

export type ResumenUnificar = {
  planes: PlanUnificar[];
  vaciar: number;
  puros: number;
  /** Estibas de capacidad que quedan libres (lados vaciados, sin contar sobreocupación). */
  liberadas: number;
  aMover: number;
  movimientos: number;
};

type Puesto = {
  id: string; mod: string; calle: string; sobre: boolean; cap: number | null; est: number;
  mats: Map<string, { nombre: string; est: number; vence: string | null }>;
};

const EPS = 1e-6;

export function planUnificar(modulos: ModuloPlano[], datos: Record<string, DatoModulo>, opc: { entreCalles: boolean }): ResumenUnificar {
  /* LOS PUESTOS: cada lado del maestro; un módulo sin lados es un solo puesto. */
  const P = new Map<string, Puesto>();
  const meter = (id: string, m: ModuloPlano, cap: number | null, est: number, mats: MaterialEnModulo[]) => {
    if (est <= EPS || P.has(id)) return;
    const mm = new Map<string, { nombre: string; est: number; vence: string | null }>();
    for (const x of mats) {
      if (x.estibas <= EPS) continue;
      const y = mm.get(x.sku);
      if (y) { y.est += x.estibas; if (x.vence && (!y.vence || x.vence < y.vence)) y.vence = x.vence }
      else mm.set(x.sku, { nombre: x.nombre, est: x.estibas, vence: x.vence });
    }
    if (mm.size) P.set(id, { id, mod: m.id, calle: m.calle, sobre: !!m.sobre, cap: cap && cap > 0 ? cap : null, est, mats: mm });
  };
  for (const m of modulos) {
    const d = datos[llaveDe(m) ?? ""];
    if (!d || d.estibas <= EPS) continue;
    if (d.lados.length) for (const l of d.lados) meter(l.ubicacion, m, l.capacidad, l.estibas, l.materiales);
    else meter(d.ubicaciones[0] ?? m.id, m, d.capacidad, d.estibas, d.materiales);
  }

  const libre = (p: Puesto) => (p.cap ?? 0) - p.est;
  const vaciados = new Set<string>(), destinos = new Set<string>();
  const planes: PlanUnificar[] = [];
  /* Primero lo que está en sobreocupación; después de lo más pequeño a lo más grande (los restos se juntan con lo grande). */
  const orden = [...P.values()].sort((a, b) => Number(b.sobre) - Number(a.sobre) || a.est - b.est);

  for (const o of orden) {
    if (destinos.has(o.id) || o.est <= EPS) continue;
    const ubicar = (mats: [string, { nombre: string; est: number; vence: string | null }][]) => {
      const reserva = new Map<string, number>(), out: MovUnificar[] = [];
      for (const [sku, x] of mats) {
        let mejor: { d: Puesto; s: [number, number, number] } | null = null;
        for (const d of P.values()) {
          if (d.id === o.id || vaciados.has(d.id) || d.sobre || d.cap == null) continue;
          const ya = d.mats.get(sku);
          if (!ya) continue;
          if (!opc.entreCalles && !o.sobre && d.calle !== o.calle) continue;
          if (x.vence && ya.vence && x.vence > ya.vence) continue;           // taparía un lote más viejo
          const f = libre(d) - (reserva.get(d.id) ?? 0);
          if (f + EPS < x.est) continue;
          const s: [number, number, number] = [d.calle === o.calle ? 0 : 1, -ya.est, f - x.est];
          if (!mejor || s[0] < mejor.s[0] || (s[0] === mejor.s[0] && (s[1] < mejor.s[1] || (s[1] === mejor.s[1] && s[2] < mejor.s[2])))) mejor = { d, s };
        }
        if (!mejor) return null;
        const ya = mejor.d.mats.get(sku)!;
        reserva.set(mejor.d.id, (reserva.get(mejor.d.id) ?? 0) + x.est);
        out.push({ sku, nombre: x.nombre, estibas: x.est, destino: mejor.d.id, destinoMod: mejor.d.mod,
          fefo: !x.vence || !ya.vence ? "sinfecha" : x.vence < ya.vence ? "antes" : "igual" });
      }
      return out;
    };
    const mats = [...o.mats].sort((a, b) => a[1].est - b[1].est);
    let accion: PlanUnificar["accion"] = "vaciar";
    let movs = ubicar(mats);
    if (!movs && mats.length > 1) { accion = "puro"; movs = ubicar(mats.slice(0, -1)) }
    if (!movs || !movs.length) continue;
    for (const mv of movs) {
      const d = P.get(mv.destino)!;
      d.est += mv.estibas; d.mats.get(mv.sku)!.est += mv.estibas; destinos.add(d.id);
      o.est -= mv.estibas; o.mats.delete(mv.sku);
    }
    if (accion === "vaciar") vaciados.add(o.id);
    planes.push({ origen: o.id, origenMod: o.mod, calle: o.calle, accion, sobre: o.sobre, libera: accion === "vaciar" && !o.sobre ? o.cap : null,
      estibas: movs.reduce((s, x) => s + x.estibas, 0), movs });
  }

  /* LO QUE MÁS RINDE ARRIBA: sobreocupación, luego lo que más libera por estiba movida, luego dejar puro. */
  const rinde = (p: PlanUnificar) => (p.libera ?? 0) / Math.max(p.estibas, 0.5);
  planes.sort((a, b) => Number(b.sobre) - Number(a.sobre) || Number(a.accion === "puro") - Number(b.accion === "puro") || rinde(b) - rinde(a));
  return {
    planes,
    vaciar: planes.filter((p) => p.accion === "vaciar").length,
    puros: planes.filter((p) => p.accion === "puro").length,
    liberadas: planes.reduce((s, p) => s + (p.libera ?? 0), 0),
    aMover: planes.reduce((s, p) => s + p.estibas, 0),
    movimientos: planes.reduce((s, p) => s + p.movs.length, 0),
  };
}
