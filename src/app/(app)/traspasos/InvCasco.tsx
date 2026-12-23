"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Punto } from "@/modulos/traspasos/datos";
import "./inv-casco.css";

/**
 * INVENTARIO DE CASCO, A UN TOQUE.
 *
 * Antes se pedía una foto del casco para saber qué se podía cargar. Aquí
 * se ve lo mismo y mejor: se escoge dónde (Bodega 38, Fábrica…) y sale
 * por SKU el inventario del último registro del casco, lo apartado por
 * viajes que todavía no tienen DOC y lo que de verdad se puede despachar.
 * Es la MISMA cuenta que usa el Viaje nuevo para el «máx.» (la función
 * traspaso_casco_disponible), así que lo que se ve aquí es lo que el
 * sistema va a dejar registrar.
 *
 * Los sitios salen del maestro de puntos (los que tienen casco) y, de esos,
 * solo los que DESPACHAN casco: los que han sido origen de algún viaje con
 * casco (hoy Bodega 38 y Fábrica; Carnaval solo recibe). Nada fijo: si un
 * sitio empieza a despachar, aparece solo.
 */
type Fila = { sku: string; descripcion: string; inventario: number; apartado: number; disponible: number; hl_estiba: number | null };

const n2 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const n0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const quitaTildes = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const diaCorto = (f: string) => { const [, m, d] = f.split("-"); return `${d}/${m}` };

export function BotonInvCasco({ puntos, inicial }: { puntos: Punto[]; inicial?: string | null }) {
  const [abierto, setAbierto] = useState(false);
  const sitios = useMemo(() => puntos.filter((p) => p.activo && p.casco_ubicacion), [puntos]);
  if (sitios.length === 0) return null;
  return (
    <>
      <button type="button" className="tp-invc-btn" onClick={() => setAbierto(true)} title="Ver el inventario de casco disponible">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M3 8l9-5 9 5-9 5-9-5z" /><path d="M3 8v8l9 5 9-5V8" /><path d="M12 13v8" />
        </svg>
        Inventario de casco
      </button>
      {abierto && <VentanaInvCasco sitios={sitios} inicial={inicial} cerrar={() => setAbierto(false)} />}
    </>
  );
}

