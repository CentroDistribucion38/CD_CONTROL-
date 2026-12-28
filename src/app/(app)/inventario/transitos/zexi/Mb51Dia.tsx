"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { leerMovDia, type LecturaMovDia } from "@/modulos/transitos/leer";
import { explicarConMb51, type MovDia } from "@/modulos/transitos/explicar";

/**
 * CRUCE ZEXI · SUBIR LA MB51 DEL DÍA.
 *
 * Quien bajó las existencias pone el RANGO DE HORAS en que lo hizo (desde que empezó a bajar la ZLTIC hasta que bajó
 * la ZEXI) y sube la MB51 de hoy del almacén de tránsito. Antes de guardar se ve cuántas diferencias explica con ese
 * rango, para corregir las horas si hace falta. Guardar reemplaza la MB51 y el rango de hoy. Sin archivo, solo cambia
 * el rango de la MB51 que ya está.
 */
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });
const TANDA = 500;

export function SubirMb51({ hoy, almacenes, difs, zexiDespues, propuesta, actual, hayMovs, cerrar, avisar, listo }: {
  hoy: string; almacenes: string[]; difs: { material: string; diferencia: number }[]; zexiDespues: boolean;
  /** El rango que propone el sistema (30 min antes de la primera carga hasta la segunda). */
  propuesta: { desde: string; hasta: string } | null;
  /** El rango que ya está guardado hoy. */
  actual: { desde: string; hasta: string } | null;
  /** Los movimientos ya guardados hoy (para cambiar solo el rango). */
  hayMovs: MovDia[];
  cerrar: () => void; avisar: { bien: (t: string) => void; mal: (t: string) => void }; listo: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const archivo = useRef<HTMLInputElement>(null);
  const ini = actual ?? propuesta;
  const [desde, setDesde] = useState(ini?.desde ?? "");
  const [hasta, setHasta] = useState(ini?.hasta ?? "");
  const [lectura, setLectura] = useState<(LecturaMovDia & { nombre: string }) | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape" && !guardando) cerrar() };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [cerrar, guardando]);

  const rangoOk = /^\d{2}:\d{2}$/.test(desde) && /^\d{2}:\d{2}$/.test(hasta) && desde <= hasta;
  const movs: MovDia[] = lectura ? lectura.filas : hayMovs;
  const previa = useMemo(() => {
    if (!movs.length || !rangoOk) return null;
    const ex = explicarConMb51(difs, movs, almacenes, { desde, hasta }, zexiDespues);
    const enRango = movs.filter((m) => m.hora && m.hora.slice(0, 5) >= desde && m.hora.slice(0, 5) <= hasta).length;
    return { cuadran: [...ex.values()].filter((e) => e.cuadra).length, enRango };
  }, [movs, rangoOk, difs, almacenes, desde, hasta, zexiDespues]);

  async function elegir(f: File | undefined) {
    if (!f) return;
    try {
      const l = leerMovDia(await f.arrayBuffer(), hoy, almacenes);
      if (l.aviso) { avisar.mal(l.aviso); setLectura(null); return }
      setLectura({ ...l, nombre: f.name });
    } catch (e) {
      avisar.mal(`No se pudo leer el archivo: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function guardar() {
    if (!rangoOk) { avisar.mal("Pon el rango de horas: desde y hasta (desde no puede ser después de hasta)."); return }
    setGuardando(true);
    const malSql = (m: string) => /tr_mb51_dia/.test(m) ? "Falta correr en Supabase el SQL 2026-12-transitos-mb51-dia.sql." : m;
    if (lectura) {
      const b = await supabase.from("tr_mb51_dia").delete().eq("fecha", hoy);
      if (b.error) { setGuardando(false); avisar.mal(malSql(b.error.message)); return }
      const filas = lectura.filas.map((f) => ({ ...f, fecha: hoy }));
      for (let i = 0; i < filas.length; i += TANDA) {
        const { error } = await supabase.from("tr_mb51_dia").insert(filas.slice(i, i + TANDA));
        if (error) { setGuardando(false); avisar.mal(i ? `Se guardaron ${nf0.format(i)} movimientos y paró: ${malSql(error.message)}` : malSql(error.message)); return }
      }
    }
    const r = await supabase.from("tr_mb51_dia_rango").upsert(
      lectura ? { fecha: hoy, desde, hasta, archivo: lectura.nombre, filas: lectura.filas.length } : { fecha: hoy, desde, hasta },
      { onConflict: "fecha" });
    setGuardando(false);
    if (r.error) { avisar.mal(malSql(r.error.message)); return }
    avisar.bien(lectura ? `MB51 del día guardada: ${nf0.format(lectura.filas.length)} movimientos · rango ${desde} a ${hasta}` : `Rango cambiado: ${desde} a ${hasta}`);
    listo();
    cerrar();
  }

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="tr-mb-titulo" onClick={(e) => { if (e.target === e.currentTarget && !guardando) cerrar() }}>
      <div className="cf-caja tr-toolbox mb-dia">
        <p className="tr-tb-ojo">CRUCE ZEXI · MB51 DEL DÍA</p>
        <h2 id="tr-mb-titulo">Movimientos mientras bajabas las existencias</h2>
        <form onSubmit={(e) => { e.preventDefault(); if (!guardando) guardar() }}>
          <div className="tr-tb-campo"><span>¿Entre qué horas bajaste la ZLTIC y la ZEXI?</span>
            <div className="mb-rango">
              <label><small>Desde</small><input className="tr-campo num" type="time" value={desde} onChange={(e) => setDesde(e.target.value)} required aria-label="Desde" /></label>
              <label><small>Hasta</small><input className="tr-campo num" type="time" value={hasta} onChange={(e) => setHasta(e.target.value)} required aria-label="Hasta" /></label>
              {propuesta && (propuesta.desde !== desde || propuesta.hasta !== hasta) && (
                <button type="button" className="tr-mini" onClick={() => { setDesde(propuesta.desde); setHasta(propuesta.hasta) }}>Usar {propuesta.desde} a {propuesta.hasta}</button>
              )}
            </div>
            <p className="mb-nota">Solo se cruzan los movimientos de ese rato: una cantidad igual a otra hora no explica nada.
              {propuesta ? ` Lo propuesto sale de cuándo se cargaron (30 min antes de la ZLTIC hasta la ZEXI); corrígelo con tus horas.` : ""}</p>
          </div>

          <div className="tr-tb-campo"><span>MB51 de hoy {almacenes.length ? `(almacén ${almacenes.join(", ")})` : ""}</span>
            <div className="mb-archivo">
              <button type="button" className="cf-btn plano" onClick={() => archivo.current?.click()}>{lectura ? "Cambiar archivo" : hayMovs.length ? "Subir otra MB51" : "Escoger archivo"}</button>
              <span>{lectura ? lectura.nombre : hayMovs.length ? `Ya está la de hoy: ${nf0.format(hayMovs.length)} movimientos` : "Excel de la MB51 con Documento material, Clase de movimiento, Cantidad, Almacén, Referencia y Hora de entrada"}</span>
              <input ref={archivo} type="file" accept=".xlsx,.xls,.XLSX,.XLS" hidden onChange={(e) => { elegir(e.target.files?.[0]); e.target.value = "" }} />
            </div>
            {lectura && (
              <p className="mb-nota">
                <b>{nf0.format(lectura.filas.length)}</b> movimientos de hoy
                {lectura.otroAlmacen ? ` · ${nf0.format(lectura.otroAlmacen)} de otros almacenes (no se guardan)` : ""}
                {lectura.otroDia ? ` · ${nf0.format(lectura.otroDia)} de otros días (no se guardan)` : ""}
                {lectura.sinHora ? ` · ${nf0.format(lectura.sinHora)} sin hora` : ""}
                {lectura.descartadas ? ` · ${nf0.format(lectura.descartadas)} sin documento o cantidad` : ""}
              </p>
            )}
          </div>

          {previa && (
            <p className={"tr-tb-hoy mb-previa" + (previa.cuadran ? " si" : "")}>
              Con {desde} a {hasta}: <b>{nf0.format(previa.enRango)}</b> movimientos en el rango · explican <b>{nf0.format(previa.cuadran)}</b> de <b>{nf0.format(difs.length)}</b> diferencias
            </p>
          )}

          <div className="cf-botones">
            <button type="button" className="cf-btn plano" onClick={cerrar} disabled={guardando}>Cancelar</button>
            <button type="submit" className="cf-btn" disabled={guardando || !rangoOk || (!lectura && !hayMovs.length)}>
              {guardando ? "Guardando…" : lectura ? "Guardar MB51 y rango" : "Guardar rango"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
