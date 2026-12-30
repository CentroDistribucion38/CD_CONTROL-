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
  /** La fecha del movimiento (la MB51 de Cargar trae días atrás; la del día no la necesita). */
  fecha?: string | null;
};
/** Para la regla POR ENTREGA: lo que trae la ZLTIC por entrega y material, y los movimientos del AG40 de la MB51 de Cargar. */
export type Ag40Entregas = { zltic: { entrega: string; material: string; cantidad: number }[]; movs: MovDia[] };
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
  /** Cuadró POR ENTREGA (sin importar la hora): una línea por entrega, para la pantalla. */
  lineas?: string[];
  /** La primera línea es un título (el corte por hora), no un movimiento. */
  cabecera?: boolean;
  /** No cuadró solo, pero hay entregas que PODRÍAN ser (varias dan la misma cantidad): para revisarlas a mano. */
  posibles?: string[];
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
        texto: `No cuadra: ${base.length} ${base.length === 1 ? "movimiento" : "movimientos"}${ventana ? ` entre ${ventana.desde.slice(0, 5)} y ${ventana.hasta.slice(0, 5)}` : " de hoy"} (suman ${nf.format(suma)}) y ninguna combinación da la diferencia.`,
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
  mb51: { movs: MovDia[]; rango: { desde: string; hasta: string } | null; ag40?: Ag40Entregas | null },
  zexiTs: string | null | undefined, zlticTs: string | null | undefined,
): Map<string, Explicacion> {
  const almacenes = [...new Set(cruce.map((c) => c.almacen).filter(Boolean) as string[])];
  const difs = cruce.filter((c) => c.diferencia !== 0).map((c) => ({ material: c.material, diferencia: c.diferencia }));
  const zexiDespues = !zexiTs || !zlticTs || zexiTs >= zlticTs;
  const ex = mb51.movs.length ? explicarConMb51(difs, mb51.movs, almacenes, mb51.rango, zexiDespues) : new Map<string, Explicacion>();
  return new Map([...unirExplicaciones(ex, mb51.ag40 ? explicarPorEntrega(difs, mb51.ag40, mb51.movs, almacenes) : new Map())].filter(([, e]) => e.cuadra));
}

/** Lo que cuadra por hora (MB51 del día) manda; lo que no, se completa con lo que cuadra por entrega. */
export function unirExplicaciones(porHora: Map<string, Explicacion>, porEntrega: Map<string, Explicacion>): Map<string, Explicacion> {
  const out = new Map(porHora);
  for (const [m, e] of porEntrega) {
    const h = out.get(m);
    if (h?.cuadra) continue;
    if (e.cuadra) out.set(m, e);
    else if (e.posibles?.length) out.set(m, h ? { ...h, posibles: e.posibles } : e);
  }
  return out;
}

/** Un movimiento sin importar el signo ni la posición: para no contarlo dos veces entre la MB51 de Cargar y la del día. */
export const llaveMov = (m: { documento: string; material: string; clase: string; cantidad: number }) =>
  `${m.documento}|${m.material}|${m.clase}|${Math.abs(m.cantidad)}`;

const dm = (f: string | null | undefined) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "");
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });

/**
 * CUADRA POR ENTREGA, SIN MIRAR LA HORA — la revisión que se hacía a mano:
 *
 *  · ZEXI tiene MÁS que la ZLTIC: se busca en la MB51 una entrega que ENTRÓ al almacén de tránsito (101) y NO HA SALIDO
 *    (sin Z11/102), y que la ZLTIC no trae. Esa mercancía está en el AG40 aunque la ZLTIC no la cuente.
 *  · ZLTIC tiene MÁS que la ZEXI: se busca una entrega que la ZLTIC todavía trae pero que en la MB51 YA SALIÓ del almacén
 *    de tránsito (Z11/102). SAP ya no la tiene ahí; la ZLTIC va atrasada.
 *
 * Si una entrega (o la combinación más corta, hasta 5) da EXACTAMENTE la diferencia del material, el material CUADRA y
 * la observación dice qué entrega fue y por qué. Usa la MB51 de Cargar (días atrás) y la del día, sin repetir movimientos.
 *
 * OJO CON «SIGUE EN EL AG40»: «sin Z11» solo es cierto si la MB51 trae las salidas de esos días. Por eso ahí solo cuadra
 * si UNA SOLA entrega da la diferencia; si varias dan la misma cantidad no se escoge ninguna a ciegas: salen como
 * POSIBLES para revisarlas. «Ya salió» sí es seguro (la salida está en la MB51 y la ZLTIC la sigue trayendo).
 */
