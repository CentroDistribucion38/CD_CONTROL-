/**
 * TRÁNSITOS · NOVEDADES · LAS GRÁFICAS DEL TABLERO (SVG en texto).
 *
 * Las mismas piezas sirven para la pantalla y para la FOTO que se comparte: el tablero entero se arma como un solo SVG
 * y se pasa a PNG en un canvas (sin librerías, sin fotografiar la pantalla).
 *
 * PARETO SIN DOBLE EJE: barras ordenadas de mayor a menor; las que suman el primer 80 % (los «pocos vitales») van en
 * tinta y el resto en gris, y a la derecha va el % acumulado de cada una. Un solo eje, una sola escala.
 */
import type { Barra, Cuentas, FilaRanking } from "./historial-cuentas";

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const esc = (t: unknown) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const corta = (t: string, n: number) => (t.length > n ? t.slice(0, Math.max(1, n - 1)) + "…" : t);
/* LA LETRA DE LOS OTROS GRÁFICOS DE CONTROL (Pasivos, Casco): IBM Plex Sans para el texto y Archivo para las cifras grandes. */
export const FUENTE = `'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', Arial, sans-serif`;
export const FUENTE_TITULO = `Archivo, system-ui, 'Segoe UI', Arial, sans-serif`;
const TINTA = "#111111", GRIS = "#5B6B7F", GRIS2 = "#8A94A3", LINEA = "#E6EAF0", AMB = "#FFC300", ROJO = "#B0001E";
/* LOS TONOS DE PASIVOS Y CASCO DE VIDRIO (la gama ámbar de la hoja PARTIR): ámbar para lo que pesa (el primer 80 % del
   Pareto, la semana actual), durazno claro para el resto y oro oscuro para el tiempo. */
const ORO = "#B58200", DURAZNO = "#FFDCA3";

