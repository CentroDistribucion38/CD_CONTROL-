/**
 * VERTIMIENTO · DASHBOARD Y DETALLE — cada uno una imagen para copiar y pegar (correo, WhatsApp), con la misma cabecera y
 * los mismos tonos de las de casco. El Informe PDF y el Word llevan estas mismas imágenes, así que lo que se ve, se manda.
 *
 * NO CALCULA NADA: pinta el `DatosInformeVert` que arma el tablero con lo que hay al corte.
 */
import { PALETA_MARCA, type Paleta } from "@/modulos/rotlinea/hoja";
import {
  BORDE, FONDO, FOTO, GRIS, HUECO, MARGEN, SUAVE, SUBE,
  altoTabla, anchosTabla, cabecera, dibujarTabla, espaciado, letra, medidor, pie, recortar,
  type Caja, type ColTabla, type Ctx,
} from "@/modulos/foto";

export const ORO = "#B58200", AMBAR = "#FFC300", DURAZNO = "#FFDCA3", GRAFITO = "#3B3B3B";
const TURNO: Record<number, string> = { 1: AMBAR, 2: ORO, 3: GRAFITO };

export type SkuInformeVert = { sku: string; descripcion: string; familia: string; pendiente: number; bts: number; fuera: number; lugares: string[]; hl: number; avance: number | null; deMas: number };
export type DatosInformeVert = {
  corte: string;
  pendHl: number; pendCj: number; skus: number;
  inicialHl: number; bajasHl: number; vertidoHl: number; deMasCj: number; deMasAbiertos: number;
  btsHl: number; fueraHl: number;
  pct: number; ritmo: number; fin: string | null;
  curva: { f: string; v: number }[];
  ubicaciones: { k: string; v: number; p: number; c: string }[];
  familias: { k: string; v: number; p: number }[];
  turnos: { d: string; t: Record<number, number>; total: number }[];
  isotanques: { d: string; v: number }[];
  filas: SkuInformeVert[];
};
type Extra = { paleta?: Paleta; logo?: CanvasImageSource | null; generado?: Date };

