"use client";

/**
 * EL CENTRO DE DISTRIBUCIÓN SE BUSCA, no se recorre: son casi 60. Se escribe el código (AV74) o el nombre
 * (arenosa) y salen los que coinciden; con flechas y Enter, o tocando. Solo se puede quedar con uno de la lista.
 */
import { useId, useMemo, useRef, useState } from "react";
import { plano, type Origen } from "@/modulos/recibo/comun";

export function BuscaCentro({ valor, centros, onCambio, etiqueta }: {
  valor: string; centros: Origen[]; onCambio: (codigo: string) => void; etiqueta: string;
}) {
  const id = useId();
  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [i, setI] = useState(0);
  const caja = useRef<HTMLInputElement>(null);
  const escogido = centros.find((c) => c.codigo === valor);
  const lista = useMemo(() => {
    const q = plano(texto);
    const act = centros.filter((c) => c.activo || c.codigo === valor);
    if (!q) return act;
    /* Primero los que EMPIEZAN por lo escrito (código o nombre), después los que lo contienen. */
    const empieza = act.filter((c) => plano(c.codigo).startsWith(q) || plano(c.nombre).startsWith(q));
    const contiene = act.filter((c) => !empieza.includes(c) && plano(`${c.codigo} ${c.nombre}`).includes(q));
    return [...empieza, ...contiene];
  }, [texto, centros, valor]);
  const escoger = (c: Origen) => { onCambio(c.codigo); setTexto(""); setAbierto(false); caja.current?.blur() };
  return (
    <div className="rc-busca-cd">
      <input ref={caja} role="combobox" aria-expanded={abierto} aria-controls={id} aria-label={etiqueta} autoComplete="off"
        value={abierto ? texto : escogido ? `${escogido.codigo} · ${escogido.nombre}` : ""}
        placeholder="Código o nombre"
        onFocus={() => { setAbierto(true); setTexto(""); setI(0) }}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onChange={(e) => { setTexto(e.target.value); setI(0); setAbierto(true) }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(lista.length - 1, x + 1)) }
          else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)) }
          else if (e.key === "Enter") { e.preventDefault(); if (lista[i]) escoger(lista[i]) }
          else if (e.key === "Escape") { setAbierto(false); caja.current?.blur() }
        }} />
      {abierto && (
        <ul id={id} role="listbox" className="rc-cd-lista">
          {lista.length ? lista.slice(0, 60).map((c, k) => (
            <li key={c.codigo} role="option" aria-selected={k === i}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => escoger(c)} className={k === i ? "on" : ""}>
                <b>{c.codigo}</b><span>{c.nombre}</span>
              </button>
            </li>
          )) : <li className="nada">Ningún centro con «{texto}».</li>}
        </ul>
      )}
    </div>
  );
}
