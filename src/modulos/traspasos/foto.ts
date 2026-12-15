/**
 * EL CIERRE, EN IMAGEN — para mandarlo por WhatsApp.
 *
 * «Mira cómo se copia… y debería copiarse como foto, algo
 * espectacular.»  El texto pelado se lee, pero llega como un mensaje
 * más entre cincuenta; la foto se abre, se ve el porcentaje de lejos y
 * se reenvía. Así que lo que se copia es la imagen.
 *
 * DOS PIEZAS, Y POR ESO ESTÁN SEPARADAS:
 *
 *   armarFoto()    junta las cifras en lo que la imagen enseña. Es una
 *                  función pura —entra el cierre, sale una lista de
 *                  renglones— y se puede medir sin navegador.
 *   dibujarFoto()  la pinta en un canvas al doble de resolución.
 *
 * Es el mismo reparto que la hoja de rotura (armarHoja/dibujarHoja) y
 * por el mismo motivo: un total mal sumado se ve perfectamente normal
 * dentro de una imagen, y la única forma de cazarlo es comprobar los
 * números ANTES de que se vuelvan píxeles.
 *
 * 1080 DE ANCHO porque es lo que WhatsApp respeta sin recomprimir a
 * mitad de tamaño; el alto sale del contenido.
 */

export type ColoresFoto = {
  /** RRGGBB, sin almohadilla. */
  tinta: string;
  /** El acento del tema. */
  acento: string;
  /** La tinta que la app empareja con ese acento: lo que va ENCIMA. */
  sobre: string;
};

export type DatosFoto = {
  titulo: string;            // «Cierre del turno A»
  ojo: string;               // «TURNO A · 06:00 · 14:00»
  fecha: string;             // «Martes, 22 de septiembre de 2026»
  hora: string;              // «04:21 p. m.»
  planeado: number; adheridos: number; adicionales: number; faltan: number;
  cumplido: number; carga: number; vacios: number | null; registrados: number | null;
  /** Lo que se movió y no entra en el %, y su rótulo de abajo ya armado («1 viaje hecho que el plan no mide»). */
  noMide: number; noMideBajo: string;
  tipos: { nombre: string; planeado: number; adheridos: number; adicionales: number; faltan: number }[];
};

export type MatrizFoto = {
  cols: string[]; conVacios: boolean; max: number;
  filas: { placa: string; por: number[]; vacios: number; viajes: number; carga: number; saltos: number }[];
  tot: { por: number[]; vacios: number; viajes: number; carga: number; saltos: number };
};

/* ---------- LO QUE LA IMAGEN ENSEÑA ---------- */
export type Plan = {
  titulo: string; ojo: string; sub: string;
  adherencia: number | null; bajo: string;
  /* LAS TRES CIFRAS GRANDES: adherencia, cumplimiento y lo que se movió y no entra en el % (este último solo informa). */
  cumplimiento: number | null; cumplBajo: string; noMide: number; noMideBajo: string;
  /* Los tres tramos de la cinta, en tanto por uno y sumando 1. */
  tramos: { ok: number; extra: number; falta: number };
  leyenda: { rot: string; tramo: "ok" | "extra" | "falta" }[];
  mini: { rot: string; valor: string; tono?: "bien" | "mal" }[];
  tipos: { nombre: string; plan: string; cumplido: string; adicional: string; falta: string; pct: number | null }[];
  pie: string;
};

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const pc = (v: number | null) => (v == null ? "—" : `${v}%`);

