"use client";

import { useRef, useState } from "react";
import { leerPaleta } from "@/app/(app)/quiebra/rotura/HojaFirma";
import { BotonesFoto, logoMarca, useFotoCompartir, type TipoFoto } from "@/components/FotoCompartir";
import { PALETA_MARCA } from "@/modulos/rotlinea/hoja";
import type { DatosInformeVert } from "@/modulos/vertimiento/foto";

/**
 * LOS BOTONES DEL TABLERO DE VERTIMIENTO, como los del casco: Dashboard y Detalle (cada uno una imagen para copiar y
 * pegar en el correo o en WhatsApp) y el informe en PDF y en Word con esas mismas imágenes. Lo pesado (jsPDF, fflate y el
 * dibujo) se carga cuando alguien toca el botón.
 */
function bajar(datos: BlobPart, tipo: string, nombre: string) {
  const url = URL.createObjectURL(new Blob([datos], { type: tipo }));
  const a = document.createElement("a");
  a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function BotonesVert({ datos }: { datos: DatosInformeVert | null }) {
  const caja = useRef<HTMLDivElement>(null);
  const [armando, setArmando] = useState<"pdf" | "word" | null>(null);
  const [mal, setMal] = useState(false);

  const fotos = useFotoCompartir(async (tipo: TipoFoto) => {
    if (!datos) throw new Error("sin datos");
    const paleta = leerPaleta(caja.current) ?? PALETA_MARCA;
    const [fo, logo] = await Promise.all([import("@/modulos/vertimiento/foto"), logoMarca()]);
    return tipo === "detalle"
      ? { lienzo: fo.dibujarDetalleVert(datos, { paleta, logo }), nombre: fo.nombreDetalleVert(datos.corte) }
      : { lienzo: fo.dibujarDashboardVert(datos, { paleta, logo }), nombre: fo.nombreDashboardVert(datos.corte) };
  }, "Vertimiento", { detalle: "Detalle por SKU" }, undefined, ["dashboard", "detalle"]);

  async function armar(que: "pdf" | "word") {
    if (!datos) return;
    setMal(false); setArmando(que);
    try {
      const paleta = leerPaleta(caja.current) ?? PALETA_MARCA;
      const [fo, logo] = await Promise.all([import("@/modulos/vertimiento/foto"), logoMarca()]);
      const generado = new Date();
      const dash = fo.dibujarDashboardVert(datos, { paleta, logo, generado }), det = fo.dibujarDetalleVert(datos, { paleta, logo, generado });
      if (que === "pdf") {
        const { jsPDF } = await import("jspdf");
        fo.informePdfVert(jsPDF as unknown as Parameters<typeof fo.informePdfVert>[0], dash, det, datos.corte);
      } else {
        const bytes = await fo.informeWordVert(dash, det, datos.corte);
        bajar(bytes as BlobPart, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", `vertimiento-${datos.corte}.docx`);
      }
    } catch { setMal(true) }
    finally { setArmando(null) }
  }

  return (
    <div className="vt-inf" ref={caja}>
      <div className="vt-inf-bts">
        <BotonesFoto abrir={fotos.abrir} armando={fotos.armando} abierta={fotos.abierta} deshabilitado={!datos || armando != null} clase="vt-inf-bt foto" />
        <button type="button" className="vt-inf-bt" onClick={() => armar("pdf")} disabled={!datos || armando != null}>
          <svg viewBox="0 0 24 24" aria-hidden><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 19h16" /></svg>
          {armando === "pdf" ? "Armando…" : "Informe PDF"}
        </button>
        <button type="button" className="vt-inf-bt alt" onClick={() => armar("word")} disabled={!datos || armando != null}>
          <svg viewBox="0 0 24 24" aria-hidden><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 19h16" /></svg>
          {armando === "word" ? "Armando…" : "Informe Word"}
        </button>
      </div>
      <p className="vt-inf-nota">Sale con lo cargado y lo vertido al corte de hoy.</p>
      {(mal || fotos.mal) && <p className="vt-inf-mal">No se pudo armar. Recarga la página y vuelve a intentar.</p>}
      {fotos.vista}
    </div>
  );
}