export function explicarPorEntrega(
  difs: { material: string; diferencia: number }[], ag40: Ag40Entregas, movsDia: MovDia[], almacenes: string[],
): Map<string, Explicacion> {
  const alm = new Set((almacenes.length ? almacenes : ["AG40"]).map((a) => a.trim().toUpperCase()));
  /* Cada fila de la MB51 de Cargar cuenta (una MB51 sin «Posición» trae varias líneas del mismo documento, una por
     lote). De la MB51 del día se salta lo que ya está en la de Cargar (mismo documento, material, clase y cantidad). */
  const enCargar = new Set(ag40.movs.map(llaveMov));
  /* material → entrega → { neto en tránsito, entró, salió, fecha y clase de la última salida y de la entrada } */
  type Paso = { neto: number; entro: number; salio: number; f101: string; fSal: string; hSal: string; clSal: string; docSal: string };
  const pasos = new Map<string, Map<string, Paso>>();
  /* Los movimientos de HOY con hora, en orden: para el corte por hora (ver abajo). */
  const hoyF = movsDia.find((x) => x.fecha)?.fecha ?? null;
  type Ev = { h: string; q: number; ent: string; cl: string; doc: string };
  const eventos = new Map<string, Ev[]>();
  for (const m of [...ag40.movs, ...movsDia.filter((x) => !enCargar.has(llaveMov(x)))]) {
    if (!m.referencia || !alm.has((m.almacen ?? "").trim().toUpperCase())) continue;
    if (hoyF && m.hora && (m.fecha ?? hoyF) === hoyF) eventos.set(m.material, [...(eventos.get(m.material) ?? []), { h: m.hora, q: m.cantidad, ent: m.referencia, cl: m.clase, doc: m.documento }]);
    const pm = pasos.get(m.material) ?? new Map<string, Paso>();
    const p = pm.get(m.referencia) ?? { neto: 0, entro: 0, salio: 0, f101: "", fSal: "", hSal: "", clSal: "", docSal: "" };
    p.neto += m.cantidad;
    if (m.cantidad > 0) { p.entro += m.cantidad; if (!p.f101 || (m.fecha ?? "") < p.f101) p.f101 = m.fecha ?? "" }
    else if (m.cantidad < 0) {
      p.salio -= m.cantidad;
      if ((m.fecha ?? "") + (m.hora ?? "") >= p.fSal + p.hSal) { p.fSal = m.fecha ?? ""; p.hSal = m.hora ?? ""; p.clSal = m.clase; p.docSal = m.documento }
    }
    pm.set(m.referencia, p);
    pasos.set(m.material, pm);
  }
  const zl = new Map<string, number>();
  for (const z of ag40.zltic) zl.set(`${z.entrega}|${z.material}`, (zl.get(`${z.entrega}|${z.material}`) ?? 0) + z.cantidad);

  const out = new Map<string, Explicacion>();
  for (const d of difs) {
    if (igual(d.diferencia, 0)) continue;
    const pm = pasos.get(d.material);
    if (!pm) continue;
    type Cand = MovGrupo & { linea: string; corta: string };
    const cands: Cand[] = [];
    for (const [ent, p] of pm) {
      const enZltic = zl.get(`${ent}|${d.material}`) ?? 0;
      if (d.diferencia > 0 && enZltic === 0 && p.neto > 0 && igual(p.salio, 0)) {
        cands.push({ documento: "", clase: "101", referencia: ent, hora: null, usuario: "", cantidad: p.neto,
          linea: `Ref. ${ent} · en el AG40${p.f101 ? ` desde el ${dm(p.f101)}` : ""} (101, sin Z11) · la ZLTIC no la trae · +${nf0.format(p.neto)}`,
          corta: `${ent} · 101${p.f101 ? ` del ${dm(p.f101)}` : ""} · ${nf0.format(p.neto)}` });
      } else if (d.diferencia < 0 && enZltic > 0 && p.salio > 0 && p.neto <= 0.0005) {
        cands.push({ documento: p.docSal, clase: p.clSal, referencia: ent, hora: p.hSal || null, usuario: "", cantidad: -enZltic,
          linea: `${p.clSal || "Salida"} doc ${p.docSal || "—"} · ref ${ent} · ${p.fSal && p.fSal !== hoyF ? `${dm(p.fSal)} ` : ""}${p.hSal ? p.hSal.slice(0, 5) : "sin hora"} · −${nf0.format(enZltic)} (la ZLTIC aún la trae)`, corta: ent });
      }
    }
    /* EL CORTE POR HORA (lo primero): la ZLTIC y la ZEXI se bajan a horas distintas. Todo lo que pasó en el AG40 entre
       una y otra —los Z11 de entregas que la ZLTIC todavía trae y los 101 que la ZLTIC aún no trae— va en orden de
       hora desde el primero; si la suma llega EXACTA a la diferencia, ahí se bajó la ZEXI. Ej. 30/12: once Z11 de
       06:36 a 06:46 = −436 en la estiba y −11.970 en la caja 330: la ZEXI se bajó entre las 06:46 y las 06:47. */
    const ev = (eventos.get(d.material) ?? []).filter((e) => {
      const p = pm.get(e.ent), z = zl.get(`${e.ent}|${d.material}`) ?? 0;
      if (!p) return false;
      return (e.q < 0 && z > 0 && p.neto <= 0.0005) || (e.q > 0 && z === 0 && p.neto > 0 && e.cl === "101");
    }).sort((a, b) => a.h.localeCompare(b.h));
    let suma = 0, corte = -1;
    for (let i = 0; i < ev.length; i++) { suma += ev[i].q; if (igual(suma, d.diferencia)) { corte = i; break } }
    if (corte >= 0) {
      const usados = ev.slice(0, corte + 1), sig = ev[corte + 1];
      const h5 = (h: string) => h.slice(0, 5);
      const cab = `La ZEXI se bajó entre las ${h5(usados[corte].h)}${sig ? ` y las ${h5(sig.h)}` : " y la descarga"}: ${usados.length} movimiento${usados.length === 1 ? "" : "s"} que la ZLTIC no ve`;
      const lista = usados.map((e) => `${e.cl} doc ${e.doc} · ref ${e.ent} · ${h5(e.h)} · ${e.q > 0 ? "+" : "−"}${nf0.format(Math.abs(e.q))}`);
      out.set(d.material, { cuadra: true, delDia: [], texto: cab,
        movs: usados.map((e) => ({ documento: e.doc, clase: e.cl, referencia: e.ent, hora: e.h, usuario: "", cantidad: e.q })), lineas: [cab, ...lista], cabecera: true });
      continue;
    }
    if (!cands.length) continue;
    cands.sort((a, b) => Math.abs(b.cantidad) - Math.abs(a.cantidad));
    if (d.diferencia > 0) {
      const exactas = cands.filter((c) => igual(c.cantidad, d.diferencia));
      if (exactas.length === 1) {
        out.set(d.material, { cuadra: true, movs: exactas, delDia: [], texto: exactas[0].linea, lineas: [exactas[0].linea] });
      } else {
        const pos = (exactas.length ? exactas : cands).slice(0, 4).map((c) => c.corta);
        const resto = (exactas.length || cands.length) - pos.length;
        out.set(d.material, { cuadra: false, movs: [], delDia: [], texto: `Posibles (en el AG40 sin salida en la MB51 y fuera de la ZLTIC): ${pos.join("; ")}${resto > 0 ? ` y ${resto} más` : ""}`,
          posibles: resto > 0 ? [...pos, `y ${resto} más`] : pos });
      }
      continue;
    }
    const hallado = buscar(cands, d.diferencia, 5) as Cand[] | null;
    if (!hallado) continue;
    const lineas = hallado.map((c) => c.linea);
    out.set(d.material, { cuadra: true, movs: hallado, delDia: [], texto: lineas.join(" + "), lineas });
  }
  return out;
}
