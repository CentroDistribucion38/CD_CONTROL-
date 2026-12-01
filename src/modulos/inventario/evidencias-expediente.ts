/**
 * EL INFORME DE EVIDENCIAS DEL CONTEO, COMO EXPEDIENTE POR UBICACIÓN (opción C, dic 2026).
 *
 * «Transformémoslo, alineémoslo a como tengo el de análisis de diferencia: más profesional, más limpio, más wow.»
 * Escogida la C: el mismo diseño aprobado del informe de cierre (`cierre-pdf.ts` / `cierre-word.ts`: carta, logo
 * arriba, la B de agua, secciones numeradas, tablas sin rellenos, rojo solo para lo malo) y el cuerpo organizado
 * POR UBICACIÓN: cada una con su ficha —sus fotos numeradas y la tabla de lo que se encontró, con la política del
 * PNC—, en el orden de gravedad del análisis.
 *
 *   1  Resumen del conteo      tabla de dos columnas + la lectura del periodo (lo que falta, en rojo)
 *   2  Por día                 solo si el periodo tiene más de un día
 *   3  Ubicaciones con novedad índice, con la página de su ficha en el PDF
 *   4  Evidencias por ubicación las fichas
 *   5  PNC y política de bloqueo (si hay PNC)
 *   Anexo                      todas las novedades, una fila cada una
 *
 * NO NOMBRA A NADIE («no voy a perjudicar a las personas»). No calcula: recibe el análisis ya hecho. Es pura.
 */
import { TIPOS, TIPO, TEND, diaCorto, diaTxt, hlTxt, lecturas, unTxt, sumaMedidas, type Analisis, type Novedad } from "./evidencias";
import { periodoTxt, type Bloque, type CeldaT, type Col, type Foto } from "./evidencias-informe";