export function armarFoto(d: DatosFoto): Plan {
  const adherencia = d.planeado > 0 ? Math.round((d.adheridos / d.planeado) * 100) : null;
  const cumplimiento = d.planeado > 0 ? Math.round((d.cumplido / d.planeado) * 100) : null;

  /* LA CINTA REPARTE SOBRE EL PLAN, no sobre lo movido: si se hicieron
     más de los planeados, el tramo de adicionales se recorta. Es la
     misma regla de la pantalla, y tiene que serlo: si la foto repartiera
     distinto, la barra de la imagen y la del tablero no coincidirían. */
  const base = Math.max(d.planeado, 1);
  const ok = Math.min(1, d.adheridos / base);
  const extra = Math.min(1 - ok, d.adicionales / base);
  const falta = Math.max(0, 1 - ok - extra);

  return {
    titulo: d.titulo,
    ojo: d.ojo,
    sub: `${d.fecha} · foto de las ${d.hora}`,
    adherencia,
    bajo: `${nf.format(d.adheridos)} de ${nf.format(d.planeado)} del plan`,
    cumplimiento, cumplBajo: `${nf.format(d.cumplido)} de ${nf.format(d.planeado)} movidos`,
    noMide: d.noMide, noMideBajo: d.noMideBajo,
    tramos: { ok, extra, falta },
    leyenda: [
      { rot: `${nf.format(d.adheridos)} cumplidos`, tramo: "ok" },
      { rot: `${nf.format(d.adicionales)} adicionales`, tramo: "extra" },
      { rot: `${nf.format(d.faltan)} sin salir`, tramo: "falta" },
    ],
    mini: [
      { rot: "PLANEADOS", valor: nf.format(d.planeado) },
      { rot: "CARGA MOVIDA", valor: nf.format(d.carga) },
      { rot: "SIN SALIR", valor: nf.format(d.faltan), tono: d.faltan ? "mal" : "bien" },
    ],
    tipos: d.tipos.map((t) => ({
      nombre: t.nombre,
      plan: t.planeado ? nf.format(t.planeado) : "—",
      cumplido: t.adheridos ? nf.format(t.adheridos) : "—",
      adicional: t.adicionales ? nf.format(t.adicionales) : "—",
      falta: t.faltan ? nf.format(t.faltan) : "—",
      pct: t.planeado > 0 ? Math.round((t.adheridos / t.planeado) * 100) : null,
    })),
    /* Los vacíos y los anulados van EN EL PIE y con la palabra «aparte»:
       es la cifra que más fácil se suma por error. */
    pie: [
      d.registrados == null ? null : `${nf.format(d.registrados)} viaje${d.registrados === 1 ? "" : "s"} registrado${d.registrados === 1 ? "" : "s"}`,
      d.vacios ? `${nf.format(d.vacios)} vacío${d.vacios === 1 ? "" : "s"} aparte` : null,
      "los vacíos y los anulados no entran en la adherencia",
    ].filter(Boolean).join(" · "),
  };
}

/* ---------- LA PINTURA ---------- */
const ANCHO = 1080, MARGEN = 44;
/** La franja del acento: tres cifras grandes, la cinta y tres tarjetas. */
const HERO = 480;
const hx = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgba = (h: string, a: number) => `rgba(${hx(h).join(",")},${a})`;
const claro = (h: string, t: number) => "#" + hx(h).map((c) => Math.round(255 - (255 - c) * t).toString(16).padStart(2, "0")).join("");
const VERDE = "#0F7A4A", ROJO = "#C8102E";

const cargar = (src: string) => new Promise<HTMLImageElement | null>((ok) => {
  const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src;
});

/** Cuánto mide de alto la imagen con este contenido. Se calcula antes de
 *  pintar porque el canvas necesita su tamaño de entrada. */
export function altoFoto(p: Plan) {
  return 196                                  // la banda de arriba
    + HERO                                    // la franja del acento
    + (p.tipos.length ? 58 + 40 + p.tipos.length * 56 : 0)
    + 70;                                     // el pie (sin el enlace: «esto no lo quiero ver»)
}

/** La foto del cierre como imagen lista (blob): lo que manda el botón de siempre. */
export async function dibujarFoto(p: Plan, c: ColoresFoto): Promise<Blob> {
  const cv = await lienzoFoto(p, c);
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error("sin imagen"))), "image/png"));
}