/** Pareto horizontal. `fmt` da el texto del valor (por defecto número entero). */
export function svgPareto(items: Barra[], o: { ancho: number; unidad: string; fmt?: (v: number) => string; acumulado?: boolean }): { svg: string; alto: number } {
  const W = o.ancho, FILA = 26, CAB = 18, acum = o.acumulado !== false;
  const lab = Math.round(Math.min(230, W * 0.36)), val = 58, pc = acum ? 50 : 0, gap = 8;
  const x0 = lab + gap, area = Math.max(40, W - x0 - val - pc - gap);
  const total = items.reduce((a, b) => a + b.valor, 0), max = Math.max(1, ...items.map((b) => b.valor));
  const fmt = o.fmt ?? ((v: number) => nf.format(v));
  const alto = CAB + Math.max(1, items.length) * FILA + 4;
  let corrido = 0, vital = true;
  const filas = items.map((b, i) => {
    corrido += b.valor;
    const p = total ? corrido / total : 0;
    const esVital = acum ? vital : true;
    if (acum && p >= 0.8) vital = false;
    const y = CAB + i * FILA, w = Math.max(b.valor > 0 ? 2 : 0, (b.valor / max) * area);
    const nombre = b.nota ? `${b.nombre} · ${b.nota}` : b.nombre;
    const otros = b.nombre.startsWith("Otros (");
    return `<g><title>${esc(nombre)}: ${esc(fmt(b.valor))} ${esc(o.unidad)}${acum ? ` · acumulado ${Math.round(p * 100)} %` : ""}</title>`
      + `<rect x="0" y="${y}" width="${W}" height="${FILA}" fill="transparent"/>`
      + `<text x="0" y="${y + FILA / 2}" dominant-baseline="central" font-size="12" font-weight="${otros ? 500 : 600}" fill="${otros ? GRIS : TINTA}">${esc(corta(nombre, Math.floor(lab / 7.4)))}</text>`
      + `<rect x="${x0}" y="${y + 6}" width="${w.toFixed(1)}" height="14" fill="${!acum ? ORO : esVital && !otros ? AMB : DURAZNO}"/>`
      + `<text x="${x0 + area + val}" y="${y + FILA / 2}" dominant-baseline="central" text-anchor="end" font-size="12.5" font-weight="700" fill="${TINTA}">${esc(fmt(b.valor))}</text>`
      + (acum ? `<text x="${W}" y="${y + FILA / 2}" dominant-baseline="central" text-anchor="end" font-size="11" fill="${GRIS}">${Math.round(p * 100)} %</text>` : "")
      + `<line x1="0" x2="${W}" y1="${y + FILA}" y2="${y + FILA}" stroke="${LINEA}" stroke-width="1"/></g>`;
  }).join("");
  const cab = `<text x="${x0 + area + val}" y="9" text-anchor="end" font-size="9.5" font-weight="700" letter-spacing=".06em" fill="${GRIS2}">${esc(o.unidad.toUpperCase())}</text>`
    + (acum ? `<text x="${W}" y="9" text-anchor="end" font-size="9.5" font-weight="700" letter-spacing=".06em" fill="${GRIS2}">ACUM.</text>` : "");
  const vacio = items.length ? "" : `<text x="0" y="${CAB + 13}" dominant-baseline="central" font-size="12" fill="${GRIS}">Sin datos en este período.</text>`;
  return { alto, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${alto}" width="${W}" height="${alto}" font-family="${FUENTE}">${cab}${filas}${vacio}</svg>` };
}

/** EL PARETO CLÁSICO: columnas de mayor a menor y la curva del % acumulado con sus puntos, más la raya del 80 %.
 *  DOS EJES QUE SON LA MISMA ESCALA: a la izquierda las cantidades (0 → el total) y a la derecha el % (0 → 100 %); el
 *  total y el 100 % caen en la misma raya, así columna y curva se leen juntas sin engañar. Encima de cada columna la
 *  cantidad y DENTRO su %. Ámbar = lo que suma el primer 80 %; durazno = el resto. */
/* Valor del eje de cantidades: exacto (sin redondear a un entero que no corresponde a la raya). Con pocos datos lleva un decimal. */
function ejeCant(x: number): string {
  return Number.isInteger(x) || x >= 100 ? nf.format(x) : nf1.format(x);
}

export function svgParetoV(items: Barra[], o: { ancho: number; alto?: number; unidad: string }): { svg: string; alto: number } {
  const W = o.ancho, H = o.alto ?? 330, IZQ = 40, DER = 46, ARR = 34;
  const n = Math.max(1, items.length), slot = (W - IZQ - DER) / n;
  /* Se inclinan los nombres solo si el más largo no cabe derecho en su columna. */
  const girar = Math.max(0, ...items.map((b) => b.nombre.length)) * 6.6 > slot - 6;
  const ABA = girar ? 78 : 40, alto = H, ph = H - ARR - ABA, y0 = ARR + ph;
  const total = items.reduce((a, b) => a + b.valor, 0);
  const Y = (pct: number) => y0 - (pct / 100) * ph;
  let out = "";
  /* Rejilla: izquierda en cantidades, derecha en %; cada raya es la misma para los dos. */
  for (const v of [0, 20, 40, 60, 80, 100]) {
    const y = Y(v).toFixed(1);
    out += `<line x1="${IZQ}" x2="${W - DER}" y1="${y}" y2="${y}" stroke="${v === 0 ? GRIS2 : LINEA}" stroke-width="1"/>`
      + `<text x="${IZQ - 6}" y="${y}" dominant-baseline="central" text-anchor="end" font-size="10.5" fill="${GRIS}">${ejeCant((total * v) / 100)}</text>`
      + `<text x="${W - DER + 6}" y="${y}" dominant-baseline="central" text-anchor="start" font-size="10.5" fill="${GRIS}">${v} %</text>`;
  }
  out += `<line x1="${IZQ}" x2="${IZQ}" y1="${ARR}" y2="${y0}" stroke="${GRIS2}" stroke-width="1"/><line x1="${W - DER}" x2="${W - DER}" y1="${ARR}" y2="${y0}" stroke="${GRIS2}" stroke-width="1"/>`; /* los dos ejes del mismo gris */
  out += `<text x="${IZQ - 6}" y="${ARR - 12}" text-anchor="end" font-size="9.5" font-weight="700" letter-spacing=".06em" fill="${GRIS}">CANT.</text>`
    + `<text x="${W - DER + 6}" y="${ARR - 12}" text-anchor="start" font-size="9.5" font-weight="700" letter-spacing=".06em" fill="${GRIS}">%</text>`;
  /* La raya del 80 %. */
  out += `<line x1="${IZQ}" x2="${W - DER}" y1="${Y(80).toFixed(1)}" y2="${Y(80).toFixed(1)}" stroke="${ROJO}" stroke-width="1.5" stroke-dasharray="6 4"/>`;
  let corrido = 0, vital = true;
  const puntos: [number, number, number][] = [];
  const bw = Math.min(58, slot * 0.66);
  items.forEach((b, i) => {
    const pct = total ? (b.valor / total) * 100 : 0;
    corrido += b.valor;
    const acum = total ? (corrido / total) * 100 : 0;
    const esVital = vital; if (acum >= 80) vital = false;
    const otros = b.nombre.startsWith("Otros (");
    const cx = IZQ + slot * i + slot / 2, x = cx - bw / 2, y = Y(pct), h = y0 - y;
    const nombre = b.nota ? `${b.nombre} · ${b.nota}` : b.nombre;
    out += `<g><title>${esc(nombre)}: ${nf.format(b.valor)} ${esc(o.unidad)} · ${Math.round(pct)} % · acumulado ${Math.round(acum)} %</title>`
      + `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${esVital && !otros ? AMB : DURAZNO}"/>`
      /* La cantidad encima; el % dentro (si la columna es muy bajita, el % va al lado de la cantidad). */
      /* En la primera columna la curva arranca en su borde: la cantidad sube un poco para que el punto no la tape. */
      + (h >= 20
        ? `<text x="${cx.toFixed(1)}" y="${(y - (i === 0 ? 14 : 6)).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="800" fill="${TINTA}">${nf.format(b.valor)}</text>`
          + `<text x="${cx.toFixed(1)}" y="${(y + Math.min(h / 2, 16)).toFixed(1)}" dominant-baseline="central" text-anchor="middle" font-size="10.5" font-weight="700" fill="${TINTA}">${Math.round(pct)} %</text>`
        : `<text x="${cx.toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="800" fill="${TINTA}">${nf.format(b.valor)} <tspan font-size="10" font-weight="600" fill="${GRIS}">· ${Math.round(pct)} %</tspan></text>`);
    const etq = esc(corta(b.nombre, girar ? 16 : Math.max(4, Math.floor(slot / 6.6))));
    out += girar
      ? `<text x="${cx.toFixed(1)}" y="${y0 + 12}" text-anchor="end" font-size="11" font-weight="600" fill="${otros ? GRIS : TINTA}" transform="rotate(-35 ${cx.toFixed(1)} ${y0 + 12})">${etq}</text></g>`
      : `<text x="${cx.toFixed(1)}" y="${y0 + 16}" text-anchor="middle" font-size="11" font-weight="600" fill="${otros ? GRIS : TINTA}">${etq}</text></g>`;
    puntos.push([cx, Y(acum), acum]);
  });
  /* La curva del acumulado (eje derecho), con sus puntos y su %. */
  if (puntos.length) {
    out += `<polyline points="${puntos.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}" fill="none" stroke="${ORO}" stroke-width="2.5" stroke-linejoin="round"/>`;
    puntos.forEach(([x, y, a], i) => {
      out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${ORO}" stroke="#FFFFFF" stroke-width="2"/>`;
      if (i > 0) out += `<text x="${x.toFixed(1)}" y="${(y - 10).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="${ORO}" stroke="#FFFFFF" stroke-width="3" paint-order="stroke">${Math.round(a)} %</text>`;
    });
  }
  /* Leyenda corta: columna (cantidad, eje izquierdo) y curva (% acumulado, eje derecho). */
  out += `<rect x="${IZQ + 40}" y="5" width="12" height="10" fill="${AMB}"/><text x="${IZQ + 57}" y="10" dominant-baseline="central" font-size="10.5" fill="${GRIS}">${esc(o.unidad)}</text>`
    + `<line x1="${IZQ + 140}" x2="${IZQ + 160}" y1="10" y2="10" stroke="${ORO}" stroke-width="2.5"/><circle cx="${IZQ + 150}" cy="10" r="3.5" fill="${ORO}"/>`
    + `<text x="${IZQ + 166}" y="10" dominant-baseline="central" font-size="10.5" fill="${GRIS}">% acumulado</text>`
    + `<line x1="${IZQ + 260}" x2="${IZQ + 280}" y1="10" y2="10" stroke="${ROJO}" stroke-width="1.5" stroke-dasharray="5 3"/><text x="${IZQ + 286}" y="10" dominant-baseline="central" font-size="10.5" fill="${GRIS}">80 %</text>`;
  if (!items.length) out = `<text x="0" y="20" font-size="12" fill="${GRIS}">Sin datos en este período.</text>`;
  return { alto, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${alto}" width="${W}" height="${alto}" font-family="${FUENTE}">${out}</svg>` };
}

/** Columnas por semana (una sola serie: sin leyenda; el valor encima de cada columna). */
export function svgSemanas(items: Barra[], o: { ancho: number; alto?: number }): { svg: string; alto: number } {
  const W = o.ancho, H = o.alto ?? 170, abajo = 22, arriba = 18;
  const max = Math.max(1, ...items.map((b) => b.valor)), n = Math.max(1, items.length), paso = W / n, ancho = Math.min(38, paso * 0.6);
  const cols = items.map((b, i) => {
    const h = (b.valor / max) * (H - abajo - arriba), x = i * paso + (paso - ancho) / 2, y = H - abajo - h, ult = i === items.length - 1;
    return `<g><title>Semana del ${esc(b.nombre)}: ${nf.format(b.valor)} renglones</title>`
      + `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${ancho.toFixed(1)}" height="${h.toFixed(1)}" fill="${ult ? AMB : DURAZNO}"/>`
      + `<text x="${(x + ancho / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="${TINTA}">${nf.format(b.valor)}</text>`
      + `<text x="${(x + ancho / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="10.5" fill="${GRIS}">${esc(b.nombre)}</text></g>`;
  }).join("");
  const base = `<line x1="0" x2="${W}" y1="${H - abajo}" y2="${H - abajo}" stroke="${GRIS2}" stroke-width="1"/>`;
  const vacio = items.length ? "" : `<text x="0" y="${H / 2}" font-size="12" fill="${GRIS}">Sin datos en este período.</text>`;
  return { alto: H, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FUENTE}">${base}${cols}${vacio}</svg>` };
}

export const dias = (v: number | null) => (v == null ? "—" : `${nf1.format(v)} d`);

/** La tabla del ranking por origen (para la foto). */
function svgRanking(r: FilaRanking[], W: number): { svg: string; alto: number } {
  const cols: { t: string; w: number; al: "start" | "end"; v: (x: FilaRanking, i: number) => string; b?: boolean }[] = [
    { t: "#", w: 0.04, al: "start", v: (_, i) => String(i + 1), b: true },
    { t: "ORIGEN", w: 0.2, al: "start", v: (x) => x.origen, b: true },
    { t: "ENTREGAS", w: 0.1, al: "end", v: (x) => nf.format(x.entregas) },
    { t: "RENGLONES", w: 0.1, al: "end", v: (x) => nf.format(x.renglones), b: true },
    { t: "CON DIF.", w: 0.09, al: "end", v: (x) => nf.format(x.conDif) },
    { t: "FALTANTE", w: 0.11, al: "end", v: (x) => nf.format(x.faltante) },
    { t: "SOBRANTE", w: 0.11, al: "end", v: (x) => nf.format(x.sobrante) },
    { t: "ABIERTAS", w: 0.08, al: "end", v: (x) => nf.format(x.abiertas) },
    { t: "DÍAS A CERRAR", w: 0.09, al: "end", v: (x) => dias(x.diasCierre) },
    { t: "DÍAS AL CORREO", w: 0.08, al: "end", v: (x) => dias(x.diasCorreo) },
  ];
  const FILA = 26, CAB = 26, alto = CAB + Math.max(1, r.length) * FILA;
  let x = 0;
  const xs = cols.map((c) => { const a = x; x += c.w * W; return a });
  const cab = `<rect x="0" y="0" width="${W}" height="${CAB}" fill="${AMB}"/>` + cols.map((c, j) =>
    `<text x="${c.al === "end" ? xs[j] + c.w * W - 8 : xs[j] + 8}" y="${CAB / 2}" dominant-baseline="central" text-anchor="${c.al}" font-size="10" font-weight="800" letter-spacing=".05em" fill="${TINTA}">${c.t}</text>`).join("");
  const cuerpo = r.map((f, i) => {
    const y = CAB + i * FILA;
    return (i % 2 ? `<rect x="0" y="${y}" width="${W}" height="${FILA}" fill="#F6F8FA"/>` : "") + cols.map((c, j) =>
      `<text x="${c.al === "end" ? xs[j] + c.w * W - 8 : xs[j] + 8}" y="${y + FILA / 2}" dominant-baseline="central" text-anchor="${c.al}" font-size="12" font-weight="${c.b ? 700 : 500}" fill="${c.t === "FALTANTE" && f.faltante ? ROJO : TINTA}">${esc(corta(c.v(f, i), 24))}</text>`).join("")
      + `<line x1="0" x2="${W}" y1="${y + FILA}" y2="${y + FILA}" stroke="${LINEA}"/>`;
  }).join("");
  return { alto, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${alto}" width="${W}" height="${alto}" font-family="${FUENTE}">${cab}${cuerpo}<rect x="0.5" y="0.5" width="${W - 1}" height="${alto - 1}" fill="none" stroke="${TINTA}" stroke-width="1.5"/></svg>` };
}

/** El sello de la marca (el mismo de la banda del Cierre de turno), como data URL para meterlo dentro del SVG. */
export async function selloDataUrl(): Promise<string | null> {
  try {
    const r = await fetch("/marca/logo-b.png"); if (!r.ok) return null;
    const b = await r.blob();
    return await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = () => ok(null); fr.readAsDataURL(b) });
  } catch { return null }
}
const hhmm = (d: Date) => d.toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit" });

/** EL TABLERO ENTERO COMO UN SOLO SVG (para la foto). La banda de arriba es la del Cierre de turno: negra con la trama
 *  fina, el sello de la marca, el ojo en ámbar, el título grande y el período con la hora de la foto. */
export function svgTablero(c: Cuentas, titulo: string, sub: string, sello: string | null = null): { svg: string; ancho: number; alto: number } {
  const W = 1400, M = 28, G = 24, col = (W - M * 2 - G) / 2, cardPad = 18;
  const anidar = (svg: string, x: number, y: number) => svg.replace("<svg ", `<svg x="${x}" y="${y}" `);
  let y = 0;
  let out = `<rect width="${W}" height="100%" fill="#FFFFFF"/>`;
  const BANDA = 108, gen = new Date();
  out += `<rect x="0" y="0" width="${W}" height="${BANDA}" fill="${TINTA}"/>`;
  let trama = "";
  for (let i = -BANDA; i < W; i += 20) trama += `<line x1="${i}" y1="${BANDA}" x2="${(i + BANDA * 0.49).toFixed(1)}" y2="0" stroke="rgba(255,255,255,.03)" stroke-width="2"/>`;
  out += `<g>${trama}</g><rect x="0" y="${BANDA}" width="${W}" height="5" fill="${AMB}"/>`;
  let tx = M;
  if (sello) { out += `<image href="${sello}" x="${M}" y="${(BANDA - 34) / 2}" width="34" height="34"/>`; tx = M + 34 + 18 }
  out += `<text x="${tx}" y="27" font-size="10" font-weight="700" letter-spacing=".16em" fill="#FFE08A">INVENTARIO · TRÁNSITOS · NOVEDADES</text>`;
  out += `<text x="${tx}" y="58" font-family="${FUENTE_TITULO}" font-size="27" font-weight="900" fill="#FFFFFF">${esc(titulo)}</text>`;
  out += `<text x="${tx}" y="86" font-size="12.5" font-weight="500" fill="rgba(255,255,255,.9)">${esc(`${sub} · foto de las ${hhmm(gen)}`)}</text>`;
  y = BANDA + 5 + 24;
  /* Fichas. */
  const fichas: [string, string, string][] = [
    ["NOVEDADES", nf.format(c.renglones), `${nf.format(c.entregas)} entregas`],
    ["CON DIFERENCIA", nf.format(c.conDif), "lo que llegó no es lo facturado"],
    ["ABIERTAS", nf.format(c.abiertas), `${nf.format(c.cerradas)} cerradas`],
    ["DÍAS PARA CERRAR", dias(c.diasCierre), "promedio, desde la entrada"],
    ["DÍAS AL CORREO", dias(c.diasCorreo), "promedio, desde la entrada"],
    ["EDAD DE LO ABIERTO", dias(c.edadAbiertas), "promedio, hoy"],
  ];
  const fw = (W - M * 2 - G * (fichas.length - 1)) / fichas.length;
  fichas.forEach(([t, v, p], i) => {
    const x = M + i * (fw + G);
    out += `<rect x="${x}" y="${y}" width="${fw}" height="92" fill="#FFFFFF" stroke="${LINEA}"/><rect x="${x}" y="${y}" width="${fw}" height="3" fill="${i === 1 && c.conDif ? ROJO : AMB}"/>`;
    out += `<text x="${x + 14}" y="${y + 24}" font-size="10" font-weight="800" letter-spacing=".08em" fill="${GRIS}">${t}</text>`;
    out += `<text x="${x + 14}" y="${y + 58}" font-family="${FUENTE_TITULO}" font-size="30" font-weight="900" fill="${i === 1 && c.conDif ? ROJO : TINTA}">${esc(v)}</text>`;
    out += `<text x="${x + 14}" y="${y + 80}" font-size="11" fill="${GRIS}">${esc(p)}</text>`;
  });
  y += 92 + G;
  /* Tarjetas de gráficas, de a dos. */
  const tarjeta = (t: string, sub2: string, g: { svg: string; alto: number }, x: number, yy: number, h: number) =>
    `<rect x="${x}" y="${yy}" width="${col}" height="${h}" fill="#FFFFFF" stroke="${LINEA}"/>`
    + `<text x="${x + cardPad}" y="${yy + cardPad + 10}" font-size="14" font-weight="800" fill="${TINTA}">${esc(t)}</text>`
    + `<text x="${x + col - cardPad}" y="${yy + cardPad + 10}" text-anchor="end" font-size="11" fill="${GRIS}">${esc(sub2)}</text>`
    + anidar(g.svg, x + cardPad, yy + cardPad + 26);
  const ancho = col - cardPad * 2;
  const pares: [string, string, { svg: string; alto: number }][][] = [
    [["Pareto por origen", "entregas (documentos) con novedad", svgParetoV(c.origen, { ancho, unidad: "entregas" })],
     ["Pareto por causal", "renglones con novedad", svgParetoV(c.causal, { ancho, unidad: "renglones" })]],
    [["Pareto por material", "renglones con novedad", svgParetoV(c.material, { ancho, unidad: "renglones" })],
     ["Tiempo para cerrar, por origen", "días promedio desde la entrada", svgPareto(c.tiempo, { ancho, unidad: "días", fmt: (v) => nf1.format(v), acumulado: false })]],
  ];
  for (const [a, b] of pares) {
    const h = Math.max(a[2].alto, b[2].alto) + cardPad * 2 + 30;
    out += tarjeta(a[0], a[1], a[2], M, y, h) + tarjeta(b[0], b[1], b[2], M + col + G, y, h);
    y += h + G;
  }
  /* Ranking por origen. */
  out += `<text x="${M}" y="${y + 14}" font-size="14" font-weight="800" fill="${TINTA}">Ranking por origen</text>`;
  const rk = svgRanking(c.ranking, W - M * 2);
  out += anidar(rk.svg, M, y + 26);
  y += 26 + rk.alto + G;
  /* Semana a semana. */
  out += `<text x="${M}" y="${y + 14}" font-size="14" font-weight="800" fill="${TINTA}">Novedades por semana de entrada</text>`;
  const se = svgSemanas(c.semanas, { ancho: W - M * 2, alto: 160 });
  out += anidar(se.svg, M, y + 30);
  y += 30 + se.alto + 18;
  out += `<text x="${M}" y="${y + 6}" font-size="11" fill="${GRIS}">Pareto: eje izquierdo cantidades, eje derecho % acumulado; encima de cada columna la cantidad y dentro su %; raya roja = 80 %. Días contados desde la entrada del camión.</text>`;
  out += `<text x="${W - M}" y="${y + 6}" text-anchor="end" font-size="11" fill="${GRIS}">CONTROL · CD38 — generado el ${gen.toLocaleDateString("es-CO", { timeZone: "America/Bogota" })} ${hhmm(gen)}</text>`;
  y += 22;
  return { ancho: W, alto: y, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y}" width="${W}" height="${y}" font-family="${FUENTE}">${out}</svg>` };
}

/** Pasa un SVG a PNG (al doble de resolución, para que en el celular se lea nítido). */
export async function svgAPng(svg: string, ancho: number, alto: number, escala = 2): Promise<Blob> {
  const img = new Image();
  img.decoding = "async";
  await new Promise<void>((ok, mal) => {
    img.onload = () => ok(); img.onerror = () => mal(new Error("No se pudo dibujar la imagen."));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(ancho * escala); cv.height = Math.ceil(alto * escala);
  const g = cv.getContext("2d")!;
  g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error("No se pudo dibujar la imagen."))), "image/png"));
}
