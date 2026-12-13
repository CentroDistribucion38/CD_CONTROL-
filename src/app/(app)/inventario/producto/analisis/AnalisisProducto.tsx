"use client";

import { Fragment, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { AnalisisProducto as Datos, FilaProducto, RoturasProducto } from "@/modulos/inventario/producto-dif";
import { ROTURA_PT } from "@/modulos/inventario/compensa";
import { leerPlantilla } from "../../balance/analisis/leer-plantilla";
import { SelectorRango } from "../../balance/analisis/SelectorDia";
import { UbicacionesDif } from "../../balance/analisis/UbicacionesDif";
import type { EnProduccion } from "@/modulos/inventario/envase/semana";
import "../../balance/analisis/ubicaciones.css";
import { guardarAnalisisProducto, guardarNovedadesProducto, guardarPrecioProducto, guardarRoturaProducto, guardarZexiProducto, quitarNovedadesProducto } from "./actions";
import "./precios.css";
import { leerZexiProducto, type FilaZexi } from "./leer-zexi";

/**
 * PASO 1 · EL ANÁLISIS DE PRODUCTO — la misma hoja del análisis de Balance, para el cíclico.
 * Arriba la plantilla (se valida en el navegador antes de subir), los totales y la tabla por familia
 * (SAP · CONTEO · DIFERENCIA). Tocar un código abre de qué partida sale cada lado, dónde lo contó Bavaria y
 * cuánto contó el operador.
 */
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const n = (v: number) => nf.format(v);
const signo = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + nf.format(Math.abs(v));
/* EL VALOR DE LA DIFERENCIA, en pesos: diferencia × precio por unidad (precio de la botella del maestro de productos, el que ya
   usa Roturas; si no lo tiene, el costo del maestro de Pasivos). En los barriles la fila va en litros y el precio es por barril.
   Sin precio = null: no se inventa un valor. */
const pesos = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + nf.format(Math.abs(Math.round(v)));
type Precios = Record<string, { precio: number; fuente: "MM60" | "Pasivos" }>;
const valorDe = (f: FilaProducto, precios: Precios): number | null => {
  if (f.diferencia === 0) return 0;
  const p = precios[f.codigo];
  if (!p) return null;
  return (f.litros ? f.diferencia / f.litros : f.diferencia) * p.precio;
};

/* LA ROTURA DE PRODUCTO TERMINADO dentro del CONTEO de un código: igual que en el análisis de Balance. Solo se ve con el renglón
   abierto y, si puedes editar, al tocar la cantidad se vuelve una casilla. Vacía o igual a lo calculado = vuelve a lo calculado. */
function RoturaLinea({ fiscalId, cod, valor, puedeEditar, r, alGuardar }: {
  fiscalId: string; cod: string; valor: number; puedeEditar: boolean; r: RoturasProducto; alGuardar: () => void;
}) {
  const x = r.porCodigo[cod];
  const [edita, setEdita] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [, ir] = useTransition();
  const corto = (f: string) => `${Number(f.slice(8, 10))}/${Number(f.slice(5, 7))}`;
  function guardar(txt: string) {
    setEdita(false);
    const t = txt.trim().replace(/\./g, "").replace(",", ".");
    const nuevo = t === "" ? null : Number(t);
    if (nuevo != null && (!Number.isFinite(nuevo) || nuevo < 0)) { setErr("Número de cero en adelante"); return }
    if ((nuevo == null || nuevo === x?.calculado) && !x?.editado) return;
    ir(async () => {
      const g = await guardarRoturaProducto(fiscalId, cod, nuevo == null || nuevo === x?.calculado ? null : nuevo);
      if ("error" in g && g.error) { setErr(g.error); return }
      setErr(null); alGuardar();
    });
  }
  const cajas = [x?.rotas ? `${nf.format(x.rotas)} cajas rotas` : "", x?.contaminadas ? `${nf.format(x.contaminadas)} contaminadas` : ""].filter(Boolean).join(" + ");
  return (
    <li className="ad-rot">
      <span>{ROTURA_PT} <small>
        {cajas ? `${cajas} · ` : ""}{corto(r.desde)}–{corto(r.hasta)}
        {x?.editado && <> · corregida (calculado {nf.format(x.calculado)}) {puedeEditar && <button type="button" className="ad-rot-x" onClick={() => guardar("")}>restablecer</button>}</>}
        {err && <span className="ad-rot-err"> · {err}</span>}
      </small></span>
      {edita
        ? <input className="ad-rot-in" autoFocus inputMode="numeric" defaultValue={String(valor)} aria-label={`Unidades de rotura de ${cod}`}
                 onFocus={(e) => e.currentTarget.select()} onBlur={(e) => guardar(e.currentTarget.value)}
                 onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEdita(false) }} />
        : puedeEditar
          ? <em><button type="button" className="ad-rot-v" onClick={() => setEdita(true)} title="Corregir la cantidad de roturas de este código">{n(valor)}</button></em>
          : <em>{n(valor)}</em>}
    </li>
  );
}