/** La foto del cierre como lienzo: la hoja «Cierre» de la ventana para copiar. */
export async function lienzoFoto(p: Plan, c: ColoresFoto): Promise<HTMLCanvasElement> {
  const ALTO = altoFoto(p), E = 2;
  const cv = document.createElement("canvas");
  cv.width = ANCHO * E; cv.height = ALTO * E;
  const g = cv.getContext("2d")!; g.scale(E, E);

  const tinta = "#" + c.tinta, acento = "#" + c.acento, sobre = "#" + c.sobre;
  const gris = claro(c.tinta, 0.58), linea = claro(c.tinta, 0.14);
  const sans = "Archivo, 'IBM Plex Sans', system-ui, sans-serif";
  const cuerpo = "'IBM Plex Sans', system-ui, sans-serif";
  const esp = (px: number) => { (g as unknown as { letterSpacing: string }).letterSpacing = `${px}px` };
  const t = (txt: string, x: number, y: number, font: string, color: string,
             al: CanvasTextAlign = "left", ls = 0) => {
    g.font = font; g.fillStyle = color; g.textAlign = al; esp(ls); g.fillText(txt, x, y); esp(0);
  };
  const caja = (x: number, y: number, w: number, h: number, relleno: string) => {
    g.fillStyle = relleno; g.fillRect(x, y, w, h);
  };

  caja(0, 0, ANCHO, ALTO, "#fff");

  /* ---------- 1 · LA BANDA NEGRA ---------- */
  caja(0, 0, ANCHO, 196, tinta);
  /* Las rayas de la marca, al 7%: se notan y no compiten con el título. */
  g.save(); g.beginPath(); g.rect(0, 0, ANCHO, 196); g.clip();
  g.strokeStyle = "rgba(255,255,255,.07)"; g.lineWidth = 2;
  for (let x = -220; x < ANCHO + 220; x += 20) {
    g.beginPath(); g.moveTo(x, 196); g.lineTo(x + 110, 0); g.stroke();
  }
  g.restore();

  const sello = await cargar("/marca/logo-b.png");
  if (sello) g.drawImage(sello, MARGEN, 52, 62, 62);
  const xT = MARGEN + (sello ? 82 : 0);
  t(p.ojo, xT, 66, `700 17px ${sans}`, acento, "left", 2.6);
  t(p.titulo, xT, 112, `900 44px ${sans}`, "#fff", "left", -0.8);
  t(p.sub, xT, 146, `500 20px ${cuerpo}`, "#9A9A95");

  /* ---------- 2 · LA FRANJA DEL ACENTO ---------- */
  const yH = 196, hH = HERO;
  caja(0, yH, ANCHO, hH, acento);
  /* El corte diagonal de la derecha. */
  g.save(); g.beginPath(); g.rect(0, yH, ANCHO, hH); g.clip();
  g.beginPath();
  g.moveTo(ANCHO - 250, yH); g.lineTo(ANCHO, yH); g.lineTo(ANCHO, yH + hH); g.lineTo(ANCHO - 155, yH + hH);
  g.closePath(); g.fillStyle = rgba(c.sobre, 0.08); g.fill();
  g.restore();

  /* LAS TRES CIFRAS GRANDES, una al lado de la otra: adherencia, cumplimiento y lo que se movió y no
     entra en el %. Esta última va más suave: se ve, pero no entra en ningún porcentaje.
     EL RÓTULO SE ACHICA SI NO CABE: «SE MOVIÓ Y NO ENTRA EN EL %» es más largo que «ADHERENCIA», y la
     tercera columna llega justo al borde; un texto que se sale de la foto no se lee. */
  const cabe = (txt: string, peso: number, tam: number, fam: string, ls: number, ancho: number) => {
    let z = tam;
    for (; z > 11; z--) {
      g.font = `${peso} ${z}px ${fam}`; esp(ls);
      const w = g.measureText(txt).width; esp(0);
      if (w <= ancho) break;
    }
    return `${peso} ${z}px ${fam}`;
  };
  const grande = (x: number, rot: string, val: string, bajo: string, info = false) => {
    const col = info ? rgba(c.sobre, 0.72) : sobre;
    const ancho = ANCHO - MARGEN - (x + 32);
    caja(x, yH + 46, 9, 150, info ? rgba(c.sobre, 0.35) : sobre);
    t(rot, x + 32, yH + 76, cabe(rot, 700, 17, sans, 2.4, Math.min(ancho, 300)), col, "left", 2.4);
    t(val, x + 32, yH + 160, `900 92px ${sans}`, col, "left", -4);
    t(bajo, x + 32, yH + 196, cabe(bajo, 600, 20, cuerpo, 0, Math.min(ancho, 300)), col);
  };
  grande(MARGEN, "ADHERENCIA", pc(p.adherencia), p.bajo);
  grande(MARGEN + 350, "CUMPLIMIENTO", pc(p.cumplimiento), p.cumplBajo);
  grande(MARGEN + 700, "SE MOVIÓ Y NO ENTRA EN EL %", nf.format(p.noMide), p.noMideBajo, true);

  /* La cinta y su leyenda, a todo el ancho. */
  const xC = MARGEN, wC = ANCHO - MARGEN * 2, yCinta = yH + 232;
  caja(xC, yCinta, wC, 34, rgba(c.sobre, 0.16));
  const wOk = Math.round(wC * p.tramos.ok), wEx = Math.round(wC * p.tramos.extra);
  caja(xC, yCinta, wOk, 34, sobre);
  caja(xC + wOk, yCinta, wEx, 34, rgba(c.sobre, 0.45));

  let xL = xC;
  for (const l of p.leyenda) {
    const col = l.tramo === "ok" ? sobre : l.tramo === "extra" ? rgba(c.sobre, 0.45) : rgba(c.sobre, 0.22);
    caja(xL, yCinta + 52, 16, 16, col);
    t(l.rot, xL + 24, yCinta + 66, `600 19px ${cuerpo}`, sobre);
    g.font = `600 19px ${cuerpo}`;
    xL += 24 + g.measureText(l.rot).width + 30;
  }

  /* Las tarjetas blancas. */
  const nM = p.mini.length, gap = 2;
  const wM = Math.floor((wC - gap * (nM - 1)) / nM);
  p.mini.forEach((m, i) => {
    const x = xC + i * (wM + gap), y = yH + 330, h = 108;
    caja(x, y, wM, h, "#fff");
    /* EL RÓTULO SE ENCOGE HASTA QUE CABE. «CARGA MOVIDA» con el cuerpo
       de «PLANEADOS» se salía de su tarjeta y se leía «CARGA MOVIDA»
       partido por el borde de la de al lado. */
    let tam = 14;
    esp(1.2); g.font = `700 ${tam}px ${sans}`;
    while (g.measureText(m.rot).width > wM - 28 && tam > 10) { tam -= 0.5; g.font = `700 ${tam}px ${sans}` }
    esp(0);
    t(m.rot, x + 14, y + 34, `700 ${tam}px ${sans}`, gris, "left", 1.2);
    const col = m.tono === "bien" ? VERDE : m.tono === "mal" ? ROJO : tinta;
    t(m.valor, x + 14, y + 82, `900 36px ${sans}`, col, "left", -0.5);
  });

  let y = yH + hH;

  /* ---------- 3 · POR TIPO ---------- */
  if (p.tipos.length) {
    t("Por tipo de viaje", MARGEN, y + 42, `900 27px ${sans}`, tinta);
    t("cumplido sobre planeado", ANCHO - MARGEN, y + 42, `500 19px ${cuerpo}`, gris, "right");
    y += 58;
    /* LAS COLUMNAS, MEDIDAS Y NO A OJO. La primera versión las puso a
       «tanto desde la derecha» sin comprobar que la anterior cupiera, y
       «Plan» y «Cumplido» se pisaron: en la foto se leía «PCamplido».
       Aquí van con su ancho, de derecha a izquierda, y cada una empieza
       donde termina la otra.

       LA BARRA Y SU NÚMERO VAN AL FINAL, pegados: son una sola cosa. */
    const xBarra = ANCHO - MARGEN - 96;      // la barrita
    const xPct = xBarra - 16;                // el número, a su izquierda
    const COL = 118;                         // cada columna de cifras
    const cFalta = xPct - 96;
    const cAdic = cFalta - COL;
    const cCump = cAdic - COL;
    const cPlan = cCump - COL;
    t("Tipo", MARGEN, y + 26, `700 15px ${sans}`, gris, "left", 1.6);
    t("Plan", cPlan, y + 26, `700 15px ${sans}`, gris, "right", 1.6);
    t("Cumplido", cCump, y + 26, `700 15px ${sans}`, gris, "right", 1.6);
    t("Adicional", cAdic, y + 26, `700 15px ${sans}`, gris, "right", 1.6);
    t("Faltan", cFalta, y + 26, `700 15px ${sans}`, gris, "right", 1.6);
    t("Adherencia", ANCHO - MARGEN, y + 26, `700 15px ${sans}`, gris, "right", 1.6);
    caja(MARGEN, y + 38, ANCHO - MARGEN * 2, 1, linea);
    y += 40;
    p.tipos.forEach((x, i) => {
      const yy = y + i * 56;
      /* El nombre se encoge si hace falta: «Averías / isotanque» no
         puede meterse debajo de la columna de Plan. */
      let tn = 22;
      g.font = `700 ${tn}px ${cuerpo}`;
      while (g.measureText(x.nombre).width > cPlan - MARGEN - 70 && tn > 14) {
        tn -= 1; g.font = `700 ${tn}px ${cuerpo}`;
      }
      t(x.nombre, MARGEN, yy + 36, `700 ${tn}px ${cuerpo}`, tinta);
      t(x.plan, cPlan, yy + 36, `500 22px ${cuerpo}`, tinta, "right");
      t(x.cumplido, cCump, yy + 36, `500 22px ${cuerpo}`, tinta, "right");
      t(x.adicional, cAdic, yy + 36, `500 22px ${cuerpo}`, tinta, "right");
      t(x.falta, cFalta, yy + 36, `500 22px ${cuerpo}`, x.falta === "—" ? tinta : ROJO, "right");
      /* La barrita: ver el 50% al lado de una barra a la mitad dice más
         que el número solo. */
      const col = x.pct == null ? gris : x.pct >= 100 ? VERDE : x.pct > 0 ? acento : ROJO;
      caja(xBarra, yy + 24, 96, 9, "#F0F0EC");
      if (x.pct != null) caja(xBarra, yy + 24, Math.round(96 * Math.min(x.pct, 100) / 100), 9, col);
      t(pc(x.pct), xPct, yy + 36, `800 22px ${sans}`, col, "right");
      caja(MARGEN, yy + 55, ANCHO - MARGEN * 2, 1, claro(c.tinta, 0.07));
    });
    y += p.tipos.length * 56;
  }

  /* ---------- 4 · EL PIE ---------- */
  caja(0, y, ANCHO, ALTO - y, claro(c.tinta, 0.04));
  caja(0, y, ANCHO, 1, linea);
  t(p.pie, MARGEN, y + 43, `500 19px ${cuerpo}`, gris);

  return cv;
}

