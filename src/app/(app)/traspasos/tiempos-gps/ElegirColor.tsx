"use client";

import { useEffect, useState } from "react";

/* EL COLOR DE UNA GEOCERCA: una paleta de colores vivos (que se vean sobre el satélite) y «Más colores…», que abre
   el selector completo del equipo (como el de Word) para escoger cualquier color, o se escribe su código. */
const PALETA = [
  "#ff1744", "#ff6d00", "#ffc400", "#ffea00", "#c6ff00", "#00e676", "#1de9b6", "#00e5ff", "#2979ff", "#651fff", "#d500f9", "#f50057",
  "#d50000", "#e65100", "#ff8f00", "#aeea00", "#64dd17", "#00c853", "#00bfa5", "#00b8d4", "#0091ea", "#2962ff", "#6200ea", "#aa00ff",
  "#e3000f", "#ffc20e", "#d9a521", "#ff4081", "#18ffff", "#76ff03", "#448aff", "#7c4dff", "#ff9100", "#ff3d00", "#c51162", "#212121",
];

export function ElegirColor({ valor, alCambiar }: { valor: string; alCambiar: (c: string) => void }) {
  const [hex, setHex] = useState(valor);
  useEffect(() => { setHex(valor) }, [valor]);
  const v = valor.toLowerCase();
  return (
    <div className="tg-color">
      <div className="tg-color-rejilla" role="group" aria-label="Color de la zona">
        {PALETA.map((c) => (
          <button key={c} type="button" style={{ background: c }} aria-pressed={v === c} aria-label={`Color ${c}`} title={c} onClick={() => alCambiar(c)} />
        ))}
      </div>
      <div className="tg-color-mas">
        <i style={{ background: valor }} aria-hidden="true" />
        <label className="tg-color-propio">
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(valor) ? valor : "#ffc20e"} onChange={(e) => alCambiar(e.target.value.toLowerCase())} />
          Más colores…
        </label>
        <input className="tg-color-hex" value={hex} maxLength={7} spellCheck={false} aria-label="Código del color (#RRGGBB)"
          onChange={(e) => { const t = e.target.value.trim(); setHex(t); if (/^#[0-9a-f]{6}$/i.test(t)) alCambiar(t.toLowerCase()) }} />
      </div>
    </div>
  );
}
