"use client";

import { useState } from "react";
import { useAvisos } from "@/components/Aviso";
import type { Rotura } from "@/modulos/roturas/datos";
import { exportarTodo } from "../tablero/exportar-todo";

/**
 * EL MISMO EXCEL DEL TABLERO, DESDE EL ANÁLISIS — SOLO LOS CASOS REVISADOS.
 *
 * «Que aquí yo pueda exportar exactamente el Excel que exporto en el tablero, de acuerdo a la
 * fecha que le pongo, pero si los casos están revisados.»
 *
 * NO ES OTRO EXCEL: llama a `exportarTodo`, la misma función del botón del tablero (Resumen,
 * Detalle, Evidencias con todas las fotos y el .zip con los originales). Dos libros armados por
 * separado terminan diciendo cosas distintas, y el que se manda es el que nadie revisó.
 *
 * LO QUE ENTRA lo decide la pantalla (servidor): lo que pasa por la fecha y los filtros del
 * análisis Y tiene la marca de «revisada» del modo revisión del tablero. Esa marca solo la puede
 * leer el administrador (RLS de `roturas_revision`), por eso el botón solo le sale a él.
 */
export function BotonExcelSitio({ roturas, nombres, periodo, filtros, enFiltro }: {
  roturas: Rotura[];
  nombres: Record<string, string>;
  periodo: string;
  filtros: string;
  /** Cuántas hay en el filtro, revisadas o no: para decir cuántas quedaron por fuera. */
  enFiltro: number;
}) {
  const [avisar, avisos] = useAvisos();
  const [bajando, setBajando] = useState(false);
  const [progreso, setProgreso] = useState("");
  const faltan = enFiltro - roturas.length;

  async function exportar() {
    if (!roturas.length || bajando) return;
    setBajando(true); setProgreso("");
    try {
      const r = await exportarTodo({
        roturas, nombres, periodo,
        filtros: ["Solo casos revisados", filtros].filter(Boolean).join(" · "),
        avance: setProgreso,
      });
      avisar.bien((r.fotos === 0
        ? `Excel listo con ${r.roturas} casos revisados (sin fotos).`
        : `Listo: Excel con ${r.roturas} casos revisados y ${r.enExcel} fotos adentro, y ${r.zips === 1 ? "un ZIP" : `${r.zips} ZIP`} con las ${r.fotos} fotos originales.`)
        + (r.fallaron ? ` ${r.fallaron} fotos no se pudieron bajar: revisa la señal y repite.` : "")
        + (faltan > 0 ? ` ${faltan} del filtro no entraron por estar sin revisar.` : ""));
    } catch {
      avisar.mal("No se pudo armar el Excel. Revisa la señal y vuelve a intentar.");
    } finally {
      setBajando(false); setProgreso("");
    }
  }

  return (
    <>
      <button type="button" className="inf-bt inf-bt-2" onClick={exportar} disabled={bajando || !roturas.length}
              title={roturas.length
                ? `El Excel del tablero (con todas las fotos y el ZIP) de los ${roturas.length} casos revisados de este filtro`
                : "No hay casos revisados en este filtro: revísalos en Tablero → Revisar casos"}>
        <svg viewBox="0 0 24 24" aria-hidden><path d="M4 4h16v16H4z" /><path d="M4 9h16M9 9v11M8 13l3 3M11 13l-3 3" /></svg>
        {bajando ? (progreso || "Armando el Excel…") : `Exportar Excel · ${roturas.length} revisado${roturas.length === 1 ? "" : "s"}`}
      </button>
      {avisos}
    </>
  );
}
