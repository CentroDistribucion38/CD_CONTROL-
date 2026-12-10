"use client";

import { useEffect, useMemo, useRef, type RefObject, type PointerEvent as EvPuntero } from "react";
import type { DatoModulo, Plano } from "@/modulos/inventario/bodega3d/tipos";
import type { Escena, Modo } from "./escena";
import { colorConteo, colorOcupacion } from "./colores";

/* =====================================================================
   EL MINIMAPA DEL RECORRIDO (como el mapita de Street View): la bodega
   vista desde arriba, el punto ámbar es quien camina y el abanico, hacia
   dónde mira. Tocar el mapa lleva a ese punto caminando.
   ===================================================================== */
type Props = { plano: Plano; esc: RefObject<Escena | null>; datos: Map<string, DatoModulo | undefined>; modo: Modo };

export function Minimapa({ plano, esc, datos, modo }: Props) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const yo = useRef<{ x: number; z: number; r: number } | null>(null);

  /* Los límites de lo que importa (módulos y patios), con un margen. */
  const lim = useMemo(() => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const g of [...plano.modulos, ...plano.grupos]) for (const c of g.celdas) {
      x0 = Math.min(x0, c[0]); z0 = Math.min(z0, c[1]); x1 = Math.max(x1, c[0] + c[2]); z1 = Math.max(z1, c[1] + c[3]);
    }
    return { x0: x0 - 8, z0: z0 - 8, x1: x1 + 8, z1: z1 + 8 };
  }, [plano]);
  const cajas = useMemo(() => plano.modulos.map((m) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const c of m.celdas) { x0 = Math.min(x0, c[0]); z0 = Math.min(z0, c[1]); x1 = Math.max(x1, c[0] + c[2]); z1 = Math.max(z1, c[1] + c[3]) }
    return { id: m.id, x0, z0, x1, z1 };
  }), [plano]);

  useEffect(() => {
    const cv = lienzo.current;
    if (!cv) return;
    const ctx = cv.getContext("2d")!;
    let pend = 0;
    const pintar = () => {
      pend = 0;
      const dpr = window.devicePixelRatio || 1;
      const W = cv.clientWidth, H = cv.clientHeight;
      if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr) }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const k = Math.min(W / (lim.x1 - lim.x0), H / (lim.z1 - lim.z0));
      const ox = (W - (lim.x1 - lim.x0) * k) / 2, oz = (H - (lim.z1 - lim.z0) * k) / 2;
      const X = (x: number) => ox + (x - lim.x0) * k, Z = (z: number) => oz + (z - lim.z0) * k;
      ctx.fillStyle = "#f4f6f8"; ctx.fillRect(0, 0, W, H);
      for (const g of plano.grupos) { ctx.fillStyle = "#dde2e7"; for (const c of g.celdas) ctx.fillRect(X(c[0]), Z(c[1]), c[2] * k + 0.4, c[3] * k + 0.4) }
      for (const b of cajas) {
        const d = datos.get(b.id);
        ctx.fillStyle = !d ? "#c9cfd6" : modo === "conteo" ? colorConteo(d.dias) : d.estibas <= 0 ? "#dfe3e8" : colorOcupacion(d.capacidad ? d.estibas / d.capacidad : null);
        ctx.fillRect(X(b.x0), Z(b.z0), Math.max(1, (b.x1 - b.x0) * k), Math.max(1, (b.z1 - b.z0) * k));
      }
      const p = yo.current;
      if (p) {
        const cx = X(p.x), cz = Z(p.z);
        /* El abanico: hacia dónde mira (rumbo 0 = hacia arriba del plano). */
        const dir = Math.atan2(-Math.cos(p.r), -Math.sin(p.r));
        const g = ctx.createRadialGradient(cx, cz, 2, cx, cz, 34);
        g.addColorStop(0, "rgba(242,169,0,.55)"); g.addColorStop(1, "rgba(242,169,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(cx, cz); ctx.arc(cx, cz, 34, dir - 0.62, dir + 0.62); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#f2a900"; ctx.strokeStyle = "#14161a"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, cz, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    };
    const pedir = () => { if (!pend) pend = requestAnimationFrame(pintar) };
    const e = esc.current;
    if (e) { if (e.caminando) yo.current = e.donde; e.alPosicion = (x, z, r) => { yo.current = { x, z, r }; pedir() } }
    pedir();
    const ro = new ResizeObserver(pedir); ro.observe(cv);
    return () => { ro.disconnect(); if (pend) cancelAnimationFrame(pend); if (e) e.alPosicion = null };
  }, [esc, lim, cajas, datos, modo, plano.grupos]);

  const tocar = (ev: EvPuntero<HTMLCanvasElement>) => {
    const cv = lienzo.current;
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    const W = r.width, H = r.height;
    const k = Math.min(W / (lim.x1 - lim.x0), H / (lim.z1 - lim.z0));
    const ox = (W - (lim.x1 - lim.x0) * k) / 2, oz = (H - (lim.z1 - lim.z0) * k) / 2;
    esc.current?.irA(lim.x0 + (ev.clientX - r.left - ox) / k, lim.z0 + (ev.clientY - r.top - oz) / k);
  };

  return (
    <div className="b3-mini">
      <canvas ref={lienzo} onPointerUp={tocar} aria-label="Minimapa: toca un punto para ir caminando hasta ahí" />
    </div>
  );
}
