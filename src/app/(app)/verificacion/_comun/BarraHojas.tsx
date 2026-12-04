"use client";

/**
 * LA BARRA DE LOS FORMATOS IMPRESOS (orden de recibo y formato de despacho):
 *   · en el celular las hojas carta (8.5 in) se encogen para caber en la pantalla, sin barra de lado a lado;
 *   · «Descargar PDF» arma un PDF de verdad, hoja por hoja, igual en el celular y en el computador
 *     (no depende del cuadro de imprimir del navegador, que en el celular desarma la hoja);
 *   · «Imprimir» sigue para quien imprime directo desde el computador.
 */
import { useEffect, useRef, useState } from "react";

const ANCHO = 816;   // 8.5 in a 96 ppp
const ALTO = 1056;   // 11 in

export function BarraHojas({ volver, titulo, archivo }: { volver: string; titulo: string; archivo: string }) {
  const barra = useRef<HTMLDivElement>(null);
  const [haciendo, setHaciendo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /* Encoger las hojas al ancho de la pantalla (solo en pantalla; al imprimir el CSS lo quita). */
  useEffect(() => {
    const raiz = barra.current?.parentElement;
    if (!raiz) return;
    const ajustar = () => {
      raiz.querySelectorAll<HTMLElement>(".or-hoja").forEach((h) => {
        const s = Math.min(1, (raiz.clientWidth - 16) / h.offsetWidth);
        if (s >= 1) { h.style.transform = ""; h.style.marginRight = ""; h.style.marginBottom = ""; return }
        h.style.transform = `scale(${s})`;
        h.style.transformOrigin = "top left";
        h.style.marginRight = `${-h.offsetWidth * (1 - s)}px`;
        h.style.marginBottom = `${-h.offsetHeight * (1 - s)}px`;
      });
    };
    ajustar();
    const ro = new ResizeObserver(ajustar);
    ro.observe(raiz);
    raiz.querySelectorAll(".or-hoja").forEach((h) => ro.observe(h));
    return () => ro.disconnect();
  }, []);

  async function descargar() {
    const raiz = barra.current?.parentElement;
    if (!raiz) return;
    setError(null);
    try {
      const [{ toJpeg }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
      const hojas = [...raiz.querySelectorAll<HTMLElement>(".or-hoja")];
      const pdf = new jsPDF({ unit: "in", format: "letter", orientation: "portrait", compress: true });
      for (let i = 0; i < hojas.length; i++) {
        setHaciendo(`Hoja ${i + 1} de ${hojas.length}…`);
        /* La hoja tal como se ve (su ancho real, con su relleno), y se acomoda a la carta sin cortarla. */
        const w = hojas[i].offsetWidth, h = Math.max(hojas[i].offsetHeight, Math.round(w * ALTO / ANCHO));
        const img = await toJpeg(hojas[i], {
          quality: 0.92, pixelRatio: 2, backgroundColor: "#ffffff", width: w, height: h, skipFonts: true,
          style: { transform: "none", margin: "0", boxShadow: "none" },
          imagePlaceholder: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
        });
        const k = Math.min(8.5 / w, 11 / h);
        if (i > 0) pdf.addPage("letter", "portrait");
        pdf.addImage(img, "JPEG", (8.5 - w * k) / 2, 0, w * k, h * k, undefined, "FAST");
      }
      pdf.save(`${archivo}.pdf`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo armar el PDF");
    } finally {
      setHaciendo(null);
    }
  }

  return (
    <div className="or-barra" ref={barra}>
      <a href={volver}>← Volver</a>
      <span className="or-barra-t">{error ? <em>{error}</em> : titulo}</span>
      <button type="button" className="or-sec-btn" onClick={() => window.print()}>Imprimir</button>
      <button type="button" onClick={descargar} disabled={!!haciendo}>{haciendo ?? "Descargar PDF"}</button>
    </div>
  );
}