/* EL PRECIO DE UN CÓDIGO, en su renglón de la ventana de precios: se escribe, Enter (o salir de la casilla) y queda guardado en el
   maestro de productos. Vacío = quitarle el precio. Acepta 1.234,50 o 1234.5. */
const nfP = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
function leerPrecio(t: string): number | null | undefined {
  const x = t.trim().replace(/\$/g, "").replace(/\s/g, "");
  if (!x) return null;
  const limpio = /,\d{1,2}$/.test(x) ? x.replace(/\./g, "").replace(",", ".") : /\.\d{3}(\.|$)/.test(x) ? x.replace(/\./g, "") : x.replace(",", ".");
  const v = Number(limpio);
  return Number.isFinite(v) && v >= 0 ? v : undefined;
}
function PrecioCasilla({ f, actual, puedeEditar, enfocar, alGuardar }: {
  f: FilaProducto; actual?: { precio: number; fuente: "MM60" | "Pasivos" }; puedeEditar: boolean; enfocar: boolean; alGuardar: (cod: string, precio: number | null) => void;
}) {
  const [txt, setTxt] = useState(actual ? nfP.format(actual.precio) : "");
  const [estado, setEstado] = useState<{ t: string; mal?: boolean } | null>(null);
  const [pend, ir] = useTransition();
  function guardar() {
    const v = leerPrecio(txt);
    if (v === undefined) { setEstado({ t: "Número no válido", mal: true }); return }
    if ((v == null && !actual) || (v != null && actual && Math.abs(v - actual.precio) < 0.005)) { setEstado(null); return }
    ir(async () => {
      const g = await guardarPrecioProducto(f.codigo, v);
      if ("error" in g && g.error) { setEstado({ t: g.error, mal: true }); return }
      setEstado({ t: v == null ? "Precio quitado" : "Guardado" });
      alGuardar(f.codigo, v);
    });
  }
  if (!puedeEditar) return <>{actual ? `$${nfP.format(actual.precio)}` : <span className="ad-na">sin precio</span>}</>;
  return (
    <span className="ad-precio-celda">
      <input className="ad-precio-in" inputMode="decimal" value={txt} placeholder="sin precio" autoFocus={enfocar} disabled={pend}
             aria-label={`Precio por ${f.litros ? "barril" : "unidad"} de ${f.codigo}`}
             onFocus={(e) => e.currentTarget.select()} onChange={(e) => { setTxt(e.target.value); setEstado(null) }}
             onBlur={guardar} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setTxt(actual ? nfP.format(actual.precio) : ""); setEstado(null) } }} />
      {estado && <small className={estado.mal ? "ad-precio-err" : "ad-precio-ok"} role="status">{estado.t}</small>}
    </span>
  );
}

/** LOS PRECIOS: la data de lo que vale una unidad de cada código del análisis, de dónde sale y, si puedes editar, para ponerlo o
 *  cambiarlo ahí mismo. Ventana propia de la app (no la del navegador), recta. */
function VentanaPrecios({ filas, precios, puedeEditar, buscarInicial, cerrar, alGuardar }: {
  filas: FilaProducto[]; precios: Precios; puedeEditar: boolean; buscarInicial: string; cerrar: () => void; alGuardar: (cod: string, precio: number | null) => void;
}) {
  const [buscar, setBuscar] = useState(buscarInicial);
  const [soloSin, setSoloSin] = useState(false);
  const b = buscar.trim().toLowerCase();
  const lista = filas.filter((f) => (!soloSin || !precios[f.codigo]) && (!b || f.codigo.toLowerCase().includes(b) || f.descripcion.toLowerCase().includes(b)));
  const con = filas.filter((f) => precios[f.codigo]).length;
  return (
    <div className="ad-modal" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar() }} onKeyDown={(e) => { if (e.key === "Escape" && (e.target as HTMLElement).tagName !== "INPUT") cerrar() }}>
      <div className="ad-modal-caja ad-precios" role="dialog" aria-modal="true" aria-labelledby="ad-precios-t">
        <p className="ad-modal-ojo">VALOR DE LA DIFERENCIA</p>
        <h3 id="ad-precios-t">Precios por unidad</h3>
        <p className="ad-modal-sub">
          Lo que vale una unidad de cada código (una botella, una lata; en barriles, un barril). {con} de {filas.length} códigos tienen precio.
          {puedeEditar ? " Escribe el precio y dale Enter: queda guardado en el maestro de productos, el valor se actualiza solo y también lo usan Roturas y el análisis de Balance." : ""}
        </p>
        <div className="ad-precios-filtro">
          <input type="search" value={buscar} autoFocus={!buscarInicial} placeholder="Buscar código o descripción" aria-label="Buscar código o descripción" onChange={(e) => setBuscar(e.target.value)} />
          <label className="ad-chk"><input type="checkbox" checked={soloSin} onChange={(e) => setSoloSin(e.target.checked)} /> Solo sin precio</label>
        </div>
        <div className="ad-precios-lista">
          <table>
            <thead><tr><th>Código</th><th>Descripción</th><th className="col-fuente">De dónde sale</th><th className="n">Precio</th></tr></thead>
            <tbody>
              {lista.map((f) => {
                const p = precios[f.codigo];
                return (
                  <tr key={f.codigo}>
                    <td className="mono">{f.codigo}</td>
                    <td>{f.descripcion}<small className="ad-precios-fam"> · {f.familia}{f.litros ? " · por barril" : ""}</small></td>
                    <td className="col-fuente">{p ? (p.fuente === "MM60" ? "Maestro de productos" : "Costo de Pasivos") : <span className="ad-na">—</span>}</td>
                    <td className="n"><PrecioCasilla f={f} actual={p} puedeEditar={puedeEditar} enfocar={!!buscarInicial && lista.length === 1} alGuardar={alGuardar} /></td>
                  </tr>
                );
              })}
              {!lista.length && <tr><td colSpan={4} className="ad-vacio">Ningún código coincide.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="ad-modal-acc"><button type="button" className="ad-bt" onClick={cerrar}>Listo</button></div>
      </div>
    </div>
  );
}

