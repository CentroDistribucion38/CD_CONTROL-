/**
 * TRÁNSITOS · CRUCE ZEXI · ¿LA DIFERENCIA LA EXPLICA UN MOVIMIENTO DEL DÍA (MB51)?
 *
 * La ZLTIC y la ZEXI se bajan una después de la otra. Si en ese rato alguien contabiliza un movimiento en el almacén
 * de tránsito (un Z11 que recibe una entrega y la saca del AG40, un 101 que la mete…), una de las dos ya lo trae y la
 * otra no: la diferencia del cruce es exactamente ese movimiento.
 *
 * Con la MB51 del día se busca, por material, el movimiento (o la combinación más corta de movimientos, hasta 5) del
 * almacén de tránsito cuya cantidad, con su signo, da la diferencia. Si la ZEXI se bajó DESPUÉS de la ZLTIC, lo que
 * entra al AG40 en ese rato suma a la diferencia (ZEXI − ZLTIC) y lo que sale resta; si fue al revés, al contrario.
 * SOLO se miran los movimientos del RANGO DE HORAS que pone quien bajó las transacciones (desde que empezó a bajar la
 * ZLTIC hasta que bajó la ZEXI): fuera de ese rato una cantidad igual es casualidad, no la causa. Sin rango, todo el
 * día. Es puro: recibe el cruce y los movimientos y devuelve la observación de cada uno.
 */

export type MovDia = {
  documento: string; posicion: string; material: string; texto: string; cantidad: number; um: string;
  almacen: string; centro: string; clase: string; referencia: string; usuario: string; hora: string | null;
};
/** Un documento de material de un material: la suma con signo de sus posiciones en el almacén de tránsito. */
export type MovGrupo = { documento: string; clase: string; referencia: string; hora: string | null; usuario: string; cantidad: number };
export type Explicacion = {
  /** true = la diferencia es exactamente la suma de `movs`. */
  cuadra: boolean;
  movs: MovGrupo[];
  /** Movimientos del día de ese material en el almacén de tránsito (para mirarlos si no cuadra). */
  delDia: MovGrupo[];
  /** La observación lista para la tabla y el Excel: los documentos, que son la referencia. */
  texto: string;
};
export type Ventana = { desde: string; hasta: string } | null;

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3, signDisplay: "exceptZero" });
const igual = (a: number, b: number) => Math.abs(a - b) < 0.0005;
const corta = (h: string | null) => (h ? h.slice(0, 5) : "sin hora");

/** «Z11 doc 6372647420 · ref 2884390258 · 09:33 · −1.080» */
export function textoMov(m: MovGrupo): string {
  return `${m.clase || "mov."} doc ${m.documento}${m.referencia ? ` · ref ${m.referencia}` : ""} · ${corta(m.hora)} · ${nf.format(m.cantidad)}`;
}

/** La hora de Colombia («09:35:40») de una marca de tiempo; null si no es de `dia`. */
export function horaDelDia(ts: string | null | undefined, dia: string): string | null {
  if (!ts) return null;
  const d = new Date(ts);
  const f = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota" }).format(d);
  if (f !== dia) return null;
  return new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(d);
}
const restar = (h: string, min: number) => {
  const [a, b, c] = h.split(":").map(Number);
  const s = Math.max(0, a * 3600 + b * 60 + (c || 0) - min * 60);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
};
/** El rango que se PROPONE (quien bajó las transacciones lo corrige): 30 min antes de la primera carga hasta la segunda. */
export function ventanaDe(zltic: string | null | undefined, zexi: string | null | undefined, dia: string): Ventana {
  const a = horaDelDia(zltic, dia), b = horaDelDia(zexi, dia);
  if (!a || !b) return null;
  const [pri, seg] = a <= b ? [a, b] : [b, a];
  return { desde: restar(pri, 30).slice(0, 5), hasta: seg.slice(0, 5) };
}

/** La combinación más corta (hasta `max` movimientos) cuya suma da `objetivo`; prefiere los más recientes. */
function buscar(c: MovGrupo[], objetivo: number, max: number): MovGrupo[] | null {
  const n = Math.min(c.length, 30);
  for (let k = 1; k <= Math.min(max, n); k++) {
    const idx: number[] = [];
    const ir = (desde: number, suma: number): boolean => {
      if (idx.length === k) return igual(suma, objetivo);
      for (let i = desde; i <= n - (k - idx.length); i++) {
        idx.push(i);
        if (ir(i + 1, suma + c[i].cantidad)) return true;
        idx.pop();
      }
      return false;
    };
    if (ir(0, 0)) return idx.map((i) => c[i]);
  }
  return null;
}