/* ==================================================================
   LA HOJA «POR PLACA»: la segunda imagen de la ventana para copiar (como las hojas del cierre de
   Quiebra en sitio). Banda negra, las cifras de las placas en la franja del acento y la tablita
   placa × tipo de viaje, en viajes o en carga. Sale de la MISMA matriz que pinta la pantalla.
   ================================================================== */
export type DatosPlacas = {
  titulo: string; ojo: string; fecha: string; hora: string;
  metrica: "viajes" | "carga";
  /** `por` de cada fila y del total viene ya en la métrica escogida (viajes o carga). */
  matriz: MatrizFoto;
};

/** En la imagen caben hasta 7 tipos y 40 placas: lo demás se junta en «Otros» y en «Otras N».
 *  Las cuentas no cambian: solo se agrupan para que se lea en el celular. */
const MAX_COLS_PLACA = 7, MAX_FILAS_PLACA = 40;
function juntarMatriz(m: MatrizFoto): MatrizFoto {
  const junta = (xs: number[]) => (m.cols.length > MAX_COLS_PLACA
    ? [...xs.slice(0, MAX_COLS_PLACA - 1), xs.slice(MAX_COLS_PLACA - 1).reduce((a, b) => a + b, 0)] : xs);
  const cols = m.cols.length > MAX_COLS_PLACA ? [...m.cols.slice(0, MAX_COLS_PLACA - 1), "Otros"] : m.cols;
  let filas = m.filas.map((f) => ({ ...f, por: junta(f.por) }));
  if (filas.length > MAX_FILAS_PLACA) {
    const resto = filas.slice(MAX_FILAS_PLACA - 1);
    const suma = (k: "vacios" | "viajes" | "carga" | "saltos") => resto.reduce((a, f) => a + f[k], 0);
    filas = [...filas.slice(0, MAX_FILAS_PLACA - 1), {
      placa: `Otras ${resto.length}`, por: cols.map((_, i) => resto.reduce((a, f) => a + (f.por[i] ?? 0), 0)),
      vacios: suma("vacios"), viajes: suma("viajes"), carga: suma("carga"), saltos: suma("saltos"),
    }];
  }
  const max = Math.max(1, ...filas.filter((f) => !f.placa.startsWith("Otras ")).flatMap((f) => f.por));
  return { cols, conVacios: m.conVacios, max, filas, tot: { ...m.tot, por: junta(m.tot.por) } };
}

