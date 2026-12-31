"use client";

import { useEffect, useRef, type RefObject } from "react";
import { DISPAROS, marcarInicioAnoNuevo, type Color, type Disparo } from "@/lib/ano-nuevo";
import "./entrada-ano-nuevo.css";

/**
 * AÑO NUEVO — la entrada de la temporada (1 – 6 ene, desde las 12 de la noche; ver lib/temporada.ts).
 *
 * Cielo de noche con estrellas, fuegos artificiales de verdad (cohetes que suben con su estela, estallidos de
 * peonía, crisantemo, anillo, palmera, brillo y un sauce dorado que cae despacio), la B de Bavaria que aparece con
 * el estallido grande de detrás, el año en números dorados y «Feliz año nuevo». Al final la B vuela a su sitio
 * como siempre (lo hace Entrada.tsx).
 *
 * Los fuegos son un canvas con física sencilla (impulso, roce del aire, gravedad, chispeo). Se dibujan con mezcla
 * aditiva: donde se cruzan chispas, brillan más, como en el cielo. Todo sigue el guion de lib/ano-nuevo.ts, que es
 * el mismo del sonido. El texto y la B son CSS, para que arranquen con el primer cuadro aunque la app tarde.
 */
const TINTAS: Record<Color, [number, number, number][]> = {
  oro: [[255, 214, 120], [255, 190, 70], [255, 236, 170]],
  rojo: [[255, 52, 70], [255, 92, 92], [235, 30, 50]],
  blanco: [[255, 248, 232], [255, 255, 255], [255, 236, 210]],
  plata: [[226, 236, 255], [255, 255, 255], [200, 214, 240]],
};

type Chispa = {
  x: number; y: number; vx: number; vy: number; vida: number; dura: number; tam: number;
  rgb: [number, number, number]; roce: number; g: number; estela: number; titila: boolean; hx: number[]; hy: number[];
};
type Cohete = { d: Disparo; x0: number; y0: number; x1: number; y1: number; t0: number; hecho: boolean; hx: number[]; hy: number[] };