/**
 * Por cada material con diferencia: los movimientos que la explican.
 * @param almacenes los almacenes de tránsito (los de la ZEXI); vacío = todos los de la MB51.
 * @param zexiDespues true si la ZEXI se bajó después de la ZLTIC (lo normal).
 */
export function explicarConMb51(
  difs: { material: string; diferencia: number }[], movs: MovDia[], almacenes: string[], ventana: Ventana, zexiDespues: boolean,
): Map<string, Explicacion> {
  const alm = new Set(almacenes.map((a) => a.trim().toUpperCase()).filter(Boolean));
  const deTransito = movs.filter((m) => !alm.size || alm.has(m.almacen.trim().toUpperCase()));
  /* Si la MB51 no trae signos (todo positivo), se compara sin signo. */
  const conSigno = deTransito.some((m) => m.cantidad < 0);

  const porMaterial = new Map<string, Map<string, MovGrupo>>();
  for (const m of deTransito) {
    const g = porMaterial.get(m.material) ?? new Map<string, MovGrupo>();
    const llave = `${m.documento}|${m.clase}`;
    const x = g.get(llave) ?? { documento: m.documento, clase: m.clase, referencia: m.referencia, hora: m.hora, usuario: m.usuario, cantidad: 0 };
    x.cantidad += conSigno ? (zexiDespues ? m.cantidad : -m.cantidad) : Math.abs(m.cantidad);
    if (!x.referencia && m.referencia) x.referencia = m.referencia;
    g.set(llave, x);
    porMaterial.set(m.material, g);
  }

  const out = new Map<string, Explicacion>();
  for (const d of difs) {
    if (igual(d.diferencia, 0)) continue;
    const delDia = [...(porMaterial.get(d.material)?.values() ?? [])].filter((x) => !igual(x.cantidad, 0))
      .sort((a, b) => (b.hora ?? "").localeCompare(a.hora ?? ""));
    if (!delDia.length) { out.set(d.material, { cuadra: false, movs: [], delDia, texto: "Sin movimientos de hoy en la MB51 para este material." }); continue }
    const objetivo = conSigno ? d.diferencia : Math.abs(d.diferencia);
    const enVentana = ventana ? delDia.filter((x) => x.hora && x.hora.slice(0, 5) >= ventana.desde.slice(0, 5) && x.hora.slice(0, 5) <= ventana.hasta.slice(0, 5)) : delDia;
    if (!enVentana.length) {
      out.set(d.material, { cuadra: false, movs: [], delDia, texto: `Sin movimientos entre ${ventana?.desde.slice(0, 5)} y ${ventana?.hasta.slice(0, 5)} (hoy tiene ${delDia.length}).` });
      continue;
    }
    const hallado = buscar(enVentana, objetivo, 5);
    if (hallado) {
      out.set(d.material, { cuadra: true, movs: hallado, delDia, texto: hallado.map(textoMov).join(" + ") });
    } else {
      const base = enVentana;
      const suma = base.reduce((a, x) => a + x.cantidad, 0);
      out.set(d.material, {
        cuadra: false, movs: [], delDia,
        texto: `No cuadra: ${base.length} ${base.length === 1 ? "movimiento" : "movimientos"}${ventana ? ` entre ${ventana.desde.slice(0, 5)} y ${ventana.hasta.slice(0, 5)}` : " de hoy"} (suman ${nf.format(suma)}): ${base.slice(0, 4).map(textoMov).join("; ")}${base.length > 4 ? "…" : ""}`,
      });
    }
  }
  return out;
}

/**
 * Los materiales del cruce que CUADRAN CON LA MB51 (con su explicación): para que el correo, el Excel y la pantalla
 * los cuenten como «CUADRA». Mismo cálculo que el Cruce ZEXI: almacenes de la ZEXI, el rango de horas guardado y si
 * la ZEXI se cargó después de la ZLTIC.
 */
export function cuadranConMb51(
  cruce: { material: string; diferencia: number; almacen: string | null }[],
  mb51: { movs: MovDia[]; rango: { desde: string; hasta: string } | null },
  zexiTs: string | null | undefined, zlticTs: string | null | undefined,
): Map<string, Explicacion> {
  if (!mb51.movs.length) return new Map();
  const almacenes = [...new Set(cruce.map((c) => c.almacen).filter(Boolean) as string[])];
  const zexiDespues = !zexiTs || !zlticTs || zexiTs >= zlticTs;
  const ex = explicarConMb51(cruce.filter((c) => c.diferencia !== 0).map((c) => ({ material: c.material, diferencia: c.diferencia })),
    mb51.movs, almacenes, mb51.rango, zexiDespues);
  return new Map([...ex].filter(([, e]) => e.cuadra));
}
