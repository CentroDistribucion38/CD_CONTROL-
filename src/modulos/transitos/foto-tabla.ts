/**
 * NOVEDADES · LA TABLA COMO FOTO (para pegar en WhatsApp).
 *
 * «Yo filtro lo que quiero y quiero un botón donde pueda copiar como foto la tabla, sin que salga sique en la foto, y
 *  poder copiar y pegar en WhatsApp, súper chévere, donde se vea la división por N° de entrega.»
 *
 * Se dibuja en un canvas (sin librerías y sin fotografiar la pantalla): así no salen los botones de la tabla («Llegó otro
 * material», «Correo de la entrega»), ni las casillas, ni el scroll. Cada entrega es un bloque: su número, factura, origen
 * y entrada van combinados a la izquierda, los bloques alternan fondo y entre uno y otro hay una raya negra gruesa. Se
 * dibuja al doble de resolución para que en el celular se lea nítido.
 */
import type { Transito } from "./datos";
import { diferenciaReal, estadoNov } from "./novedades";

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });
const dm = (iso: string | null | undefined) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "";
const AMB = "#FFC300", NEG = "#111111", GRIS = "#5B6B7F", LINEA = "#D5DCE5", ALTERNO = "#F6F8FA";
const ROJO_F = "#FBDDE0", ROJO = "#B0001E", VERDE_F = "#DDF2E5", VERDE = "#0B6B3A", OJO_F = "#FFF1C7", OJO = "#7A5B00";
const FAM = `"IBM Plex Sans", "Segoe UI", Arial, sans-serif`;

/** `fx`: peso y tamaño de la letra de la celda (los mismos para medir y para dibujar, así nada sale cortado). */
type Col = { t: string; al: "left" | "right" | "center"; min: number; max: number; fx: [number, number]; grupo?: boolean; v: (f: Transito) => string };
const COLS: Col[] = [
  { t: "N° ENTREGA", al: "left", min: 96, max: 150, fx: [800, 13.5], grupo: true, v: (f) => f.entrega },
  { t: "FACTURA", al: "left", min: 84, max: 120, fx: [500, 12], grupo: true, v: (f) => f.factura ?? "" },
  { t: "ORIGEN", al: "left", min: 70, max: 130, fx: [700, 12], grupo: true, v: (f) => f.cd ?? f.alm_origen ?? "" },
  { t: "ENTRADA", al: "center", min: 64, max: 100, fx: [500, 12], grupo: true, v: (f) => [dm(f.f_entrada), f.h_entrada?.slice(0, 5)].filter(Boolean).join(" ") },
  { t: "MATERIAL", al: "left", min: 66, max: 90, fx: [700, 12.5], v: (f) => f.material },
  { t: "DESCRIPCIÓN", al: "left", min: 150, max: 280, fx: [500, 12.5], v: (f) => f.descripcion ?? "" },
  { t: "FACTURADO", al: "right", min: 72, max: 110, fx: [700, 12.5], v: (f) => nf.format(Number(f.cantidad) || 0) },
  { t: "REAL", al: "right", min: 60, max: 110, fx: [700, 12.5], v: (f) => (f.cantidad_real == null ? "—" : nf.format(f.cantidad_real)) },
  { t: "DIFERENCIA", al: "right", min: 76, max: 110, fx: [800, 12.5], v: (f) => { const d = diferenciaReal(f); return d == null ? "—" : `${d > 0 ? "+" : ""}${nf.format(d)}` } },
  { t: "ESTADO", al: "center", min: 90, max: 120, fx: [800, 9.5], v: (f) => estadoNov(f) },
  { t: "CAUSAL", al: "left", min: 64, max: 190, fx: [500, 11.5], v: (f) => [f.tipo, f.causal].filter(Boolean).join(" · ") },
  { t: "OBSERVACIÓN", al: "left", min: 120, max: 300, fx: [500, 11.5], v: (f) => f.observacion ?? "" },
];

/** El sello de la marca de la banda negra (el mismo del Cierre de turno). */
async function traerSello(): Promise<ImageBitmap | null> {
  try { const r = await fetch("/marca/logo-b.png"); if (!r.ok) return null; return await createImageBitmap(await r.blob()) } catch { return null }
}