export function AnoNuevo({ anio, bRef }: { anio: number; bRef: RefObject<HTMLDivElement | null> }) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const cielo = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = lienzo.current, cs = cielo.current;
    if (!cv || !cs) return;
    const c = cv.getContext("2d"), s = cs.getContext("2d");
    if (!c || !s) return;
    const reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let W = 0, H = 0, M = 0;

    /* Las estrellas: un dibujo quieto (el titileo es CSS). */
    const estrellas = () => {
      s.setTransform(1, 0, 0, 1, 0, 0); s.clearRect(0, 0, cs.width, cs.height); s.scale(dpr, dpr);
      const n = Math.round((W * H) / 5200);
      for (let i = 0; i < n; i++) {
        const x = Math.random() * W, y = Math.random() * H * 0.8, r = Math.random() < 0.08 ? 1.3 : 0.4 + Math.random() * 0.7;
        s.fillStyle = `rgba(255,${235 + Math.random() * 20},${210 + Math.random() * 45},${0.25 + Math.random() * 0.6 * (1 - y / H)})`;
        s.beginPath(); s.arc(x, y, r, 0, 6.283); s.fill();
      }
    };
    const medir = () => {
      W = window.innerWidth; H = window.innerHeight; M = Math.min(W, H);
      for (const k of [cv, cs]) { k.width = Math.round(W * dpr); k.height = Math.round(H * dpr) }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      estrellas();
    };
    medir();
    window.addEventListener("resize", medir);
    /* El reloj de la escena es el de las animaciones CSS (arrancan con el HTML del servidor, antes que este código). */
    const ct = cs.getAnimations?.()[0]?.currentTime;
    const base = performance.now() - (typeof ct === "number" ? Math.min(ct, 3000) : 0);
    marcarInicioAnoNuevo(base);
    if (reducir) return () => window.removeEventListener("resize", medir);

    /* El brillo de cada chispa: un punto de luz dibujado una vez por color y reutilizado. */
    const brillos = new Map<string, HTMLCanvasElement>();
    const brillo = (rgb: [number, number, number]) => {
      const k = rgb.join(",");
      let b = brillos.get(k);
      if (!b) {
        b = document.createElement("canvas"); b.width = b.height = 64;
        const g = b.getContext("2d")!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.18, `rgba(${k},0.95)`);
        gr.addColorStop(0.45, `rgba(${k},0.28)`); gr.addColorStop(1, `rgba(${k},0)`);
        g.fillStyle = gr; g.fillRect(0, 0, 64, 64); brillos.set(k, b);
      }
      return b;
    };

    const poco = W < 700 ? 0.62 : 1; // en celular, menos chispas: mismo dibujo, sin trabarse
    const chispas: Chispa[] = [];
    const destellos: { x: number; y: number; t: number; r: number }[] = [];
    const cohetes: Cohete[] = DISPAROS.map((d) => {
      const x1 = d.x * W, y1 = d.y * H;
      return { d, x0: x1 + (Math.random() * 2 - 1) * W * 0.04, y0: H + 10, x1, y1, t0: d.t - d.sube, hecho: false, hx: [], hy: [] };
    });
    const tinta = (cols: Color[], i: number) => { const p = TINTAS[cols[i % cols.length]]; return p[Math.floor(Math.random() * p.length)] };

    const estallar = (d: Disparo, x: number, y: number) => {
      const R = M * 0.36 * d.tam; // alcance de la explosión
      destellos.push({ x, y, t: 0, r: R * 0.55 });
      const add = (n: number, f: (i: number, a: number) => Partial<Chispa> & { v: number }) => {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * 6.283 + Math.random() * 0.12;
          const o = f(i, a);
          const v = o.v, ang = o.vx === undefined ? a : 0;
          chispas.push({
            x, y, vx: o.vx ?? Math.cos(ang) * v, vy: o.vy ?? Math.sin(ang) * v, vida: 0, dura: o.dura ?? 1.4, tam: o.tam ?? 2,
            rgb: o.rgb ?? tinta(d.colores, i), roce: o.roce ?? 1.6, g: o.g ?? M * 0.16, estela: o.estela ?? 4, titila: o.titila ?? false, hx: [], hy: [],
          });
        }
      };
      /* Una esfera vista de frente: más chispas que llegan cerca del centro (la proyección de una bola). */
      const esfera = () => Math.sqrt(1 - Math.random() ** 2);
      switch (d.tipo) {
        case "peonia":
          add(Math.round(110 * poco * d.tam), (i) => ({ v: R * 2.1 * esfera(), dura: 1.25 + Math.random() * 0.4, tam: 2.2, estela: 3, titila: i % 5 === 0 }));
          break;
        case "crisantemo":
          add(Math.round(150 * poco * d.tam), (i) => ({ v: R * 2.3 * esfera(), dura: 1.6 + Math.random() * 0.5, tam: 1.9, estela: 9, titila: i % 3 === 0 }));
          break;
        case "anillo": {
          const inc = Math.random() * 0.9 - 0.45, rot = Math.random() * 6.283;
          add(Math.round(70 * poco * d.tam + 10), (_, a) => {
            const v = R * 2.0, px = Math.cos(a) * v, py = Math.sin(a) * v * Math.cos(inc * 2.2);
            return { v, vx: px * Math.cos(rot) - py * Math.sin(rot), vy: px * Math.sin(rot) + py * Math.cos(rot), dura: 1.3, tam: 2.3, estela: 4 };
          });
          add(Math.round(24 * poco), () => ({ v: R * 0.5 * Math.random(), dura: 1, tam: 2, rgb: [255, 255, 255], estela: 2 }));
          break;
        }
        case "palmera":
          add(Math.round(16 * d.tam), () => ({ v: R * (1.9 + Math.random() * 0.3), dura: 2, tam: 3, roce: 1.2, g: M * 0.2, estela: 14, titila: true }));
          break;
        case "brillo":
          add(Math.round(120 * poco * d.tam), () => ({ v: R * 1.9 * esfera(), dura: 1.5 + Math.random() * 0.7, tam: 1.6, roce: 2, estela: 1, titila: true }));
          break;
        case "sauce":
          add(Math.round(170 * poco * d.tam), () => ({ v: R * 1.55 * esfera(), dura: 2.8 + Math.random() * 0.8, tam: 1.7, roce: 2.6, g: M * 0.12, estela: 16, titila: true }));
          break;
      }
    };

    let raf = 0, tAnt = 0;
    const cuadro = (ahora: number) => {
      if (!tAnt) tAnt = ahora;
      const t = (ahora - base) / 1000, dt = Math.min(0.05, (ahora - tAnt) / 1000);
      tAnt = ahora;
      c.clearRect(0, 0, W, H);
      c.globalCompositeOperation = "lighter";
      c.lineCap = "round";

      /* Cohetes subiendo, con su estela de chispitas. */
      for (const k of cohetes) {
        if (k.hecho || t < k.t0) continue;
        if (t - k.d.t > 0.6) { k.hecho = true; continue } // la app cargó tarde: ese ya pasó
        const p = k.d.sube ? Math.min(1, (t - k.t0) / k.d.sube) : 1;
        if (p >= 1) {
          k.hecho = true;
          /* El que va detrás de la B estalla justo donde está la B (en el celular de pie la escena baja). */
          const r = !k.d.sube ? bRef.current?.getBoundingClientRect() : null;
          if (r && r.width) estallar(k.d, r.left + r.width / 2, r.top + r.height / 2); else estallar(k.d, k.x1, k.y1);
          continue;
        }
        const e = 1 - (1 - p) ** 2.2; // frena al llegar arriba
        const x = k.x0 + (k.x1 - k.x0) * e + Math.sin(p * 9 + k.x0) * 2, y = k.y0 + (k.y1 - k.y0) * e;
        k.hx.unshift(x); k.hy.unshift(y); if (k.hx.length > 10) { k.hx.pop(); k.hy.pop() }
        for (let i = 1; i < k.hx.length; i++) {
          c.strokeStyle = `rgba(255,${200 - i * 8},${120 - i * 8},${(1 - i / k.hx.length) * 0.7})`;
          c.lineWidth = 2.2 * (1 - i / k.hx.length) + 0.4;
          c.beginPath(); c.moveTo(k.hx[i - 1], k.hy[i - 1]); c.lineTo(k.hx[i], k.hy[i]); c.stroke();
        }
        c.drawImage(brillo([255, 210, 130]), x - 9, y - 9, 18, 18);
        if (Math.random() < 0.6) chispas.push({ x, y, vx: (Math.random() - 0.5) * 30, vy: 20 + Math.random() * 40, vida: 0, dura: 0.5, tam: 1.1, rgb: [255, 190, 90], roce: 2, g: M * 0.1, estela: 1, titila: true, hx: [], hy: [] });
      }

      /* El fogonazo de cada estallido. */
      for (let i = destellos.length - 1; i >= 0; i--) {
        const f = destellos[i]; f.t += dt;
        const a = Math.max(0, 1 - f.t / 0.35);
        if (!a) { destellos.splice(i, 1); continue }
        const g = c.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
        g.addColorStop(0, `rgba(255,240,210,${0.55 * a})`); g.addColorStop(1, "rgba(255,200,120,0)");
        c.fillStyle = g; c.beginPath(); c.arc(f.x, f.y, f.r, 0, 6.283); c.fill();
      }

      /* Las chispas. */
      for (let i = chispas.length - 1; i >= 0; i--) {
        const p = chispas[i];
        p.vida += dt;
        if (p.vida >= p.dura) { chispas.splice(i, 1); continue }
        const roce = Math.exp(-p.roce * dt);
        p.vx *= roce; p.vy = p.vy * roce + p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.hx.unshift(p.x); p.hy.unshift(p.y); if (p.hx.length > p.estela) { p.hx.pop(); p.hy.pop() }
        const q = p.vida / p.dura, vivo = q < 0.7 ? 1 : 1 - (q - 0.7) / 0.3;
        const a = vivo * (p.titila && q > 0.35 ? (Math.random() < 0.35 ? 0.15 : 1) : 1);
        const [r, g, b] = p.rgb;
        if (p.hx.length > 1) {
          c.strokeStyle = `rgba(${r},${g},${b},${a * 0.55})`; c.lineWidth = p.tam * 0.9;
          c.beginPath(); c.moveTo(p.hx[0], p.hy[0]);
          for (let k = 1; k < p.hx.length; k++) c.lineTo(p.hx[k], p.hy[k]);
          c.stroke();
        }
        const z = p.tam * 5 * (0.55 + 0.45 * vivo);
        c.globalAlpha = a; c.drawImage(brillo(p.rgb), p.x - z, p.y - z, z * 2, z * 2); c.globalAlpha = 1;
      }
      c.globalCompositeOperation = "source-over";
      if (t < 8) raf = requestAnimationFrame(cuadro);
    };
    raf = requestAnimationFrame(cuadro);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", medir) };
  }, [bRef]);

  const digitos = String(anio).split("");
  return (
    <div className="an">
      <div className="an-cielo" />
      <canvas className="an-estrellas" ref={cielo} />
      <div className="an-horizonte" />
      <canvas className="an-fuegos" ref={lienzo} />
      <div className="an-halo" />
      <div className="an-onda" />
      <div className="an-b" ref={bRef}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/marca/logo-b-hd.png" alt="" />
        <div className="an-b-brillo" />
      </div>
      <div className="an-texto">
        <div className="an-anio" aria-label={String(anio)}>
          {digitos.map((d, i) => <span key={i} style={{ ["--i" as string]: i }}>{d}</span>)}
        </div>
        <p className="an-feliz"><i />Feliz año nuevo<i /></p>
        <p className="an-firma">Control Team · CD38</p>
      </div>
    </div>
  );
}
