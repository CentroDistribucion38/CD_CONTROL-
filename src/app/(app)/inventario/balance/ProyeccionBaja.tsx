"use client";

/**
 * LA PROYECCIÓN DE BAJA — la ventana que abre el botón de las pestañas de Baja del Balance (30 dic 2026).
 *
 * Arriba lo principal: cómo quedó cada material ese día (proyectado, pendiente antes, lo descontado de AG22 y de AG18,
 * lo que quedó sin descontar y si el pendiente ya superó la proyección). Debajo, cargar una proyección nueva desde una
 * fecha (con la plantilla) o quitarla. El historial de cargas va al final, cerrado.
 *
 * «Antes de la proyección» siempre se puede ver: las columnas de pendiente son las de antes de descontar, y quitarla
 * deja el Balance exactamente como era.
 */
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import CampoFecha from "@/components/CampoFecha";
import { useConfirmar } from "@/components/Confirmar";
import { leerFilasProyeccion, type MaterialProyectado } from "@/modulos/inventario/proyeccion-baja";
import type { ProyeccionDia } from "@/modulos/inventario/balance";
import { cargarProyeccion, cargasProyeccion, quitarProyeccion, type CargaProyeccion } from "./actions";
import { descargarPlantillaProyeccion } from "./plantilla-proyeccion";
import "./proyeccion-baja.css";

const n = (x: number | null | undefined, d = 0) => x == null ? "—" : x.toLocaleString("es-CO", { maximumFractionDigits: d });
const dia = (f: string | null | undefined) => {
  if (!f) return "—";
  const [a, m, d] = f.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
};

