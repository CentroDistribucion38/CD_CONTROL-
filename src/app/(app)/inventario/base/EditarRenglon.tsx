"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { traducirError } from "@/lib/errores";
import { Selector, type OpcionSel } from "@/components/Selector";
import { useConfirmar } from "@/components/Confirmar";
import type { ConteoFefo } from "@/modulos/inventario/fefo";
import { alinearPasivosDeDias } from "../balance/actions";

/* ===================================================================
   EDITAR TODO UN RENGLÓN — solo el super administrador.

   «Al seleccionar el renglón se abre un toolbox con toda la información que tiene, para editarla como uno
   quiera: reasignar el SKU, cambiar la cantidad, el estado, si es estiba o caja… absolutamente todo.»

   Lee el renglón entero de la base (conteo_fefo_linea_leer), deja cambiar cada campo y manda SOLO lo que
   cambió (conteo_fefo_linea_admin). La base vuelve a comprobar todo: que sea super administrador, la
   forma de contar, que las fechas existan, que el código y la ubicación existan, y deja constancia.
   Reemplaza a «Corregir cantidad» y «Cambiar código», que hacían cada uno un pedazo de esto.
   =================================================================== */

type Leido = {
  id: string; conteo_id: string; recorrido: string; recorrido_estado: string; fecha: string | null; bodega_id: string;
  sku: string; material: string; tipo_material: string;
  cajas_por_estiba: number | null; unidades_por_caja: number | null; vida_util: number | null;
  ubicacion: string | null;
  estibas: number | null; saldo: number | null; cajas: number | null; unidades: number | null;
  venc_dia: number | null; venc_mes: number | null; venc_anio: number | null;
  fab_dia: number | null; fab_mes: number | null; fab_anio: number | null;
  rotacion: boolean | null; averia: boolean; pnc: boolean; pnc_rotulo: boolean | null; pnc_bloqueo: boolean | null;
  estado_envase: string | null; nota: string | null;
  conto: string | null; contado_en: string | null;
  pasado: boolean; pasado_en: string | null; pasado_por: string | null;
  divisiones: number;
  historial: { en: string; quien: string; antes: Record<string, unknown>; despues: Record<string, unknown> }[];
};

/** Lo que se edita: todo en texto (lo que hay en las casillas) o booleano. */
type Forma = {
  sku: string; ubicacion: string; modo: "estibas" | "cajas";
  estibas: string; saldo: string; cajas: string; unidades: string;
  venc_dia: string; venc_mes: string; venc_anio: string; fab_dia: string; fab_mes: string; fab_anio: string;
  rotacion: boolean | null; averia: boolean; pnc: boolean; pnc_rotulo: boolean | null; pnc_bloqueo: boolean | null;
  estado_envase: string; nota: string; pasado: boolean;
};
type Producto = { sku: string; nombre: string; tipo_material: string; cajas_por_estiba: number | null; unidades_por_caja: number | null; vida_util: number | null };