const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_L = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const corta = (iso: string) => `${Number(iso.slice(8, 10))}-${MESES[Number(iso.slice(5, 7)) - 1]}`;
export const larga = (iso: string) => `${Number(iso.slice(8, 10))} de ${MESES_L[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
export const nombreDashboardVert = (corte: string) => `vertimiento-dashboard-${corte}.png`;
export const nombreDetalleVert = (corte: string) => `vertimiento-detalle-${corte}.png`;
const chips = (d: DatosInformeVert) => ["Se vierte en BTS", `Corte ${corta(d.corte)}`];

function nuevoLienzo(W: number, H: number) {
  const c = document.createElement("canvas");
  c.width = W * FOTO.escala; c.height = H * FOTO.escala;
  const ctx = c.getContext("2d")!;
  ctx.scale(FOTO.escala, FOTO.escala); ctx.textBaseline = "middle";
  ctx.fillStyle = FONDO; ctx.fillRect(0, 0, W, H);
  return { c, ctx };
}
function panel(ctx: Ctx, TINTA: string, b: Caja, t: string, der?: { leyenda?: { t: string; col: string }[]; nota?: string }) {
  ctx.fillStyle = "#FFFFFF"; ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.strokeStyle = BORDE; ctx.lineWidth = 1; ctx.strokeRect(b.x + .5, b.y + .5, b.w - 1, b.h - 1);
  ctx.fillStyle = AMBAR; ctx.fillRect(b.x + 16, b.y + 18, 10, 10);
  letra(ctx, 800, 15); ctx.fillStyle = TINTA; ctx.textAlign = "left";
  espaciado(ctx, t.toUpperCase(), b.x + 34, b.y + 24);
  if (der?.nota) { letra(ctx, 600, 13); ctx.fillStyle = GRIS; ctx.textAlign = "right"; ctx.fillText(der.nota, b.x + b.w - 16, b.y + 24) }
  if (der?.leyenda?.length) {
    letra(ctx, 700, 12.5); let lx = b.x + b.w - 16;
    for (const l of [...der.leyenda].reverse()) {
      const tw = ctx.measureText(l.t).width; lx -= tw;
      ctx.fillStyle = GRIS; ctx.textAlign = "left"; ctx.fillText(l.t, lx, b.y + 24);
      lx -= 16; ctx.fillStyle = l.col; ctx.fillRect(lx, b.y + 18, 11, 11); lx -= 16;
    }
  }
  return { x: b.x + 16, y: b.y + 48, w: b.w - 32, h: b.h - 62 };
}
const vacio = (ctx: Ctx, a: Caja, t: string) => { letra(ctx, 500, 14); ctx.fillStyle = GRIS; ctx.textAlign = "center"; ctx.fillText(t, a.x + a.w / 2, a.y + a.h / 2) };
function escala(max: number) {
  const crudo = Math.max(max, 1) / 4, mag = Math.pow(10, Math.floor(Math.log10(crudo))), f = crudo / mag;
  const paso = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
  return { paso, tope: Math.ceil(Math.max(max, 1) / paso) * paso };
}

/* =====================================================================
   DASHBOARD
   ===================================================================== */
export function dibujarDashboardVert(d: DatosInformeVert, extra: Extra = {}): HTMLCanvasElement {
  const P = extra.paleta ?? PALETA_MARCA;
  const TINTA = `rgb(${P.tinta.join(",")})`;
  const W = FOTO.ancho, H = 1060, M = MARGEN, G = HUECO;
  const { c, ctx } = nuevoLienzo(W, H);
  cabecera(ctx, W, chips(d), P, extra.logo, "Vertimiento en BTS", `HL pendientes por verter · al ${larga(d.corte)}`);

  const Y1 = 106, H1 = 440, Y2 = Y1 + H1 + G, H2 = H - Y2 - 34;
  const wK = 400, xC = M + wK + G, wC = W - M - xC;

  /* ---------- 1 · LA CIFRA ---------- */
  {
    const b = { x: M, y: Y1, w: wK, h: H1 };
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = BORDE; ctx.strokeRect(b.x + .5, b.y + .5, b.w - 1, b.h - 1);
    ctx.fillStyle = AMBAR; ctx.fillRect(b.x, b.y, b.w, 6);
    letra(ctx, 800, 13); ctx.fillStyle = GRIS; ctx.textAlign = "left"; espaciado(ctx, "HL PENDIENTE POR VERTER", b.x + 22, b.y + 34, 1.2);
    letra(ctx, 900, 80); ctx.fillStyle = TINTA; const t = nf1.format(d.pendHl); ctx.fillText(t, b.x + 20, b.y + 100);
    const tw = ctx.measureText(t).width; letra(ctx, 800, 22); ctx.fillStyle = GRIS; ctx.fillText("HL", b.x + 28 + tw, b.y + 118);
    letra(ctx, 500, 15); ctx.fillStyle = GRIS; ctx.fillText(`${nf0.format(d.pendCj)} cajas · ${d.skus} SKU`, b.x + 22, b.y + 152);
    const px = b.x + 22, pw = b.w - 44, py = b.y + 174;
    ctx.fillStyle = DURAZNO; ctx.fillRect(px, py, pw, 14); ctx.fillStyle = ORO; ctx.fillRect(px, py, pw * d.pct, 14);
    letra(ctx, 700, 13); ctx.fillStyle = TINTA; ctx.fillText(`${Math.round(d.pct * 100)} % vertido`, px, py + 30);
    ctx.textAlign = "right"; ctx.fillStyle = GRIS; ctx.fillText(`${nf1.format(d.inicialHl + d.bajasHl)} HL entraron`, px + pw, py + 30);
    const cel = [
      ["LISTO EN BTS", `${nf1.format(d.btsHl)} HL`], ["POR TRAER A BTS", `${nf1.format(d.fueraHl)} HL`],
      ["VERTIDO", `${nf1.format(d.vertidoHl)} HL`], ["DE MÁS SIN REVISAR", `${d.deMasAbiertos} · ${nf1.format(d.deMasCj)} cj`],
    ];
    const cw = pw / 2, ch = 64, cy0 = py + 54;
    cel.forEach(([k, v], i) => {
      const x = px + (i % 2) * cw, y = cy0 + Math.floor(i / 2) * ch;
      ctx.strokeStyle = "#EEF0F2"; ctx.strokeRect(x + .5, y + .5, cw - 1, ch - 1);
      letra(ctx, 800, 11); ctx.fillStyle = GRIS; ctx.textAlign = "left"; espaciado(ctx, k, x + 12, y + 18, 1);
      letra(ctx, 900, 22); ctx.fillStyle = i === 3 && d.deMasAbiertos ? "#8A5A00" : TINTA; ctx.fillText(v, x + 12, y + 44);
    });
    const fy = b.y + b.h - 74;
    ctx.fillStyle = "#FFF6D6"; ctx.fillRect(px, fy, pw, 56); ctx.fillStyle = AMBAR; ctx.fillRect(px, fy, 5, 56);
    letra(ctx, 900, 18); ctx.fillStyle = TINTA; ctx.textAlign = "left";
    ctx.fillText(d.pendHl <= 0 ? "Todo vertido" : d.fin ? `Termina el ${larga(d.fin)}` : "Sin ritmo todavía", px + 16, fy + 20);
    letra(ctx, 500, 13); ctx.fillStyle = GRIS;
    ctx.fillText(recortar(ctx, d.pendHl <= 0 ? "No queda pendiente." : d.fin ? `A ${nf1.format(d.ritmo)} HL por día (ritmo de los últimos 7 días)` : "No se ha vertido en los últimos 7 días", pw - 24), px + 16, fy + 40);
  }

  /* ---------- LA CURVA ---------- */
  {
    const a = panel(ctx, TINTA, { x: xC, y: Y1, w: wC, h: H1 }, "El pendiente día a día (HL)", { leyenda: [{ t: "Pendiente", col: ORO }, { t: "Proyección", col: GRAFITO }] });
    const s = d.curva;
    if (!s.length) vacio(ctx, a, "Todavía no hay inventario cargado");
    else {
      const ML = 56, top = a.y + 24, base = a.y + a.h - 26;
      const finEje = d.fin ? (difDias(d.corte, d.fin) > 60 ? masDias(d.corte, 60) : d.fin) : d.corte;
      const ini = s[0].f, n = Math.max(difDias(ini, finEje), 1);
      const { paso, tope } = escala(Math.max(...s.map((x) => x.v)) * 1.1);
      const X = (f: string) => a.x + ML + (difDias(ini, f) / n) * (a.w - ML - 10), Y = (v: number) => base - (v / tope) * (base - top);
      for (let v = 0; v <= tope + paso / 1000; v += paso) {
        const yy = Math.round(Y(v)) + .5;
        ctx.strokeStyle = v === 0 ? "#9AA5B1" : "#E6EAF0"; ctx.setLineDash(v === 0 ? [] : [4, 5]);
        ctx.beginPath(); ctx.moveTo(a.x + ML, yy); ctx.lineTo(a.x + a.w, yy); ctx.stroke();
        letra(ctx, 500, 12); ctx.fillStyle = GRIS; ctx.textAlign = "right"; ctx.fillText(nf0.format(v), a.x + ML - 8, yy);
      }
      ctx.setLineDash([]);
      ctx.beginPath(); s.forEach((p, i) => (i ? ctx.lineTo(X(p.f), Y(p.v)) : ctx.moveTo(X(p.f), Y(p.v))));
      ctx.lineTo(X(s[s.length - 1].f), Y(0)); ctx.lineTo(X(ini), Y(0)); ctx.closePath();
      const gr = ctx.createLinearGradient(0, top, 0, base); gr.addColorStop(0, "rgba(255,195,0,.55)"); gr.addColorStop(1, "rgba(255,220,163,.15)");
      ctx.fillStyle = gr; ctx.fill();
      ctx.beginPath(); s.forEach((p, i) => (i ? ctx.lineTo(X(p.f), Y(p.v)) : ctx.moveTo(X(p.f), Y(p.v))));
      ctx.strokeStyle = ORO; ctx.lineWidth = 3; ctx.stroke(); ctx.lineWidth = 1;
      const u = s[s.length - 1];
      if (d.fin && u.v > 0) {
        const vf = Math.max(u.v - d.ritmo * difDias(d.corte, finEje), 0);
        ctx.setLineDash([7, 6]); ctx.strokeStyle = GRAFITO; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(X(u.f), Y(u.v)); ctx.lineTo(X(finEje), Y(vf)); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
        if (finEje === d.fin) { ctx.fillStyle = GRAFITO; ctx.beginPath(); ctx.arc(X(d.fin), Y(0), 5, 0, Math.PI * 2); ctx.fill(); letra(ctx, 800, 13); ctx.textAlign = "right"; ctx.fillText(`0 HL · ${corta(d.fin)}`, X(d.fin) - 8, Y(0) - 14) }
      }
      ctx.fillStyle = AMBAR; ctx.strokeStyle = ORO; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(X(u.f), Y(u.v), 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.lineWidth = 1;
      letra(ctx, 800, 13.5); const et = `Hoy · ${nf1.format(u.v)} HL`, ew = ctx.measureText(et).width + 18;
      const ex = Math.min(X(u.f) + 12, a.x + a.w - ew), ey = Math.max(Y(u.v) - 34, top);
      ctx.fillStyle = GRAFITO; ctx.fillRect(ex, ey, ew, 26); ctx.fillStyle = "#FFFFFF"; ctx.textAlign = "left"; ctx.fillText(et, ex + 9, ey + 13);
      const nx = 6; letra(ctx, 500, 12.5); ctx.fillStyle = GRIS;
      for (let i = 0; i < nx; i++) { const f = masDias(ini, Math.round((i / (nx - 1)) * n)); ctx.textAlign = i === 0 ? "left" : i === nx - 1 ? "right" : "center"; ctx.fillText(corta(f), X(f), base + 16) }
    }
  }

  /* ---------- 2 · UBICACIÓN · 3 · FAMILIA · 4 · TURNO ---------- */
  const w3 = (W - 2 * M - 2 * G) / 3;
  {
    const a = panel(ctx, TINTA, { x: M, y: Y2, w: w3, h: H2 }, "Dónde está lo que falta");
    if (!d.ubicaciones.length) vacio(ctx, a, "Nada pendiente");
    else {
      const R = Math.min(a.h / 2 - 8, 120), r = R * 0.58, cx = a.x + R + 4, cy = a.y + a.h / 2;
      let a0 = -Math.PI / 2;
      for (const u of d.ubicaciones) {
        const a1 = a0 + u.p * Math.PI * 2;
        ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1); ctx.arc(cx, cy, r, a1, a0, true); ctx.closePath();
        ctx.fillStyle = u.c; ctx.fill(); ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1;
        if (u.p >= 0.05) {
          const am = (a0 + a1) / 2, lr = (R + r) / 2;
          letra(ctx, 900, 14); ctx.fillStyle = u.c === GRAFITO || u.c === ORO ? "#FFFFFF" : "#1B1B1B"; ctx.textAlign = "center";
          ctx.fillText(`${Math.round(u.p * 100)}%`, cx + lr * Math.cos(am), cy + lr * Math.sin(am));
        }
        a0 = a1;
      }
      letra(ctx, 900, 24); ctx.fillStyle = TINTA; ctx.textAlign = "center"; ctx.fillText(nf0.format(d.pendHl), cx, cy - 6);
      letra(ctx, 500, 12); ctx.fillStyle = GRIS; ctx.fillText("HL pendiente", cx, cy + 16);
      const lx = cx + R + 22, lw = a.x + a.w - lx, fh = Math.min(40, a.h / Math.max(d.ubicaciones.length, 1));
      d.ubicaciones.forEach((u, i) => {
        const y = a.y + (a.h - fh * d.ubicaciones.length) / 2 + i * fh + fh / 2;
        ctx.fillStyle = u.c; ctx.fillRect(lx, y - 7, 14, 14);
        letra(ctx, 800, 14); ctx.fillStyle = TINTA; ctx.textAlign = "left"; ctx.fillText(recortar(ctx, u.k, lw - 150), lx + 22, y);
        letra(ctx, 900, 14); ctx.textAlign = "right"; ctx.fillText(`${Math.round(u.p * 100)} %`, lx + lw, y);
        letra(ctx, 600, 13); ctx.fillStyle = GRIS; ctx.fillText(`${nf1.format(u.v)} HL`, lx + lw - 52, y);
      });
    }
  }
  {
    const a = panel(ctx, TINTA, { x: M + w3 + G, y: Y2, w: w3, h: H2 }, "HL pendiente por familia");
    if (!d.familias.length) vacio(ctx, a, "Nada pendiente");
    else {
      const filas = d.familias.slice(0, 8), fh = Math.min(42, a.h / filas.length), max = Math.max(...filas.map((f) => f.v), 1);
      const NOM = 150, VAL = 112, x0 = a.x + NOM, x1 = a.x + a.w - VAL;
      filas.forEach((f, i) => {
        const y = a.y + i * fh + fh / 2;
        letra(ctx, 800, 14); ctx.fillStyle = TINTA; ctx.textAlign = "left"; ctx.fillText(recortar(ctx, f.k, NOM - 12), a.x, y);
        ctx.fillStyle = SUAVE; ctx.fillRect(x0, y - 9, x1 - x0, 18);
        ctx.fillStyle = AMBAR; ctx.fillRect(x0, y - 9, ((x1 - x0) * f.v) / max, 18);
        ctx.fillStyle = ORO; ctx.fillRect(x0 + ((x1 - x0) * f.v) / max - 3, y - 9, 3, 18);
        letra(ctx, 600, 13.5); ctx.fillStyle = TINTA; ctx.textAlign = "right"; ctx.fillText(`${nf1.format(f.v)} · `, a.x + a.w - 40, y);
        letra(ctx, 900, 13.5); ctx.fillText(`${Math.round(f.p * 100)}%`, a.x + a.w, y);
      });
    }
  }
  {
    const suma = (t: number) => d.turnos.reduce((s, x) => s + x.t[t], 0);
    const a = panel(ctx, TINTA, { x: M + 2 * (w3 + G), y: Y2, w: w3, h: H2 }, "HL vertido por turno · 14 días",
      { leyenda: [1, 2, 3].map((t) => ({ t: `T${t} ${nf0.format(suma(t))}`, col: TURNO[t] })) });
    const max = Math.max(...d.turnos.map((x) => x.total), 0);
    if (max <= 0) vacio(ctx, a, "Nada vertido en estos 14 días");
    else {
      const base = a.y + a.h - 20, top = a.y + 20, n = d.turnos.length, pw = a.w / n, bw = pw * 0.66, k = (base - top) / max;
      d.turnos.forEach((x, i) => {
        const bx = a.x + i * pw + (pw - bw) / 2; let yy = base;
        for (const t of [1, 2, 3]) { const h = x.t[t] * k; if (h <= 0) continue; yy -= h; ctx.fillStyle = TURNO[t]; ctx.fillRect(bx, yy, bw, Math.max(1, h - 1)) }
        if (x.total > 0) { letra(ctx, 800, 12); ctx.fillStyle = TINTA; ctx.textAlign = "center"; ctx.fillText(nf0.format(x.total), bx + bw / 2, yy - 9) }
        if (i % 2 === 1 || n <= 7) { letra(ctx, 500, 11.5); ctx.fillStyle = GRIS; ctx.textAlign = "center"; ctx.fillText(x.d.slice(8), bx + bw / 2, base + 12) }
      });
    }
  }
  const iso = d.isotanques.reduce((t, x) => t + x.v, 0);
  pie(ctx, W, H, extra.generado ?? new Date(), `Isotanques llenados en 14 días: ${nf1.format(iso)} · HL con el maestro (unidades por caja × HL).`);
  return c;
}

/* =====================================================================
   DETALLE — un renglón por SKU con pendiente
   ===================================================================== */
export function dibujarDetalleVert(d: DatosInformeVert, extra: Extra = {}): HTMLCanvasElement {
  const P = extra.paleta ?? PALETA_MARCA;
  const TINTA = `rgb(${P.tinta.join(",")})`;
  const W = FOTO.ancho, M = MARGEN, G = HUECO;
  const filas = d.filas.filter((f) => f.pendiente > 0.0005);
  const cols0: ColTabla<SkuInformeVert>[] = [
    { t: "COD", w: 96, v: (f) => f.sku, fuerte: true },
    { t: "MATERIAL", w: 0, v: (f) => f.descripcion, envuelve: true },
    { t: "FAMILIA", w: 150, v: (f) => f.familia, gris: true },
    { t: "PENDIENTE CJ", w: 130, num: true, v: (f) => nf1.format(f.pendiente), fuerte: true },
    { t: "EN BTS CJ", w: 120, num: true, v: (f) => (f.bts ? nf1.format(f.bts) : "—") },
    { t: "POR TRAER CJ", w: 130, num: true, v: (f) => (f.fuera ? nf1.format(f.fuera) : "—") },
    { t: "DÓNDE", w: 230, v: (f) => [...(f.bts > 0.0005 ? ["BTS"] : []), ...f.lugares].join(", ") || "—", gris: true },
    { t: "HL", w: 110, num: true, v: (f) => nf1.format(f.hl), fuerte: true },
    { t: "AVANCE", w: 100, num: true, v: (f) => (f.avance == null ? "—" : `${Math.round(f.avance * 100)} %`) },
    { t: "DE MÁS CJ", w: 110, num: true, v: (f) => (f.deMas ? nf1.format(f.deMas) : "—") },
  ];
  const yTab = 106 + 112 + G;
  const cols = anchosTabla(cols0, W - 2 * M - 32);
  const hTab = 62 + altoTabla(medidor(), cols, filas) + 6;
  const H = yTab + hTab + 34;
  const { c, ctx } = nuevoLienzo(W, H);
  cabecera(ctx, W, chips(d), P, extra.logo, "Detalle por SKU", `Vertimiento · pendiente al ${larga(d.corte)}`);

  /* las tarjetas */
  const tarjetas: [string, string, string, string][] = [
    ["PENDIENTE", `${nf1.format(d.pendHl)} HL`, `${nf0.format(d.pendCj)} cajas · ${d.skus} SKU`, AMBAR],
    ["LISTO EN BTS", `${nf1.format(d.btsHl)} HL`, `${d.pendHl ? Math.round((d.btsHl / d.pendHl) * 100) : 0} % del pendiente`, ORO],
    ["POR TRAER A BTS", `${nf1.format(d.fueraHl)} HL`, d.ubicaciones.filter((u) => u.k !== "BTS").map((u) => u.k).join(" · ") || "nada", DURAZNO],
    ["VERTIDO", `${nf1.format(d.vertidoHl)} HL`, `${Math.round(d.pct * 100)} % de lo que entró`, GRAFITO],
  ];
  const cw = (W - 2 * M - G * 3) / 4;
  tarjetas.forEach(([k, v, s, col], i) => {
    const x = M + i * (cw + G), y = 106;
    ctx.fillStyle = TINTA; ctx.fillRect(x, y, cw, 112); ctx.fillStyle = col; ctx.fillRect(x, y, 8, 112);
    letra(ctx, 800, 13); ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.textAlign = "left"; espaciado(ctx, k, x + 24, y + 24, 1.2);
    letra(ctx, 900, 36); ctx.fillStyle = col === GRAFITO ? "#FFFFFF" : col; ctx.fillText(v, x + 24, y + 62);
    letra(ctx, 600, 13); ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.fillText(recortar(ctx, s, cw - 40), x + 24, y + 94);
  });

  const a = panel(ctx, TINTA, { x: M, y: yTab, w: W - 2 * M, h: hTab }, "Pendiente por SKU", { nota: `${filas.length} SKU con pendiente · de mayor a menor HL` });
  if (!filas.length) vacio(ctx, a, "No queda nada por verter");
  else dibujarTabla(ctx, TINTA, a.x, a.y, a.w, cols, filas, (cc) => (
    cc.t === "COD" ? "TOTAL" : cc.t === "MATERIAL" ? `${filas.length} SKU`
    : cc.t === "PENDIENTE CJ" ? nf1.format(filas.reduce((t, f) => t + f.pendiente, 0))
    : cc.t === "EN BTS CJ" ? nf1.format(filas.reduce((t, f) => t + f.bts, 0))
    : cc.t === "POR TRAER CJ" ? nf1.format(filas.reduce((t, f) => t + f.fuera, 0))
    : cc.t === "HL" ? nf1.format(filas.reduce((t, f) => t + f.hl, 0))
    : cc.t === "DE MÁS CJ" ? nf1.format(filas.reduce((t, f) => t + f.deMas, 0)) : ""));
  /* lo de más en rojo: una marca al lado del renglón no la pinta la tabla común, así que va en el pie */
  pie(ctx, W, H, extra.generado ?? new Date(), filas.some((f) => f.deMas) ? "«De más» = vertido por encima de lo que había en BTS (seguimiento en Control)." : "Pendiente = inventario inicial + bajas − lo vertido.");
  void SUBE;
  return c;
}

function difDias(a: string, b: string) { return Math.round((new Date(b + "T12:00:00").getTime() - new Date(a + "T12:00:00").getTime()) / 86400000) }
function masDias(iso: string, n: number) { const x = new Date(iso + "T12:00:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10) }

/* =====================================================================
   INFORME PDF Y WORD — las mismas dos imágenes, en papel
   ===================================================================== */
type JsPDFCtor = new (o: { orientation: "portrait" | "landscape"; unit: "mm"; format: "a4" }) => {
  addImage: (img: string, fmt: string, x: number, y: number, w: number, h: number) => void;
  addPage: (format?: string, orientation?: "portrait" | "landscape") => void;
  setFontSize: (n: number) => void; setTextColor: (r: number, g: number, b: number) => void; text: (t: string, x: number, y: number, o?: { align?: string }) => void;
  save: (n: string) => void;
};
/** Parte un lienzo alto en trozos de `altoMax` píxeles (para que el detalle largo quepa en varias hojas). */
function trozos(c: HTMLCanvasElement, altoMax: number): HTMLCanvasElement[] {
  if (c.height <= altoMax) return [c];
  const out: HTMLCanvasElement[] = [];
  for (let y = 0; y < c.height; y += altoMax) {
    const t = document.createElement("canvas"); t.width = c.width; t.height = Math.min(altoMax, c.height - y);
    t.getContext("2d")!.drawImage(c, 0, y, c.width, t.height, 0, 0, c.width, t.height);
    out.push(t);
  }
  return out;
}
export function informePdfVert(JsPDF: JsPDFCtor, dash: HTMLCanvasElement, det: HTMLCanvasElement, corte: string) {
  const doc = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pon = (c: HTMLCanvasElement, W: number, H: number) => {
    const m = 8, w = W - 2 * m, h = (c.height / c.width) * w;
    const k = h > H - 2 * m - 6 ? (H - 2 * m - 6) / h : 1;
    /* JPEG y no PNG: el PNG de 3.600 puntos dejaba el PDF en decenas de MB; así queda liviano para mandarlo por correo. */
    doc.addImage(c.toDataURL("image/jpeg", 0.9), "JPEG", m + (w - w * k) / 2, m, w * k, h * k);
    doc.setFontSize(7.5); doc.setTextColor(95, 107, 121); doc.text(`CONTROL · Vertimiento · corte del ${larga(corte)}`, W - m, H - 4, { align: "right" });
  };
  pon(dash, 297, 210);
  const W = 210, H = 297, wpx = det.width, altoHoja = Math.floor(((H - 22) / (W - 16)) * wpx);
  for (const t of trozos(det, altoHoja)) { doc.addPage("a4", "portrait"); pon(t, W, H) }
  doc.save(`vertimiento-${corte}.pdf`);
}

/** El Word: un .docx hecho a mano (ZIP de XML con fflate, como el de casco) con las dos imágenes. */
export async function informeWordVert(dash: HTMLCanvasElement, det: HTMLCanvasElement, corte: string): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import("fflate");
  const MM_EMU = 36000, ANCHO = 182;
  const bytes = (c: HTMLCanvasElement) => { const u = c.toDataURL("image/png"), b = atob(u.slice(u.indexOf(",") + 1)); const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o };
  const imgs = [dash, ...trozos(det, Math.floor((250 / ANCHO) * det.width))];
  const media: Record<string, Uint8Array> = {};
  let rels = "", cuerpo = "";
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const p = (t: string, tam: number, b = false, color = "12263A") => `<w:p><w:pPr><w:spacing w:after="80"/></w:pPr><w:r><w:rPr>${b ? "<w:b/>" : ""}<w:color w:val="${color}"/><w:sz w:val="${tam * 2}"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`;
  cuerpo += p("Vertimiento en BTS", 18, true) + p(`Informe al ${larga(corte)} · CONTROL · CD38`, 10, false, "5F6B79");
  imgs.forEach((c, i) => {
    const id = i + 1, rid = `rIdImg${id}`, cx = Math.round(ANCHO * MM_EMU), cy = Math.round((c.height / c.width) * ANCHO * MM_EMU);
    media[`word/media/img${id}.png`] = bytes(c);
    rels += `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img${id}.png"/>`;
    cuerpo += `<w:p>${i > 0 ? '<w:r><w:br w:type="page"/></w:r>' : ""}<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Imagen ${id}"/>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Imagen ${id}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
      `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  });
  const tw = (mm: number) => Math.round(mm * 56.6929);
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${cuerpo}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${tw(14)}" w:right="${tw(14)}" w:bottom="${tw(14)}" w:left="${tw(14)}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zipSync({
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    "word/document.xml": strToU8(doc),
    "word/_rels/document.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
    ...media,
  });
}