export async function fotoNovedades(filas: Transito[], titulo: string, sub: string): Promise<Blob> {
  const ESC = 2, PAD = 10, FILA = 30, CAB = 30, BANDA = 108, ARRIBA = BANDA + 5 + 18, ABAJO = 34, MARGEN = 18;
  const medir = document.createElement("canvas").getContext("2d")!;
  const ancho = (t: string, peso = 500, px = 12.5) => { medir.font = `${peso} ${px}px ${FAM}`; return medir.measureText(t).width };

  /* Los bloques: entregas seguidas en el orden de la tabla. */
  const bloques: Transito[][] = [];
  for (const f of filas) { const u = bloques[bloques.length - 1]; if (u && u[0].entrega === f.entrega) u.push(f); else bloques.push([f]) }

  /* Ancho de cada columna: lo que ocupe su texto más largo, entre su mínimo y su máximo. */
  const anchos = COLS.map((c) => Math.min(c.max, Math.ceil(Math.max(c.min, ancho(c.t, 800, 10.5) + PAD * 2,
    ...filas.map((f) => ancho(c.v(f), c.fx[0], c.fx[1]) + PAD * 2 + (c.t === "ESTADO" ? 14 : 2))))));
  const W = Math.max(760, anchos.reduce((a, b) => a + b, 0) + MARGEN * 2);
  /* Si la foto queda más ancha que la tabla (pocas columnas), la tabla se reparte en todo el ancho. */
  const sobra = W - MARGEN * 2 - anchos.reduce((a, b) => a + b, 0);
  if (sobra > 0) { const i = COLS.findIndex((c) => c.t === "DESCRIPCIÓN"); anchos[i] += sobra }
  const H = ARRIBA + CAB + filas.length * FILA + ABAJO;

  const cv = document.createElement("canvas");
  cv.width = Math.ceil(W * ESC); cv.height = Math.ceil(H * ESC);
  const g = cv.getContext("2d")!;
  g.scale(ESC, ESC);
  g.textBaseline = "middle";
  const letra = (peso: number, px: number) => { g.font = `${peso} ${px}px ${FAM}` };
  const recorta = (t: string, max: number) => {
    if (g.measureText(t).width <= max) return t;
    let s = t; while (s.length > 1 && g.measureText(s + "…").width > max) s = s.slice(0, -1);
    return s + "…";
  };
  const texto = (t: string, x: number, w: number, y: number, al: Col["al"]) => {
    const s = recorta(t, w - PAD * 2);
    g.textAlign = al;
    g.fillText(s, al === "left" ? x + PAD : al === "right" ? x + w - PAD : x + w / 2, y);
  };

  /* Fondo y encabezado: LA BANDA DEL CIERRE DE TURNO — negra con la trama fina, el sello de la marca, el ojo en ámbar, el
     título grande y el subtítulo con la hora de la foto; debajo la raya ámbar. */
  g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, W, H);
  g.fillStyle = NEG; g.fillRect(0, 0, W, BANDA);
  g.save(); g.beginPath(); g.rect(0, 0, W, BANDA); g.clip();
  g.strokeStyle = "rgba(255,255,255,.03)"; g.lineWidth = 2;
  for (let i = -BANDA; i < W; i += 20) { g.beginPath(); g.moveTo(i, BANDA); g.lineTo(i + BANDA * 0.49, 0); g.stroke() }
  g.restore();
  g.fillStyle = AMB; g.fillRect(0, BANDA, W, 5);
  let tx = MARGEN;
  const sello = await traerSello();
  if (sello) { try { g.drawImage(sello, MARGEN, (BANDA - 34) / 2, 34, 34); tx = MARGEN + 34 + 18 } catch { /* sin sello */ } }
  const gen = new Date(), hora = gen.toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit" });
  letra(700, 10); g.fillStyle = "#FFE08A"; g.textAlign = "left"; g.fillText("INVENTARIO · TRÁNSITOS · NOVEDADES", tx, 27);
  letra(900, 27); g.fillStyle = "#FFFFFF"; g.fillText(recorta(titulo, W - tx - MARGEN), tx, 56);
  letra(500, 12.5); g.fillStyle = "rgba(255,255,255,.9)"; g.fillText(recorta(`${sub} · foto de las ${hora}`, W - tx - MARGEN), tx, 84);

  /* Cabecera de la tabla. */
  let x = MARGEN; const y0 = ARRIBA;
  g.fillStyle = AMB; g.fillRect(MARGEN, y0, W - MARGEN * 2, CAB);
  letra(800, 10.5); g.fillStyle = NEG;
  COLS.forEach((c, i) => { texto(c.t, x, anchos[i], y0 + CAB / 2, c.al); x += anchos[i] });
  g.fillStyle = NEG; g.fillRect(MARGEN, y0 + CAB - 1.5, W - MARGEN * 2, 1.5);

  /* Las filas, por bloque de entrega. */
  let y = y0 + CAB;
  bloques.forEach((b, k) => {
    const alto = b.length * FILA;
    if (k % 2 === 1) { g.fillStyle = ALTERNO; g.fillRect(MARGEN, y, W - MARGEN * 2, alto) }
    b.forEach((f, i) => {
      const yy = y + i * FILA, mid = yy + FILA / 2;
      let cx = MARGEN;
      COLS.forEach((c, j) => {
        const w = anchos[j];
        if (c.grupo) { cx += w; return }
        const v = c.v(f);
        if (c.t === "DIFERENCIA") {
          const d = diferenciaReal(f);
          if (d) { g.fillStyle = ROJO_F; g.fillRect(cx, yy, w, FILA) }
          letra(...c.fx); g.fillStyle = d ? ROJO : d === 0 ? VERDE : GRIS;
          texto(v, cx, w, mid, c.al);
        } else if (c.t === "ESTADO") {
          const e = v, [fo, co] = e === "ATRASADO" ? [ROJO_F, ROJO] : e === "A TIEMPO" ? [VERDE_F, VERDE] : [OJO_F, OJO];
          letra(...c.fx); const tw = Math.min(w - 12, g.measureText(e).width + 14);
          g.fillStyle = fo; g.fillRect(cx + (w - tw) / 2, mid - 9, tw, 18);
          g.fillStyle = co; texto(e, cx, w, mid + 0.5, "center");
        } else {
          letra(...c.fx);
          g.fillStyle = c.t === "OBSERVACIÓN" ? GRIS : NEG;
          texto(v, cx, w, mid, c.al);
        }
        cx += w;
      });
      /* Línea fina entre materiales de la misma entrega (sin cruzar las columnas combinadas). */
      if (i > 0) {
        const xg = MARGEN + anchos.slice(0, 4).reduce((a, n) => a + n, 0);
        g.fillStyle = LINEA; g.fillRect(xg, yy, W - MARGEN - xg, 1);
      }
    });
    /* Las columnas combinadas: una vez por entrega, centradas en el bloque. */
    let gx = MARGEN;
    COLS.forEach((c, j) => {
      if (!c.grupo) return;
      const w = anchos[j], mid = y + alto / 2;
      letra(...c.fx);
      g.fillStyle = NEG;
      texto(c.v(b[0]), gx, w, mid, c.al);
      gx += w;
    });
    if (b.length > 1) { g.fillStyle = GRIS; letra(600, 10); g.textAlign = "left"; g.fillText(`${b.length} materiales`, MARGEN + PAD, y + alto / 2 + 15) }
    y += alto;
    /* La raya negra que separa una entrega de la siguiente. */
    g.fillStyle = NEG; g.fillRect(MARGEN, y - (k === bloques.length - 1 ? 1.5 : 1), W - MARGEN * 2, k === bloques.length - 1 ? 1.5 : 2);
  });
  /* Bordes laterales de la tabla. */
  g.fillStyle = NEG; g.fillRect(MARGEN, y0, 1.5, y - y0); g.fillRect(W - MARGEN - 1.5, y0, 1.5, y - y0);

  /* Pie: totales de lo que se ve. */
  const conDif = filas.filter((f) => (diferenciaReal(f) ?? 0) !== 0).length;
  letra(600, 11.5); g.fillStyle = GRIS; g.textAlign = "left";
  g.fillText(`${bloques.length} entrega${bloques.length === 1 ? "" : "s"} · ${filas.length} renglones · ${conDif} con diferencia`, MARGEN, y + ABAJO / 2 + 2);
  g.textAlign = "right"; g.fillText(`CONTROL · CD38 — generado el ${gen.toLocaleDateString("es-CO", { timeZone: "America/Bogota" })} ${hora}`, W - MARGEN, y + ABAJO / 2 + 2);

  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error("No se pudo dibujar la imagen."))), "image/png"));
}
