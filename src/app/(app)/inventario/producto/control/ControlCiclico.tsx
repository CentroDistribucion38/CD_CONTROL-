"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { sincronizarAnalisisProducto } from "../analisis/actions";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { diaColombia } from "@/modulos/inventario/corte";
import { fechaConDia, separarHistorial, textoCuando } from "@/modulos/inventario/fiscal";
import {
  avanceDesdeBD, conteoDesdeBD, filaDesdeBD, ordenarCruce, resumenCruce, difUnid, upcFila, TEXTO_FILA,
  type AvanceBD, type AvanceHoja, type EstadoHoja, type FilaCruce, type FilaCruceBD,
} from "@/modulos/inventario/fiscal-cruce";
import { Ico } from "../../fiscal/PanelFiscal";
import { SelectorInventario } from "../../fiscal/SelectorInventario";
import type { FiscalBD, Persona } from "../../fiscal/Fiscal";

/* ===================================================================
   CONTROL CÍCLICO — SEGUIR EL CÍCLICO Y EXPORTAR LOS CONTEOS

   «Como el fiscal, que pueda esos tres (Plan, Control, Historial), pero cíclico, que pueda exportar los conteos.»
   El Plan cíclico arma; aquí se sigue: cada hoja con su pareja, lo que lleva cada uno, si el cruce coincide y si
   ya enviaron el conteo. El cruce se abre por hoja (solo lo que no coincide). El Excel trae todo: resumen, cruce,
   por código y cada renglón contado. Quien edita puede reabrir una hoja enviada.
   =================================================================== */

/** Un renglón de `inv_ciclico_detalle`. */
type Detalle = {
  /** El id del renglón (desde 2026-11-producto-ciclico-bd.sql): con él se corrige o se quita. */
  id?: string;
  hoja: number; equipo: string; persona: string | null; ubicacion: string; sku: string; material: string; familia: string | null;
  estibas: number | string | null; saldo: number | string | null; cajas: number | string | null; unidades: number | string | null;
  cajas_por_estiba: number | null; unidades_por_caja: number | null; total_unidades: number | string | null; nota: string | null; contado_en: string | null;
};
type Estado = { clase: "sin-empezar" | "contando" | "una-termino" | "lista"; texto: string };

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const n = (v: unknown) => Number(v) || 0;
const cant = (cajas: number | null, sueltas: number | null | undefined) =>
  cajas == null ? "—" : `${nf.format(cajas)}${Number(sueltas ?? 0) > 0 ? ` + ${nf.format(Number(sueltas))} un.` : ""}`;
function dif(f: FilaCruce): string {
  const u = difUnid(f), upc = upcFila(f);
  if (u === 0) return "0";
  const a = Math.abs(u), c = Math.floor(a / upc), s = a % upc;
  return `${u > 0 ? "+" : "-"}${nf.format(c)}${s > 0 ? ` + ${nf.format(s)} un.` : ""}`;
}

/** El ícono de copiar (dos hojas). */
const IcoCopiar = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true">
    <rect x="9" y="9" width="12" height="12" /><path d="M5 15H3V3h12v2" />
  </svg>
);
const IcoListo = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" aria-hidden="true"><path d="m4 12 5 5L20 6" /></svg>
);

/** Copia al portapapeles; si el navegador no deja (http, permisos), con el método viejo. */
async function alPortapapeles(texto: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(texto); return true } catch { /* sigue con el viejo */ }
  try {
    const t = document.createElement("textarea");
    t.value = texto; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select(); const ok = document.execCommand("copy"); t.remove(); return ok;
  } catch { return false }
}

/* ===================================================================
   COPIAR EL CONTEO — «un ícono de copiar que abra un toolbox donde pueda copiar el SKU y luego la cantidad, en
   unidades: renglón 1, primero el código y luego la cantidad, cada uno. Que en el celular quede perfecto: solo
   SKU y cantidad, no importa la ubicación: totalizas todo.»
   Por código, todo sumado (todas las ubicaciones, y todas las hojas o la que se escoja), en UNIDADES. Cada valor es
   un botón que copia; lo ya copiado queda marcado para no perder el renglón. «Copiar todo» copia código y cantidad
   separados por tabulación (se pega directo en Excel).
   =================================================================== */