export async function lienzoPlacas(d: DatosPlacas, c: ColoresFoto): Promise<HTMLCanvasElement> {
  const m = juntarMatriz(d.matriz);
  /* LAS COLUMNAS, MEDIDAS: la placa, cada tipo con su ancho y las cuatro fijas de la derecha. Si hay muchos
     tipos la imagen se ensancha en vez de apretar los números hasta que no se lean. */
  const fijas: { rot: string; w: number }[] = [
    ...(m.conVacios ? [{ rot: "Vacíos", w: 96 }] : []),
    { rot: "Viajes", w: 100 }, { rot: "Carga", w: 132 }, { rot: "Saltos", w: 92 },
  ];
  const anchoFijas = fijas.reduce((a, x) => a + x.w, 0);
  const W_PLACA = 150, W_TIPO_MIN = 112;
  const W = Math.max(ANCHO, MARGEN * 2 + W_PLACA + anchoFijas + m.cols.length * W_TIPO_MIN);
  const FILA = 46, CAB = 196, HERO_P = 176;
  const ALTO = CAB + HERO_P + 58 + 40 + (m.filas.length + 1) * FILA + 8 + 70;
  const E = 2;
  const cv = document.createElement("canvas");
  cv.width = W * E; cv.height = ALTO * E;
  const g = cv.getContext("2d")!; g.scale(E, E);

  const tinta = "#" + c.tinta, acento = "#" + c.acento;
  const gris = claro(c.tinta, 0.58), linea = claro(c.tinta, 0.14);
  const sans = "Archivo, 'IBM Plex Sans', system-ui, sans-serif";
  const cuerpo = "'IBM Plex Sans', system-ui, sans-serif";
  const mono = "'IBM Plex Mono', ui-monospace, monospace";
  const esp = (px: number) => { (g as unknown as { letterSpacing: string }).letterSpacing = `${px}px` };
  const t = (txt: string, x: number, y: number, font: string, color: string, al: CanvasTextAlign = "left", ls = 0) => {
    g.font = font; g.fillStyle = color; g.textAlign = al; esp(ls); g.fillText(txt, x, y); esp(0);
  };
  const caja = (x: number, y: number, w: number, h: number, relleno: string) => { g.fillStyle = relleno; g.fillRect(x, y, w, h) };
  const ajusta = (txt: string, peso: number, tam: number, fam: string, ancho: number, ls = 0) => {
    let z = tam;
    for (; z > 11; z--) { g.font = `${peso} ${z}px ${fam}`; esp(ls); const w = g.measureText(txt).width; esp(0); if (w <= ancho) break }
    return `${peso} ${z}px ${fam}`;
  };

  caja(0, 0, W, ALTO, "#fff");

  /* 1 · LA BANDA NEGRA, igual a la de la hoja «Cierre». */
  caja(0, 0, W, CAB, tinta);
  g.save(); g.beginPath(); g.rect(0, 0, W, CAB); g.clip();
  g.strokeStyle = "rgba(255,255,255,.07)"; g.lineWidth = 2;
  for (let x = -220; x < W + 220; x += 20) { g.beginPath(); g.moveTo(x, CAB); g.lineTo(x + 110, 0); g.stroke() }
  g.restore();
  const sello = await cargar("/marca/logo-b.png");
  if (sello) g.drawImage(sello, MARGEN, 52, 62, 62);
  const xT = MARGEN + (sello ? 82 : 0);
  const titulo = `${d.titulo} · por placa`;
  t(d.ojo, xT, 66, ajusta(d.ojo, 700, 17, sans, W - xT - MARGEN, 2.6), acento, "left", 2.6);
  t(titulo, xT, 112, ajusta(titulo, 900, 44, sans, W - xT - MARGEN, -0.8), "#fff", "left", -0.8);
  t(`${d.fecha} · foto de las ${d.hora}`, xT, 146, `500 20px ${cuerpo}`, "#9A9A95");

  /* 2 · LA FRANJA DEL ACENTO: las cifras de las placas en tarjetas blancas. */
  const yH = CAB;
  caja(0, yH, W, HERO_P, acento);
  const kpis: { rot: string; val: string; tono?: string }[] = [
    { rot: "PLACAS", val: nf.format(d.matriz.filas.length) },
    { rot: "VIAJES", val: nf.format(m.tot.viajes) },
    ...(m.conVacios ? [{ rot: "VACÍOS APARTE", val: nf.format(m.tot.vacios) }] : []),
    { rot: "CARGA MOVIDA", val: nf.format(m.tot.carga) },
    { rot: "SALTOS DE RUTA", val: nf.format(m.tot.saltos), tono: m.tot.saltos ? ROJO : undefined },
  ];
  /* Directo sobre el acento, sin tarjetas blancas: la raya oscura a la izquierda de cada cifra, como
     ADHERENCIA y CUMPLIMIENTO en la hoja «Cierre». */
  const sobre = "#" + c.sobre;
  const wC = W - MARGEN * 2, wK = Math.floor(wC / kpis.length);
  kpis.forEach((k, i) => {
    const x = MARGEN + i * wK, y = yH + 30;
    caja(x, y, 7, 116, sobre);
    t(k.rot, x + 26, y + 24, ajusta(k.rot, 700, 15, sans, wK - 44, 2.2), sobre, "left", 2.2);
    t(k.val, x + 24, y + 96, ajusta(k.val, 900, 70, sans, wK - 44, -3), k.tono === ROJO ? ROJO : sobre, "left", -3);
  });

  /* 3 · LA TABLITA: placa × tipo de viaje. */
  let y = yH + HERO_P;
  t("Placa × tipo de viaje", MARGEN, y + 42, `900 27px ${sans}`, tinta);
  t(d.metrica === "carga" ? "carga movida por tipo" : "viajes por tipo", W - MARGEN, y + 42, `500 19px ${cuerpo}`, gris, "right");
  y += 58;
  const xTipos = MARGEN + W_PLACA;
  const wTipo = m.cols.length ? Math.floor((W - MARGEN - anchoFijas - xTipos) / m.cols.length) : 0;
  const derTipo = (i: number) => xTipos + wTipo * (i + 1) - 12;
  let xx = W - MARGEN - anchoFijas;
  const derFija = fijas.map((f) => { xx += f.w; return xx - 12 });
  /* El nombre del tipo: en un renglón si cabe a 13 px o más; si no, en dos («CASCO / VIDRIO»),
     nunca en letra diminuta. */
  const rotulo = (txt: string, xDer: number, ancho: number) => {
    const T = txt.toUpperCase(), cabe = (x: string, z: number) => { g.font = `700 ${z}px ${sans}`; esp(1.2); const w = g.measureText(x).width; esp(0); return w <= ancho - 16 };
    if (cabe(T, 13) || !T.includes(" ")) { t(T, xDer, y + 26, ajusta(T, 700, 15, sans, ancho - 16, 1.2), gris, "right", 1.2); return }
    const pal = T.split(" "); let corte = 1, mejor = Infinity;
    for (let i = 1; i < pal.length; i++) { const d = Math.abs(pal.slice(0, i).join(" ").length - pal.slice(i).join(" ").length); if (d < mejor) { mejor = d; corte = i } }
    const l1 = pal.slice(0, corte).join(" "), l2 = pal.slice(corte).join(" ");
    const f1 = ajusta(l1, 700, 13, sans, ancho - 16, 1.2), f2 = ajusta(l2, 700, 13, sans, ancho - 16, 1.2);
    t(l1, xDer, y + 14, f1, gris, "right", 1.2); t(l2, xDer, y + 31, f2, gris, "right", 1.2);
  };
  t("PLACA", MARGEN, y + 26, `700 15px ${sans}`, gris, "left", 1.6);
  m.cols.forEach((n, i) => rotulo(n, derTipo(i), wTipo));
  fijas.forEach((f, i) => rotulo(f.rot, derFija[i], f.w));
  caja(MARGEN, y + 38, W - MARGEN * 2, 1, linea);
  y += 40;
  const fila = (f: MatrizFoto["filas"][number], yy: number, total: boolean, indice: number) => {
    if (total) { caja(MARGEN, yy, W - MARGEN * 2, FILA, claro(c.tinta, 0.07)); caja(MARGEN, yy, W - MARGEN * 2, 2, tinta) }
    else if (indice % 2 === 1) caja(MARGEN, yy, W - MARGEN * 2, FILA, claro(c.tinta, 0.025));
    t(f.placa, MARGEN + 2, yy + 31, total ? `800 19px ${sans}` : ajusta(f.placa, 700, 20, mono, W_PLACA - 12), tinta);
    f.por.forEach((n, i) => {
      if (n > 0 && !total && !f.placa.startsWith("Otras ")) {
        g.fillStyle = rgba(c.acento, 0.14 + 0.56 * Math.min(1, n / m.max));
        g.fillRect(xTipos + wTipo * i + 3, yy + 5, wTipo - 6, FILA - 10);
      }
      t(n ? nf.format(n) : "·", derTipo(i), yy + 31, `${total ? 800 : 600} 20px ${cuerpo}`, n ? tinta : gris, "right");
    });
    const vals = [...(m.conVacios ? [f.vacios] : []), f.viajes, f.carga, f.saltos];
    vals.forEach((v, i) => {
      const esSalto = i === vals.length - 1, esViajes = fijas[i].rot === "Viajes";
      if (esViajes) caja(derFija[i] - fijas[i].w + 14, yy + 6, 3, FILA - 12, acento);
      t(v ? nf.format(v) : "·", derFija[i], yy + 31, `${total || esViajes ? 800 : 500} 20px ${cuerpo}`,
        !v ? gris : esSalto ? ROJO : tinta, "right");
    });
    caja(MARGEN, yy + FILA - 1, W - MARGEN * 2, 1, claro(c.tinta, 0.07));
  };
  m.filas.forEach((f, i) => fila(f, y + i * FILA, false, i));
  y += m.filas.length * FILA;
  fila({ placa: "Total", ...m.tot }, y, true, 0);
  y += FILA + 8;

  /* 4 · EL PIE */
  caja(0, y, W, ALTO - y, claro(c.tinta, 0.04));
  caja(0, y, W, 1, linea);
  t("Viajes registrados por placa · los anulados no entran · los vacíos van aparte · saltos: salió de un sitio distinto a donde llegó",
    MARGEN, y + 43, ajusta("Viajes registrados por placa · los anulados no entran · los vacíos van aparte · saltos: salió de un sitio distinto a donde llegó", 500, 19, cuerpo, W - MARGEN * 2), gris);
  return cv;
}

