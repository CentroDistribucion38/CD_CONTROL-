"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * AGREGAR FILAS A LA ZLTIC, PEGANDO DE EXCEL.
 *
 * «Un ícono con un toolbox donde solo agregue cantidad, material, descripción y destino, y yo copie de Excel 4 o
 *  cuantos materiales quiera y allí en el toolbox los pegue, así con descripción, cantidad y todo.»
 *
 * Se pega con Ctrl+V en cualquier parte del cuadro. Si lo copiado trae títulos (MATERIAL, DESCRIPCIÓN, CANTIDAD,
 * DESTINO, en cualquier orden) se respetan; si no, se lee en ese orden (con 2 columnas: material y cantidad; con 3:
 * material, descripción y cantidad). La descripción vacía se completa con el maestro de materiales y el destino vacío
 * con el que más se repite en la ZLTIC. Cada renglón se puede corregir o quitar antes de agregar.
 *
 * Las filas entran a la ZLTIC con entrega «MANUAL» y posición consecutiva (la base las numera), y quedan en la
 * bitácora como agregadas. Lo demás (placa, fecha S/M, factura…) se completa después en la hoja, como cualquier celda.
 */
type Renglon = { material: string; descripcion: string; cantidad: string; destino: string };
const VACIO: Renglon = { material: "", descripcion: "", cantidad: "", destino: "" };
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });
const pelar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");

function leerNum(s: string): number | null {
  const t = s.trim().replace(/\s/g, "");
  if (!t) return null;
  const miles = /^-?\d{1,3}(\.\d{3})+$/.test(t);
  const n = Number(t.includes(",") || miles ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : null;
}
/** ¿Qué campo es este título? */
function campoDe(titulo: string): keyof Renglon | null {
  const t = pelar(titulo);
  if (!t) return null;
  if (/^(material|sku|codigo|cod|mat)/.test(t)) return "material";
  if (/^(desc|texto|nombre|producto)/.test(t)) return "descripcion";
  if (/^(cant|qty|unid|und|ctd)/.test(t)) return "cantidad";
  if (/^(destino|dest|centro|cedestino)/.test(t)) return "destino";
  return null;
}
function deTSV(t: string): string[][] {
  return t.replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "").map((l) => l.split("\t").map((c) => c.trim().replace(/^"|"$/g, "")));
}

