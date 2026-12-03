"use client";

/**
 * SOPORTE FOTOGRÁFICO DEL VEHÍCULO (recibo y despacho): la foto se sella en el celular (placa, qué muestra, hora),
 * se sube al bucket privado «recibo» y queda en el camión. Sin al menos una no se cierra.
 */
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import { createClient } from "@/lib/supabase/client";
import { sellar } from "@/lib/evidencia";
import { ETIQUETAS_FOTO, verPlaca, type FotoRecibo, type Viaje } from "@/modulos/recibo/comun";
import { borrarFoto, registrarFoto } from "./actions";

export function Fotos({ viaje, fotos, faltaFotos, edita, abierto, titulo = "Soporte fotográfico" }: {
  viaje: Viaje; fotos: FotoRecibo[]; faltaFotos: boolean; edita: boolean; abierto: boolean; titulo?: string;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const [, start] = useTransition();
  const camara = useRef<HTMLInputElement>(null);
  const [etiqueta, setEtiqueta] = useState<string>(() => (fotos.some((f) => f.etiqueta === "Placa") ? "Vehículo" : "Placa"));
  const [subiendo, setSubiendo] = useState(0);
  const [verFoto, setVerFoto] = useState<string | null>(null);

  const tomarFotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivos = [...(e.target.files ?? [])]; e.target.value = "";
    if (!archivos.length) return;
    const sb = createClient();
    for (const a of archivos) {
      setSubiendo((n) => n + 1);
      try {
        const f = await sellar(a, { titulo: verPlaca(viaje.placa), ubi: null, direccion: "", etiqueta: etiqueta.toUpperCase() });
        const ruta = `${viaje.id}/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("recibo").upload(ruta, f.blob, { contentType: "image/jpeg" });
        URL.revokeObjectURL(f.url);
        if (error) { avisar.mal(/bucket|not found/i.test(error.message) ? "Falta correr en Supabase el SQL de fotos de Verificación." : `No subió la foto: ${error.message}`); continue }
        const r = await registrarFoto(viaje.id, ruta, etiqueta, f.blob.size, f.tomada);
        if (r.error) { avisar.mal(r.error); continue }
        avisar.bien(`Foto de ${etiqueta.toLowerCase()} guardada.`);
        if (etiqueta === "Placa") setEtiqueta("Vehículo");
      } catch (err) {
        avisar.mal(err instanceof Error ? err.message : "No se pudo procesar esa foto.");
      } finally { setSubiendo((n) => n - 1) }
    }
    router.refresh();
  };
  const quitarFoto = async (f: FotoRecibo) => {
    if (!(await pedir({ titulo: "¿Borrar esta foto?", dice: `Foto de ${f.etiqueta.toLowerCase()} del soporte.`, confirmar: "Borrar", peligro: true }))) return;
    start(async () => {
      const r = await borrarFoto(f.id);
      if (r.error) { avisar.mal(r.error); return }
      avisar.bien("Foto borrada."); router.refresh();
    });
  };

  return (
    <>
      {avisos}{dialogo}
      <section className="rc-fotos" aria-label={titulo}>
        <h3>{titulo} <small>{fotos.length ? `${fotos.length} foto${fotos.length === 1 ? "" : "s"}` : abierto ? "obligatorio para cerrar" : "sin fotos"}</small></h3>
        {faltaFotos && <p className="rc-vacio">Falta correr en Supabase el SQL de fotos de Verificación para poder tomarlas.</p>}
        {fotos.length > 0 && (
          <div className="rc-fotos-g">
            {fotos.map((f) => (
              <figure key={f.id}>
                <button type="button" className="ver" onClick={() => setVerFoto(f.url)} aria-label={`Ver foto de ${f.etiqueta}`}>
                  {f.url ? <img src={f.url} alt={`Foto de ${f.etiqueta}`} loading="lazy" /> : <span>sin enlace</span>}
                </button>
                <figcaption>{f.etiqueta}{edita && <button type="button" onClick={() => quitarFoto(f)} aria-label="Borrar foto">×</button>}</figcaption>
              </figure>
            ))}
          </div>
        )}
        {edita && !faltaFotos && (<>
          <div className="rc-etq" role="group" aria-label="Qué muestra la foto">
            {ETIQUETAS_FOTO.map((t) => <button key={t} type="button" aria-pressed={etiqueta === t} onClick={() => setEtiqueta(t)}>{t}</button>)}
          </div>
          <button type="button" className="rc-btn rc-foto-bt" disabled={subiendo > 0} onClick={() => camara.current?.click()}>
            {subiendo ? `Subiendo ${subiendo}…` : `Tomar foto · ${etiqueta.toLowerCase()}`}
          </button>
          <input ref={camara} type="file" accept="image/*" capture="environment" multiple hidden onChange={tomarFotos} />
        </>)}
      </section>
      {verFoto && (
        <div className="rc-velo rc-visor" role="dialog" aria-modal="true" aria-label="Foto" onClick={() => setVerFoto(null)}>
          <img src={verFoto} alt="Foto del soporte" />
        </div>
      )}
    </>
  );
}