const t = (v: number | null | undefined) => (v == null ? "" : String(v));
const dd = (v: number | null | undefined) => (v == null ? "" : String(v).padStart(2, "0"));
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const entero = (s: string) => (s.trim() === "" ? null : /^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);
const fechaHora = (s: string | null) => (s ? new Date(s).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

function formaDe(r: Leido): Forma {
  return {
    sku: r.sku, ubicacion: r.ubicacion ?? "", modo: r.cajas != null ? "cajas" : "estibas",
    estibas: t(r.estibas), saldo: t(r.saldo), cajas: t(r.cajas), unidades: t(r.unidades),
    venc_dia: dd(r.venc_dia), venc_mes: dd(r.venc_mes), venc_anio: dd(r.venc_anio),
    fab_dia: dd(r.fab_dia), fab_mes: dd(r.fab_mes), fab_anio: dd(r.fab_anio),
    rotacion: r.rotacion, averia: !!r.averia, pnc: !!r.pnc, pnc_rotulo: r.pnc_rotulo, pnc_bloqueo: r.pnc_bloqueo,
    estado_envase: r.estado_envase ?? "", nota: r.nota ?? "", pasado: !!r.pasado,
  };
}

/** Lo que se manda a la base: solo las llaves que cambiaron. */
function cambiosDe(a: Forma, b: Forma): Record<string, unknown> {
  const x: Record<string, unknown> = {};
  /* Las cantidades van según la forma escogida: la otra forma queda vacía. */
  const q = (f: Forma) => f.modo === "cajas"
    ? { estibas: "", saldo: "", cajas: f.cajas.trim(), unidades: f.unidades.trim() }
    : { estibas: f.estibas.trim(), saldo: f.saldo.trim(), cajas: "", unidades: f.unidades.trim() };
  const qa = q(a), qb = q(b);
  (Object.keys(qb) as (keyof typeof qb)[]).forEach((k) => { if (qa[k] !== qb[k]) x[k] = qb[k] });
  const txt = ["sku", "ubicacion", "estado_envase", "nota"] as const;
  txt.forEach((k) => { if (a[k].trim() !== b[k].trim()) x[k] = b[k].trim() });
  const num = ["venc_dia", "venc_mes", "venc_anio", "fab_dia", "fab_mes", "fab_anio"] as const;
  num.forEach((k) => { if (Number(a[k] || -1) !== Number(b[k] || -1)) x[k] = b[k].trim() });
  const bol = ["rotacion", "averia", "pnc", "pnc_rotulo", "pnc_bloqueo", "pasado"] as const;
  bol.forEach((k) => { if (a[k] !== b[k]) x[k] = b[k] });
  return x;
}

const NOMBRE: Record<string, string> = {
  sku: "Código", material: "Material", ubicacion: "Ubicación", estibas: "Estibas", saldo: "Saldo", cajas: "Cajas", unidades: "Unid. sueltas",
  venc_dia: "Vencimiento", venc_mes: "Vencimiento", venc_anio: "Vencimiento", vencimiento: "Vencimiento",
  fab_dia: "Fabricación", fab_mes: "Fabricación", fab_anio: "Fabricación", fabricacion: "Fabricación",
  rotacion: "Rota", averia: "Avería", pnc: "PNC", pnc_rotulo: "Rótulo", pnc_bloqueo: "Bloqueo mecánico",
  estado_envase: "Estado envase", nota: "Observación", pasado: "Estado en la BD",
};
const verValor = (k: string, v: unknown) =>
  v == null || v === "" ? "—" : typeof v === "boolean" ? (k === "pasado" ? (v ? "Pasado" : "Por pasar") : v ? "Sí" : "No") : String(v);

/** Botones de una sola opción (Sí / No / —), rectos; el escogido va en ámbar, no en negro. */
function Seg<T extends string | boolean | null>({ valor, opciones, cambiar, etiqueta }: {
  valor: T; opciones: [T, string][]; cambiar: (v: T) => void; etiqueta: string;
}) {
  return (
    <div className="er-seg" role="radiogroup" aria-label={etiqueta}>
      {opciones.map(([v, txt]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={valor === v} className={valor === v ? "on" : ""} onClick={() => cambiar(v)}>{txt}</button>
      ))}
    </div>
  );
}

function Fecha({ d, m, a, cambiar, etiqueta }: { d: string; m: string; a: string; cambiar: (d: string, m: string, a: string) => void; etiqueta: string }) {
  const solo = (s: string) => s.replace(/\D/g, "").slice(0, 2);
  return (
    <div className="er-fecha" role="group" aria-label={etiqueta}>
      <input inputMode="numeric" placeholder="DD" value={d} onChange={(e) => cambiar(solo(e.target.value), m, a)} aria-label={`${etiqueta}: día`} />
      <span>/</span>
      <input inputMode="numeric" placeholder="MM" value={m} onChange={(e) => cambiar(d, solo(e.target.value), a)} aria-label={`${etiqueta}: mes`} />
      <span>/</span>
      <input inputMode="numeric" placeholder="AA" value={a} onChange={(e) => cambiar(d, m, solo(e.target.value))} aria-label={`${etiqueta}: año (dos cifras)`} />
      {(d || m || a) && <button type="button" className="er-limpiar" onClick={() => cambiar("", "", "")} aria-label={`Borrar ${etiqueta}`} title="Dejar vacía">×</button>}
    </div>
  );
}

export function EditarRenglon({ id, conteos, cerrar, listo }: {
  id: string;
  /** Los recorridos: para saber si el renglón es el único de su FEFO (al eliminar) y de qué día es. */
  conteos: ConteoFefo[];
  cerrar: () => void;
  /** Se llama cuando la base ya guardó (o eliminó), con el mensaje para la pantalla. */
  listo: (mensaje: string) => void;
}) {
  const [r, setR] = useState<Leido | null>(null);
  const [f, setF] = useState<Forma | null>(null);
  const [mal, setMal] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [ubicaciones, setUbicaciones] = useState<string[]>([]);
  const [estados, setEstados] = useState<string[]>([]);
  const [bodega, setBodega] = useState("");
  const [pedir, dialogo] = useConfirmar();
  const caja = useRef<HTMLDivElement>(null);

  /* Se trae el renglón entero y las listas (códigos, ubicaciones de su bodega, estados de envase). */
  useEffect(() => {
    let vivo = true;
    (async () => {
      const sb = createClient();
      const { data, error } = await sb.rpc("conteo_fefo_linea_leer", { p_linea: id });
      if (!vivo) return;
      if (error) {
        /* Si falta la función, se dice cuál SQL correr; cualquier otro error se muestra tal cual (no el aviso genérico). */
        setMal(/conteo_fefo_linea_leer/i.test(error.message) && /could not find|does not exist|schema cache/i.test(error.message)
          ? "Para editar el renglón falta correr supabase/migraciones/2026-11-fefo-renglon-editar-todo.sql en Supabase."
          : /does not exist|schema cache/i.test(error.message) ? `La base respondió: ${error.message}` : traducirError(error.message));
        return;
      }
      const x = data as Leido;
      setR(x); setF(formaDe(x));
      const [p, u, e, b] = await Promise.all([
        sb.from("productos").select("sku, nombre, tipo_material, cajas_por_estiba, unidades_por_caja, vida_util").limit(10000),
        sb.from("ubicaciones").select("clave").eq("bodega_id", x.bodega_id).order("clave").limit(10000),
        sb.from("envase_estados").select("clave, orden").order("orden"),
        sb.from("bodegas").select("codigo").eq("id", x.bodega_id).maybeSingle(),
      ]);
      if (!vivo) return;
      setProductos(((p.data ?? []) as Producto[]).map((y) => ({ ...y, sku: String(y.sku) })).sort((a, b) => a.sku.localeCompare(b.sku, "es", { numeric: true })));
      setUbicaciones(((u.data ?? []) as { clave: string }[]).map((y) => y.clave));
      setEstados(((e.data ?? []) as { clave: string }[]).map((y) => y.clave));
      setBodega(String((b.data as { codigo?: string } | null)?.codigo ?? ""));
    })();
    return () => { vivo = false };
  }, [id]);

  const orig = useMemo(() => (r ? formaDe(r) : null), [r]);
  const cambios = useMemo(() => (orig && f ? cambiosDe(orig, f) : {}), [orig, f]);
  /* Se cuentan CAMPOS como los ve quien edita: estibas, saldo y cajas son «la cantidad». */
  const nCambios = new Set(Object.keys(cambios).map((k) => (["estibas", "saldo", "cajas"].includes(k) ? "Cantidad" : NOMBRE[k] ?? k))).size;

  /* El producto escogido (el de ahora o el nuevo): de él salen el factor, las unidades por caja y la vida útil. */
  const prod: Producto | null = useMemo(() => {
    if (!f || !r) return null;
    const p = productos.find((x) => x.sku === f.sku.trim());
    return p ?? (f.sku.trim() === r.sku ? { sku: r.sku, nombre: r.material, tipo_material: r.tipo_material, cajas_por_estiba: r.cajas_por_estiba, unidades_por_caja: r.unidades_por_caja, vida_util: r.vida_util } : null);
  }, [f, r, productos]);

  const nums = f ? { e: entero(f.estibas), s: entero(f.saldo), c: entero(f.cajas), u: entero(f.unidades) } : null;
  const malNum = !!nums && [nums.e, nums.s, nums.c, nums.u].some((x) => Number.isNaN(x));
  const factor = Number(prod?.cajas_por_estiba ?? 0), upc = Number(prod?.unidades_por_caja ?? 0);
  const totalCajas = !f || !nums || malNum ? null
    : f.modo === "cajas" ? (nums.c ?? 0) : factor * (nums.e ?? 0) + (nums.s ?? 0);
  const antesCajas = r ? Number(r.cajas_por_estiba ?? 0) * (r.estibas ?? 0) + (r.saldo ?? 0) + (r.cajas ?? 0) : 0;
  const esEnvase = (prod?.tipo_material ?? r?.tipo_material) === "ENVASE";

  function poner<K extends keyof Forma>(k: K, v: Forma[K]) { setF((x) => (x ? { ...x, [k]: v } : x)); setMal(null) }

  /* Vencimiento = fabricación + vida útil del maestro (lo mismo que hace Contar). */
  function calcularVenc() {
    if (!f || !prod?.vida_util) return;
    const d = Number(f.fab_dia), m = Number(f.fab_mes), a = Number(f.fab_anio);
    if (!d || !m || f.fab_anio === "") return;
    const fab = new Date(Date.UTC(2000 + a, m - 1, d));
    if (fab.getUTCDate() !== d) { setMal("Esa fecha de fabricación no existe."); return }
    const v = new Date(fab.getTime() + prod.vida_util * 86400000);
    setF({ ...f, venc_dia: dd(v.getUTCDate()), venc_mes: dd(v.getUTCMonth() + 1), venc_anio: dd(v.getUTCFullYear() - 2000) });
  }

  async function guardar() {
    if (!r || !f || ocupado || nCambios === 0) return;
    if (malNum) { setMal("Las cantidades van en números enteros, sin negativos."); return }
    /* CAJAS REASIGNADAS EN EL BALANCE: si lo nuevo ya no las alcanza, esa reasignación se pierde. Se avisa antes. */
    if (r.divisiones > 0 && totalCajas != null && totalCajas <= r.divisiones && totalCajas !== antesCajas) {
      const sigue = await pedir({
        titulo: "Este renglón tiene cajas reasignadas en el Balance",
        dice: <>Tiene <b>{nf.format(r.divisiones)}</b> cajas reasignadas y con <b>{nf.format(totalCajas)}</b> no caben: esa reasignación se pierde y todo el renglón vuelve a «{r.estado_envase ?? "su estado contado"}».</>,
        confirmar: "Guardar de todos modos", peligro: true,
      });
      if (!sigue) return;
    }
    setOcupado(true); setMal(null);
    const { error } = await createClient().rpc("conteo_fefo_linea_admin", { p_linea: r.id, p_d: cambios });
    if (error) { setOcupado(false); setMal(traducirError(error.message)); return }
    /* LA BASE DE PASIVOS SE ALINEA SOLA con el balance de ese día si cambió algo que la mueve. */
    let pas = "";
    const mueve = ["sku", "estibas", "saldo", "cajas", "unidades", "estado_envase", "ubicacion"].some((k) => k in cambios);
    if (mueve && r.fecha) {
      try {
        const a = await alinearPasivosDeDias([r.fecha]);
        if (a.pasivos[String(r.fecha).slice(0, 10)] != null) pas = " Pasivos quedó al día.";
      } catch { pas = " No se pudo alinear Pasivos: vuelve a traer del balance." }
    }
    setOcupado(false);
    window.dispatchEvent(new Event("bd-cambio"));
    const n = nCambios;
    listo(`Renglón ${f.sku} · ${f.ubicacion} (${r.recorrido}) guardado: ${n} ${n === 1 ? "cambio" : "cambios"}.${pas}`);
  }

  async function eliminar() {
    if (!r || ocupado) return;
    const c = conteos.find((x) => x.id === r.conteo_id);
    const unico = !!c && Number(c.renglones ?? 0) <= 1;
    const ok = await pedir({
      titulo: unico ? `¿Eliminar el FEFO ${r.recorrido} completo?` : "¿Eliminar este renglón?",
      dice: unico
        ? <>Es el único renglón de <b>{r.recorrido}</b>: se elimina el recorrido entero. No se puede deshacer.</>
        : <><b>{r.sku} · {r.material}</b> en <b>{r.ubicacion}</b> sale de <b>{r.recorrido}</b>. No se puede deshacer.</>,
      confirmar: "Eliminar", peligro: true,
    });
    if (!ok) return;
    setOcupado(true); setMal(null);
    const sb = createClient();
    const { error } = unico
      ? await sb.rpc("conteo_fefo_eliminar", { p_conteo: r.conteo_id, p_codigo: r.recorrido })
      : await sb.rpc("conteo_fefo_lineas_eliminar", { p_lineas: [r.id] });
    if (error) { setOcupado(false); setMal(traducirError(error.message)); return }
    let pas = "";
    if (r.fecha) {
      try { const a = await alinearPasivosDeDias([r.fecha]); if (a.pasivos[String(r.fecha).slice(0, 10)] != null) pas = " Pasivos quedó al día." }
      catch { pas = " No se pudo alinear Pasivos: vuelve a traer del balance." }
    }
    setOcupado(false);
    window.dispatchEvent(new Event("bd-cambio"));
    listo((unico ? `Se eliminó el FEFO ${r.recorrido} completo.` : `Se eliminó el renglón ${r.sku} · ${r.ubicacion} de ${r.recorrido}.`) + pas);
  }

  /* Esc cierra; Ctrl+Enter guarda. */
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !ocupado && !document.querySelector(".cf-velo, .er-caja .selx.abierto")) cerrar();
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void guardar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });

  /* Todo el maestro; y si el código del renglón no vino en la lista (inactivo, permisos), también ese, para que nunca salga «Escoge…». */
  const opcProd: OpcionSel[] = useMemo(() => {
    const l: OpcionSel[] = productos.map((p) => ({ valor: p.sku, codigo: p.sku, etiqueta: p.nombre, nota: p.tipo_material === "ENVASE" ? "Envase" : undefined }));
    if (r && !productos.some((p) => p.sku === r.sku)) l.unshift({ valor: r.sku, codigo: r.sku, etiqueta: r.material });
    return l;
  }, [productos, r]);
  const opcUbi: OpcionSel[] = useMemo(() => {
    const l = ubicaciones.map((u) => ({ valor: u, etiqueta: u }));
    if (f?.ubicacion && !ubicaciones.includes(f.ubicacion)) l.unshift({ valor: f.ubicacion, etiqueta: f.ubicacion });
    return l;
  }, [ubicaciones, f?.ubicacion]);
  /* Todos los estados de la lista (LAVADO, RETORNO, NUEVO…) y, si el renglón trae uno que ya no está, también ese. */
  const opcEst: OpcionSel[] = useMemo(() => {
    const l = estados.map((e) => ({ valor: e, etiqueta: e }));
    if (f?.estado_envase && !estados.includes(f.estado_envase)) l.unshift({ valor: f.estado_envase, etiqueta: f.estado_envase });
    return [{ valor: "", etiqueta: "Sin estado" }, ...l];
  }, [estados, f?.estado_envase]);

  const cambiado = (k: string) => (k in cambios ? " er-cambio" : "");

  const ddmmaa = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "2-digit" }) : "");
  const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hour12: false }) : "");
  const Titulo = ({ n, t }: { n: string; t: string }) => <h3 className="er-h"><span>{n}</span>{t}</h3>;

  return (
    <div className="er-velo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) cerrar() }}>
      <div className="er-caja" role="dialog" aria-modal="true" aria-labelledby="er-t" ref={caja}>
        {/* EL ENCABEZADO, COMO UN FORMATO: logo · qué se corrige · cuadro de referencia */}
        <header className="er-doc">
          <div className="er-logo">
            <img src="/marca/logo-b-hd.png" alt="" width={48} height={48} />
            <div><b>CONTROL</b><small>{bodega ? `CD38 · ${bodega}` : "CD38"}</small></div>
          </div>
          <div className="er-tit">
            <p className="er-ojo">Corrección de renglón · Base de datos</p>
            <h2 id="er-t">{r ? <><span className="er-mono">{r.sku}</span>{r.material}</> : "Abriendo el renglón…"}</h2>
            {r && r.recorrido_estado !== "cerrado" && <p className="er-sub">Este recorrido sigue abierto: alguien lo puede estar contando.</p>}
          </div>
          {r && (
            <dl className="er-ref">
              <div><dt>Recorrido</dt><dd className="er-mono">{r.recorrido}</dd></div>
              <div><dt>Fecha</dt><dd className="er-mono">{r.contado_en ? ddmmaa(r.contado_en) : r.fecha ? r.fecha.split("-").reverse().map((x, j) => (j === 2 ? x.slice(2) : x)).join("/") : "—"}</dd></div>
              <div><dt>Contó</dt><dd>{r.conto ?? "—"}</dd></div>
              <div><dt>Hora</dt><dd className="er-mono">{hora(r.contado_en) || "—"}</dd></div>
            </dl>
          )}
          <button type="button" className="er-x" onClick={cerrar} disabled={ocupado} aria-label="Cerrar" title="Cerrar (Esc)">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>

        {!f || !r ? (
          <div className="er-cuerpo er-vacio">{mal ? <p className="er-mal" role="alert">{mal}</p> : <p className="er-nota">Trayendo todo lo del renglón…</p>}</div>
        ) : (
          <div className="er-cuerpo">
            {/* ---------------- COLUMNA 1 ---------------- */}
            <div className="er-col">
              <section className="er-bloque">
                <Titulo n="01" t="Qué y dónde" />
                <div className={"er-campo" + cambiado("sku")}><span>Código (SKU)</span>
                  <Selector valor={f.sku} onCambiar={(v) => poner("sku", v)} opciones={opcProd} buscar ariaLabel="Código" />
                  {f.sku !== r.sku && prod && <small>Antes: {r.sku} · {r.material}{prod.tipo_material !== r.tipo_material ? ` · ojo: pasa de ${r.tipo_material.toLowerCase()} a ${prod.tipo_material.toLowerCase()}` : ""}</small>}
                </div>
                <div className={"er-campo" + cambiado("ubicacion")}><span>Ubicación</span>
                  <Selector valor={f.ubicacion} onCambiar={(v) => poner("ubicacion", v)} opciones={opcUbi.length ? opcUbi : [{ valor: f.ubicacion, etiqueta: f.ubicacion }]} buscar ariaLabel="Ubicación" />
                  {f.ubicacion !== (r.ubicacion ?? "") && <small>Antes: {r.ubicacion ?? "—"}</small>}
                </div>
              </section>
              <section className="er-bloque">
                <Titulo n="02" t="Estado" />
                <div className={"er-campo" + cambiado("estado_envase")}><span>Estado{esEnvase ? " del envase" : ""}</span>
                  <Selector valor={f.estado_envase} onCambiar={(v) => poner("estado_envase", v)} opciones={opcEst} buscar ariaLabel="Estado" />
                  {f.estado_envase !== (r.estado_envase ?? "") && <small>Antes: {r.estado_envase ?? "sin estado"}</small>}
                </div>
                <div className={"er-campo" + cambiado("pasado")}><span>En la BD</span>
                  <Seg etiqueta="Estado en la BD" valor={f.pasado} opciones={[[false, "Por pasar"], [true, "Pasado"]]} cambiar={(v) => poner("pasado", v)} />
                  {r.pasado && r.pasado_en && <small>Lo marcó {r.pasado_por ?? "—"} · {fechaHora(r.pasado_en)}</small>}
                </div>
              </section>
            </div>

            {/* ---------------- COLUMNA 2 ---------------- */}
            <div className="er-col">
              <section className="er-bloque">
                <Titulo n="03" t="Cantidad" />
                <div className={"er-campo" + (["estibas", "saldo", "cajas"].some((k) => k in cambios) ? " er-cambio" : "")}><span>Cómo se contó</span>
                  <Seg etiqueta="Cómo se contó" valor={f.modo} opciones={[["estibas", "Estibas + saldo"], ["cajas", "Cajas"]]} cambiar={(v) => poner("modo", v)} />
                </div>
                <div className="er-fila">
                  {f.modo === "estibas" ? (
                    <>
                      <label className="er-campo er-num"><span>Estibas</span><input inputMode="numeric" value={f.estibas} onChange={(e) => poner("estibas", e.target.value)} /></label>
                      <label className="er-campo er-num"><span>Saldo</span><input inputMode="numeric" value={f.saldo} onChange={(e) => poner("saldo", e.target.value)} /></label>
                    </>
                  ) : (
                    <label className="er-campo er-num"><span>Cajas</span><input inputMode="numeric" value={f.cajas} onChange={(e) => poner("cajas", e.target.value)} /></label>
                  )}
                </div>
                <label className={"er-campo er-num" + cambiado("unidades")}><span>Unidades sueltas</span><input inputMode="numeric" value={f.unidades} onChange={(e) => poner("unidades", e.target.value)} /></label>
                <div className="er-total" aria-live="polite">
                  {malNum ? <span className="er-mal">Solo números enteros, sin negativos.</span> : (
                    <>
                      <b>{nf.format(totalCajas ?? 0)}</b>
                      <span>
                        cajas{upc > 0 && <> · {nf.format((totalCajas ?? 0) * upc + (nums?.u ?? 0))} unidades</>}
                        <br />
                        {totalCajas !== antesCajas ? <em>antes {nf.format(antesCajas)} cajas</em>
                          : f.modo === "estibas" ? (factor ? `${nf.format(factor)} cajas por estiba` : "el maestro no trae cajas por estiba") : "contado en cajas"}
                      </span>
                    </>
                  )}
                </div>
              </section>
              <section className="er-bloque">
                <Titulo n="04" t="Fechas" />
                <div className={"er-campo" + (["venc_dia", "venc_mes", "venc_anio"].some((k) => k in cambios) ? " er-cambio" : "")}><span>Vencimiento</span>
                  <Fecha etiqueta="Vencimiento" d={f.venc_dia} m={f.venc_mes} a={f.venc_anio} cambiar={(d, m, a) => setF({ ...f, venc_dia: d, venc_mes: m, venc_anio: a })} />
                </div>
                <div className={"er-campo" + (["fab_dia", "fab_mes", "fab_anio"].some((k) => k in cambios) ? " er-cambio" : "")}><span>Fabricación</span>
                  <Fecha etiqueta="Fabricación" d={f.fab_dia} m={f.fab_mes} a={f.fab_anio} cambiar={(d, m, a) => setF({ ...f, fab_dia: d, fab_mes: m, fab_anio: a })} />
                  {prod?.vida_util ? (
                    <button type="button" className="er-link" disabled={!f.fab_dia || !f.fab_mes || !f.fab_anio} onClick={calcularVenc}>
                      Calcular el vencimiento con la vida útil ({nf.format(prod.vida_util)} días)
                    </button>
                  ) : <small>El maestro no trae vida útil de este material.</small>}
                </div>
              </section>
            </div>

            {/* ---------------- COLUMNA 3 ---------------- */}
            <div className="er-col">
              <section className="er-bloque">
                <Titulo n="05" t="Marcas" />
                <div className={"er-campo" + cambiado("rotacion")}><span>Rota</span>
                  <Seg etiqueta="Rota" valor={f.rotacion} opciones={[[true, "Sí"], [false, "No"], [null, "Sin contestar"]]} cambiar={(v) => poner("rotacion", v)} />
                </div>
                <div className={"er-campo" + cambiado("averia")}><span>Avería</span>
                  <Seg etiqueta="Avería" valor={f.averia} opciones={[[true, "Sí"], [false, "No"]]} cambiar={(v) => poner("averia", v)} />
                </div>
                <div className={"er-campo" + cambiado("pnc")}><span>PNC</span>
                  <Seg etiqueta="PNC" valor={f.pnc} opciones={[[true, "Sí"], [false, "No"]]} cambiar={(v) => setF({ ...f, pnc: v, ...(v ? {} : { pnc_rotulo: null, pnc_bloqueo: null }) })} />
                </div>
                {f.pnc && (
                  <>
                    <div className={"er-campo" + cambiado("pnc_rotulo")}><span>¿Tiene rótulo?</span>
                      <Seg etiqueta="Rótulo" valor={f.pnc_rotulo} opciones={[[true, "Sí"], [false, "No"], [null, "—"]]} cambiar={(v) => poner("pnc_rotulo", v)} />
                    </div>
                    <div className={"er-campo" + cambiado("pnc_bloqueo")}><span>¿Bloqueo mecánico?</span>
                      <Seg etiqueta="Bloqueo mecánico" valor={f.pnc_bloqueo} opciones={[[true, "Sí"], [false, "No"], [null, "—"]]} cambiar={(v) => poner("pnc_bloqueo", v)} />
                    </div>
                  </>
                )}
              </section>
              <section className="er-bloque">
                <Titulo n="06" t="Observación" />
                <label className={"er-campo" + cambiado("nota")}><span className="sr">Observación</span>
                  <textarea rows={3} value={f.nota} onChange={(e) => poner("nota", e.target.value)} placeholder="Sin observación" />
                </label>
              </section>
              <section className="er-bloque">
                <Titulo n="07" t="Historial" />
                {r.historial.length === 0 ? <p className="er-nota">Sin correcciones todavía.</p> : (
                  <details className="er-hist">
                    <summary>{r.historial.length} {r.historial.length === 1 ? "corrección" : "correcciones"} · ver</summary>
                    <ol>
                      {r.historial.map((h, i) => (
                        <li key={i}>
                          <b>{fechaHora(h.en)} · {h.quien}</b>
                          <span>{Object.keys(h.despues).map((k) => `${NOMBRE[k] ?? k}: ${verValor(k, h.antes[k])} → ${verValor(k, h.despues[k])}`).join(" · ")}</span>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </section>
            </div>
          </div>
        )}

        <footer className="er-pie">
          <button type="button" className="er-bt er-peligro" disabled={!r || ocupado} onClick={() => void eliminar()}>Eliminar renglón</button>
          <span className="er-estado" role="status">
            {mal && r ? <span className="er-mal">{mal}</span> : nCambios === 0 ? "Sin cambios" : `${nCambios} ${nCambios === 1 ? "campo cambiado" : "campos cambiados"}`}
          </span>
          <button type="button" className="er-bt" disabled={ocupado} onClick={cerrar}>Cancelar</button>
          <button type="button" className="er-bt er-prim" disabled={!r || ocupado || nCambios === 0 || malNum} onClick={() => void guardar()}>
            {ocupado ? "Guardando…" : "Guardar cambios"}
          </button>
        </footer>
      </div>
      {dialogo}
    </div>
  );
}
