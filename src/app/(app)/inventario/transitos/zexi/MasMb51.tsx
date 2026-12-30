"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { leerMb51, type FilaMb51 } from "@/modulos/transitos/leer";
import type { CargaTr } from "@/modulos/transitos/datos";
import { llaveMov } from "@/modulos/transitos/explicar";

const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const TANDA = 500;

/**
 * CRUCE ZEXI · «MB51 DE LO QUE FALTA». La MB51 de Cargar se pide con las entregas de la ZLTIC, así que nunca trae lo
 * que la ZLTIC no tiene (ej. la canastilla que entró al AG40 el 24/12 con un pedido y la ZLTIC no la trae). Aquí se
 * copian los materiales en que la ZEXI tiene MÁS que la ZLTIC, se baja UNA MB51 de esos materiales en el AG40 y se
 * agrega a la MB51 de Cargar (no la reemplaza). Con eso el cruce cuadra solo «por entrega»: un 101 sin salida que la
 * ZLTIC no trae y que da exacto la diferencia.
 */
export function MasMb51({ materiales, entregasZltic, yaGuardados, carga, cerrar, avisar, listo }: {
  /** Los materiales en que la ZEXI tiene más que la ZLTIC y aún no cuadran. */
  materiales: { material: string; descripcion: string | null; diferencia: number }[];
  /** Las entregas que ya trae la ZLTIC: esas ya están en la MB51 de Cargar y no se repiten. */
  entregasZltic: Set<string>;
  /** Los movimientos que ya tiene la MB51 de Cargar (llaveMov): subir dos veces el mismo archivo no los duplica. */
  yaGuardados: Set<string>;
  /** La MB51 de Cargar de hoy: a ella se le suman las filas. */
  carga: CargaTr | null;
  cerrar: () => void; avisar: { bien: (t: string) => void; mal: (t: string) => void }; listo: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const archivo = useRef<HTMLInputElement>(null);
  const [lectura, setLectura] = useState<{ nombre: string; filas: FilaMb51[]; yaEstan: number; otroAlm: number; descartadas: number } | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape" && !guardando) cerrar() };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [cerrar, guardando]);

  async function copiar() {
    try { await navigator.clipboard.writeText(materiales.map((m) => m.material).join("\n")); avisar.bien(`${materiales.length} materiales copiados: pégalos en «Material» de la MB51 (selección múltiple).`) }
    catch { avisar.mal("No se pudo copiar. Selecciona la lista y cópiala a mano.") }
  }

  async function elegir(f: File | undefined) {
    if (!f) return;
    const l = leerMb51(await f.arrayBuffer());
    if (l.aviso && !l.filas.length) { avisar.mal(l.aviso); return }
    let yaEstan = 0, otroAlm = 0;
    const filas = l.filas.filter((x) => {
      if ((x.almacen ?? "").trim().toUpperCase() !== "AG40") { otroAlm++; return false }
      /* Los 101/102 de las entregas de la ZLTIC ya están en la MB51 de Cargar (no se duplican: de ahí sale su hora de
         entrada al AG40). Sus Z11 sí sirven: dicen que ya salieron. */
      if (entregasZltic.has(x.referencia) && (x.clase === "101" || x.clase === "102")) { yaEstan++; return false }
      if (yaGuardados.has(llaveMov(x))) { yaEstan++; return false }
      return true;
    });
    setLectura({ nombre: f.name, filas, yaEstan, otroAlm, descartadas: l.descartadas });
  }

  async function guardar() {
    if (!lectura?.filas.length || !carga) return;
    setGuardando(true);
    try {
      for (let i = 0; i < lectura.filas.length; i += TANDA) {
        const { error } = await supabase.rpc("tr_cargar_mb51", { p_filas: lectura.filas.slice(i, i + TANDA), p_archivo: lectura.nombre, p_carga: carga.id });
        if (error) { avisar.mal(i ? `Se agregaron ${nf0.format(i)} filas y paró: ${error.message}` : error.message); return }
      }
      avisar.bien(`MB51 agregada: ${nf0.format(lectura.filas.length)} movimientos del AG40. El cruce se vuelve a calcular.`);
      listo();
      cerrar();
    } finally { setGuardando(false) }
  }

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="tr-mas-titulo" onClick={(e) => { if (e.target === e.currentTarget && !guardando) cerrar() }}>
      <div className="cf-caja tr-toolbox mb-dia">
        <p className="tr-tb-ojo">CRUCE ZEXI · MB51 DE LO QUE FALTA</p>
        <h2 id="tr-mas-titulo">Lo que está en el AG40 y la ZLTIC no trae</h2>
        <form onSubmit={(e) => { e.preventDefault(); if (!guardando) guardar() }}>
          <div className="tr-tb-campo"><span>1 · Copia los materiales ({materiales.length})</span>
            <div className="mb-archivo">
              <button type="button" className="cf-btn plano" onClick={copiar} disabled={!materiales.length}>Copiar materiales</button>
              <span>{materiales.slice(0, 4).map((m) => `${m.material} (+${nf0.format(m.diferencia)})`).join(" · ")}{materiales.length > 4 ? ` y ${materiales.length - 4} más` : ""}</span>
            </div>
          </div>
          <div className="tr-tb-campo"><span>2 · Bájala en SAP</span>
            <p className="mb-nota">MB51 con <b>Material</b> = la lista copiada (selección múltiple), <b>Centro</b> AG01, <b>Almacén</b> AG40, <b>Fecha de contabilización</b> de los últimos 60 días y sin filtrar la clase de movimiento. Con el mismo diseño de la MB51 de Cargar (o el que tenga Referencia, Clase de movimiento y Fecha).</p>
          </div>
          <div className="tr-tb-campo"><span>3 · Súbela</span>
            <div className="mb-archivo">
              <button type="button" className="cf-btn plano" onClick={() => archivo.current?.click()} disabled={!carga}>{lectura ? "Cambiar archivo" : "Escoger archivo"}</button>
              <span>{!carga ? "Primero sube la MB51 en Cargar: esta se le suma." : lectura ? lectura.nombre : "Se suma a la MB51 de Cargar de hoy; no la reemplaza."}</span>
              <input ref={archivo} type="file" accept=".xlsx,.xls,.XLSX,.XLS" hidden onChange={(e) => { elegir(e.target.files?.[0]); e.target.value = "" }} />
            </div>
            {lectura && (
              <p className="mb-nota">
                <b>{nf0.format(lectura.filas.length)}</b> movimientos del AG40 para agregar
                {lectura.yaEstan ? ` · ${nf0.format(lectura.yaEstan)} ya estaban en la MB51 de Cargar (no se repiten)` : ""}
                {lectura.otroAlm ? ` · ${nf0.format(lectura.otroAlm)} de otros almacenes (no se guardan)` : ""}
                {lectura.descartadas ? ` · ${nf0.format(lectura.descartadas)} sin referencia, fecha o cantidad` : ""}
              </p>
            )}
          </div>
          <div className="cf-botones">
            <button type="button" className="cf-btn plano" onClick={cerrar} disabled={guardando}>Cancelar</button>
            <button type="submit" className="cf-btn" disabled={guardando || !carga || !lectura?.filas.length}>{guardando ? "Agregando…" : "Agregar a la MB51"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
