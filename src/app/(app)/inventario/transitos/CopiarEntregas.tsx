"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/**
 * TRÁNSITOS · COPIAR LAS ENTREGAS (toolbox). Todas las NoENTREGA de la ZLTIC, una vez cada una y una por renglón, para
 * pegarlas en SAP (MB51 › Referencia › selección múltiple › «Pegar del portapapeles»). Si se sabe cuáles ya tienen
 * entrada al AG40, también se pueden copiar solo las que faltan. Lo usan Cargar y Datos.
 */
export function IconoEntregas({ onClick, n }: { onClick: () => void; n: number }) {
  return (
    <button type="button" className="tr-ico fuerte" onClick={onClick} disabled={!n}
            title={`Copiar las ${n} entregas (para la MB51)`} aria-label={`Copiar las ${n} entregas (para la MB51)`}>
      <svg viewBox="0 0 24 24" aria-hidden><rect x="8" y="8" width="13" height="13" /><path d="M16 8V3H3v13h5" /><path d="M11 12h7M11 15h7M11 18h4" /></svg>
    </button>
  );
}

const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

async function alPortapapeles(texto: string) {
  try { await navigator.clipboard.writeText(texto); return true }
  catch {
    const t = document.createElement("textarea"); t.value = texto; t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select();
    const ok = document.execCommand("copy"); t.remove(); return ok;
  }
}

export function CopiarEntregas({ entregas, conAg40, cerrar, avisar }: {
  /** Las NoENTREGA (pueden venir repetidas: aquí se dejan una vez cada una, en el orden en que llegan). */
  entregas: string[];
  /** Las que ya tienen entrada al AG40 en la MB51 (si se sabe). */
  conAg40?: string[];
  cerrar: () => void;
  avisar: { bien: (t: string) => void; mal: (t: string) => void };
}) {
  const todas = useMemo(() => [...new Set(entregas.map((e) => e.trim()).filter(Boolean))], [entregas]);
  const ya = useMemo(() => new Set(conAg40 ?? []), [conAg40]);
  const faltan = useMemo(() => todas.filter((e) => !ya.has(e)), [todas, ya]);
  const [cuales, setCuales] = useState<"todas" | "faltan">("todas");
  const lista = cuales === "faltan" ? faltan : todas;
  const [copiado, setCopiado] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    caja.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [cerrar]);

  async function copiar() {
    if (!lista.length) return;
    if (await alPortapapeles(lista.join("\r\n"))) {
      setCopiado(true); setTimeout(() => setCopiado(false), 1800);
      avisar.bien(`${nf0.format(lista.length)} entregas copiadas: pégalas en la MB51 (Referencia › selección múltiple › pegar)`);
    } else avisar.mal("No se pudo copiar. Selecciona la lista y copia con Ctrl+C.");
  }

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="tr-ce-titulo" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="cf-caja tr-toolbox tr-ce" ref={caja} tabIndex={-1}>
        <p className="tr-tb-ojo">ZLTIC · ENTREGAS</p>
        <h2 id="tr-ce-titulo">Copiar las entregas</h2>
        <p className="tr-ce-ayuda">Una por renglón, sin repetir. En SAP, en la <b>MB51</b>: <b>Referencia</b> › flecha de selección múltiple › <b>Pegar del portapapeles</b>.</p>
        {conAg40 && (
          <div className="tr-tb-lado" role="group" aria-label="Qué entregas copiar">
            <button type="button" className={cuales === "todas" ? "on" : ""} onClick={() => setCuales("todas")}>Todas · {nf0.format(todas.length)}</button>
            <button type="button" className={cuales === "faltan" ? "on" : ""} onClick={() => setCuales("faltan")} disabled={!faltan.length}>
              Sin entrada al AG40 · {nf0.format(faltan.length)}
            </button>
          </div>
        )}
        <textarea className="tr-campo tr-ce-lista" readOnly value={lista.join("\n")} rows={10} aria-label="Lista de entregas" onFocus={(e) => e.currentTarget.select()} />
        <div className="cf-botones">
          <button type="button" className="cf-btn plano" onClick={cerrar}>Cerrar</button>
          <button type="button" className="cf-btn" onClick={copiar} disabled={!lista.length}>
            {copiado ? "Copiadas ✓" : `Copiar ${nf0.format(lista.length)} entregas`}
          </button>
        </div>
      </div>
    </div>
  );
}