export function ProyeccionBaja({ fecha, proyeccion, cerrar }: { fecha: string; proyeccion: ProyeccionDia | null; cerrar: () => void }) {
  const router = useRouter();
  const [pedir, confirmar] = useConfirmar();
  const [desde, setDesde] = useState(fecha);
  const [leido, setLeido] = useState<{ archivo: string; materiales: MaterialProyectado[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cargas, setCargas] = useState<CargaProyeccion[] | null>(null);
  const [guardando, iniciar] = useTransition();
  const archivo = useRef<HTMLInputElement>(null);

  useEffect(() => { cargasProyeccion().then((r) => { setCargas(r.cargas); if (r.error) setError(r.error) }) }, [proyeccion]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".cf-velo, .cf-fondo, [role=alertdialog]")) cerrar() };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [cerrar]);

  const resumen = proyeccion?.resumen ?? [];
  const superan = resumen.filter((r) => r.supera);
  const tot = resumen.reduce((t, r) => ({
    proy: t.proy + (r.proy_cajas ?? 0), d22: t.d22 + r.desc_ag22, d18: t.d18 + r.desc_ag18, sin: t.sin + r.sin_descontar,
  }), { proy: 0, d22: 0, d18: 0, sin: 0 });

  async function leer(f: File) {
    setError(null); setAviso(null); setLeido(null);
    try {
      const XLSX = await import("xlsx");
      const libro = XLSX.read(await f.arrayBuffer(), { type: "array" });
      const hojas = libro.SheetNames.map((s) => ({ nombre: s, filas: XLSX.utils.sheet_to_json(libro.Sheets[s], { header: 1, raw: true, defval: null }) as unknown[][] }));
      const r = leerFilasProyeccion(hojas);
      if (r.error) { setError(r.error); return }
      setLeido({ archivo: f.name, materiales: r.materiales });
    } catch (e) {
      setError(`No pude leer ese archivo: ${e instanceof Error ? e.message : "¿es un Excel (.xlsx)?"}`);
    }
  }

  function subir() {
    if (!leido) return;
    iniciar(async () => {
      const r = await cargarProyeccion({ desde, archivo: leido.archivo, materiales: leido.materiales });
      if (r.error) { setError(r.error); return }
      setAviso(`Proyección cargada: ${leido.materiales.length} materiales, vigente desde el ${dia(desde)}.`);
      setLeido(null); if (archivo.current) archivo.current.value = "";
      router.refresh();
    });
  }

  async function quitar() {
    if (!(await pedir({ titulo: "¿Quitar la proyección?", dice: <>Desde el <b>{dia(desde)}</b> el Balance queda como era antes de la proyección. Las cargas anteriores quedan en el historial.</>, confirmar: "Quitar proyección", peligro: true }))) return;
    iniciar(async () => {
      const r = await quitarProyeccion(desde);
      if (r.error) { setError(r.error); return }
      setAviso(`Proyección quitada desde el ${dia(desde)}.`);
      router.refresh();
    });
  }

  return (
    <>
    {/* Solo cierra el clic en el velo mismo: el calendario y la confirmación salen en portal y sus clics no deben cerrarla. */}
    <div className="pb-velo" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="pb" role="dialog" aria-modal="true" aria-label="Proyección de baja">
        <header className="pb-cab">
          <div className="pb-tit">
            <p className="pb-ojo">BALANCE · BAJA · {dia(fecha)}</p>
            <h2>Proyección de baja</h2>
            <small>{proyeccion
              ? <>Vigente desde el <b>{dia(proyeccion.desde)}</b>{proyeccion.archivo ? ` · ${proyeccion.archivo}` : ""}{proyeccion.cargado_nombre ? ` · cargó ${proyeccion.cargado_nombre}` : ""}</>
              : "Sin proyección vigente este día: el Balance está sin descuento."}</small>
          </div>
          <button type="button" className="pb-x" onClick={cerrar} aria-label="Cerrar">
            <svg viewBox="0 0 24 24" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </header>

        {superan.length > 0 && (
          <p className="pb-alerta" role="alert">
            <b>El pendiente por baja ya superó la proyección en {superan.length} {superan.length === 1 ? "material" : "materiales"}:</b> la cantidad inicial ya no la puedes seguir proyectando. Ajusta la proyección.
          </p>
        )}
        {aviso && <p className="pb-ok" role="status">{aviso}</p>}
        {error && <p className="pb-error" role="alert">{error}</p>}

        {/* LO PRINCIPAL: cómo quedó cada material ese día. */}
        <div className="pb-rueda">
          {resumen.length ? (
            <table className="pb-tabla">
              <thead>
                <tr>
                  <th>Material</th>
                  <th className="n">Proyectado</th>
                  <th className="n" title="Pendiente por baja antes de la proyección">Pendiente<br />AG22</th>
                  <th className="n" title="Pendiente por baja antes de la proyección">Pendiente<br />AG18</th>
                  <th className="n">Descontado<br />AG22</th>
                  <th className="n">Descontado<br />AG18</th>
                  <th className="n">Sin<br />descontar</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {resumen.map((r) => (
                  <tr key={r.codigo} className={r.supera ? "supera" : ""}>
                    <td><b>{r.codigo}</b><span>{r.descripcion ?? ""}</span></td>
                    <td className="n">{n(r.proy_unidades)} un<small>{r.proy_cajas != null ? `${n(r.proy_cajas, 2)} cajas` : ""}</small></td>
                    <td className="n">{n(r.pend_ag22, 2)}</td>
                    <td className="n">{n(r.pend_ag18, 2)}</td>
                    <td className="n fuerte">{n(r.desc_ag22, 2)}</td>
                    <td className="n fuerte">{n(r.desc_ag18, 2)}</td>
                    <td className="n">{r.sin_descontar ? n(r.sin_descontar, 2) : "—"}</td>
                    <td>{r.nota ? <span className="pb-tag gris">{r.nota}</span>
                      : r.supera ? <span className="pb-tag mal">Supera la proyección</span>
                      : r.sin_descontar ? <span className="pb-tag amb">Sobra proyección</span>
                      : <span className="pb-tag bien">Completo</span>}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total en cajas · {resumen.length} materiales</td>
                  <td className="n">{n(tot.proy, 2)}</td><td /><td />
                  <td className="n">{n(tot.d22, 2)}</td><td className="n">{n(tot.d18, 2)}</td><td className="n">{n(tot.sin, 2)}</td><td />
                </tr>
              </tfoot>
            </table>
          ) : (
            <p className="pb-vacio">{proyeccion ? "La proyección vigente no tiene materiales." : "Carga la plantilla con CODIGO y CANTIDAD (en unidades) y escoge desde qué día queda vigente. Desde ese día el Balance la descuenta del pendiente por baja: primero de AG22 y lo que falte de AG18."}</p>
          )}
        </div>

        {/* CARGAR O QUITAR */}
        <div className="pb-cargar">
          <label className="pb-campo"><span>Vigente desde</span>
            <CampoFecha value={desde} onChange={(e) => setDesde(e.target.value)} aria-label="Vigente desde" /></label>
          <button type="button" className="pb-bt" onClick={() => archivo.current?.click()} disabled={guardando}>
            <svg viewBox="0 0 24 24" aria-hidden><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
            {leido ? leido.archivo : "Escoger Excel"}
          </button>
          <input ref={archivo} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void leer(f) }} />
          {leido && <span className="pb-leido">{leido.materiales.length} materiales · {n(leido.materiales.reduce((t, m) => t + m.unidades, 0))} unidades</span>}
          <button type="button" className="pb-bt osc" onClick={subir} disabled={!leido || guardando || !desde}>{guardando ? "Guardando…" : "Cargar proyección"}</button>
          <span className="pb-esp" />
          <button type="button" className="pb-link" onClick={() => void descargarPlantillaProyeccion()}>Descargar plantilla</button>
          {proyeccion && <button type="button" className="pb-link mal" onClick={() => void quitar()} disabled={guardando}>Quitar desde esta fecha</button>}
        </div>

        <details className="pb-hist">
          <summary>Historial de cargas {cargas ? `(${cargas.length})` : ""}</summary>
          {cargas && cargas.length ? (
            <table className="pb-tabla chica">
              <thead><tr><th>Vigente desde</th><th>Archivo</th><th className="n">Materiales</th><th>Cargó</th><th>Cuándo</th></tr></thead>
              <tbody>
                {cargas.map((c) => (
                  <tr key={c.desde}>
                    <td>{dia(c.desde)}</td><td>{c.archivo ?? "—"}</td><td className="n">{c.materiales || "—"}</td>
                    <td>{c.cargado_nombre ?? "—"}</td>
                    <td>{new Date(c.cargado_en).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="pb-vacio">{cargas ? "Todavía no hay cargas." : "Leyendo…"}</p>}
        </details>
      </div>
    </div>
    {confirmar}
    </>
  );
}
