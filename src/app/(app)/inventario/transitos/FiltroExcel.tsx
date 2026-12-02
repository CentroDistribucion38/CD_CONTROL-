"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

/**
 * EL FILTRO DE UNA COLUMNA, COMO EN EXCEL.
 *
 * «Quiero poder filtrar en tipo los que estén vacíos, así como en Excel, todo el encabezado.»
 *
 * Se abre con el ▾ del título: ordenar de A a Z / de Z a A, buscar, y la lista de valores con su casilla
 * —«(Seleccionar todo)» arriba y «(Vacías)» al final—, con Aceptar y Cancelar. La lista sale de lo que queda
 * con los demás filtros puestos, como en Excel. Se pinta con posición fija junto al botón, para que no la recorte
 * el marco de la tabla.
 */
export type ValorFiltro = { v: string; n: number };
export const VACIAS = "";

export function FiltroExcel({ titulo, valores, elegidos, ancla, aplicar, ordenar, cerrar }: {
  titulo: string;
  valores: ValorFiltro[];
  /** null = sin filtro (todo). */
  elegidos: Set<string> | null;
  /** El botón que lo abrió: se ubica debajo de él. */
  ancla: HTMLElement;
  aplicar: (s: Set<string> | null) => void;
  ordenar: (dir: 1 | -1) => void;
  cerrar: () => void;
}) {
  const [buscar, setBuscar] = useState("");
  const [marca, setMarca] = useState<Set<string>>(() => new Set(elegidos ?? valores.map((x) => x.v)));
  const caja = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useLayoutEffect(() => {
    const r = ancla.getBoundingClientRect();
    const ancho = 300;
    setPos({ top: Math.min(r.bottom + 4, window.innerHeight - 440), left: Math.max(8, Math.min(r.right - ancho, window.innerWidth - ancho - 8)) });
  }, [ancla]);
  useEffect(() => {
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node) && !ancla.contains(e.target as Node)) cerrar() };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    document.addEventListener("mousedown", fuera); document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla) };
  }, [ancla, cerrar]);

  const sinTilde = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const lista = useMemo(() => {
    const t = sinTilde(buscar.trim());
    const llenos = valores.filter((x) => x.v !== VACIAS);
    const vacias = valores.find((x) => x.v === VACIAS);
    const fil = t ? llenos.filter((x) => sinTilde(x.v).includes(t)) : llenos;
    return vacias && (!t || "(vacias)".includes(t)) ? [...fil, vacias] : fil;
  }, [valores, buscar]);
  const todosMarcados = lista.length > 0 && lista.every((x) => marca.has(x.v));
  const algunos = lista.some((x) => marca.has(x.v));

  function alternarTodo() {
    setMarca((m) => { const n = new Set(m); for (const x of lista) { if (todosMarcados) n.delete(x.v); else n.add(x.v) } return n });
  }
  function aceptar() {
    /* Con búsqueda escrita, como en Excel: queda solo lo buscado que esté marcado. */
    const final = buscar.trim() ? new Set(lista.filter((x) => marca.has(x.v)).map((x) => x.v)) : marca;
    aplicar(valores.every((x) => final.has(x.v)) ? null : final);
    cerrar();
  }

  return (
    <div className="tr-fx" ref={caja} role="dialog" aria-label={`Filtro de ${titulo}`} style={{ top: pos.top, left: pos.left }}>
      <button type="button" className="tr-fx-ord" onClick={() => { ordenar(1); cerrar() }}><b>A↓Z</b> Ordenar de A a Z</button>
      <button type="button" className="tr-fx-ord" onClick={() => { ordenar(-1); cerrar() }}><b>Z↓A</b> Ordenar de Z a A</button>
      <button type="button" className="tr-fx-ord" disabled={!elegidos} onClick={() => { aplicar(null); cerrar() }}>✕ Limpiar filtro de «{titulo}»</button>
      <input className="tr-fx-buscar" autoFocus value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar" aria-label={`Buscar en ${titulo}`}
             onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); aceptar() } }} />
      <div className="tr-fx-lista">
        <label className="todo">
          <input type="checkbox" checked={todosMarcados} ref={(el) => { if (el) el.indeterminate = !todosMarcados && algunos }} onChange={alternarTodo} />
          <span>{buscar.trim() ? "(Seleccionar todos los resultados)" : "(Seleccionar todo)"}</span>
        </label>
        {lista.map((x) => (
          <label key={x.v || "(vacías)"} className={x.v === VACIAS ? "vacias" : undefined}>
            <input type="checkbox" checked={marca.has(x.v)} onChange={() => setMarca((m) => { const n = new Set(m); if (n.has(x.v)) n.delete(x.v); else n.add(x.v); return n })} />
            <span>{x.v === VACIAS ? "(Vacías)" : x.v}</span><em>{x.n}</em>
          </label>
        ))}
        {lista.length === 0 && <p>Nada con «{buscar}».</p>}
      </div>
      <div className="tr-fx-bot">
        <button type="button" className="si" onClick={aceptar} disabled={!lista.some((x) => marca.has(x.v)) && !!buscar.trim()}>Aceptar</button>
        <button type="button" onClick={cerrar}>Cancelar</button>
      </div>
    </div>
  );
}
