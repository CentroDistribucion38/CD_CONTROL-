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
  const [renglones, setRenglones] = useState<Renglon[]>([]);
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
    caja.current?.focus();
    return () => window.removeEventListener("keydown", t);
  }, [supabase, cerrar]);

  /* La descripción que falte, del maestro, apenas llegue. */
  useEffect(() => {
    if (!maestro.size) return;
    setRenglones((rs) => rs.map((r) => !r.descripcion && maestro.has(r.material) ? { ...r, descripcion: maestro.get(r.material)! } : r));
  }, [maestro]);

  function pegarTexto(texto: string) {
    const m = deTSV(texto);
    if (!m.length) return;
    let orden: (keyof Renglon | null)[];
    let datos = m;
    const titulos = m[0].map(campoDe);
    if (titulos.filter(Boolean).length >= 2 && titulos.includes("material")) { orden = titulos; datos = m.slice(1) }
    else {
      const ancho = Math.max(...m.map((f) => f.length));
      orden = ancho <= 1 ? ["material"] : ancho === 2 ? ["material", "cantidad"] : ancho === 3 ? ["material", "descripcion", "cantidad"] : ["material", "descripcion", "cantidad", "destino"];
    }
    const nuevos: Renglon[] = datos.map((f) => {
      const r: Renglon = { ...VACIO };
      orden.forEach((k, i) => { if (k && f[i] != null) r[k] = f[i] });
      if (!r.descripcion && maestro.has(r.material)) r.descripcion = maestro.get(r.material)!;
      if (!r.destino) r.destino = destinoComun;
      return r;
    }).filter((r) => r.material || r.cantidad);
    if (!nuevos.length) { avisar.mal("No se leyó nada: copia de Excel las columnas material, descripción, cantidad y destino."); return }
    setRenglones((rs) => [...rs.filter((r) => r.material || r.cantidad || r.descripcion), ...nuevos]);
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
      const enCasilla = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
      if (enCasilla && !/[\t\n]/.test(t.trim())) return;
      e.preventDefault();
      pegarRef.current(t);
    };
    document.addEventListener("paste", p);
    return () => document.removeEventListener("paste", p);
  }, []);

  const cambiar = (i: number, k: keyof Renglon, v: string) => setRenglones((rs) => rs.map((r, j) => j === i ? { ...r, [k]: v, ...(k === "material" && !r.descripcion && maestro.has(v) ? { descripcion: maestro.get(v)! } : {}) } : r));
  const problemas = renglones.map((r) => !r.material.trim() ? "Falta el material" : leerNum(r.cantidad) == null ? "Cantidad no válida" : null);
  const buenos = renglones.filter((_, i) => !problemas[i]);
  const total = buenos.reduce((a, r) => a + (leerNum(r.cantidad) ?? 0), 0);

  async function agregar() {
    if (!buenos.length) return;
    if (buenos.length !== renglones.length) { avisar.mal("Hay renglones con problema (en rojo): corrígelos o quítalos."); return }
    setGuardando(true);
    const { data, error } = await supabase.rpc("tr_agregar_zltic", {
      p_filas: buenos.map((r) => ({ material: r.material.trim(), descripcion: r.descripcion.trim() || null, cantidad: leerNum(r.cantidad), destino: r.destino.trim() || null })),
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
        <h2 id="tr-ag-titulo">Pega desde Excel</h2>
        <p className="tr-ag-ayuda">Copia en Excel las columnas <b>material, descripción, cantidad y destino</b> (las filas que quieras) y pulsa <b>Ctrl+V</b> aquí.
          Si traen títulos, se respetan. La descripción vacía sale del maestro.</p>

        {renglones.length === 0 ? (
          <div className="tr-ag-pegar" onClick={() => caja.current?.focus()}>
            <b>Ctrl+V</b>
            <span>pega aquí lo copiado de Excel</span>
            <button type="button" className="tr-mini" onClick={(e) => { e.stopPropagation(); setRenglones([{ ...VACIO, destino: destinoComun }]) }}>o escribe a mano</button>
          </div>
        ) : (
          <div className="tr-ag-tabla">
            <table>
              <thead><tr><th>MATERIAL</th><th>DESCRIPCIÓN</th><th className="n">CANTIDAD</th><th>DESTINO</th><th aria-label="Quitar" /></tr></thead>
              <tbody>
                {renglones.map((r, i) => (
                  <tr key={i} className={problemas[i] ? "mal" : ""} title={problemas[i] ?? undefined}>
                    <td><input value={r.material} onChange={(e) => cambiar(i, "material", e.target.value)} aria-label={`Material ${i + 1}`} /></td>
                    <td><input value={r.descripcion} onChange={(e) => cambiar(i, "descripcion", e.target.value)} aria-label={`Descripción ${i + 1}`} /></td>
                    <td className="n"><input value={r.cantidad} inputMode="decimal" onChange={(e) => cambiar(i, "cantidad", e.target.value)} aria-label={`Cantidad ${i + 1}`} /></td>
                    <td><input value={r.destino} onChange={(e) => cambiar(i, "destino", e.target.value)} aria-label={`Destino ${i + 1}`} /></td>
                    <td><button type="button" className="tr-ag-x" onClick={() => setRenglones((rs) => rs.filter((_, j) => j !== i))} aria-label={`Quitar renglón ${i + 1}`}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="tr-ag-pie">
              <button type="button" className="tr-mini" onClick={() => setRenglones((rs) => [...rs, { ...VACIO, destino: destinoComun }])}>＋ Renglón</button>
              <button type="button" className="tr-mini" onClick={() => setRenglones([])}>Vaciar</button>
              <span><b>{buenos.length}</b> {buenos.length === 1 ? "fila" : "filas"} · cantidad <b>{nf.format(total)}</b>
                {problemas.some(Boolean) && <em> · {problemas.filter(Boolean).length} con problema</em>}</span>
            </div>
          </div>
        )}

        <p className="tr-ag-nota">Entran con entrega <b>MANUAL</b> y posición consecutiva. Placa, fecha S/M y lo demás lo completas después en la hoja. Como toda la ZLTIC, se reemplazan al subir una nueva.</p>
        <div className="cf-botones">
          <button type="button" className="cf-btn plano" onClick={cerrar}>Cancelar</button>
          <button type="button" className="cf-btn" disabled={guardando || !buenos.length || buenos.length !== renglones.length} onClick={() => void agregar()}>
            {guardando ? "Agregando…" : `Agregar ${buenos.length || ""} ${buenos.length === 1 ? "fila" : "filas"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