export const OJO_EVIDENCIAS = "INVENTARIO · EVIDENCIAS DEL CONTEO";
export const OJO_EVIDENCIAS_PORTADA = "INVENTARIO · CONTEO · BODEGA 38";
const ROJO = "#B3261E";
const GRIS = "#6B7078";

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const n0 = (v: number) => nf.format(v);
const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" });
const plural = (v: number, uno: string, varios: string) => `${n0(v)} ${v === 1 ? uno : varios}`;
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);
const orden = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true });
const NOMBRE: Record<string, [string, string]> = {
  averia: ["avería", "averías"], pnc: ["PNC", "PNC"], mezclado: ["módulo mezclado", "módulos mezclados"], sin_acceso: ["sin acceso", "sin acceso"],
};
/** La fecha larga con mayúscula: «Martes, 1 de diciembre de 2026». */
export const fechaLargaEv = (iso: string) => {
  const t = new Date(iso + "T12:00:00Z").toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
/** El periodo para la cabecera y el pie: un día con su fecha larga; varios, «1 dic al 7 dic». */
export const periodoLargo = (desde: string, hasta: string) => (desde === hasta ? fechaLargaEv(desde) : periodoTxt(desde, hasta));

export type OpcionesExpediente = {
  desde: string; hasta: string; tiposTxt: string; generado: string;
  /** Los tipos escogidos (sin PNC escogido, el informe no habla de PNC). Vacío = todos. */
  tipos?: string[];
  /** Fotos ya bajadas, por ruta del bucket. */
  fotos: Map<string, Foto>;
  /** La página de la ficha de cada ubicación (por id), para el índice. `undefined` = el índice va sin columna de
   *  página (el Word); `{}` = la columna va con «—» (la primera pasada del PDF, que mide). */
  paginas?: Record<string, number>;
};

/** La política de un PNC como texto: lo malo en rojo. */
const politica = (n: Novedad): CeldaT =>
  n.tipo !== "pnc" ? { x: "—", color: GRIS }
    : n.cumple == null ? { x: "Sin responder", color: GRIS }
    : n.cumple ? { x: "Cumple", bold: true }
    : { x: `No cumple${n.pnc_rotulo === false ? " · sin rótulo" : ""}${n.pnc_bloqueo_mecanico === false ? " · sin bloqueo" : ""}`, bold: true, color: ROJO };

/** ¿A esta novedad le falta la cantidad? (avería o PNC con material y sin cajas). */
const sinCantidad = (n: Novedad) => (n.tipo === "averia" || n.tipo === "pnc") && !!n.material && !n.cajas;

export function construirExpediente(a: Analisis, novs: Novedad[], o: OpcionesExpediente): Bloque[] {
  const B: Bloque[] = [];
  const unDia = o.desde === o.hasta;
  const conPnc = !o.tipos?.length || o.tipos.includes("pnc");
  const vivos = TIPOS.filter((t) => a.porTipo[t.k] > 0);
  const contadas = a.porDia.reduce((s, d) => s + d.contadas, 0);
  const faltan = novs.filter(sinCantidad);
  let nSec = 0;
  const sec = () => String(++nSec);

  /* ---------- PORTADA ---------- */
  B.push({
    t: "portada", titulo: "Informe de evidencias del conteo",
    sub: `${periodoLargo(o.desde, o.hasta)} · Bodega 38`,
    meta: [
      ...(unDia ? [] : [`Periodo: ${periodoTxt(o.desde, o.hasta)} (${a.dias.length} días)`]),
      `Qué se cuenta como novedad: ${o.tiposTxt}`,
      `Generado: ${o.generado}`,
    ],
  });

  /* ---------- 1 · RESUMEN ---------- */
  B.push({ t: "modulo", n: sec(), titulo: "Resumen del conteo", seguido: true });
  const filas: Extract<Bloque, { t: "pares" }>["filas"] = [
    { a: [unDia ? "Ubicaciones contadas" : "Ubicaciones contadas (suma de los días)", n0(contadas)], b: ["Novedades", n0(a.total)], fuerte: true },
    { a: ["Ubicaciones con novedad", `${n0(a.ubicacionesAfectadas)}${contadas ? ` · ${pct(a.ubicacionesAfectadas, contadas)} %` : ""}`], b: ["Con foto", `${n0(a.fotos)} de ${n0(a.total)}`] },
  ];
  for (const t of vivos) {
    const m = a.medidasPorTipo[t.k];
    const ubis = new Set(novs.filter((x) => x.tipo === t.k).map((x) => x.ubicacion_id ?? "-")).size;
    filas.push({
      a: [t.nombre, `${n0(a.porTipo[t.k])} en ${plural(ubis, "ubic.", "ubic.")}`],
      b: m.cajas ? [`Cajas en ${NOMBRE[t.k]?.[0] ?? t.nombre.toLowerCase()}`, `${n0(m.cajas)} · ${hlTxt(m.hl)} hl`] : undefined,
    });
  }
  const c = a.conteoTendencia;
  const tend = [c.persiste && `${c.persiste} persisten`, c.reincide && `${c.reincide} reinciden`, c.nueva && `${c.nueva} nuevas`, c.ya_no && `${c.ya_no} ya no`].filter(Boolean).join(" · ");
  filas.push({
    sep: true,
    a: conPnc && a.pnc.total
      ? ["PNC que cumplen la política", a.pnc.respondidos ? { x: `${a.pnc.cumplen} de ${a.pnc.respondidos} · ${pct(a.pnc.cumplen, a.pnc.respondidos)} %`, color: a.pnc.noCumplen ? ROJO : undefined } : "sin responder"]
      : ["Días del periodo", n0(a.dias.length)],
    b: ["Tendencia de las ubicaciones", tend || "—"],
  });
  if (faltan.length) filas.push({ a: ["Reportadas sin cantidad", { x: `${n0(faltan.length)} de ${n0(novs.filter((x) => x.tipo === "averia" || x.tipo === "pnc").length)}`, color: ROJO }] });
  B.push({ t: "pares", filas });
  for (const l of lecturas(a)) B.push({ t: "p", texto: l });
  if (faltan.length) {
    const ubis = [...new Set(faltan.map((x) => x.ubicacion ?? "Sin ubicación"))].sort(orden);
    B.push({ t: "p", rojo: true, texto: `${plural(faltan.length, "novedad se reportó", "novedades se reportaron")} con foto pero sin cantidad (cajas), en ${ubis.length === 1 ? ubis[0] : `${ubis.length} ubicaciones`}. Hay que completarlas para que sumen en cajas y hectolitros.` });
  }

  /* ---------- 2 · POR DÍA (solo si hay varios) ---------- */
  if (!unDia) {
    B.push({ t: "modulo", n: sec(), titulo: "Por día", seguido: true });
    B.push({
      t: "tabla", compacta: true, total: true,
      cols: [{ h: "Día", w: 16 }, { h: "Ubic. contadas", w: 12, al: "r" }, { h: "Con novedad", w: 12, al: "r" }, ...vivos.map((t) => ({ h: t.nombre, w: 11, al: "r" as const })), { h: "Total", w: 9, al: "r" }],
      filas: [
        ...a.porDia.map((d): CeldaT[] => [
          { x: diaTxt(d.dia), bold: true }, d.contadas ? n0(d.contadas) : { x: "no se contó", color: GRIS }, n0(d.conNovedad),
          ...vivos.map((t) => (d.porTipo[t.k] ? n0(d.porTipo[t.k]) : "—")), { x: n0(d.total), bold: true },
        ]),
        ["Total", n0(contadas), "", ...vivos.map((t) => n0(a.porTipo[t.k])), n0(a.total)],
      ],
    });
  }

  /* Las novedades de cada ubicación, en el orden del análisis (las más graves primero). Fotos numeradas en ese orden. */
  const porUbi = new Map<string, Novedad[]>();
  for (const x of novs) { const k = x.ubicacion_id ?? "sin-ubicacion"; (porUbi.get(k) ?? porUbi.set(k, []).get(k)!).push(x) }
  let nFoto = 0;
  const numFoto = new Map<Novedad, number>();
  const fichas = a.filas.map((f) => {
    const lista = (porUbi.get(f.id) ?? []).slice().sort((p, q) => p.dia.localeCompare(q.dia) || p.hora.localeCompare(q.hora));
    const fotos: { foto: Foto; n: number }[] = [];
    const vistas = new Set<string>();
    for (const x of lista) {
      if (!x.ruta || !o.fotos.has(x.ruta) || vistas.has(x.ruta)) continue;
      vistas.add(x.ruta); numFoto.set(x, ++nFoto); fotos.push({ foto: o.fotos.get(x.ruta)!, n: nFoto });
    }
    /* Si dos novedades comparten la misma foto, la segunda apunta al mismo número. */
    for (const x of lista) if (!numFoto.has(x) && x.ruta) { const igual = lista.find((y) => y.ruta === x.ruta && numFoto.has(y)); if (igual) numFoto.set(x, numFoto.get(igual)!) }
    return { f, lista, fotos };
  });

  /* ---------- 3 · ÍNDICE ---------- */
  const conPag = o.paginas !== undefined;
  B.push({ t: "modulo", n: sec(), titulo: "Ubicaciones con novedad", sub: conPag ? "En el orden de las fichas: primero las que persisten o reinciden, después las de más novedades. La página es la de su ficha." : "En el orden de las fichas: primero las que persisten o reinciden, después las de más novedades.", seguido: true });
  const colsI: Col[] = [{ h: "Ubicación", w: 18 }, { h: "Tendencia", w: 13 }, ...vivos.map((t) => ({ h: t.nombre, w: 10, al: "r" as const })), { h: "Cajas", w: 11, al: "r" }, { h: "Hl", w: 9, al: "r" }, ...(conPag ? [{ h: "Página", w: 8, al: "r" as const }] : [])];
  B.push({
    t: "tabla", compacta: true, total: true, cols: colsI,
    filas: [
      ...fichas.map(({ f, lista }): CeldaT[] => {
        const m = sumaMedidas(lista);
        const malo = f.tendencia === "persiste" || f.tendencia === "reincide";
        return [{ x: f.clave, bold: true }, malo ? { x: TEND[f.tendencia].nombre, color: ROJO, bold: true } : TEND[f.tendencia].nombre,
          ...vivos.map((t) => (f.tipos[t.k] ? n0(f.tipos[t.k]) : "—")), m.cajas ? n0(m.cajas) : "—", m.hl ? hlTxt(m.hl) : "—",
          ...(conPag ? [{ x: o.paginas![f.id] ? String(o.paginas![f.id]) : "—", color: GRIS }] : [])];
      }),
      (() => { const m = sumaMedidas(novs); return ["Total", `${a.filas.length} ubic.`, ...vivos.map((t) => n0(a.porTipo[t.k])), n0(m.cajas), hlTxt(m.hl), ...(conPag ? [""] : [])] as CeldaT[] })(),
    ],
    nota: a.filas.length ? undefined : "Sin novedades en el periodo.",
  });

  /* ---------- 4 · LAS FICHAS ---------- */
  if (fichas.length) {
    B.push({ t: "modulo", n: sec(), titulo: "Evidencias por ubicación", sub: "Cada ubicación con sus fotos numeradas y lo que se encontró. El número de la foto es el de la tabla." });
    const totalN = a.total || 1;
    fichas.forEach(({ f, lista, fotos }, i) => {
      const m = sumaMedidas(lista);
      const partes = TIPOS.filter((t) => f.tipos[t.k]).map((t) => plural(f.tipos[t.k], ...(NOMBRE[t.k] ?? [t.nombre, t.nombre])));
      if (m.cajas) partes.push(`${n0(m.cajas)} cj`, `${hlTxt(m.hl)} hl`);
      partes.push(`${pct(f.total, totalN)} % de lo encontrado`);
      if (!unDia) partes.push(`${plural(f.diasConNovedad, "día con novedad", "días con novedad")}`);
      B.push({ t: "ficha", id: f.id, clave: f.clave, etiqueta: TEND[f.tendencia].nombre.toUpperCase(), alerta: f.tendencia === "persiste" || f.tendencia === "reincide", linea: partes.join(" · "), fotos, primera: i === 0 });
      const hayPnc = lista.some((x) => x.tipo === "pnc");
      const conMaterial = lista.some((x) => x.material);
      B.push({
        t: "tabla", compacta: true,
        cols: [
          { h: "Foto", w: 6, al: "c" }, { h: unDia ? "Hora" : "Día", w: unDia ? 7 : 11 }, { h: "Tipo", w: 12 },
          ...(conMaterial ? [{ h: "Material", w: 40 }, { h: "Cajas", w: 11, al: "r" as const }, { h: "Hl", w: 7, al: "r" as const }] : []),
          ...(hayPnc ? [{ h: "Política PNC", w: 16 }] : []),
        ],
        filas: lista.map((x): CeldaT[] => [
          numFoto.has(x) ? { x: String(numFoto.get(x)), bold: true } : { x: "—", color: GRIS },
          unDia ? hora(x.hora) : `${diaCorto(x.dia)} ${hora(x.hora)}`,
          TIPO[x.tipo].nombre,
          ...(conMaterial ? [
            x.material ? `${x.codigo ?? ""} ${x.material}`.trim() : { x: "—", color: GRIS },
            sinCantidad(x) ? { x: "sin cantidad", color: ROJO } : x.cajas != null ? n0(x.cajas) : "—",
            x.hl ? hlTxt(x.hl) : "—",
          ] as CeldaT[] : []),
          ...(hayPnc ? [politica(x)] : []),
        ]),
      });
    });
  }

  /* ---------- 5 · PNC ---------- */
  const pnc = novs.filter((x) => x.tipo === "pnc");
  if (conPnc && a.pnc.total > 0) {
    const Mm = a.pnc.medidas;
    B.push({ t: "modulo", n: sec(), titulo: "PNC y política de bloqueo", sub: "Cumple la política si tiene rótulo y bloqueo mecánico. Lo que no cumple sale en rojo." });
    B.push({ t: "pares", filas: [
      { a: ["PNC encontrados", `${n0(a.pnc.total)} en ${plural(new Set(pnc.map((x) => x.ubicacion_id ?? "-")).size, "ubic.", "ubic.")}`], b: ["Cumplen la política", a.pnc.respondidos ? `${n0(a.pnc.cumplen)} · ${pct(a.pnc.cumplen, a.pnc.respondidos)} %` : "—"], fuerte: true },
      { a: ["Cajas", n0(Mm.cajas)], b: ["No cumplen", { x: n0(a.pnc.noCumplen), color: a.pnc.noCumplen ? ROJO : undefined, bold: true }] },
      { a: ["Unidades", unTxt(Mm.unidades)], b: ["Sin rótulo", { x: n0(a.pnc.sinRotulo), color: a.pnc.sinRotulo ? ROJO : undefined, bold: true }] },
      { a: ["Hectolitros", hlTxt(Mm.hl)], b: ["Sin bloqueo mecánico", { x: n0(a.pnc.sinBloqueo), color: a.pnc.sinBloqueo ? ROJO : undefined, bold: true }] },
      ...(a.pnc.sinRespuesta ? [{ a: ["Sin responder", n0(a.pnc.sinRespuesta)] as [string, CeldaT] }] : []),
    ] });
    const malos = pnc.filter((x) => x.cumple !== true);
    if (malos.length) {
      B.push({ t: "sub", texto: "Los que no cumplen o no se respondieron", extra: `· ${malos.length}` });
      B.push({
        t: "tabla", compacta: true,
        cols: [{ h: "Ubicación", w: 13 }, { h: "Material", w: 38 }, { h: "Cajas", w: 9, al: "r" }, { h: "Rótulo", w: 9, al: "c" }, { h: "Bloqueo", w: 9, al: "c" }, { h: "Política", w: 22 }],
        filas: malos.map((x): CeldaT[] => [{ x: x.ubicacion ?? "Sin ubicación", bold: true }, `${x.codigo ?? ""} ${x.material ?? ""}`.trim() || "—",
          x.cajas != null ? n0(x.cajas) : "—", x.pnc_rotulo == null ? "—" : x.pnc_rotulo ? "Sí" : { x: "No", color: ROJO, bold: true },
          x.pnc_bloqueo_mecanico == null ? "—" : x.pnc_bloqueo_mecanico ? "Sí" : { x: "No", color: ROJO, bold: true }, politica(x)]),
      });
    } else {
      B.push({ t: "p", texto: `Los ${n0(a.pnc.total)} PNC del periodo tienen rótulo y bloqueo mecánico: la política se cumple en todos.` });
    }
    if (Mm.sinDato) B.push({ t: "p", gris: true, texto: `${Mm.sinDato} renglón(es) de PNC no traen unidades por caja o hectolitros en el maestro de materiales: no suman en esas dos medidas.` });
  }

  /* ---------- ANEXO ---------- */
  B.push({ t: "modulo", n: "Anexo", titulo: "Todas las novedades, una fila cada una", sub: "Ordenadas por día, hora y ubicación." });
  const todas = novs.slice().sort((p, q) => p.dia.localeCompare(q.dia) || p.hora.localeCompare(q.hora) || orden(p.ubicacion ?? "", q.ubicacion ?? ""));
  B.push({
    t: "tabla", compacta: true,
    cols: [{ h: unDia ? "Hora" : "Día", w: unDia ? 7 : 11 }, { h: "Ubicación", w: 12 }, { h: "Tipo", w: 9 }, { h: "Material", w: 33 }, { h: "Cajas", w: 12, al: "r" }, { h: "Unid.", w: 9, al: "r" }, { h: "Hl", w: 7, al: "r" }, { h: "Foto", w: 6, al: "c" }],
    filas: todas.map((x): CeldaT[] => [
      unDia ? hora(x.hora) : `${diaCorto(x.dia)} ${hora(x.hora)}`, { x: x.ubicacion ?? "Sin ubicación", bold: true }, TIPO[x.tipo].nombre,
      `${x.codigo ?? ""} ${x.material ?? ""}`.trim() || "—", sinCantidad(x) ? { x: "sin cantidad", color: ROJO } : x.cajas != null ? n0(x.cajas) : "—",
      unTxt(x.unidades), hlTxt(x.hl), numFoto.has(x) ? String(numFoto.get(x)) : "—",
    ]),
  });
  return B;
}

export const nombreExpediente = (desde: string, hasta: string, ext: "pdf" | "docx") =>
  `evidencias-conteo-${desde}${hasta !== desde ? `_${hasta}` : ""}.${ext}`;