function VentanaInvCasco({ sitios, inicial, cerrar }: { sitios: Punto[]; inicial?: string | null; cerrar: () => void }) {
  const supabase = useRef(createClient()).current;
  const caja = useRef<HTMLDivElement>(null);
  const [ubic, setUbic] = useState<string>(
    (inicial && sitios.find((s) => s.casco_ubicacion === inicial)?.casco_ubicacion) || sitios[0].casco_ubicacion!);
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [fecha, setFecha] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [leidoA, setLeidoA] = useState<string>("");
  const [vuelta, setVuelta] = useState(0);
  /* Los sitios desde donde se despacha casco. null = todavía no se sabe (o no se pudo leer): se muestran todos. */
  const [origenes, setOrigenes] = useState<Set<string> | null>(null);
  const vis = origenes && origenes.size > 0 ? sitios.filter((x) => origenes.has(x.casco_ubicacion!)) : sitios;

  useEffect(() => {
    let vivo = true;
    supabase.from("v_traspasos_viaje_materiales").select("ubic_origen").not("ubic_origen", "is", null).limit(5000).then(({ data, error }) => {
      if (!vivo || error) return;
      const o = new Set(((data ?? []) as { ubic_origen: string }[]).map((x) => x.ubic_origen));
      setOrigenes(o);
      const quedan = sitios.filter((x) => o.has(x.casco_ubicacion!));
      if (quedan.length > 0) setUbic((u) => (quedan.some((x) => x.casco_ubicacion === u) ? u : quedan[0].casco_ubicacion!));
    });
    return () => { vivo = false };
  }, [supabase, sitios]);

  useEffect(() => { caja.current?.focus() }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && document.querySelectorAll(".cf-velo").length < 2) cerrar() };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [cerrar]);

  useEffect(() => {
    let vivo = true;
    setFilas(null); setError(null); setFecha(null);
    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
    Promise.all([
      supabase.rpc("traspaso_casco_disponible", { p_ubic: ubic }),
      /* La fecha del último registro del casco: si este usuario no ve el módulo de casco, no sale y ya. */
      supabase.from("casco_registros").select("fecha").eq("ubicacion", ubic).lte("fecha", hoy).order("fecha", { ascending: false }).limit(1),
    ]).then(([r, f]) => {
      if (!vivo) return;
      if (r.error) { setError(r.error.message); setFilas([]); return }
      setFilas(((r.data ?? []) as Fila[]).map((x) => ({ ...x, inventario: Number(x.inventario), apartado: Number(x.apartado), disponible: Number(x.disponible), hl_estiba: x.hl_estiba == null ? null : Number(x.hl_estiba) })));
      const d = (f.data as { fecha: string }[] | null)?.[0]?.fecha ?? null;
      setFecha(f.error ? null : d);
      setLeidoA(new Date().toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }));
    });
    return () => { vivo = false };
  }, [supabase, ubic, vuelta]);

  const b = quitaTildes(busca.trim());
  /* Lo que tiene inventario 0 no se muestra: no aporta. Si tiene inventario pero todo está apartado, sí sale (en 0 rojo). */
  const vistas = (filas ?? [])
    .filter((f) => f.inventario > 0.004)
    .filter((f) => !b || quitaTildes(`${f.sku} ${f.descripcion}`).includes(b))
    .sort((x, y) => (y.disponible > 0.004 ? 1 : 0) - (x.disponible > 0.004 ? 1 : 0) || y.disponible - x.disponible || x.descripcion.localeCompare(y.descripcion));
  const tot = vistas.reduce((t, f) => ({
    inv: t.inv + f.inventario, apa: t.apa + f.apartado, disp: t.disp + Math.max(0, f.disponible),
    hl: t.hl + Math.max(0, f.disponible) * (f.hl_estiba ?? 0),
  }), { inv: 0, apa: 0, disp: 0, hl: 0 });
  const nombre = sitios.find((s) => s.casco_ubicacion === ubic)?.nombre ?? ubic;

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="tp-invc-t" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="cf-caja tp-invc" ref={caja} tabIndex={-1}>
        <div className="tp-invc-cab">
          <div>
            <h2 id="tp-invc-t">Inventario de casco · {nombre}</h2>
            <p className="tp-invc-sub">
              Lo que se puede despachar ahora{fecha ? <> · registro del casco del <b>{diaCorto(fecha)}</b></> : null}
              {leidoA ? <> · leído a las {leidoA}</> : null}
            </p>
          </div>
          <button type="button" className="tp-invc-x" aria-label="Cerrar" onClick={cerrar}>×</button>
        </div>

        <div className="tp-invc-barra">
          <div className="seg turno" role="tablist" aria-label="Dónde">
            {vis.map((s) => (
              <button key={s.clave} type="button" role="tab" aria-selected={s.casco_ubicacion === ubic}
                      className={s.casco_ubicacion === ubic ? "on" : ""} onClick={() => setUbic(s.casco_ubicacion!)}>{s.nombre}</button>
            ))}
          </div>
          <input className="tp-invc-busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar SKU o producto" aria-label="Buscar SKU o producto" />
          <button type="button" className="cf-btn plano" onClick={() => setVuelta((v) => v + 1)} disabled={filas === null}>Actualizar</button>
        </div>

        {error ? (
          <p className="tp-invc-err">No se pudo leer el inventario: {error}</p>
        ) : filas === null ? (
          <p className="tp-invc-vacio">Leyendo el inventario…</p>
        ) : (
          <div className="tp-invc-tabla">
            <table>
              <thead>
                <tr><th>SKU</th><th>Producto</th><th className="n">Inventario</th><th className="n">Apartado</th><th className="n">Disponible</th><th className="n">HL disp.</th></tr>
              </thead>
              <tbody>
                {vistas.map((f) => {
                  const hay = f.disponible > 0.004;
                  return (
                    <tr key={f.sku} className={hay ? "" : "sin"}>
                      <td className="sku">{f.sku}</td>
                      <td>{f.descripcion}</td>
                      <td className="n" data-l="Inventario">{n2.format(f.inventario)}</td>
                      <td className="n" data-l="Apartado">{f.apartado > 0.004 ? n2.format(f.apartado) : "—"}</td>
                      <td className="n disp" data-l="Disponible">{n2.format(Math.max(0, f.disponible))}</td>
                      <td className="n" data-l="HL disp.">{hay && f.hl_estiba ? n0.format(f.disponible * f.hl_estiba) : "—"}</td>
                    </tr>
                  );
                })}
                {vistas.length === 0 && <tr><td colSpan={6} className="tp-invc-vacio">{busca ? "Nada con esa búsqueda." : "No hay inventario registrado de casco en este sitio."}</td></tr>}
              </tbody>
              {vistas.length > 0 && (
                <tfoot>
                  <tr><td colSpan={2} className="tot">Total · {vistas.length} SKU</td><td className="n" data-l="Inventario">{n2.format(tot.inv)}</td><td className="n" data-l="Apartado">{tot.apa > 0.004 ? n2.format(tot.apa) : "—"}</td>
                    <td className="n disp" data-l="Disponible">{n2.format(tot.disp)}</td><td className="n" data-l="HL disp.">{tot.hl > 0 ? n0.format(tot.hl) : "—"}</td></tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        <p className="tp-invc-nota">
          En estibas. <b>Disponible</b> = inventario del último registro del casco − lo <b>apartado</b> por viajes registrados que todavía no tienen DOC.
          Es el mismo «máx.» del Viaje nuevo: valida aquí antes de mandar a cargar.
        </p>
      </div>
    </div>
  );
}