/** «Si tomo la familia de la Pet, debe salir el SKU que está en producción»: la marca EN PRODUCCIÓN al lado del código, con su tren y sus horas. */
function MarcaProduccion({ p }: { p?: EnProduccion[string] }) {
  if (!p) return null;
  const h = (x: number) => `${String(x).padStart(2, "0")}:00`;
  const trenes = p.trenes.map((t) => t.replace(/^TREN-?/i, "L")).join(" · ");
  return <span className="ad-prod" title={`En el plan de envase de ese día: ${p.trenes.join(", ")}, de ${h(p.desde)} a ${h(p.hasta + 1)} · ${Math.round(p.hl).toLocaleString("es-CO")} HL`}>EN PRODUCCIÓN · {trenes}</span>;
}

export function AnalisisProducto({ datos, puedeEditar, guardadoEn, enProduccion = {}, precios: preciosBD = {} }: { datos: Datos; puedeEditar: boolean; guardadoEn: string | null; enProduccion?: EnProduccion; precios?: Precios }) {
  const router = useRouter();
  /* LOS PRECIOS que se acaban de guardar se ven de una (sin esperar a que recargue la página). */
  const [cambiosPrecio, setCambiosPrecio] = useState<Record<string, number | null>>({});
  const precios = useMemo(() => {
    const m: Precios = { ...preciosBD };
    for (const [k, v] of Object.entries(cambiosPrecio)) { if (v == null) delete m[k]; else m[k] = { precio: v, fuente: "MM60" } }
    return m;
  }, [preciosBD, cambiosPrecio]);
  const [verPrecios, setVerPrecios] = useState<string | null>(null);
  const precioGuardado = (cod: string, v: number | null) => { setCambiosPrecio((c) => ({ ...c, [cod]: v })); router.refresh() };
  const archivo = useRef<HTMLInputElement>(null);
  const archivoZexi = useRef<HTMLInputElement>(null);
  /* LA ZEXI LEÍDA, esperando que se escojan los almacenes que cuentan como existencia. */
  const [zexi, setZexi] = useState<{ archivo: string; filas: FilaZexi[]; almacenes: Record<string, boolean> } | null>(null);
  const [pend, start] = useTransition();
  const [msg, setMsg] = useState<{ t: string; mal?: boolean } | null>(null);
  const [errores, setErrores] = useState<string[]>([]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [soloDif, setSoloDif] = useState(false);   /* «Lo debe mostrar igual aunque quede en 0»: por defecto salen todos los códigos, también los que ya cuadraron. */
  const { filas: todasFilas, ciclico } = datos;
  /* QUÉ FAMILIA SE ANALIZA: arriba de la tabla, una pastilla por familia (con cuántos códigos trae). Ninguna escogida =
     todas. Lo escogido manda en la tabla, las cifras de arriba, el Excel y lo que se guarda para los ajustes. */
  const [famSel, setFamSel] = useState<Set<string>>(new Set());
  const familiasTodas = useMemo(() => {
    const m = new Map<string, { n: number; conDif: number }>();
    for (const f of todasFilas) { const x = m.get(f.familia) ?? { n: 0, conDif: 0 }; x.n++; if (f.diferencia !== 0) x.conDif++; m.set(f.familia, x) }
    return [...m];
  }, [todasFilas]);
  const filas = useMemo(() => famSel.size ? todasFilas.filter((f) => famSel.has(f.familia)) : todasFilas, [todasFilas, famSel]);
  const alternarFam = (fam: string) => setFamSel((s0) => { const n0 = new Set(s0); if (n0.has(fam)) n0.delete(fam); else n0.add(fam); return n0.size === familiasTodas.length ? new Set() : n0 });
  const textoFam = famSel.size ? [...famSel].join(", ") : "";

  const familias = useMemo(() => {
    const m = new Map<string, FilaProducto[]>();
    for (const f of filas) if (!soloDif || f.diferencia !== 0) (m.get(f.familia) ?? m.set(f.familia, []).get(f.familia)!).push(f);
    return [...m];
  }, [filas, soloDif]);
  const tot = filas.reduce((t, f) => ({ sap: t.sap + f.sap, conteo: t.conteo + f.conteo }), { sap: 0, conteo: 0 });
  /* El valor suma solo los códigos con precio; los que tienen diferencia y no tienen precio se cuentan aparte. */
  const valorDeLista = (xs: FilaProducto[]) => xs.reduce((t, f) => { const v = valorDe(f, precios); return v == null ? { ...t, sin: t.sin + 1 } : { ...t, v: t.v + v } }, { v: 0, sin: 0 });
  const totValor = valorDeLista(filas);
  const conZexi = datos.novedades.some((x) => x.tipo === "ZEXI PRODUCTO");
  const zexiCargada = datos.novedades.filter((x) => x.tipo === "ZEXI PRODUCTO");
  const zexiAlm = [...new Set(zexiCargada.map((x) => x.documento ?? "—"))];
  const plantilla = datos.novedades.filter((x) => x.tipo !== "ZEXI PRODUCTO");

  /* SUBIR LA ZEXI TAL CUAL SALE DE SAP: se lee aquí, se escogen los almacenes y se guarda como la existencia. */
  async function leerZexi(a: File) {
    setMsg(null); setErrores([]);
    const r = await leerZexiProducto(a, (sku) => datos.maestroSistema[sku]?.upc ?? 1);
    if (r.error) { setMsg({ mal: true, t: r.error }); return }
    const almacenes = Object.fromEntries([...new Set(r.filas.map((f) => f.almacen))].sort().map((x) => [x, true]));
    setZexi({ archivo: a.name, filas: r.filas, almacenes });
  }
  const guardarZexi = () => ciclico && zexi && start(async () => {
    const elegidas = zexi.filas.filter((f) => zexi.almacenes[f.almacen]);
    const g = await guardarZexiProducto(ciclico.id, JSON.stringify(elegidas.map((f) => ({ almacen: f.almacen, codigo: f.codigo, unidades: f.unidades }))), zexi.archivo);
    if ("error" in g && g.error) { setMsg({ mal: true, t: g.error }); return }
    const alm = Object.keys(zexi.almacenes).filter((k) => zexi.almacenes[k]);
    setZexi(null);
    setMsg({ t: `ZEXI cargada: ${elegidas.length} renglones de ${alm.join(", ")}. Abajo está el análisis.` });
    router.refresh();
  });
  const informativas = datos.novedades.filter((x) => x.lado === "NO SUMA");

  async function subir(a: File) {
    if (!ciclico) return;
    setMsg(null); setErrores([]);
    const r = await leerPlantilla(a, datos.maestroSistema);
    if (r.errores.length) {
      setErrores(r.errores);
      setMsg({ mal: true, t: `La plantilla tiene ${r.errores.length} ${r.errores.length === 1 ? "fila con problema" : "filas con problemas"}: corrígelas y vuelve a subirla. No se subió nada.` });
      return;
    }
    if (!r.filas.length) { setMsg({ mal: true, t: "La plantilla no trae filas en NOVEDADES." }); return }
    start(async () => {
      const g = await guardarNovedadesProducto(ciclico.id, JSON.stringify(r.filas.map((f) => ({ tipo: f.tipo, lado: f.lado, documento: f.documento, codigo: f.codigo, unidades: f.unidades }))), a.name);
      if ("error" in g && g.error) { setMsg({ mal: true, t: g.error }); return }
      const zx = r.filas.filter((f) => f.tipo === "ZEXI PRODUCTO").length;
      setMsg({ t: `Novedades cargadas: ${r.filas.length} filas${zx ? ` (trae ${zx} de ZEXI PRODUCTO: reemplazan la ZEXI que había)` : ""}. Abajo está el análisis.` });
      router.refresh();
    });
  }
  const quitar = () => ciclico && start(async () => {
    const g = await quitarNovedadesProducto(ciclico.id);
    if ("error" in g && g.error) { setMsg({ mal: true, t: g.error }); return }
    setMsg({ t: "Se quitó la plantilla de este cíclico." }); router.refresh();
  });
  const guardarYSeguir = () => ciclico && start(async () => {
    const g = await guardarAnalisisProducto(ciclico.id, ciclico.fecha, JSON.stringify(filas), datos.roturas?.desde, datos.roturas?.hasta);
    if ("error" in g && g.error) { setMsg({ mal: true, t: g.error }); return }
    router.push(`/inventario/producto/analisis?c=${ciclico.id}&paso=ajustes`);
  });

  /* EL EXCEL: el mismo libro del análisis de Bodega 38 (banda negra, cifras grandes, dinámica por familia con sus
     totales, Base código · lado · partida, Fuentes, Resumen, Ajustes, Sobrantes, Faltantes y Detalle), más lo propio
     del cíclico: lo que contó el operador (no suma) y la hoja «Conteo Bavaria» con las ubicaciones. */
  const [armando, setArmando] = useState(false);
  async function bajarExcel() {
    if (!ciclico) return;
    setArmando(true);
    try {
      const [{ armarLibroAnalisis }, { calcularAjustes }] = await Promise.all([import("@/modulos/inventario/libro-ajustes"), import("@/modulos/inventario/compensa")]);
      const largo = new Date(ciclico.fecha + "T12:00:00").toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      const r = datos.roturas;
      const fuentes = [
        { nombre: "Conteo Bavaria (cíclico)", ok: datos.contado.bavaria.codigos > 0, detalle: `${ciclico.nombre ?? "Inventario cíclico"} · ${n(datos.contado.bavaria.codigos)} códigos · ${n(datos.contado.bavaria.unidades)} unidades` },
        { nombre: "Contó el operador (no suma)", ok: datos.contado.ol.codigos > 0, detalle: datos.contado.ol.codigos ? `${n(datos.contado.ol.codigos)} códigos · ${n(datos.contado.ol.unidades)} unidades · solo para comparar` : "El operador no contó" },
        { nombre: "ZEXI de producto (SAP)", ok: zexiCargada.length > 0, detalle: zexiCargada.length ? `${zexiCargada.length} renglones${datos.carga?.archivo ? ` · ${datos.carga.archivo}` : ""}` : "Falta cargar la ZEXI" },
        { nombre: "Novedades (plantilla)", ok: true, detalle: plantilla.length ? `${plantilla.length} filas` : "Sin novedades" },
        ...(r ? [{ nombre: "Roturas de producto terminado", ok: !r.falta, detalle: r.falta ?? `${Object.keys(r.porCodigo).length} códigos · ${n(r.total)} unidades · del ${r.desde} al ${r.hasta} · suman al CONTEO` }] : []),
      ];
      const buf = await armarLibroAnalisis({
        ojo: `INVENTARIO · PRODUCTO · ANÁLISIS DE DIFERENCIA · ${(ciclico.nombre ?? "CÍCLICO").toUpperCase()}`,
        sin311: true, conUbicaciones: true,
        ol: Object.fromEntries(filas.map((f) => [f.codigo, f.ol])),
        fecha: ciclico.fecha, fechaLarga: largo, guardadoEn, guardadoPor: null,
        analisis: filas, ajustes: calcularAjustes(filas, {}), fuentes,
        noEntran: datos.noEntran.map((x) => `${x.codigo} (${x.motivo})`),
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `analisis-diferencia-producto-${ciclico.fecha}${famSel.size ? `-${[...famSel].join("-")}` : ""}.xlsx`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch { setMsg({ mal: true, t: "No se pudo armar el Excel. Vuelve a intentar." }) }
    finally { setArmando(false) }
  }

  if (!ciclico) return (
    <section className="ad-caja">
      <h2>Todavía no hay inventarios cíclicos</h2>
      <p className="ad-nota">Arma uno en <b>Producto → Cíclico</b>, habilita el Contar y, cuando Bavaria haya contado, vuelve aquí con la plantilla.</p>
    </section>
  );

  return (
    <>
      {/* 1 · LA ZEXI (la existencia, lado SAP), tal cual sale de SAP. */}
      <div className="ad-barra">
        <div className="ad-carga">
          <b>{conZexi ? "ZEXI cargada" : "Falta la ZEXI"}</b>
          <small>{conZexi
            ? `${zexiCargada[0]?.archivo ?? "—"} · ${zexiCargada.length} renglones · ${zexiAlm.join(", ")}`
            : "El EXPORT.XLSX de la ZEXI, tal cual sale de SAP: es la existencia (lado SAP). Escoges qué almacenes cuentan."}</small>
        </div>
        <input ref={archivoZexi} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ""; if (a) void leerZexi(a) }} />
        {puedeEditar && <button type="button" className="ad-bt" disabled={pend || !!datos.falta} onClick={() => archivoZexi.current?.click()}>{conZexi ? "Cambiar ZEXI" : "Subir ZEXI"}</button>}
      </div>
      {/* 2 · LAS NOVEDADES (opcional): la plantilla de siempre. */}
      <div className="ad-barra">
        <div className="ad-carga">
          <b>{plantilla.length ? "Novedades cargadas" : "Novedades (opcional)"}</b>
          <small>{plantilla.length
            ? `${plantilla[0]?.archivo ?? "—"} · ${plantilla.length} filas`
            : "Palés L1 a L7, producto en fábrica o expo, Z09 pendiente, maquila, mermas, bajas y pendientes del CD: la plantilla de novedades de producto. Se valida antes de subir."}</small>
        </div>
        <input ref={archivo} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ""; if (a) void subir(a) }} />
        {puedeEditar && datos.carga && <button type="button" className="ad-bt alt" disabled={pend} onClick={quitar} title="Quita la ZEXI y las novedades de este cíclico">Quitar todo</button>}
        {puedeEditar && <button type="button" className="ad-bt alt" disabled={pend || !!datos.falta} onClick={() => archivo.current?.click()}>{pend ? "Subiendo…" : plantilla.length ? "Cambiar plantilla" : "Subir plantilla"}</button>}
        <a className="ad-bt alt" href="/plantillas/producto-novedades.xlsx" download>Plantilla vacía</a>
      </div>

      {/* 3 · LAS ROTURAS DE PRODUCTO TERMINADO: suman solas al CONTEO, según el rango (por defecto del 1 del mes al día del cíclico). */}
      {datos.roturas && (
        <div className="ad-barra">
          <div className="ad-dia" title="Roturas de producto terminado de Quiebra en sitio que suman al CONTEO de cada código: por defecto, del 1 del mes al día del cíclico">
            <span>Roturas</span>
            <SelectorRango desde={datos.roturas.desde} hasta={datos.roturas.hasta} hoy={ciclico.fecha}
                           alCambiar={(d, h) => router.push(`/inventario/producto/analisis?c=${ciclico.id}&rd=${d}&rh=${h}`)} />
          </div>
          <div className="ad-carga">
            <b>Roturas de producto terminado</b>
            <small>{datos.roturas.falta ?? (Object.keys(datos.roturas.porCodigo).length
              ? `${Object.keys(datos.roturas.porCodigo).length} códigos · ${n(datos.roturas.total)} unidades · suman al CONTEO (rotas + contaminadas). Abre un código para corregir la cantidad.`
              : "Sin roturas de producto terminado del cíclico en ese rango.")}</small>
          </div>
        </div>
      )}

      {/* LOS ALMACENES DE LA ZEXI: ventana propia (no la del navegador), recta. */}
      {zexi && (
        <div className="ad-modal" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !pend) setZexi(null) }}>
          <div className="ad-modal-caja" role="dialog" aria-modal="true" aria-labelledby="ad-zexi-t">
            <p className="ad-modal-ojo">ZEXI · {zexi.archivo}</p>
            <h3 id="ad-zexi-t">¿Qué almacenes son la existencia?</h3>
            <p className="ad-modal-sub">Lo de los almacenes marcados va al lado SAP, cada uno como su partida. Solo entran los productos del cíclico; los envases quedan en «No entran».</p>
            <div className="ad-zexi-alm">
              {Object.keys(zexi.almacenes).map((a) => {
                const xs = zexi.filas.filter((f) => f.almacen === a);
                const u = xs.reduce((t, f) => t + f.unidades, 0);
                return (
                  <label key={a} className="ad-chk">
                    <input type="checkbox" checked={zexi.almacenes[a]} onChange={(e) => setZexi({ ...zexi, almacenes: { ...zexi.almacenes, [a]: e.target.checked } })} />
                    <b>{a}</b> · {xs.length} materiales · {n(u)} unidades{xs.some((f) => f.enCajas) ? " (en cajas → unidades)" : ""}
                  </label>
                );
              })}
            </div>
            <div className="ad-modal-acc">
              <button type="button" className="ad-bt alt" disabled={pend} onClick={() => setZexi(null)}>Cancelar</button>
              <button type="button" className="ad-bt" disabled={pend || !Object.values(zexi.almacenes).some(Boolean)} onClick={guardarZexi}>{pend ? "Guardando…" : "Cargar ZEXI"}</button>
            </div>
          </div>
        </div>
      )}
      {verPrecios != null && (
        <VentanaPrecios filas={filas} precios={precios} puedeEditar={puedeEditar} buscarInicial={verPrecios}
                        cerrar={() => setVerPrecios(null)} alGuardar={precioGuardado} />
      )}
      {datos.falta && <p className="ad-msg mal">{datos.falta}</p>}
      {msg && <p className={"ad-msg" + (msg.mal ? " mal" : " bien")} role="status">{msg.t}</p>}
      {errores.length > 0 && <ul className="ad-errores">{errores.slice(0, 30).map((e) => <li key={e}>{e}</li>)}{errores.length > 30 && <li>… y {errores.length - 30} más.</li>}</ul>}

      <div className="ad-k ad-k4">
        <div><span>SAP</span><b>{n(tot.sap)}</b><small>unidades · ZEXI y novedades</small></div>
        <div title="Lo que cuenta para la diferencia: lo de Bavaria y el de las hojas que contó una sola persona (más las novedades del lado conteo)"><span>CONTEO</span><b>{n(tot.conteo)}</b><small>unidades · {n(datos.contado.bavaria.codigos)} códigos contados</small></div>
        <div className="skus" title="Lo que contó el operador logístico: no suma, sirve para ver si la pareja coincidió">
          <span>CONTÓ EL OPERADOR</span><b>{n(datos.contado.ol.unidades)}</b><small>{n(datos.contado.ol.codigos)} códigos · no suma</small>
        </div>
        <div className={"dif" + (tot.conteo - tot.sap < 0 ? " neg" : "")}><span>DIFERENCIA (CONTEO − SAP)</span><b>{signo(tot.conteo - tot.sap)}</b><small>{filas.filter((f) => f.diferencia !== 0).length} de {filas.length} códigos con diferencia · valor {pesos(totValor.v)}{totValor.sin ? ` (${totValor.sin} sin precio)` : ""}</small></div>
      </div>

      <section className="ad-caja ad-hoja">
        <div className="ad-hoja-cab">
          <h2>Análisis · {ciclico.nombre}</h2>
          <label className="ad-chk"><input type="checkbox" checked={soloDif} onChange={(e) => setSoloDif(e.target.checked)} /> Solo con diferencia</label>
          {filas.length > 0 && <button type="button" className="ad-bt alt" onClick={() => setVerPrecios("")} title="Lo que vale una unidad de cada código: de dónde sale y, si puedes editar, para ponerlo o cambiarlo">$ Precios</button>}
          {filas.length > 0 && <button type="button" className="ad-bt alt" disabled={armando} onClick={() => void bajarExcel()}>{armando ? "Armando el Excel…" : "Descargar Excel"}</button>}
          {filas.length > 0 && puedeEditar && (
            <button type="button" className="ad-bt" disabled={pend || !!datos.falta} onClick={guardarYSeguir}
                    title={guardadoEn ? `Ya se guardó el ${new Date(guardadoEn).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}: guardar de nuevo lo reemplaza` : "Guarda la foto de este análisis y abre los ajustes"}>
              {pend ? "Guardando…" : `${guardadoEn ? "Guardar de nuevo" : "Guardar"}${famSel.size ? ` (${textoFam})` : ""} y ${guardadoEn ? "ver" : "pasar a"} ajustes →`}
            </button>
          )}
        </div>
        {familiasTodas.length > 1 && (
          <div className="ad-fams" role="group" aria-label="Familia a analizar">
            <span>Familia</span>
            <button type="button" className={famSel.size === 0 ? "on" : ""} aria-pressed={famSel.size === 0} onClick={() => setFamSel(new Set())}>Todas <em>{todasFilas.length}</em></button>
            {familiasTodas.map(([fam, x]) => (
              <button key={fam} type="button" className={famSel.has(fam) ? "on" : ""} aria-pressed={famSel.has(fam)} onClick={() => alternarFam(fam)}
                      title={`${x.n} códigos · ${x.conDif} con diferencia${famSel.size ? " · clic para sumarla o quitarla" : ""}`}>
                {fam} <em>{x.n}</em>
              </button>
            ))}
            {famSel.size > 0 && <small>Solo {textoFam}: la tabla, las cifras, el Excel y lo que se guarda para ajustes.</small>}
          </div>
        )}
        {filas.length === 0 ? <p className="ad-vacio">Todavía no hay nada: falta que Bavaria cuente su hoja o subir la ZEXI.</p> : (
          <div className="ad-tabla-caja">
            <table className="ad-t ad-piv">
              <thead><tr><th>Familia</th><th>Código</th><th>Descripción</th><th className="n">SAP</th><th className="n">Conteo</th><th className="n">Diferencia</th><th className="n" title="Diferencia × precio por unidad (maestro de productos; si no lo tiene, costo de Pasivos)">Valor dif.</th></tr></thead>
              <tbody>
                {familias.map(([fam, xs]) => {
                  const s = filas.filter((f) => f.familia === fam).reduce((t, f) => ({ sap: t.sap + f.sap, conteo: t.conteo + f.conteo }), { sap: 0, conteo: 0 });
                  const sv = valorDeLista(filas.filter((f) => f.familia === fam));
                  return (
                    <Fragment key={fam}>
                      {xs.map((f, i) => {
                        const ab = abierta === f.codigo;
                        return (
                          <Fragment key={f.codigo}>
                            <tr className={ab ? "ab" : ""}>
                              {i === 0 && <td className="fam" rowSpan={xs.length + xs.filter((x) => x.codigo === abierta).length}>{fam}</td>}
                              <td className="mono"><button type="button" className="ad-cod" aria-expanded={ab} onClick={() => setAbierta(ab ? null : f.codigo)}>{f.codigo}</button></td>
                              <td>{f.descripcion} <MarcaProduccion p={enProduccion[f.codigo]} /></td>
                              <td className="n">{n(f.sap)}</td>
                              <td className="n">{n(f.conteo)}</td>
                              <td className={"n b" + (f.diferencia < 0 ? " neg" : f.diferencia > 0 ? " pos" : "")}>{signo(f.diferencia)}</td>
                              {(() => { const p = precios[f.codigo], v = valorDe(f, precios); return v == null
                                ? <td className="n"><button type="button" className="ad-sinprecio" onClick={() => setVerPrecios(f.codigo)} title={puedeEditar ? "Ponerle el precio a este código" : "Este código no tiene precio en el maestro de productos ni en Pasivos"}>sin precio</button></td>
                                : <td className={"n" + (v < 0 ? " neg" : v > 0 ? " pos" : "")} title={p ? `${p.fuente === "MM60" ? "Precio del maestro" : "Costo de Pasivos"}: $${nfP.format(p.precio)} por ${f.litros ? "barril" : "unidad"}` : undefined}>{pesos(v)}</td> })()}
                            </tr>
                            {ab && (
                              <tr className="ad-det"><td colSpan={7}>
                                <div className="ad-det-dos">
                                  <div><b>SAP · {n(f.sap)}</b>
                                    <ul>{f.deSap.map((p) => <li key={p.nombre}><span>{p.nombre}</span><em>{n(p.cantidad)}</em></li>)}{!f.deSap.length && <li><span>— (no está en la ZEXI)</span></li>}</ul>
                                  </div>
                                  <div>{/* El mismo ícono de ubicaciones del análisis de Balance: dónde lo contó Bavaria, en una tarjeta que se copia como imagen. */}
                                    <span className="ad-ub-pos"><UbicacionesDif fila={f} fecha={ciclico.fecha} lugar={`CD Barranquilla · ${ciclico.nombre ?? "Inventario cíclico"}`} sinUbi="roturas de producto terminado, novedades" /></span>
                                    <b>CONTEO · {n(f.conteo)}</b>
                                    <ul>{f.deConteo.map((p) => p.nombre === ROTURA_PT && datos.roturas
                                      ? <RoturaLinea key={p.nombre} fiscalId={ciclico.id} cod={f.codigo} valor={p.cantidad} puedeEditar={puedeEditar} r={datos.roturas} alGuardar={() => router.refresh()} />
                                      : <li key={p.nombre}><span>{p.nombre}</span><em>{n(p.cantidad)}</em></li>)}
                                      {datos.roturas?.porCodigo[f.codigo] && !f.deConteo.some((p) => p.nombre === ROTURA_PT) && (
                                        <RoturaLinea fiscalId={ciclico.id} cod={f.codigo} valor={0} puedeEditar={puedeEditar} r={datos.roturas} alGuardar={() => router.refresh()} />
                                      )}
                                      {!f.deConteo.length && !datos.roturas?.porCodigo[f.codigo] && <li><span>— (Bavaria no lo contó)</span></li>}</ul>
                                    <b title="No suma: es para ver si la pareja coincidió">CONTÓ EL OPERADOR (no suma) · {f.ol == null ? "—" : n(f.ol)}</b>
                                    {f.ol != null && f.ol !== (f.deConteo.find((p) => p.nombre.startsWith("CONTEO BAVARIA"))?.cantidad ?? 0) && (
                                      <p className="ad-nota">El operador y Bavaria no contaron lo mismo en este código: crucen la hoja en Contar antes de ajustar.</p>
                                    )}
                                  </div>
                                </div>
                              </td></tr>
                            )}
                          </Fragment>
                        );
                      })}
                      <tr className="sub"><td colSpan={3}>Total {fam}</td><td className="n">{n(s.sap)}</td><td className="n">{n(s.conteo)}</td><td className={"n" + (s.conteo - s.sap < 0 ? " neg" : "")}>{signo(s.conteo - s.sap)}</td><td className={"n" + (sv.v < 0 ? " neg" : "")} title={sv.sin ? `${sv.sin} códigos con diferencia sin precio: no suman al valor` : undefined}>{pesos(sv.v)}{sv.sin ? <small> · {sv.sin} sin precio</small> : null}</td></tr>
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan={3}>Total general</td><td className="n">{n(tot.sap)}</td><td className="n">{n(tot.conteo)}</td><td className={"n" + (tot.conteo - tot.sap < 0 ? " neg" : "")}>{signo(tot.conteo - tot.sap)}</td><td className={"n" + (totValor.v < 0 ? " neg" : "")} title={totValor.sin ? `${totValor.sin} códigos con diferencia sin precio: no suman al valor` : undefined}>{pesos(totValor.v)}{totValor.sin ? <small> · {totValor.sin} sin precio</small> : null}</td></tr></tfoot>
            </table>
          </div>
        )}
        <p className="ad-nota">
          Toca un código para ver de qué partida sale cada lado. Todo en unidades, como el análisis de Balance. CONTEO = lo que contó
          Bavaria en el cíclico + las roturas de producto terminado del rango + las novedades que suman al conteo; SAP = la ZEXI (los almacenes escogidos) + las novedades que suman a SAP.
          {ciclico.familias.length > 0 ? <> Entran los productos de {ciclico.familias.join(", ")} y lo que Bavaria haya contado.</> : <> Las hojas no tienen familias: entran todos los productos.</>}
        </p>
        {datos.noEntran.length > 0 && (
          <details className="ad-nota">
            <summary>No entran: {datos.noEntran.length} {datos.noEntran.length === 1 ? "código" : "códigos"} de la plantilla (no se contaron, envase u otra familia)</summary>
            <p>{datos.noEntran.map((x) => `${x.codigo} (${x.tipo} · ${x.motivo})`).join(" · ")}</p>
          </details>
        )}
        {informativas.length > 0 && <p className="ad-nota">Informativo (no suma): {informativas.map((x) => `${x.tipo} ${x.codigo} ${n(Number(x.unidades))}`).join(" · ")}.</p>}
      </section>
    </>
  );
}