type LineaCopiar = { sku: string; material: string; unidades: number };
function CopiarConteo({ f, lineas, cargando, error, cerrar }: {
  f: FiscalBD; lineas: Detalle[] | null; cargando: boolean; error: string | null; cerrar: () => void;
}) {
  const [hoja, setHoja] = useState<number | null>(null);
  const [equipo, setEquipo] = useState<"BAVARIA" | "OL">("BAVARIA");
  const [copiado, setCopiado] = useState<Record<string, true>>({});
  const [ultimo, setUltimo] = useState<string | null>(null);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [cerrar]);

  const filas: LineaCopiar[] = useMemo(() => {
    const m = new Map<string, LineaCopiar>();
    for (const l of lineas ?? []) {
      if ((l.equipo === "BAVARIA" ? "BAVARIA" : "OL") !== equipo) continue;
      if (hoja != null && l.hoja !== hoja) continue;
      const x = m.get(l.sku) ?? { sku: l.sku, material: l.material, unidades: 0 };
      x.unidades += n(l.total_unidades);
      m.set(l.sku, x);
    }
    return [...m.values()].filter((x) => x.unidades !== 0).sort((a, b) => a.sku.localeCompare(b.sku, "es", { numeric: true }));
  }, [lineas, equipo, hoja]);
  const total = filas.reduce((t, x) => t + x.unidades, 0);
  const hechos = filas.filter((x) => copiado[`${x.sku}|c`] && copiado[`${x.sku}|u`]).length;

  async function copiar(clave: string, texto: string) {
    if (await alPortapapeles(texto)) { setCopiado((c) => ({ ...c, [clave]: true })); setUltimo(`Copiado: ${texto}`) }
    else setUltimo("El navegador no dejó copiar. Mantén presionado el número y cópialo a mano.");
  }
  const cambiar = (fn: () => void) => { fn(); setCopiado({}); setUltimo(null) };

  return (
    <div className="cy-modal" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="cy-caja" role="dialog" aria-modal="true" aria-labelledby="cy-copiar-t">
        {/* LA BARRA DE SIEMPRE: banda negra con el sello, el título y la X (como las ventanas de la app). */}
        <header className="cy-cab">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="cy-logo" src="/marca/logo-b.png" alt="Bavaria" /><span className="cy-sep" aria-hidden />
          <div className="cy-tit">
            <div className="cy-ojo">COPIAR CONTEO · EN UNIDADES</div>
            <h2 id="cy-copiar-t">{f.nombre}</h2>
          </div>
          <button type="button" className="cy-x" onClick={cerrar} aria-label="Cerrar" title="Cerrar (Esc)">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div className="cy-cuerpo">
          <div className="cy-filtros">
            <div className="cy-seg" role="group" aria-label="Quién contó">
              <button type="button" className={equipo === "BAVARIA" ? "on" : ""} onClick={() => cambiar(() => setEquipo("BAVARIA"))}>Bavaria</button>
              <button type="button" className={equipo === "OL" ? "on" : ""} onClick={() => cambiar(() => setEquipo("OL"))}>Operador</button>
            </div>
            {f.hojas.length > 1 && (
              <div className="cy-seg" role="group" aria-label="Hoja">
                <button type="button" className={hoja == null ? "on" : ""} onClick={() => cambiar(() => setHoja(null))}>Todas</button>
                {f.hojas.map((h) => (
                  <button key={h.numero} type="button" className={hoja === h.numero ? "on" : ""} onClick={() => cambiar(() => setHoja(h.numero))}>Hoja {h.numero}</button>
                ))}
              </div>
            )}
          </div>
          {cargando && <p className="cy-nota">Trayendo lo contado…</p>}
          {error && <p className="cl-mal" role="alert">{error}</p>}
          {!cargando && !error && (
            <>
              <div className="cy-resumen">
                <span><b>{filas.length}</b> {filas.length === 1 ? "código" : "códigos"} · <b>{nf.format(total)}</b> unidades{filas.length > 0 && <> · {hechos} de {filas.length} copiados</>}</span>
                {filas.length > 0 && (
                  <button type="button" className="btn plano" onClick={() => copiar("todo", filas.map((x) => `${x.sku}\t${x.unidades}`).join("\n"))}>
                    {copiado.todo ? <IcoListo /> : <IcoCopiar />} Copiar todo
                  </button>
                )}
              </div>
              {filas.length === 0 ? <p className="cy-nota">{equipo === "BAVARIA" ? "Bavaria" : "El operador"} todavía no ha contado nada{hoja != null ? ` en la hoja ${hoja}` : ""}.</p> : (
                <ol className="cy-lista">
                  {filas.map((x, i) => {
                    const c = !!copiado[`${x.sku}|c`], u = !!copiado[`${x.sku}|u`];
                    return (
                      <li key={x.sku} className={c && u ? "listo" : ""}>
                        <span className="cy-i">{i + 1}</span>
                        <button type="button" className={"cy-v" + (c ? " ok" : "")} onClick={() => copiar(`${x.sku}|c`, x.sku)} title={x.material}>
                          <small>SKU</small><b>{x.sku}</b>{c ? <IcoListo /> : <IcoCopiar />}
                        </button>
                        <button type="button" className={"cy-v n" + (u ? " ok" : "")} onClick={() => copiar(`${x.sku}|u`, String(x.unidades))}>
                          <small>Unidades</small><b>{nf.format(x.unidades)}</b>{u ? <IcoListo /> : <IcoCopiar />}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </>
          )}
        </div>
        <footer className="cy-pie">
          <span className="cy-ultimo" role="status">{ultimo ?? "Toca el código y luego la cantidad: cada uno se copia solo."}</span>
          <button type="button" className="btn" onClick={cerrar}>Cerrar</button>
        </footer>
      </div>
    </div>
  );
}

/* ===================================================================
   LA BD DE UNA HOJA DEL CÍCLICO — «como en el Control fiscal: la BD, si quiero eliminar un renglón; estoy a ciegas».
   Por sitio y código, el operador a la izquierda y Bavaria a la derecha, cada renglón con su cantidad, quién y a qué
   hora. Quien edita puede corregir la cantidad (cajas + unidades sueltas) o quitar el renglón; si la hoja ya se envió,
   primero se reabre.
   =================================================================== */
type NuevoRenglon = { equipo: "OL" | "BAVARIA"; sitio: string; sku: string; cajas: number; unidades: number };
function BdHoja({ lineas, numero, ol, bavaria, mal, enviada, manda, puede, familias, agregar, editando, setEditando, tocando, corregir, quitar }: {
  lineas: Detalle[] | null; numero: number; ol: string; bavaria: string; mal: string | null; enviada: boolean; manda: boolean; puede: boolean;
  familias: string[]; agregar: (x: NuevoRenglon) => Promise<boolean>;
  editando: { id: string; cajas: string; unidades: string } | null;
  setEditando: (e: { id: string; cajas: string; unidades: string } | null) => void;
  tocando: string | null; corregir: (l: Detalle) => void; quitar: (l: Detalle) => void;
}) {
  const [q, setQ] = useState("");
  const [soloDif, setSoloDif] = useState(false);
  /* AGREGAR UN RENGLÓN: de quién, sitio, código y cantidad. Los sitios y códigos se ofrecen en la lista (se escribe y se escoge). */
  const [nuevo, setNuevo] = useState<{ equipo: "OL" | "BAVARIA"; sitio: string; sku: string; cajas: string; unidades: string } | null>(null);
  const [listas, setListas] = useState<{ sitios: string[]; productos: { sku: string; nombre: string; upc: number }[] } | null>(null);
  const [guardando, setGuardando] = useState(false);
  async function abrirNuevo() {
    setNuevo({ equipo: "BAVARIA", sitio: "", sku: "", cajas: "", unidades: "" });
    if (listas) return;
    const sb = createClient();
    const [u, p] = await Promise.all([
      sb.from("ubicaciones").select("clave").order("clave").limit(5000),
      sb.from("productos").select("sku, nombre, familia, unidades_por_caja, tipo_material").limit(5000),
    ]);
    const fams = familias.map((x) => x.trim().toLowerCase());
    setListas({
      sitios: [...new Set(((u.data ?? []) as { clave: string }[]).map((x) => x.clave))],
      productos: ((p.data ?? []) as { sku: string; nombre: string; familia: string | null; unidades_por_caja: number | null; tipo_material: string | null }[])
        .filter((x) => (x.tipo_material ?? "PRODUCTO") === "PRODUCTO" && (!fams.length || fams.includes((x.familia ?? "").trim().toLowerCase())))
        .map((x) => ({ sku: String(x.sku), nombre: x.nombre, upc: Number(x.unidades_por_caja) || 1 }))
        .sort((a, b) => a.sku.localeCompare(b.sku, "es", { numeric: true })),
    });
  }
  async function guardarNuevo() {
    if (!nuevo) return;
    const cajas = Math.trunc(Number(nuevo.cajas.replace(/\./g, "")) || 0), unidades = Math.trunc(Number(nuevo.unidades.replace(/\./g, "")) || 0);
    setGuardando(true);
    const ok = await agregar({ equipo: nuevo.equipo, sitio: nuevo.sitio.trim(), sku: nuevo.sku.trim(), cajas, unidades });
    setGuardando(false);
    if (ok) setNuevo(null);
  }
  const prodNuevo = listas?.productos.find((x) => x.sku === nuevo?.sku.trim());
  const grupos = useMemo(() => {
    const m = new Map<string, { ubicacion: string; sku: string; material: string; upc: number; ol: Detalle[]; ba: Detalle[] }>();
    for (const l of (lineas ?? []).filter((x) => x.hoja === numero)) {
      const k = `${l.ubicacion}|${l.sku}`;
      const g = m.get(k) ?? { ubicacion: l.ubicacion, sku: l.sku, material: l.material, upc: n(l.unidades_por_caja) || 1, ol: [], ba: [] };
      (l.equipo === "BAVARIA" ? g.ba : g.ol).push(l);
      m.set(k, g);
    }
    const t = q.trim().toLowerCase();
    return [...m.values()]
      .map((g) => ({ ...g, sOl: g.ol.reduce((a, x) => a + n(x.total_unidades), 0), sBa: g.ba.reduce((a, x) => a + n(x.total_unidades), 0) }))
      .filter((g) => (!t || `${g.ubicacion} ${g.sku} ${g.material}`.toLowerCase().includes(t)) && (!soloDif || g.sOl !== g.sBa))
      .sort((a, b) => a.ubicacion.localeCompare(b.ubicacion, "es", { numeric: true }) || a.sku.localeCompare(b.sku, "es", { numeric: true }));
  }, [lineas, numero, q, soloDif]);
  const enCajas = (u: number, upc: number) => { const c = Math.floor(u / upc), s = u - c * upc; return `${nf.format(c)} cj${s ? ` + ${nf.format(s)} un.` : ""}` };
  const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" }) : "");

  const renglon = (l: Detalle, upc: number) => {
    const ed = editando?.id === l.id;
    return (
      <li key={l.id ?? `${l.ubicacion}${l.contado_en}`} className="cy-r">
        {ed ? (
          <span className="cy-ed">
            <label><input inputMode="numeric" autoFocus value={editando!.cajas} onChange={(e) => setEditando({ ...editando!, cajas: e.target.value })} aria-label="Cajas" /><small>cajas</small></label>
            {upc > 1 && <label><input inputMode="numeric" value={editando!.unidades} onChange={(e) => setEditando({ ...editando!, unidades: e.target.value })} aria-label="Unidades sueltas" /><small>un. sueltas</small></label>}
            <button type="button" className="fe-mini on" disabled={tocando === l.id} onClick={() => corregir(l)}>{tocando === l.id ? "Guardando…" : "Guardar"}</button>
            <button type="button" className="fe-mini" onClick={() => setEditando(null)}>Cancelar</button>
          </span>
        ) : (
          <>
            <b>{enCajas(n(l.total_unidades), upc)}</b>
            <small>{l.persona ?? "—"} · {hora(l.contado_en)}{l.nota ? ` · «${l.nota}»` : ""}</small>
            {puede && l.id && (
              <span className="cy-r-acc">
                <button type="button" className="fe-mini" disabled={tocando === l.id}
                        onClick={() => { const t = n(l.total_unidades); setEditando({ id: l.id!, cajas: String(Math.floor(t / upc)), unidades: String(t - Math.floor(t / upc) * upc) }) }}>Corregir</button>
                <button type="button" className="fe-mini cy-quitar" disabled={tocando === l.id} onClick={() => quitar(l)}>Quitar</button>
              </span>
            )}
          </>
        )}
      </li>
    );
  };

  return (
    <div className="cy-cruce cy-bd">
      <div className="cy-bd-barra">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar sitio, código o material…" aria-label="Buscar en la BD" />
        <label className="cy-chk"><input type="checkbox" checked={soloDif} onChange={(e) => setSoloDif(e.target.checked)} /> Solo lo que no coincide</label>
        {enviada && <small className="cy-bd-nota">{manda ? "Conteo enviado · como super administrador puedes corregir, quitar o agregar sin reabrir." : "Conteo enviado: para corregir, primero «Reabrir» la hoja."}</small>}
        {puede && !nuevo && <button type="button" className="fe-mini on cy-agregar" onClick={() => void abrirNuevo()}>+ Agregar renglón</button>}
      </div>
      {puede && nuevo && (
        <div className="cy-nuevo" role="group" aria-label="Agregar renglón">
          <label><span>De quién</span>
            <select value={nuevo.equipo} onChange={(e) => setNuevo({ ...nuevo, equipo: e.target.value as "OL" | "BAVARIA" })}>
              <option value="BAVARIA">Bavaria · {bavaria}</option>
              <option value="OL">Operador · {ol}</option>
            </select>
          </label>
          <label><span>Sitio</span>
            <input list={`cy-sitios-${numero}`} value={nuevo.sitio} onChange={(e) => setNuevo({ ...nuevo, sitio: e.target.value.toUpperCase() })} placeholder="A36_IZQ" autoFocus />
            <datalist id={`cy-sitios-${numero}`}>{(listas?.sitios ?? []).map((x) => <option key={x} value={x} />)}</datalist>
          </label>
          <label className="cy-n-sku"><span>Código</span>
            <input list={`cy-skus-${numero}`} value={nuevo.sku} onChange={(e) => setNuevo({ ...nuevo, sku: e.target.value.split(" ")[0] })} placeholder="2222" />
            <datalist id={`cy-skus-${numero}`}>{(listas?.productos ?? []).map((x) => <option key={x.sku} value={x.sku}>{x.nombre}</option>)}</datalist>
            {prodNuevo && <small>{prodNuevo.nombre}</small>}
          </label>
          <label className="cy-n-num"><span>Cajas</span><input inputMode="numeric" value={nuevo.cajas} onChange={(e) => setNuevo({ ...nuevo, cajas: e.target.value })} /></label>
          {(prodNuevo?.upc ?? 2) > 1 && <label className="cy-n-num"><span>Un. sueltas</span><input inputMode="numeric" value={nuevo.unidades} onChange={(e) => setNuevo({ ...nuevo, unidades: e.target.value })} /></label>}
          <span className="cy-n-bts">
            <button type="button" className="fe-mini on" disabled={guardando || !nuevo.sitio.trim() || !nuevo.sku.trim() || (!nuevo.cajas && !nuevo.unidades)} onClick={() => void guardarNuevo()}>{guardando ? "Agregando…" : "Agregar"}</button>
            <button type="button" className="fe-mini" onClick={() => setNuevo(null)}>Cancelar</button>
          </span>
        </div>
      )}
      {mal && <p className="cl-mal" role="alert">{mal}</p>}
      {lineas == null ? <p className="cc-vacio">Trayendo lo contado…</p> : grupos.length === 0 ? <p className="cc-vacio">{q || soloDif ? "Nada con ese filtro." : "Esta hoja todavía no tiene renglones."}</p> : (
        <table className="cc-t cy-bd-t">
          <thead><tr><th>Sitio · código</th><th>Operador · {ol}</th><th>Bavaria · {bavaria}</th><th className="n">Dif.</th></tr></thead>
          <tbody>
            {grupos.map((g) => {
              const d = g.sOl - g.sBa;
              return (
                <tr key={`${g.ubicacion}|${g.sku}`} className={d === 0 ? "ok" : "mal"}>
                  <td><b>{g.ubicacion}</b><span className="cy-sub">{g.sku} · {g.material}</span></td>
                  <td data-et={`Operador · ${ol}`}>{g.ol.length ? <ul className="cy-rs">{g.ol.map((l) => renglon(l, g.upc))}</ul> : <span className="cy-vacio">no anotó</span>}</td>
                  <td data-et={`Bavaria · ${bavaria}`}>{g.ba.length ? <ul className="cy-rs">{g.ba.map((l) => renglon(l, g.upc))}</ul> : <span className="cy-vacio">no anotó</span>}</td>
                  <td className="n"><b>{d === 0 ? "✓ 0" : `${d > 0 ? "+" : "−"}${enCajas(Math.abs(d), g.upc)}`}</b></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function ControlCiclico({ personas, ciclicos, cerradasIniciales, ahora, puedeEditar, manda = false, modo = "control" }: {
  personas: Persona[]; ciclicos: FiscalBD[];
  /** Por id de hoja: cuándo se envió el conteo (cerrada_en). */
  cerradasIniciales: Record<string, string>;
  ahora: string; puedeEditar: boolean;
  /** El super administrador: corrige, quita y agrega renglones aunque la hoja ya se haya enviado. */
  manda?: boolean;
  /** «control» = lo vigente; «historial» = los cíclicos que ya pasaron. */
  modo?: "control" | "historial";
}) {
  const hoy = diaColombia(ahora);
  const nombre = useMemo(() => new Map(personas.map((p) => [p.id, p.nombre])), [personas]);
  const { vigentes, historial } = useMemo(() => separarHistorial(ciclicos, hoy), [ciclicos, hoy]);
  /* El historial trae TODOS los cíclicos (el de hoy y los de los últimos días también), del más nuevo al más viejo:
     un conteo enviado se busca aquí apenas se envía, sin esperar a que «pase» al historial. */
  const todos = modo === "historial" ? [...ciclicos].sort((a, b) => b.fecha.localeCompare(a.fecha)) : vigentes;
  const [selId, setSelId] = useState<string | null>(null);
  const sel = todos.find((f) => f.id === selId) ?? todos[0] ?? null;

  const [pedir, dialogo] = useConfirmar();
  const router = useRouter();
  /* TODO AMARRADO: cada cambio en la BD pone al día el análisis de diferencia (foto, ajustes, final e histórico) y lo
     que la página trajo del servidor. */
  const alDia = useCallback(async (f: FiscalBD) => {
    try { await sincronizarAnalisisProducto(f.id) } catch { /* sin análisis guardado o sin permiso: igual se ve al día al abrirlo */ }
    router.refresh();
  }, [router]);
  const [avance, setAvance] = useState<Record<number, AvanceHoja>>({});
  const [cruces, setCruces] = useState<Record<number, FilaCruce[]>>({});
  const [cerradas, setCerradas] = useState<Record<string, string>>(cerradasIniciales);
  const [cargando, setCargando] = useState(false);
  const [hora, setHora] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<number | null>(null);
  /* Lo que se ve debajo de la hoja abierta: el cruce, o LA BD (cada renglón que anotó cada uno, para corregir o quitar). */
  const [pestana, setPestana] = useState<"cruce" | "bd">("cruce");
  const [bd, setBd] = useState<Detalle[] | null>(null);
  const [bdMal, setBdMal] = useState<string | null>(null);
  const [editando, setEditando] = useState<{ id: string; cajas: string; unidades: string } | null>(null);
  const [tocando, setTocando] = useState<string | null>(null);
  const [verTodo, setVerTodo] = useState(false);
  const [armando, setArmando] = useState(false);
  const [mal, setMal] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  /* EL TOOLBOX DE COPIAR: lo contado (inv_ciclico_detalle) se trae al abrirlo. */
  const [copiar, setCopiar] = useState<{ lineas: Detalle[] | null; cargando: boolean; error: string | null } | null>(null);
  const cerrarCopiar = useCallback(() => setCopiar(null), []);
  async function abrirCopiar(f: FiscalBD) {
    setCopiar({ lineas: null, cargando: true, error: null });
    const det = await createClient().rpc("inv_ciclico_detalle", { p_fiscal: f.id });
    setCopiar({ lineas: det.error ? null : ((det.data ?? []) as Detalle[]), cargando: false,
      error: det.error ? (/inv_ciclico_detalle|schema cache|does not exist/i.test(det.error.message) ? "Falta correr supabase/migraciones/2026-11-producto-ciclico-control.sql en Supabase." : det.error.message) : null });
  }

  /* EL CRUCE DE CADA HOJA, AL ABRIR Y CON «ACTUALIZAR»: lo que van contando los dos hasta ahora. */
  const cargar = useCallback(async (f: FiscalBD | null) => {
    if (!f) return;
    setCargando(true); setMal(null);
    const sb = createClient();
    const ids = Object.entries(f.hojaIds ?? {}).map(([num, id]) => ({ num: Number(num), id }));
    const [av, hs, ...cr] = await Promise.all([
      sb.rpc("inv_fiscal_avance"),
      sb.from("inv_fiscal_hojas").select("id, cerrada_en").eq("fiscal_id", f.id),
      ...ids.map((h) => sb.rpc("inv_ciclico_cruce", { p_hoja: h.id })),
    ]);
    if (!av.error) {
      const m: Record<number, AvanceHoja> = {};
      for (const a of (av.data ?? []) as AvanceBD[]) if (a.fiscal_id === f.id) m[a.numero] = avanceDesdeBD(a);
      setAvance(m);
    } else setAvance(f.avance ?? {});
    if (!hs.error) {
      setCerradas((c) => {
        const x = { ...c };
        for (const h of (hs.data ?? []) as { id: string; cerrada_en: string | null }[]) { if (h.cerrada_en) x[h.id] = h.cerrada_en; else delete x[h.id] }
        return x;
      });
    }
    const m: Record<number, FilaCruce[]> = {};
    let error: string | null = null;
    cr.forEach((r, i) => {
      if (r.error) error = r.error.message;
      else m[ids[i].num] = ordenarCruce(((r.data ?? []) as FilaCruceBD[]).map(filaDesdeBD));
    });
    setCruces(m);
    if (error) setMal(error);
    setHora(new Date().toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" }));
    setCargando(false);
  }, []);
  useEffect(() => { setAbierta(null); setCruces({}); setAvance(sel?.avance ?? {}); void cargar(sel) }, [sel?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const enviadaDe = (f: FiscalBD, numero: number) => { const id = f.hojaIds?.[numero]; return id ? cerradas[id] ?? null : null };
  const estadoDe = (f: FiscalBD, numero: number): Estado => {
    if (enviadaDe(f, numero)) return { clase: "lista", texto: "Conteo enviado" };
    const filas = cruces[numero];
    if (!filas || filas.length === 0) return { clase: "sin-empezar", texto: "Sin contar" };
    /* Una sola persona en la hoja: no hay con quién cruzar; lo que contó se envía tal cual. */
    const h = f.hojas.find((x) => x.numero === numero);
    if (h && !(h.ol && h.bavaria)) return { clase: "una-termino", texto: `${filas.length} ${filas.length === 1 ? "renglón" : "renglones"} · una persona · falta enviar` };
    const r = resumenCruce(filas);
    if (r.conDiferencia > 0) return { clase: "contando", texto: `${r.conDiferencia} por cruzar` };
    return { clase: "una-termino", texto: "Todo coincide · falta enviar" };
  };

  async function reabrir(f: FiscalBD, numero: number) {
    const id = f.hojaIds?.[numero];
    if (!id) return;
    const ok = await pedir({
      titulo: `¿Reabrir la hoja ${numero}?`,
      dice: <>La pareja vuelve a poder anotar, corregir y cruzar. Cuando todo coincida, la envían otra vez.</>,
      confirmar: "Reabrir la hoja",
    });
    if (!ok) return;
    const { error } = await createClient().rpc("inv_ciclico_reabrir", { p_hoja: id });
    if (error) { setMal(/inv_ciclico_reabrir|schema cache|does not exist/i.test(error.message) ? "Falta correr supabase/migraciones/2026-11-producto-ciclico-control.sql en Supabase." : error.message); return }
    setCerradas((c) => { const x = { ...c }; delete x[id]; return x });
    setAviso(`Hoja ${numero} reabierta.`);
  }

  /* «Envíalo tú»: si quien contó no alcanzó a enviar, quien edita lo envía por ella (mismas reglas de la base). */
  async function enviar(f: FiscalBD, numero: number) {
    const id = f.hojaIds?.[numero];
    if (!id) return;
    const h = f.hojas.find((x) => x.numero === numero);
    const quien = [h?.ol, h?.bavaria].filter(Boolean).map((x) => nombre.get(x!) ?? "quien contó").join(" y ") || "quien contó";
    const n = cruces[numero]?.length ?? 0;
    const ok = await pedir({
      titulo: `¿Enviar el conteo de la hoja ${numero}?`,
      dice: <>Se envía lo que contó <b>{quien}</b> ({n} {n === 1 ? "renglón" : "renglones"}) como conteo final de la hoja. Queda registrado que lo enviaste tú; si hay que corregir, se reabre.</>,
      confirmar: "Enviar el conteo",
    });
    if (!ok) return;
    const { error } = await createClient().rpc("inv_ciclico_enviar", { p_hoja: id });
    if (error) { setMal(/Solo quien cuenta la hoja puede/i.test(error.message) ? "Para enviar por otra persona falta correr supabase/migraciones/2026-11-producto-ciclico-enviar-por.sql en Supabase." : error.message); return }
    setCerradas((c) => ({ ...c, [id]: new Date().toISOString() }));
    setAviso(`Hoja ${numero} enviada.`);
    await alDia(f);
  }

  /* LA BD: lo que anotó cada persona, renglón por renglón (se lee al abrirla y después de cada cambio). */
  async function leerBd(f: FiscalBD) {
    setBdMal(null);
    const det = await createClient().rpc("inv_ciclico_detalle", { p_fiscal: f.id });
    if (det.error) {
      setBd([]);
      setBdMal(/inv_ciclico_detalle|schema cache|does not exist/i.test(det.error.message) ? "Falta correr supabase/migraciones/2026-11-producto-ciclico-bd.sql en Supabase." : det.error.message);
      return;
    }
    setBd((det.data ?? []) as Detalle[]);
  }
  function abrir(f: FiscalBD, numero: number, que: "cruce" | "bd") {
    if (abierta === numero && pestana === que) { setAbierta(null); return }
    setAbierta(numero); setPestana(que); setVerTodo(false); setEditando(null);
    if (que === "bd") { setBd(null); void leerBd(f) }
  }
  const sinSqlBd = (m: string) => (/inv_ciclico_(corregir|quitar)|schema cache|does not exist/i.test(m) ? "Falta correr supabase/migraciones/2026-11-producto-ciclico-bd.sql en Supabase." : m);
  async function corregir(f: FiscalBD, l: Detalle) {
    if (!editando || !l.id) return;
    const cj = Math.trunc(Number(editando.cajas.replace(/\./g, "").replace(",", ".")) || 0);
    const un = Math.trunc(Number(editando.unidades.replace(/\./g, "").replace(",", ".")) || 0);
    if (cj < 0 || un < 0) { setBdMal("La cantidad no puede ser negativa."); return }
    setTocando(l.id); setBdMal(null);
    const { error } = await createClient().rpc("inv_ciclico_corregir", { p_conteo: l.id, p_cajas: cj, p_unidades: un });
    setTocando(null);
    if (error) { setBdMal(sinSqlBd(error.message)); return }
    setEditando(null);
    setAviso(`${l.sku} en ${l.ubicacion} quedó en ${nf.format(cj)} cajas${un ? ` + ${nf.format(un)} un.` : ""}.`);
    await Promise.all([leerBd(f), cargar(f), alDia(f)]);
  }
  async function quitar(f: FiscalBD, l: Detalle) {
    if (!l.id) return;
    const ok = await pedir({
      titulo: "¿Quitar este renglón?",
      dice: <>{l.sku} · {l.material} en {l.ubicacion}, que anotó {l.persona ?? "—"} ({l.equipo === "BAVARIA" ? "Bavaria" : "operador"}).</>,
      confirmar: "Quitarlo", peligro: true,
    });
    if (!ok) return;
    setTocando(l.id); setBdMal(null);
    const { error } = await createClient().rpc("inv_ciclico_quitar", { p_conteo: l.id });
    setTocando(null);
    if (error) { setBdMal(sinSqlBd(error.message)); return }
    setAviso(`Se quitó ${l.sku} en ${l.ubicacion}.`);
    await Promise.all([leerBd(f), cargar(f), alDia(f)]);
  }

  async function agregar(f: FiscalBD, numero: number, x: NuevoRenglon): Promise<boolean> {
    const id = f.hojaIds?.[numero];
    if (!id) return false;
    setBdMal(null);
    const { error } = await createClient().rpc("inv_ciclico_agregar", {
      p_hoja: id, p_equipo: x.equipo, p_sitio: x.sitio, p_sku: x.sku, p_cajas: x.cajas, p_unidades: x.unidades,
    });
    if (error) { setBdMal(/inv_ciclico_agregar|schema cache|does not exist/i.test(error.message) ? "Falta correr supabase/migraciones/2026-11-producto-ciclico-bd-admin.sql en Supabase." : error.message); return false }
    setAviso(`Se agregó ${x.sku} en ${x.sitio.toUpperCase()} a ${x.equipo === "BAVARIA" ? "Bavaria" : "el operador"}.`);
    await Promise.all([leerBd(f), cargar(f), alDia(f)]);
    return true;
  }

  /* EL EXCEL DE LOS CONTEOS — «debe verse como el del fiscal»: es el MISMO libro del Excel del cruce fiscal (Resumen por
     pareja con sus cifras, Diferencias con la causa, Por material, Por persona, Conteos por persona y Conteos cruzados),
     con el sello y los colores de la app. Solo cambia lo que es del fiscal: no hay «Conciliado» y la última columna de
     Diferencias dice si la hoja ya se envió. */
  async function exportar(f: FiscalBD) {
    setArmando(true); setMal(null); setAviso(null);
    try {
      const sb = createClient();
      const [det, u] = await Promise.all([sb.rpc("inv_ciclico_detalle", { p_fiscal: f.id }), sb.auth.getUser()]);
      if (det.error) throw new Error(/inv_ciclico_detalle|schema cache|does not exist/i.test(det.error.message)
        ? "Para exportar los conteos falta correr supabase/migraciones/2026-11-producto-ciclico-control.sql en Supabase." : det.error.message);
      const lineas = (det.data ?? []) as Detalle[];
      const quien = (u.data.user && nombre.get(u.data.user.id)) || "";
      const hojas = f.hojas.map((h) => {
        const av = avance[h.numero];
        const e = estadoDe(f, h.numero);
        const conteos = lineas.filter((l) => l.hoja === h.numero).map((l) => conteoDesdeBD({
          equipo: l.equipo, persona: l.persona, ubicacion: l.ubicacion, sku: l.sku, material: l.material,
          cajas_por_estiba: l.cajas_por_estiba, estibas: l.estibas, saldo: l.saldo, cajas: l.cajas,
          total_cajas: n(l.cajas_por_estiba) * n(l.estibas) + n(l.saldo) + n(l.cajas),
          venc_dia: null, venc_mes: null, venc_anio: null, nota: l.nota, contado_en: l.contado_en,
          unidades: l.unidades, unidades_por_caja: l.unidades_por_caja,
        }));
        const filas = cruces[h.numero] ?? [];
        return {
          numero: h.numero,
          ol: h.ol ? nombre.get(h.ol) ?? null : null, bavaria: h.bavaria ? nombre.get(h.bavaria) ?? null : null,
          estado: (e.clase === "lista" ? "lista" : e.clase === "sin-empezar" ? "sin-empezar" : "contando") as EstadoHoja,
          estadoTexto: e.texto, enviada: e.texto === "Conteo enviado",
          /* «Envió el conteo» (en «Por persona»): cuándo la pareja lo envió. */
          olTermino: enviadaDe(f, h.numero), bavariaTermino: enviadaDe(f, h.numero),
          olRenglones: av?.olRenglones ?? 0, bavariaRenglones: av?.bavariaRenglones ?? 0,
          filas: filas.length || conteos.length ? filas : null, parcial: false, conteos,
        };
      });
      const leer = (v: string, def: string) => {
        const el = document.querySelector(".fe") ?? document.body;
        const x = document.createElement("span"); x.style.color = `var(${v}, ${def})`; x.style.display = "none";
        el.appendChild(x); const col = getComputedStyle(x).color; x.remove();
        const m = col.match(/[\d.]+/g);
        return m ? m.slice(0, 3).map((k) => Math.round(Number(k)).toString(16).padStart(2, "0")).join("").toUpperCase() : def.slice(1);
      };
      const [{ armarCruceFiscal }, sello] = await Promise.all([
        import("@/modulos/inventario/libro-cruce-fiscal"),
        fetch("/marca/logo-b.png").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
      ]);
      const buf = await armarCruceFiscal({
        nombre: f.nombre, fecha: f.fecha, quien, hojas, sello, ciclico: true,
        colores: { tinta: leer("--fe-tinta", "#12263A"), banda: leer("--fe-acento", "#FFC000") },
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `conteos-ciclico-${f.fecha}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setAviso(`Excel listo: ${lineas.length} renglones contados de ${new Set(lineas.map((l) => l.hoja)).size} de ${f.hojas.length} hojas.`);
    } catch (e) {
      setMal(e instanceof Error && e.message ? e.message : "No se pudo armar el Excel de los conteos.");
    } finally { setArmando(false) }
  }

  const vista = (f: FiscalBD) => {
    const est = f.hojas.map((h) => estadoDe(f, h.numero));
    const cifras = [
      { v: f.hojas.length, et: f.hojas.length === 1 ? "hoja" : "hojas" },
      { v: est.filter((e) => e.clase === "contando").length, et: "con diferencias", tono: "proceso" },
      { v: est.filter((e) => e.clase === "una-termino").length, et: "coinciden · falta enviar" },
      { v: est.filter((e) => e.texto === "Conteo enviado").length, et: "conteos enviados", tono: "ok" },
    ];
    /* En el cíclico una hoja puede ir con UNA sola persona: el otro lado no «falta», no aplica (igual que en el Plan cíclico). */
    const equipo = (id: string, et: string, renglones: number | undefined, sola = false) => (
      <div className="fi-eq">
        <span className="fi-eq-et">{et}</span>
        {id ? <><span className="fi-quien">{nombre.get(id) ?? "—"}</span><small className="fi-sub">{renglones ?? 0} {renglones === 1 ? "renglón" : "renglones"}</small></>
          : sola ? <em className="fi-nadie">No aplica · la hoja la cuenta una sola persona</em>
          : <em className="fi-falta">Falta asignar</em>}
      </div>
    );
    return (
      <section key={f.id} className="vf fi-plan" aria-label={`Control del cíclico ${f.nombre}`}>
        <header className="vf-cab">
          <div className="vf-tit">
            <p className="vf-ojo">Control cíclico</p>
            <h2>{f.nombre}</h2>
            <p className="vf-meta">
              <Ico n="calendario" tam={15} /> {fechaConDia(f.fecha)} · {textoCuando(hoy, f.fecha)}
              <span className={"vf-tag " + (f.estado === "abierto" ? "abierto" : "cerrado")}>{f.estado === "abierto" ? "Abierto" : "Cerrado"}</span>
              {f.publicado && <span className="vf-tag visible"><Ico n="ojo" tam={12} /> Visible en Contar</span>}
            </p>
          </div>
          <div className="vf-acc">
            <button type="button" className="btn plano" disabled={cargando} onClick={() => cargar(f)} title={hora ? `Actualizado a las ${hora}` : undefined}>
              <Ico n="refrescar" tam={16} /> {cargando ? "Actualizando…" : "Actualizar"}
            </button>
            <button type="button" className="btn plano" onClick={() => abrirCopiar(f)} title="Código y cantidad en unidades, totalizado, para copiar uno por uno">
              <IcoCopiar /> Copiar conteo
            </button>
            <button type="button" className="btn plano fi-excel" disabled={armando} onClick={() => exportar(f)}
                    title="Un Excel con el resumen por hoja, el cruce, el total por código y cada renglón contado">
              <Ico n="bajar" tam={16} /> {armando ? "Armando el Excel…" : "Exportar conteos"}
            </button>
            <Link href="/inventario/producto/ciclico" className="btn plano"><Ico n="lapiz" tam={16} /> Ir al Plan cíclico</Link>
          </div>
        </header>
        <div className="vf-parejas">
          <ul className="fi-cifras" aria-label="Resumen del cíclico">
            {cifras.map((c) => <li key={c.et} className={c.tono ?? ""}><b>{c.v}</b><span>{c.et}</span></li>)}
          </ul>
          <ol className="fi-filas">
            {f.hojas.map((h, i) => {
              const e = est[i];
              const filas = cruces[h.numero] ?? [];
              const vistas = filas.filter((x) => verTodo || x.estado !== "COINCIDE");
              const enviada = e.texto === "Conteo enviado";
              return (
                <li key={h.numero} className="cy-hoja">
                  <div className={"fi-fila " + e.clase}>
                    <div className="fi-num"><small>Hoja</small><b>{h.numero}</b>{(h.familias?.length ?? 0) > 0 && <span className="fi-calle fi-fams-ver">{h.familias!.join(" + ")}</span>}</div>
                    {equipo(h.ol, "Operador logístico", avance[h.numero]?.olRenglones, !!h.bavaria)}
                    {equipo(h.bavaria, "Bavaria", avance[h.numero]?.bavariaRenglones, !!h.ol)}
                    <div className="cy-acc">
                      <i className={"fi-av " + e.clase}>{e.texto}</i>
                      <span className="cy-bts">
                        {filas.length > 0 && (
                          <button type="button" className={"fe-mini" + (abierta === h.numero && pestana === "cruce" ? " on" : "")} aria-pressed={abierta === h.numero && pestana === "cruce"} onClick={() => abrir(f, h.numero, "cruce")}>Cruce</button>
                        )}
                        {((avance[h.numero]?.olRenglones ?? 0) + (avance[h.numero]?.bavariaRenglones ?? 0) > 0 || filas.length > 0) && (
                          <button type="button" className={"fe-mini" + (abierta === h.numero && pestana === "bd" ? " on" : "")} aria-pressed={abierta === h.numero && pestana === "bd"} onClick={() => abrir(f, h.numero, "bd")}
                                  title="Lo que anotó cada persona, renglón por renglón: corregir o quitar">BD</button>
                        )}
                      </span>
                      {e.texto.endsWith("falta enviar") && puedeEditar && f.estado === "abierto" && (
                        <button type="button" className="fe-mini cy-enviar" onClick={() => enviar(f, h.numero)}>Enviar</button>
                      )}
                      {enviada && puedeEditar && f.estado === "abierto" && (
                        <button type="button" className="fe-mini" onClick={() => reabrir(f, h.numero)}>Reabrir</button>
                      )}
                    </div>
                  </div>
                  {abierta === h.numero && pestana === "bd" && (
                    <BdHoja lineas={bd} numero={h.numero} ol={h.ol ? nombre.get(h.ol) ?? "Operador" : "Operador"} bavaria={h.bavaria ? nombre.get(h.bavaria) ?? "Bavaria" : "Bavaria"}
                            mal={bdMal} enviada={enviada} manda={manda} puede={manda || (puedeEditar && f.estado === "abierto" && !enviada)}
                            familias={h.familias ?? []} agregar={(x) => agregar(f, h.numero, x)}
                            editando={editando} setEditando={setEditando} tocando={tocando}
                            corregir={(l) => corregir(f, l)} quitar={(l) => quitar(f, l)} />
                  )}
                  {abierta === h.numero && pestana === "cruce" && (
                    <div className="cy-cruce">
                      <table className="cc-t">
                        <thead><tr><th>Sitio</th><th>Código</th><th>Material</th><th className="n">Operador</th><th className="n">Bavaria</th><th className="n">Dif.</th><th>Estado</th></tr></thead>
                        <tbody>
                          {vistas.length === 0 && <tr><td colSpan={7} className="cc-vacio">Todo coincide.</td></tr>}
                          {vistas.map((x, k) => (
                            <tr key={`${x.ubicacion}|${x.sku}|${k}`} className={x.estado === "COINCIDE" ? "ok" : "mal"}>
                              <td><b>{x.ubicacion}</b></td><td>{x.sku}</td><td>{x.material}</td>
                              <td className="n">{cant(x.cajasOl, x.sueltasOl)}</td><td className="n">{cant(x.cajasBavaria, x.sueltasBavaria)}</td>
                              <td className="n"><b>{dif(x)}</b></td><td>{TEXTO_FILA[x.estado]}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {filas.some((x) => x.estado === "COINCIDE") && filas.some((x) => x.estado !== "COINCIDE") && (
                        <button type="button" className="fe-mini cc-ver" onClick={() => setVerTodo((v) => !v)}>
                          {verTodo ? "Ver solo lo que no coincide" : "Ver también lo que coincide"}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </section>
    );
  };

  return (
    <>
      {dialogo}
      <section className="cabeza fi-cabeza">
        <div>
          <p className="ojo">INVENTARIO · PRODUCTO · CÍCLICO</p>
          <h1>{modo === "historial" ? "Historial cíclico" : "Control cíclico"}</h1>
          <p className="sub">
            {modo === "historial"
              ? "Todos los cíclicos, del más reciente al más viejo, con el mismo detalle: cada hoja, su cruce y el Excel de los conteos."
              : <>Cómo va cada hoja: lo que lleva cada uno, si el cruce coincide y si ya <b>enviaron el conteo</b>. Desde aquí se exportan los conteos a Excel.</>}
          </p>
        </div>
      </section>
      {aviso && <p className="cl-ok" role="status">{aviso}</p>}
      {mal && <p className="cl-mal" role="alert">{mal}</p>}
      {ciclicos.length === 0 && (
        <p className="fe-vacio">Todavía no hay ningún inventario cíclico. Se arma en el <Link href="/inventario/producto/ciclico">Plan cíclico</Link>.</p>
      )}
      {(modo === "historial" ? todos.length > 0 : todos.length > 1) && (
        <SelectorInventario actual={sel?.id ?? null} escoger={setSelId}
          items={todos.map((f) => ({ id: f.id, nombre: f.nombre, fecha: fechaConDia(f.fecha), cuando: textoCuando(hoy, f.fecha), abierto: f.estado === "abierto" }))} />
      )}
      {sel && vista(sel)}
      {sel && copiar && <CopiarConteo f={sel} lineas={copiar.lineas} cargando={copiar.cargando} error={copiar.error} cerrar={cerrarCopiar} />}
      {modo === "control" && historial.length > 0 && (
        <p className="cl-nota" role="note">Los cíclicos anteriores ({historial.length}) están en el <Link href="/inventario/producto/historial">Historial cíclico</Link>.</p>
      )}
    </>
  );
}