/**
 * ENTREGARLA. En el celular se abre el menú de compartir —de ahí sale
 * WhatsApp— y en el computador se copia al portapapeles, que es lo que
 * se pidió: pegar la foto, no un archivo. Si ninguna de las dos se
 * puede, se baja.
 *
 * Devuelve QUÉ pasó, para que el botón diga la verdad: «Copiado» cuando
 * de verdad quedó en el portapapeles y «Descargada» cuando no.
 */
export async function entregarFoto(b: Blob, nombre: string, titulo: string):
  Promise<"compartido" | "copiado" | "bajado"> {
  const f = new File([b], nombre, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [f] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try { await nav.share({ files: [f], title: titulo }); return "compartido" } catch (e) {
      /* En Android, copiar una imagen y pegarla en WhatsApp llega como un enlace: si cerró el menú, no se copia nada. */
      if (/Android/i.test(navigator.userAgent) && (e as { name?: string })?.name === "AbortError") return "compartido";
    }
  }
  /* En Android el portapapeles de imágenes no sirve (WhatsApp lo muestra como «Portapapeles»): se baja y se manda desde la Galería. */
  if (/Android/i.test(navigator.userAgent)) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return "bajado";
  }
  /* El portapapeles de imágenes solo acepta PNG y solo con permiso; si
     no está, se baja, que nunca falla. */
  try {
    const CI = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
    if (CI && navigator.clipboard?.write) {
      await navigator.clipboard.write([new CI({ "image/png": b })]);
      return "copiado";
    }
  } catch { /* sin permiso */ }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b); a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return "bajado";
}
