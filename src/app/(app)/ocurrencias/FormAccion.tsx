"use client";

import { useState, useTransition } from "react";
import { Selector } from "@/components/Selector";
import { sumarDias, type Accion } from "@/modulos/ocurrencias/tipos";
import { guardarAccion } from "./actions";

/**
 * LA ACCIÓN: acción propuesta, responsable y plazo — los tres obligatorios. El responsable se escoge de una lista
 * (no se escribe). Sin reunión (30 dic 2026: «no coloquemos nada de reunión»). Sirve para crear y para editar.
 */
export function FormAccion({ ocurrenciaId, inicial, usuarios, hoy, tipo = "preventiva", alGuardar, alCancelar, boton }: {
  ocurrenciaId: string; inicial?: Accion | null; usuarios: { id: string; nombre: string }[]; hoy: string;
  tipo?: "correctiva" | "preventiva"; alGuardar: (msj: string) => void; alCancelar?: () => void; boton?: string;
}) {
  const [accion, setAccion] = useState(inicial?.accion ?? "");
  const [resp, setResp] = useState(inicial?.responsable_id ?? "");
  const [plazo, setPlazo] = useState(inicial?.fecha_limite ?? sumarDias(hoy, 7));
  const [ver, setVer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();

  /* Si el responsable de antes ya no está en la lista (inactivo), se conserva su nombre. */
  const opcionesResp = [...usuarios.map((u) => ({ valor: u.id, etiqueta: u.nombre })),
    ...(inicial?.responsable_id && !usuarios.some((u) => u.id === inicial.responsable_id) ? [{ valor: inicial.responsable_id, etiqueta: inicial.responsable }] : [])];

  function guardar() {
    setVer(true);
    if (accion.trim().length < 4 || !resp || !plazo) { setError("Completa los tres campos."); return }
    setError(null);
    iniciar(async () => {
      const nombre = opcionesResp.find((u) => u.valor === resp)?.etiqueta ?? "";
      const r = await guardarAccion({
        id: inicial?.id ?? null, ocurrencia_id: ocurrenciaId, tipo: inicial?.tipo ?? tipo, accion,
        responsable_id: resp, responsable: nombre, reunion: inicial?.reunion ?? null, fecha_limite: plazo,
      });
      if (r.error) { setError(r.error); return }
      if (!inicial) { setAccion(""); setResp(""); setPlazo(sumarDias(hoy, 7)); setVer(false) }
      alGuardar(inicial ? "Acción actualizada" : "Acción agregada");
    });
  }

  return (
    <div className="oc-campos">
      <label className={"oc-campo ancho" + (ver && accion.trim().length < 4 ? " falta" : "")}>
        <span>Acción propuesta <small>(obligatorio)</small></span>
        <textarea value={accion} onChange={(e) => setAccion(e.target.value)} maxLength={1000} placeholder="Describe la acción preventiva…" />
        <small className="cuenta">{accion.length}/1000</small>
        {ver && accion.trim().length < 4 && <span className="err">La descripción de la acción es obligatoria.</span>}
      </label>
      <div className={"oc-campo" + (ver && !resp ? " falta" : "")}><span>Responsable <small>(obligatorio)</small></span>
        <Selector valor={resp} onCambiar={setResp} vacio="Selecciona el responsable…" ariaLabel="Responsable" opciones={opcionesResp} /></div>
      <label className={"oc-campo" + (ver && !plazo ? " falta" : "")}><span>Plazo <small>(obligatorio)</small></span>
        <input type="date" value={plazo} min={inicial ? undefined : hoy} onChange={(e) => setPlazo(e.target.value)} /></label>
      {error && <p className="oc-campo ancho err" role="alert" style={{ margin: 0, color: "var(--oc-mal)", fontSize: 13 }}>{error}</p>}
      <div className="oc-campo ancho" style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
        {alCancelar && <button type="button" className="oc-bt plano" onClick={alCancelar} disabled={guardando}>Cancelar</button>}
        <button type="button" className="oc-bt pri" onClick={guardar} disabled={guardando}>{guardando ? "Guardando…" : boton ?? (inicial ? "Guardar cambios" : "Agregar acción")}</button>
      </div>
    </div>
  );
}
