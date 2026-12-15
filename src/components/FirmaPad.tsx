"use client";

/**
 * LA FIRMA EN LA PANTALLA — se firma con el dedo (o el mouse) dentro de un recuadro y sale un PNG transparente,
 * nítido (se dibuja a doble resolución), listo para el informe y el PDF. Ventana propia de la app (no la del
 * navegador), recta, con los botones del cuadro de confirmar.
 */

import { useEffect, useRef, useState } from "react";

export function FirmaPad({ abierto, nombre, rol, cargo = null, ocupado = false, onCancelar, onFirmar }: {
  abierto: boolean; nombre: string; rol: string; cargo?: string | null; ocupado?: boolean;
  onCancelar: () => void; onFirmar: (firma: Blob) => void;
}) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const [vacia, setVacia] = useState(true);
  const dibujando = useRef(false);
  const ultimo = useRef<{ x: number; y: number } | null>(null);
  const ctx = () => lienzo.current?.getContext("2d") ?? null;

  /* Al abrir: el lienzo toma su tamaño real en pantalla (a 2× o más para que la firma no salga borrosa). */
  useEffect(() => {
    if (!abierto) return;
    const c = lienzo.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    const x = c.getContext("2d");
    if (x) { x.setTransform(dpr, 0, 0, dpr, 0, 0); x.lineCap = "round"; x.lineJoin = "round"; x.strokeStyle = "#141414"; x.fillStyle = "#141414"; x.lineWidth = 2.4 }
    setVacia(true);
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !ocupado) onCancelar() };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [abierto, ocupado, onCancelar]);

  if (!abierto) return null;

  const punto = (c: HTMLCanvasElement, e: { clientX: number; clientY: number }) => {
    const r = c.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function bajar(e: React.PointerEvent<HTMLCanvasElement>) {
    if (ocupado) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dibujando.current = true;
    const p = punto(e.currentTarget, e);
    ultimo.current = p;
    const x = ctx();
    if (x) { x.beginPath(); x.arc(p.x, p.y, 1.2, 0, Math.PI * 2); x.fill() }
    setVacia(false);
  }
  function mover(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!dibujando.current) return;
    const x = ctx();
    if (!x) return;
    const c = e.currentTarget;
    const evs = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of evs.length ? evs : [e.nativeEvent]) {
      const p = punto(c, ev);
      const a = ultimo.current ?? p;
      x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(p.x, p.y); x.stroke();
      ultimo.current = p;
    }
  }
  function soltar() { dibujando.current = false; ultimo.current = null }
  function borrar() {
    const c = lienzo.current, x = ctx();
    if (c && x) { x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.restore() }
    setVacia(true);
  }
  function firmar() {
    lienzo.current?.toBlob((b) => { if (b) onFirmar(b) }, "image/png");
  }

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="fp-titulo">
      <div className="cf-caja fp-caja">
        <h2 id="fp-titulo">Firma del {rol.toLowerCase()}</h2>
        <div className="cf-dice">Firma con el dedo dentro del recuadro. Queda en el informe y en el PDF.</div>
        <div className="fp-zona">
          <canvas ref={lienzo} aria-label="Recuadro para firmar"
                  onPointerDown={bajar} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar} onPointerLeave={soltar} />
          {vacia && <span className="fp-guia" aria-hidden>Firma aquí</span>}
        </div>
        <p className="fp-nombre"><b>{nombre}</b><span>{rol}{cargo ? ` · ${cargo}` : ""}</span></p>
        <div className="cf-botones">
          <button type="button" className="cf-btn plano" onClick={borrar} disabled={vacia || ocupado}>Borrar</button>
          <button type="button" className="cf-btn plano" onClick={onCancelar} disabled={ocupado}>Cancelar</button>
          <button type="button" className="cf-btn" onClick={firmar} disabled={vacia || ocupado}>{ocupado ? "Guardando…" : "Firmar y guardar"}</button>
        </div>
      </div>
    </div>
  );
}