export function Agregar({ destinoComun, cerrar, listo, avisar }: {
  destinoComun: string;
  cerrar: () => void;
  /** Después de agregar: recargar la hoja. */
  listo: (n: number) => void;
  avisar: { bien: (t: string) => void; mal: (t: string) => void };
}) {
  const supabase = useMemo(() => createClient(), []);
  /* AL ABRIR YA ESTÁ LA TABLA, con renglones vacíos listos para escribir o pegar (nada de pantalla intermedia). */
  const [renglones, setRenglones] = useState<Renglon[]>(() => Array.from({ length: 6 }, () => ({ ...VACIO })));
  const [guardando, setGuardando] = useState(false);
  const [maestro, setMaestro] = useState<Map<string, string>>(new Map());
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void (async () => {
      const m = new Map<string, string>();
      for (let d = 0; ; d += 1000) {
        const { data } = await supabase.from("tr_materiales").select("material, descripcion").range(d, d + 999);
        for (const x of (data ?? []) as { material: string; descripcion: string | null }[]) if (x.descripcion) m.set(x.material, x.descripcion);
        if (!data || data.length < 1000) break;
      }
      setMaestro(m);
    })();
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [supabase, cerrar]);

  /* La descripción que falte, del maestro, apenas llegue. */
  useEffect(() => {
    if (!maestro.size) return;
    setRenglones((rs) => rs.map((r) => !r.descripcion && maestro.has(r.material) ? { ...r, descripcion: maestro.get(r.material)! } : r));
  }, [maestro]);

  const ORDEN_COLS: (keyof Renglon)[] = ["material", "descripcion", "cantidad", "destino"];
  const vacioR = (r: Renglon) => !r.material.trim() && !r.descripcion.trim() && !r.cantidad.trim() && !r.destino.trim();

  /**
   * PEGAR. Pegado en una casilla, se reparte desde ESA casilla hacia la derecha y hacia abajo, como en Excel (y crea
   * los renglones que falten). Pegado en otra parte del cuadro, va a los primeros renglones vacíos. Si trae títulos
   * reconocibles (SKU/material, descripción, cantidad, destino), se ubica cada columna por su título.
   */
  function pegarTexto(texto: string, desde?: { i: number; k: keyof Renglon }) {
    const m = deTSV(texto);
    if (!m.length) return;
    const titulos = m[0].map(campoDe);
    const conTitulos = titulos.filter(Boolean).length >= 2 && titulos.includes("material");
    const datos = conTitulos ? m.slice(1) : m;
    if (!datos.length) return;
    let orden: (keyof Renglon | null)[];
    if (conTitulos) orden = titulos;
    else if (desde) orden = ORDEN_COLS.slice(ORDEN_COLS.indexOf(desde.k));
    else {
      const ancho = Math.max(...datos.map((f) => f.length));
      orden = ancho <= 1 ? ["material"] : ancho === 2 ? ["material", "cantidad"] : ancho === 3 ? ["material", "descripcion", "cantidad"] : ORDEN_COLS;
    }
    setRenglones((rs) => {
      const n = [...rs];
      let i = desde && !conTitulos ? desde.i : n.findIndex(vacioR);
      if (i < 0) i = n.length;
      for (const f of datos) {
        if (f.every((x) => !x)) continue;
        while (n.length <= i) n.push({ ...VACIO });
        const r = { ...n[i] };
        orden.forEach((k, j) => { if (k && j < f.length) r[k] = f[j] });
        if (!r.descripcion && maestro.has(r.material.trim())) r.descripcion = maestro.get(r.material.trim())!;
        n[i] = r;
        i++;
        if (!desde || conTitulos) { const sig = n.findIndex((x, j) => j >= i && vacioR(x)); i = sig < 0 ? Math.max(i, n.length) : sig }
      }
      if (!n.some(vacioR)) n.push({ ...VACIO });
      return n;
    });
  }

  /* Ctrl+V en cualquier parte del cuadro (menos dentro de una casilla, donde pega normal en esa casilla —salvo que
     lo pegado traiga varias celdas: entonces también se reparte en renglones—). */
  const pegarRef = useRef(pegarTexto); pegarRef.current = pegarTexto;
  useEffect(() => {
    /* Se escucha en el documento: con el foco en el cuadro (que no es una casilla) el navegador puede mandar el pegado
       al body, y un onPaste en el cuadro no lo vería. */
    const p = (e: ClipboardEvent) => {
      const t = e.clipboardData?.getData("text/plain") ?? "";
      const el = e.target as HTMLElement | null;
      const enCasilla = !!el && el.tagName === "INPUT";
      if (enCasilla && !/[\t\n]/.test(t.trim())) return;   // un solo valor: pega normal en esa casilla
      e.preventDefault();
      const i = Number(el?.dataset.i), k = el?.dataset.k as keyof Renglon | undefined;
      pegarRef.current(t, enCasilla && k && Number.isFinite(i) ? { i, k } : undefined);
    };
    document.addEventListener("paste", p);
    return () => document.removeEventListener("paste", p);
  }, []);

  const cambiar = (i: number, k: keyof Renglon, v: string) => setRenglones((rs) => rs.map((r, j) => j === i ? { ...r, [k]: v, ...(k === "material" && !r.descripcion && maestro.has(v) ? { descripcion: maestro.get(v)! } : {}) } : r));
  /* Los renglones vacíos no cuentan ni estorban; los a medias sí se marcan. */
  const problemas = renglones.map((r) => vacioR(r) ? null : !r.material.trim() ? "Falta el SKU" : leerNum(r.cantidad) == null ? "Falta la cantidad o no es un número" : null);
  const buenos = renglones.filter((r, i) => !vacioR(r) && !problemas[i]);
  const conProblema = problemas.filter(Boolean).length;
  const total = buenos.reduce((a, r) => a + (leerNum(r.cantidad) ?? 0), 0);

  async function agregar() {
    if (!buenos.length) return;
    if (conProblema) { avisar.mal("Hay renglones con problema (en rojo): corrígelos o quítalos."); return }
    setGuardando(true);
    const { data, error } = await supabase.rpc("tr_agregar_zltic", {
      p_filas: buenos.map((r) => ({ material: r.material.trim(), descripcion: r.descripcion.trim() || null, cantidad: leerNum(r.cantidad), destino: r.destino.trim() || destinoComun || null })),
    });
    setGuardando(false);
    if (error) { avisar.mal(/tr_agregar_zltic/.test(error.message) ? "Falta correr en Supabase el SQL 2026-12-transitos-agregar.sql." : `No se agregó: ${error.message}`); return }
    const n = Number(data) || buenos.length;
    avisar.bien(`${n} ${n === 1 ? "fila agregada" : "filas agregadas"} a la ZLTIC (entrega MANUAL)`);
    listo(n);
    cerrar();
  }

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="tr-ag-titulo" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="cf-caja tr-toolbox tr-agregar" ref={caja} tabIndex={-1}>
        <p className="tr-tb-ojo">ZLTIC · AGREGAR FILAS</p>
        <h2 id="tr-ag-titulo">Agregar a la ZLTIC</h2>
        <p className="tr-ag-ayuda">Escribe o pega con <b>Ctrl+V</b> desde Excel (SKU, descripción, cantidad y destino, las filas que quieras).
          Pegado en una casilla se reparte desde ahí, como en Excel. La descripción vacía sale del maestro.</p>
        <div className="tr-ag-tabla">
          <table>
            <thead><tr><th>SKU</th><th>DESCRIPCIÓN</th><th className="n">CANTIDAD</th><th>DESTINO</th><th aria-label="Quitar" /></tr></thead>
            <tbody>
              {renglones.map((r, i) => (
                <tr key={i} className={problemas[i] ? "mal" : ""} title={problemas[i] ?? undefined}>
                  {ORDEN_COLS.map((k, j) => (
                    <td key={k} className={k === "cantidad" ? "n" : undefined}>
                      <input value={r[k]} data-i={i} data-k={k} autoFocus={i === 0 && j === 0}
                             inputMode={k === "cantidad" ? "decimal" : undefined}
                             placeholder={k === "destino" ? destinoComun : undefined}
                             onChange={(e) => cambiar(i, k, e.target.value)}
                             onKeyDown={(e) => {
                               /* Enter baja al renglón de abajo (y crea uno si es el último), como en Excel. */
                               if (e.key === "Enter") {
                                 e.preventDefault();
                                 if (i === renglones.length - 1) setRenglones((rs) => [...rs, { ...VACIO }]);
                                 requestAnimationFrame(() => (caja.current?.querySelector(`input[data-i="${i + 1}"][data-k="${k}"]`) as HTMLInputElement | null)?.focus());
                               }
                             }}
                             aria-label={`${k === "material" ? "SKU" : k} ${i + 1}`} />
                    </td>
                  ))}
                  <td>{!vacioR(r) && <button type="button" className="tr-ag-x" onClick={() => setRenglones((rs) => rs.length > 1 ? rs.filter((_, j) => j !== i) : [{ ...VACIO }])} aria-label={`Quitar renglón ${i + 1}`}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="tr-ag-pie">
            <button type="button" className="tr-mini" onClick={() => setRenglones((rs) => [...rs, { ...VACIO }])}>＋ Renglón</button>
            <button type="button" className="tr-mini" onClick={() => setRenglones(Array.from({ length: 6 }, () => ({ ...VACIO })))}>Vaciar</button>
            <span className="cuenta"><b>{buenos.length}</b> {buenos.length === 1 ? "fila" : "filas"} · cantidad <b>{nf.format(total)}</b>
              {conProblema > 0 && <em> · {conProblema} con problema</em>}</span>
          </div>
        </div>

        <p className="tr-ag-nota">Entran con entrega <b>MANUAL</b> y posición consecutiva; placa, fecha S/M y lo demás se completan en la hoja. Como toda la ZLTIC, se reemplazan al subir una nueva.</p>
        <div className="cf-botones">
          <button type="button" className="cf-btn plano" onClick={cerrar}>Cancelar</button>
          <button type="button" className="cf-btn" disabled={guardando || !buenos.length || conProblema > 0} onClick={() => void agregar()}>
            {guardando ? "Agregando…" : `Agregar ${buenos.length || ""} ${buenos.length === 1 ? "fila" : "filas"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
