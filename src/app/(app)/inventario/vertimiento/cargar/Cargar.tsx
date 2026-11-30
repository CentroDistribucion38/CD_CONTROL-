"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { CampoFecha } from "@/components/CampoFecha";
import { traducirError } from "@/lib/errores";
import { NOMBRE_DESTINO_VERT, hojasVert, leerVert, type DestinoVert, type FilaVert, type LecturaVert, type ProductoVert, type ReglaVert } from "@/modulos/vertimiento/leer";
import { ReglasVert } from "../ReglasVert";

/**
 * VERTIMIENTO · INVENTARIO INICIAL Y BAJA — se ve y se usa como casco › Registrar.
 *
 *  · INVENTARIO INICIAL: lo que hay por verter (BTS, Bodega, Carnaval, Exportación…). Todo suma al pendiente.
 *  · BAJA: lo que se suma después. Cada fila pasa por las REGLAS DE TEXTOS (excluida, solo registro o suma).
 *
 * El orden es el de casco: se escoge el archivo → se VE qué hará cada fila → se carga. La baja no entra dos veces
 * (la base revisa la llave de cada fila).
 */

type Tipo = "inicial" | "baja";
type Hoja = "subir" | "archivos" | "filas" | "exportar";
type Carga = { id: string; tipo: Tipo; archivo: string; fecha: string; leidas: number; creado_en: string; creado_por: string | null };
type Entrada = {
  id: string; carga_id: string; tipo: Tipo; fecha: string; almacen: string | null; ubicacion: string | null; documento: string | null;
  sku: string; descripcion: string | null; cajas: number; texto: string | null; destino: DestinoVert; regla: string | null; hl: number | null;
};

const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const corto = (iso: string) => new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });
const cuando = (ts: string) => new Date(ts).toLocaleString("es-CO", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const etq = (d: DestinoVert) => "reg-etq" + (d === "excluida" ? " baja" : d === "registro" ? " solo" : "");
/** Viene en unidades y el maestro no sabe cuántas van por caja: la cantidad en cajas saldría mal, no se carga. */
const bloquea = (f: FilaVert) => !!f.problema && f.problema.startsWith("Viene en unidades");
const NOMBRE_TIPO: Record<Tipo, string> = { inicial: "Inventario inicial", baja: "Baja" };

export function Cargar({ reglasIniciales, productos, hoy, puedeEditar }: {
  reglasIniciales: ReglaVert[]; productos: ProductoVert[]; hoy: string; puedeEditar: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [pedir, dialogo] = useConfirmar();
  const entrada = useRef<HTMLInputElement>(null);
  const [tipo, setTipo] = useState<Tipo>("inicial");
  const [hoja, setHoja] = useState<Hoja>("subir");
  const [fecha, setFecha] = useState(hoy);
  const [archivo, setArchivo] = useState<string | null>(null);
  const [crudo, setCrudo] = useState<{ matriz: unknown[][]; nombre: string } | null>(null);
  const [lectura, setLectura] = useState<LecturaVert | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [yaEstan, setYaEstan] = useState<Set<string>>(new Set());
  const [reemplazar, setReemplazar] = useState(true);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "mal"; texto: string } | null>(null);
  const [reglas, setReglas] = useState<ReglaVert[]>(reglasIniciales);
  const [verReglas, setVerReglas] = useState(false);
  const [cargas, setCargas] = useState<Carga[] | null>(null);
  const [nombres, setNombres] = useState<Map<string, string>>(new Map());
  const [entradas, setEntradas] = useState<Entrada[] | null>(null);
  const [ff, setFf] = useState({ texto: "", destino: "", archivo: "" });

  const cargarListas = useCallback(async () => {
    const { data: c, error: e1 } = await supabase.from("vert_cargas").select("*").order("creado_en", { ascending: false }).limit(500);
    if (e1) { setAviso({ tipo: "mal", texto: traducirError(e1.message) }); setCargas([]); return }
    setCargas((c ?? []) as Carga[]);
    const ids = [...new Set((c ?? []).map((x: Carga) => x.creado_por).filter(Boolean))] as string[];
    if (ids.length) {
      const { data: p } = await supabase.from("perfiles").select("id, nombre, usuario").in("id", ids);
      setNombres(new Map((p ?? []).map((x: { id: string; nombre: string | null; usuario: string | null }) => [x.id, x.nombre || x.usuario || "—"])));
    }
    /* PostgREST corta en 1.000 sin avisar: se lee por páginas. */
    const todas: Entrada[] = [];
    for (let d = 0; d < 30000; d += 1000) {
      const { data, error } = await supabase.from("vert_entradas")
        .select("id, carga_id, tipo, fecha, almacen, ubicacion, documento, sku, descripcion, cajas, texto, destino, regla, hl")
        .order("fecha", { ascending: false }).order("id").range(d, d + 999);
      if (error) { setAviso({ tipo: "mal", texto: traducirError(error.message) }); break }
      todas.push(...((data ?? []) as Entrada[]).map((x) => ({ ...x, cajas: Number(x.cajas), hl: x.hl == null ? null : Number(x.hl) })));
      if ((data?.length ?? 0) < 1000) break;
    }
    setEntradas(todas);
  }, [supabase]);
  useEffect(() => { void cargarListas() }, [cargarListas]);

  /* Si cambian las reglas con un archivo abierto, se vuelve a decidir qué hace cada fila. */
  useEffect(() => { if (crudo) setLectura(leerVert(crudo.matriz, crudo.nombre, tipo, productos, reglas)) }, [reglas]); // eslint-disable-line react-hooks/exhaustive-deps

  const limpiar = () => {
    setLectura(null); setCrudo(null); setArchivo(null); setYaEstan(new Set());
    if (entrada.current) entrada.current.value = "";
  };
  const cambiarTipo = (t: Tipo) => { if (t === tipo) return; setTipo(t); limpiar(); setAviso(null); setFf({ texto: "", destino: "", archivo: "" }) };

  const consultarYa = async (filas: FilaVert[]) => {
    const llaves = filas.map((f) => f.llave).filter(Boolean) as string[];
    const hay = new Set<string>();
    for (let i = 0; i < llaves.length; i += 100) {
      const { data } = await supabase.from("vert_entradas").select("llave").in("llave", llaves.slice(i, i + 100));
      for (const x of data ?? []) hay.add(String(x.llave));
    }
    setYaEstan(hay);
  };

  const leer = async (f: File) => {
    setLeyendo(true); setAviso(null); setLectura(null); setArchivo(f.name);
    try {
      const libro = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
      /* Se prueban las hojas en orden (la base primero) y se queda la primera que traiga código y cantidad. */
      let elegida: { nombre: string; matriz: unknown[][]; l: LecturaVert } | null = null;
      for (const nombre of hojasVert(libro.SheetNames, tipo)) {
        const matriz = XLSX.utils.sheet_to_json<unknown[]>(libro.Sheets[nombre], { header: 1, raw: true, defval: null });
        const l = leerVert(matriz, nombre, tipo, productos, reglas);
        if (!elegida) elegida = { nombre, matriz, l };
        if (!l.error) { elegida = { nombre, matriz, l }; break }
      }
      if (!elegida) { setLectura({ hoja: null, filas: [], descartadas: [], error: "El libro no trae hojas." }); return }
      const { nombre, matriz, l } = elegida;
      setCrudo({ matriz, nombre });
      setLectura(l);
      if (tipo === "baja" && l.filas.length) await consultarYa(l.filas);
    } catch (e) {
      setLectura({ hoja: null, filas: [], descartadas: [], error: "No pude abrir el archivo: " + (e instanceof Error ? e.message : String(e)) });
    } finally { setLeyendo(false) }
  };

  const hlCaja = useMemo(() => {
    /* Un HL por caja aproximado para la vista previa: lo que dice la base para ese SKU en lo ya cargado. El que se guarda lo
       calcula la base con el maestro. */
    const m = new Map<string, number>();
    for (const e of entradas ?? []) if (e.hl && e.cajas) m.set(e.sku, e.hl / e.cajas);
    return m;
  }, [entradas]);

  const filas = lectura?.filas ?? [];
  const aplicables = filas.filter((f) => !bloquea(f) && !(f.llave && yaEstan.has(f.llave)));
  const repetidas = filas.filter((f) => f.llave && yaEstan.has(f.llave));
  const bloqueadas = filas.filter(bloquea);
  const cargasTipo = (cargas ?? []).filter((c) => c.tipo === tipo);
  const inicialesAntes = (cargas ?? []).filter((c) => c.tipo === "inicial");

  /* LOS TEXTOS DEL ARCHIVO (solo en la baja): cada texto distinto, qué hace y por qué regla. */
  const textos = useMemo(() => {
    const m = new Map<string, { texto: string; destino: DestinoVert; regla: string | null; filas: number; cajas: number }>();
    for (const f of filas) {
      const k = `${f.texto ?? ""}|${f.destino}|${f.regla ?? ""}`;
      const x = m.get(k) ?? { texto: f.texto ?? "", destino: f.destino, regla: f.regla, filas: 0, cajas: 0 };
      x.filas++; x.cajas += f.cajas;
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => b.cajas - a.cajas);
  }, [filas]);
  /* Por almacén: cuánto suma cada uno al pendiente. */
  const porAlmacen = useMemo(() => {
    const m = new Map<string, { cajas: number; filas: number }>();
    for (const f of aplicables) {
      if (f.destino !== "pendiente") continue;
      const k = f.almacen ?? "Sin almacén";
      const x = m.get(k) ?? { cajas: 0, filas: 0 };
      x.cajas += f.cajas; x.filas++;
      m.set(k, x);
    }
    return [...m.entries()].sort((a, b) => b[1].cajas - a[1].cajas);
  }, [aplicables]);

  const aplicar = async () => {
    if (!aplicables.length || cargando) return;
    const suma = aplicables.filter((f) => f.destino === "pendiente");
    const reemplaza = tipo === "inicial" && reemplazar && inicialesAntes.length > 0;
    const ok = await pedir({
      titulo: `¿Cargar ${aplicables.length} fila${aplicables.length === 1 ? "" : "s"} de ${tipo === "inicial" ? "inventario inicial" : "baja"}?`,
      dice: (<>
        {nf0.format(suma.reduce((t, f) => t + f.cajas, 0))} cajas suman al pendiente por verter.
        {tipo === "baja" && aplicables.length > suma.length && <> {aplicables.length - suma.length} fila{aplicables.length - suma.length === 1 ? "" : "s"} quedan excluidas o solo en el registro, según las reglas.</>}
        {repetidas.length > 0 && <> {repetidas.length} ya estaba{repetidas.length === 1 ? "" : "n"} cargada{repetidas.length === 1 ? "" : "s"} y no entra{repetidas.length === 1 ? "" : "n"} otra vez.</>}
        {bloqueadas.length > 0 && <> {bloqueadas.length} no se cargan (vienen en unidades y el maestro no trae unidades por caja).</>}
        {reemplaza && <> <b>Reemplaza el inventario inicial anterior</b> ({inicialesAntes.map((c) => c.archivo).join(", ")}): ese sale del pendiente. Lo vertido no se toca.</>}
        {tipo === "inicial" && !reemplaza && inicialesAntes.length > 0 && <> <b>Se suma</b> al inventario inicial que ya hay.</>}
      </>),
      confirmar: "Cargar", cancelar: "Cancelar",
    });
    if (!ok) return;
    setCargando(true); setAviso(null);
    const { data, error } = await supabase.rpc("vert_cargar", {
      p_tipo: tipo, p_archivo: archivo, p_fecha: fecha,
      p_leidas: filas.length + (lectura?.descartadas.length ?? 0),
      p_filas: aplicables.map((f) => ({
        fecha: f.fecha, almacen: f.almacen, ubicacion: f.ubicacion, documento: f.documento, sku: f.sku, descripcion: f.descripcion,
        cajas: f.cajas, texto: f.texto, destino: f.destino, regla: f.regla, llave: f.llave, hl_caja: f.hlCaja,
      })),
    });
    if (error) { setCargando(false); setAviso({ tipo: "mal", texto: traducirError(error.message) }); return }
    const r = data as { carga_id: string | null; insertadas: number; repetidas: number };
    /* EL REEMPLAZO VA DESPUÉS DE CARGAR EL NUEVO: si la carga fallara, el inventario anterior sigue ahí. */
    let quitadas = 0;
    if (reemplaza && r.carga_id) {
      for (const c of inicialesAntes) {
        const { error: e } = await supabase.rpc("vert_quitar_carga", { p_id: c.id });
        if (e) { setAviso({ tipo: "mal", texto: `El nuevo quedó cargado, pero no pude quitar «${c.archivo}»: ${traducirError(e.message)}. Deshazlo en Archivos subidos.` }); break }
        quitadas++;
      }
    }
    setCargando(false);
    setAviso((a) => a?.tipo === "mal" ? a : {
      tipo: "ok",
      texto: `Listo: ${r.insertadas} fila${r.insertadas === 1 ? "" : "s"} cargada${r.insertadas === 1 ? "" : "s"}.`
        + (r.repetidas ? ` ${r.repetidas} ya estaba${r.repetidas === 1 ? "" : "n"}.` : "")
        + (quitadas ? ` Se reemplazó el inventario inicial anterior.` : ""),
    });
    limpiar();
    void cargarListas();
  };

  const deshacerArchivo = async (c: Carga) => {
    const n = (entradas ?? []).filter((e) => e.carga_id === c.id).length;
    const ok = await pedir({
      titulo: `¿Deshacer el archivo «${c.archivo}»?`,
      dice: <>Sus <b>{n} fila{n === 1 ? "" : "s"}</b> salen del pendiente por verter y el archivo sale del historial. Lo que ya se vertió no se toca. Puedes volver a cargarlo después.</>,
      confirmar: "Deshacer el archivo", cancelar: "Cancelar", peligro: true,
    });
    if (!ok) return;
    const { error } = await supabase.rpc("vert_quitar_carga", { p_id: c.id });
    if (error) { setAviso({ tipo: "mal", texto: traducirError(error.message) }); return }
    setAviso({ tipo: "ok", texto: `Se deshizo «${c.archivo}».` });
    if (ff.archivo === c.id) setFf({ ...ff, archivo: "" });
    void cargarListas();
  };

  const porCarga = useMemo(() => {
    const m = new Map<string, { filas: number; cajas: number; hl: number }>();
    for (const e of entradas ?? []) {
      const t = m.get(e.carga_id) ?? { filas: 0, cajas: 0, hl: 0 };
      t.filas++;
      if (e.destino === "pendiente") { t.cajas += e.cajas; t.hl += e.hl ?? 0 }
      m.set(e.carga_id, t);
    }
    return m;
  }, [entradas]);

  const visibles = useMemo(() => {
    const q = sinTilde(ff.texto.trim());
    return (entradas ?? []).filter((e) => e.tipo === tipo && (!ff.destino || e.destino === ff.destino) && (!ff.archivo || e.carga_id === ff.archivo) &&
      (!q || sinTilde([e.sku, e.descripcion ?? "", e.texto ?? "", e.documento ?? "", e.almacen ?? "", e.ubicacion ?? ""].join(" ")).includes(q)));
  }, [entradas, ff, tipo]);
  const totVis = useMemo(() => visibles.reduce((t, e) => {
    if (e.destino === "pendiente") { t.cajas += e.cajas; t.hl += e.hl ?? 0 } else t.fuera += e.cajas;
    return t;
  }, { cajas: 0, hl: 0, fuera: 0 }), [visibles]);

  /* ---------- PLANTILLA: el Excel con los encabezados que se leen, para no adivinar. ---------- */
  const plantilla = () => {
    const filasP = tipo === "inicial"
      ? [["Almacén", "Ubicación", "Material", "Texto breve de material", "Cantidad", "Unidad de medida"], ["BTS", "", "", "", "", "CJ"]]
      : [["Fe.contabilización", "Documento material", "Almacén", "Material", "Texto breve de material", "Cantidad", "Unidad medida base", "Texto cab.documento"], [hoy, "", "BTS", "", "", "", "CJ", ""]];
    const libro = XLSX.utils.book_new();
    const h = XLSX.utils.aoa_to_sheet(filasP);
    h["!cols"] = filasP[0].map((t) => ({ wch: Math.max(14, t.length + 2) }));
    XLSX.utils.book_append_sheet(libro, h, tipo === "inicial" ? "Inventario" : "Baja");
    XLSX.writeFile(libro, `Vertimiento - ${NOMBRE_TIPO[tipo]} - plantilla.xlsx`);
  };

  /* ---------- EXPORTAR ---------- */
  const [exportando, setExportando] = useState(false);
  const exportar = async () => {
    setExportando(true);
    try {
      const pend: Record<string, unknown>[] = [];
      for (let d = 0; d < 20000; d += 1000) {
        const { data, error } = await supabase.from("v_vert_pendiente").select("*").order("sku").range(d, d + 999);
        if (error) throw error;
        pend.push(...(data ?? []));
        if ((data?.length ?? 0) < 1000) break;
      }
      const vert: Record<string, unknown>[] = [];
      for (let d = 0; d < 50000; d += 1000) {
        const { data, error } = await supabase.from("vert_vertidos").select("*").order("creado_en", { ascending: false }).range(d, d + 999);
        if (error) throw error;
        vert.push(...(data ?? []));
        if ((data?.length ?? 0) < 1000) break;
      }
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(pend.map((p) => ({
        SKU: p.sku, Descripción: p.descripcion, Familia: p.familia, "Inventario inicial (cj)": Number(p.inicial), "Bajas (cj)": Number(p.bajas),
        "Vertido (cj)": Number(p.vertido), "De más (cj)": Number(p.de_mas), "Pendiente (cj)": Number(p.pendiente),
        "HL por caja": p.hl_caja == null ? null : Number(p.hl_caja), "Pendiente (HL)": p.hl_caja == null ? null : Math.round(Number(p.pendiente) * Number(p.hl_caja) * 100) / 100,
      }))), "Pendiente");
      const nomCarga = new Map((cargas ?? []).map((c) => [c.id, c.archivo]));
      XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet((entradas ?? []).map((e) => ({
        Tipo: NOMBRE_TIPO[e.tipo], Fecha: e.fecha, Almacén: e.almacen, Ubicación: e.ubicacion, Documento: e.documento, SKU: e.sku, Descripción: e.descripcion,
        Cajas: e.cajas, HL: e.hl, Texto: e.texto, "Va a": NOMBRE_DESTINO_VERT[e.destino], Regla: e.regla, Archivo: nomCarga.get(e.carga_id) ?? "",
      }))), "Cargado");
      XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(vert.map((v) => ({
        Fecha: v.fecha, Hora: new Date(String(v.creado_en)).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }), Turno: v.turno, SKU: v.sku,
        Descripción: v.descripcion, Cajas: Number(v.cajas), HL: v.hl == null ? null : Number(v.hl), "Había (cj)": Number(v.habia), "De más (cj)": Number(v.de_mas),
        Motivo: v.motivo, Revisado: v.revisado ? "Sí" : (Number(v.de_mas) > 0 ? "No" : ""), "Nota de revisión": v.nota_revision,
      }))), "Vertido");
      XLSX.writeFile(libro, `Vertimiento ${hoy}.xlsx`);
    } catch (e) {
      setAviso({ tipo: "mal", texto: traducirError(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e)) });
    } finally { setExportando(false) }
  };

  const reglasActivas = [...reglas].filter((r) => r.activo).sort((x, y) => x.orden - y.orden);

  return (
    <>
      {dialogo}
      <div className="reg-hojas" role="tablist" aria-label="Qué vas a cargar">
        {(["inicial", "baja"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tipo === t} className={tipo === t ? "on" : ""} onClick={() => cambiarTipo(t)}>{NOMBRE_TIPO[t]}</button>
        ))}
      </div>

      <section className="cabeza reg-cabeza">
        <div>
          <p className="ojo">INVENTARIO · VERTIMIENTO · REGISTRO</p>
          <h1>{NOMBRE_TIPO[tipo]}</h1>
          <p className="sub">
            Lo que cargues aquí es lo que hay por verter en BTS. El operario lo descuenta en <Link href="/inventario/vertimiento">Verter</Link>,
            y el saldo se sigue en <Link href="/inventario/vertimiento/control">Control</Link>.
          </p>
        </div>
      </section>

      <div className="reg-hojas reg-sub" role="tablist" aria-label={NOMBRE_TIPO[tipo]}>
        {([["subir", "Subir archivo", null], ["archivos", "Archivos subidos", cargas ? cargasTipo.length : null],
           ["filas", tipo === "baja" ? "Bajas cargadas" : "Filas cargadas", entradas ? entradas.filter((e) => e.tipo === tipo).length : null], ["exportar", "Exportar", null]] as const).map(([k, rot, n]) => (
          <button key={k} type="button" role="tab" aria-selected={hoja === k} className={hoja === k ? "on" : ""} onClick={() => setHoja(k)}>
            {rot}{n !== null && <em>{n}</em>}
          </button>
        ))}
      </div>

      {hoja !== "subir" && aviso && <p className={"cas-aviso " + aviso.tipo} role="status">{aviso.texto}</p>}

      {hoja === "subir" && (
        <section className="cas-bloque reg-compacto">
          <div className="reg-fila-subir">
            <label className="cas-c reg-dia">
              <span>{tipo === "inicial" ? "Fecha del inventario" : "Fecha (si el archivo no la trae)"}</span>
              <CampoFecha value={fecha} max={hoy} disabled={cargando} onChange={(e) => { if (e.target.value) setFecha(e.target.value) }} />
            </label>
            <div className="cas-c reg-archivo">
              <span>Excel {tipo === "inicial" ? "del inventario inicial" : "con la hoja «Baja»"}</span>
              <div className="reg-elegir">
                <button type="button" className="btn" disabled={!puedeEditar || leyendo || cargando} onClick={() => entrada.current?.click()}>
                  {leyendo ? "Leyendo…" : archivo ? "Cambiar archivo" : "Seleccionar archivo"}
                </button>
                <span className={"reg-nombre" + (archivo ? " hay" : "")} title={archivo ?? undefined}>{archivo ?? "Ningún archivo seleccionado"}</span>
              </div>
              <input ref={entrada} type="file" accept=".xlsx,.xlsm,.xls,.csv" hidden disabled={!puedeEditar || leyendo || cargando}
                     onChange={(e) => { const f = e.target.files?.[0]; if (f) void leer(f) }} />
            </div>
            <button type="button" className="btn" onClick={plantilla}>Descargar plantilla</button>
            {archivo && <button type="button" className="btn" onClick={limpiar} disabled={cargando}>Quitar archivo</button>}
            {tipo === "baja" && (
              <button type="button" className="btn reg-btn-reglas" onClick={() => setVerReglas(true)} title="Qué textos suman, se excluyen o solo quedan en el registro">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></svg>
                Reglas de textos</button>
            )}
          </div>
          {tipo === "inicial" && inicialesAntes.length > 0 && (
            <label className="vt-chk" style={{ padding: "8px 0 0" }}>
              <input type="checkbox" checked={reemplazar} onChange={(e) => setReemplazar(e.target.checked)} disabled={cargando} />
              Reemplazar el inventario inicial que ya está cargado ({inicialesAntes.length === 1 ? `«${inicialesAntes[0].archivo}»` : `${inicialesAntes.length} archivos`})
            </label>
          )}
          <details className="reg-reglas">
            <summary>Cómo se aplica cada fila</summary>
            <ul className="reg-regla">
              {tipo === "inicial" ? (<>
                <li>Cada fila con código y cantidad <b>suma al pendiente por verter</b>. El almacén (BTS, Bodega, Carnaval, Exportación…) queda guardado para saber de dónde vino.</li>
                <li>La cantidad va en <b>cajas</b>. Si la columna «Unidad de medida» dice UN o BOT, se pasa a cajas con las unidades por caja del maestro.</li>
              </>) : (<>
                <li>Si en la fila alguien escribió <b>«NO HAGA NADA»</b>, la fila <b>queda en el registro</b> y no suma (siempre gana).</li>
                {reglasActivas.map((r) => (
                  <li key={r.id ?? r.patron}>Si el texto{r.busca === "texto_desc" ? " o la descripción" : ""} dice <b>«{r.patron}»</b> → <b>{NOMBRE_DESTINO_VERT[r.destino]}</b>.</li>
                ))}
                <li>Cualquier otro texto → <b>{NOMBRE_DESTINO_VERT.pendiente}</b>.</li>
                <li>La misma fila no entra dos veces: si vuelves a subir el archivo, lo que ya estaba se salta.</li>
                <li><button type="button" className="reg-link" onClick={() => setVerReglas(true)}>Cambiar las reglas de textos</button></li>
              </>)}
              <li>El HL lo calcula la base con el maestro (unidades por caja × HL).</li>
            </ul>
          </details>
          {!puedeEditar && <p className="cas-nota">Tu rol puede ver lo cargado pero no cargar archivos.</p>}
          {leyendo && <p className="cas-nota">Leyendo el archivo…</p>}
          {lectura?.error && <p className="cas-aviso mal">{lectura.error}</p>}

          {lectura && !lectura.error && (
            <>
              <p className="cas-nota">
                <b>{archivo}</b> · hoja «{lectura.hoja}» · {filas.length} fila{filas.length === 1 ? "" : "s"} leída{filas.length === 1 ? "" : "s"}
                {lectura.descartadas.length > 0 && <> · {lectura.descartadas.length} descartada{lectura.descartadas.length === 1 ? "" : "s"}</>}
                {repetidas.length > 0 && <> · {repetidas.length} ya cargada{repetidas.length === 1 ? "" : "s"}</>}
              </p>
              {bloqueadas.length > 0 && <p className="cas-aviso mal">{bloqueadas.length} fila{bloqueadas.length === 1 ? "" : "s"} vienen en unidades y el maestro no trae unidades por caja: no se cargan (en rojo abajo).</p>}

              {tipo === "baja" && textos.length > 0 && (
                <div className="reg-textos">
                  <div className="reg-textos-cab"><b>Textos del archivo</b><span>qué hace cada uno con estas reglas</span>
                    <button type="button" className="btn" onClick={() => setVerReglas(true)}>Reglas de textos</button></div>
                  <table className="cas-tabla">
                    <thead><tr><th>Texto</th><th>Va a</th><th>Por la regla</th><th className="n">Filas</th><th className="n">Cajas</th></tr></thead>
                    <tbody>{textos.map((t) => (
                      <tr key={t.texto + t.destino + (t.regla ?? "")}>
                        <td className="tex"><b>{t.texto || "(sin texto)"}</b></td>
                        <td><span className={etq(t.destino)}>{NOMBRE_DESTINO_VERT[t.destino]}</span></td>
                        <td>{t.regla ? `«${t.regla}»` : <i className="reg-gris">ninguna · suma</i>}</td>
                        <td className="n">{nf0.format(t.filas)}</td><td className="n">{nf1.format(t.cajas)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}

              {porAlmacen.length > 0 && (
                <div className="reg-resumen">
                  {porAlmacen.map(([alm, x]) => (
                    <div key={alm} className="reg-sitio">
                      <span className="cas-rot">{alm}</span>
                      <b>+{nf1.format(x.cajas)} cj</b>
                      <i>al pendiente · {x.filas} fila{x.filas === 1 ? "" : "s"}</i>
                    </div>
                  ))}
                </div>
              )}

              <div className="cas-tabla-caja reg-tabla-alta">
                <table className="cas-tabla">
                  <thead>
                    <tr>
                      {tipo === "baja" && <th>Fecha</th>}<th>Almacén</th><th>Ubicación</th><th>COD</th><th>Descripción</th>
                      {tipo === "baja" && <th>Texto</th>}<th>Va a</th><th className="n">Archivo</th><th className="n">Cajas</th><th className="n">HL aprox.</th><th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((f) => {
                      const ya = !!f.llave && yaEstan.has(f.llave);
                      const hc = hlCaja.get(f.sku) ?? f.hlCaja;
                      return (
                        <tr key={f.fila} className={ya ? "reg-fuera" : undefined}>
                          {tipo === "baja" && <td>{f.fecha ? corto(f.fecha) : corto(fecha)}</td>}
                          <td>{f.almacen ?? "—"}</td>
                          <td>{f.ubicacion ?? "—"}</td>
                          <td className="cod">{f.sku}</td>
                          <td>{f.descripcion}</td>
                          {tipo === "baja" && <td className="tex">{f.texto}</td>}
                          <td><span className={etq(f.destino)}>{NOMBRE_DESTINO_VERT[f.destino]}</span>{f.regla && <small className="reg-nota">«{f.regla}»</small>}</td>
                          <td className="n">{nf1.format(f.cantidadArchivo)}{f.unidad && <small> {f.unidad}</small>}</td>
                          <td className="n est">{nf1.format(f.cajas)}</td>
                          <td className="n">{hc ? nf2.format(f.cajas * hc) : "—"}</td>
                          <td>
                            {ya ? <span className="reg-etq ya">Ya cargada</span>
                              : bloquea(f) ? <span className="reg-etq mal">{f.problema}</span>
                              : f.problema ? <span className="reg-etq solo" title={f.problema}>Lista · {f.problema}</span>
                              : <span className="reg-etq">Lista</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {lectura.descartadas.length > 0 && (
                <details>
                  <summary>Ver las {lectura.descartadas.length} fila{lectura.descartadas.length === 1 ? "" : "s"} descartada{lectura.descartadas.length === 1 ? "" : "s"}</summary>
                  <ul className="reg-lista">{lectura.descartadas.map((d) => <li key={d.fila}>Fila {d.fila}: {d.motivo}</li>)}</ul>
                </details>
              )}

              <div className="cas-pie-bloque">
                {aviso && <p className={"cas-aviso " + aviso.tipo} role="status">{aviso.texto}</p>}
                {puedeEditar && (
                  <button type="button" className="btn grande" disabled={!aplicables.length || cargando} onClick={() => void aplicar()}>
                    {cargando ? "Cargando…" : aplicables.length ? `Cargar ${aplicables.length} fila${aplicables.length === 1 ? "" : "s"}` : "No hay filas nuevas para cargar"}
                  </button>
                )}
              </div>
            </>
          )}
          {!lectura && aviso && <p className={"cas-aviso " + aviso.tipo} role="status">{aviso.texto}</p>}
        </section>
      )}

      {hoja === "archivos" && (
        <section className="cas-bloque reg-compacto">
          <p className="cas-nota">Cada Excel que cargas queda aquí, con quién lo subió y cuándo. Puedes deshacer un archivo entero.</p>
          <div className="cas-tabla-caja reg-tabla-alta">
            <table className="cas-tabla">
              <thead><tr><th>Subido</th><th>Archivo</th><th>Por</th><th>Fecha</th><th className="n">Filas</th><th className="n">Cajas al pendiente</th><th className="n">HL</th><th /></tr></thead>
              <tbody>
                {cargas === null && <tr><td colSpan={8} className="cas-vacio">Cargando…</td></tr>}
                {cargas && cargasTipo.length === 0 && <tr><td colSpan={8} className="cas-vacio">Todavía no hay archivos de {tipo === "inicial" ? "inventario inicial" : "baja"}.</td></tr>}
                {cargasTipo.map((c) => {
                  const t = porCarga.get(c.id) ?? { filas: 0, cajas: 0, hl: 0 };
                  return (
                    <tr key={c.id}>
                      <td>{cuando(c.creado_en)}</td>
                      <td className="tex">{c.archivo}</td>
                      <td>{nombres.get(c.creado_por ?? "") ?? "—"}</td>
                      <td>{corto(c.fecha)}</td>
                      <td className="n">{nf0.format(t.filas)}</td>
                      <td className="n est">{nf1.format(t.cajas)}</td>
                      <td className="n">{nf2.format(t.hl)}</td>
                      <td className="reg-acc">
                        <button type="button" className="btn" onClick={() => { setFf({ texto: "", destino: "", archivo: c.id }); setHoja("filas") }}>Ver filas</button>
                        {puedeEditar && <button type="button" className="btn reg-peligro" onClick={() => void deshacerArchivo(c)}>Deshacer archivo</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {hoja === "filas" && (
        <section className="cas-bloque reg-compacto">
          <p className="cas-nota">
            {entradas === null ? "Cargando…" : <>{nf0.format(visibles.length)} fila{visibles.length === 1 ? "" : "s"} · <b>{nf1.format(totVis.cajas)} cj</b> ({nf2.format(totVis.hl)} HL) al pendiente
              {totVis.fuera > 0 && <> · {nf1.format(totVis.fuera)} cj excluidas o solo registro</>}</>}
          </p>
          <div className="reg-filtros">
            {tipo === "baja" && (
              <label className="cas-c"><span>Va a</span>
                <select value={ff.destino} onChange={(e) => setFf({ ...ff, destino: e.target.value })}>
                  <option value="">Todo</option>
                  {(["pendiente", "excluida", "registro"] as const).map((d) => <option key={d} value={d}>{NOMBRE_DESTINO_VERT[d]}</option>)}
                </select>
              </label>
            )}
            <label className="cas-c"><span>Archivo</span>
              <select value={ff.archivo} onChange={(e) => setFf({ ...ff, archivo: e.target.value })}>
                <option value="">Todos</option>
                {cargasTipo.map((c) => <option key={c.id} value={c.id}>{c.archivo} · {cuando(c.creado_en)}</option>)}
              </select>
            </label>
            <label className="cas-c reg-f-ancho"><span>Material, almacén, texto o documento</span>
              <input type="search" placeholder="Código, nombre, BTS, ROTURA…" value={ff.texto} onChange={(e) => setFf({ ...ff, texto: e.target.value })} />
            </label>
            {(ff.texto || ff.destino || ff.archivo) && <button type="button" className="btn" onClick={() => setFf({ texto: "", destino: "", archivo: "" })}>Limpiar filtros</button>}
          </div>
          <div className="cas-tabla-caja reg-tabla-alta">
            <table className="cas-tabla">
              <thead><tr><th>Fecha</th><th>Almacén</th><th>Ubicación</th><th>COD</th><th>Descripción</th>{tipo === "baja" && <th>Texto</th>}<th>Va a</th><th className="n">Cajas</th><th className="n">HL</th>{tipo === "baja" && <th>Documento</th>}</tr></thead>
              <tbody>
                {entradas && visibles.length === 0 && <tr><td colSpan={10} className="cas-vacio">Nada con esos filtros.</td></tr>}
                {visibles.slice(0, 2000).map((e) => (
                  <tr key={e.id}>
                    <td>{corto(e.fecha)}</td><td>{e.almacen ?? "—"}</td><td>{e.ubicacion ?? "—"}</td><td className="cod">{e.sku}</td><td>{e.descripcion}</td>
                    {tipo === "baja" && <td className="tex">{e.texto}</td>}
                    <td><span className={etq(e.destino)}>{NOMBRE_DESTINO_VERT[e.destino]}</span></td>
                    <td className="n est">{nf1.format(e.cajas)}</td><td className="n">{e.hl == null ? "—" : nf2.format(e.hl)}</td>
                    {tipo === "baja" && <td className="cod">{e.documento}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visibles.length > 2000 && <p className="cas-nota">Se ven las primeras 2.000. Usa los filtros o «Exportar» para verlas todas.</p>}
        </section>
      )}

      {hoja === "exportar" && (
        <section className="cas-bloque reg-compacto">
          <p className="cas-nota">Un Excel con tres hojas: el <b>pendiente por SKU</b> (inicial + bajas − vertido, en cajas y HL), <b>todo lo cargado</b> (inventario inicial y bajas,
            con su regla) y <b>todo lo vertido</b> (quién, turno, cuánto había y lo de más con su motivo).</p>
          <div className="cas-pie-bloque">
            <button type="button" className="btn grande" disabled={exportando} onClick={() => void exportar()}>{exportando ? "Armando el Excel…" : "Descargar Excel del vertimiento"}</button>
          </div>
        </section>
      )}

      {verReglas && <ReglasVert reglas={reglas} puedeEditar={puedeEditar} falta={false} cerrar={() => setVerReglas(false)}
                                guardadas={(r) => setReglas(r)} />}
    </>
  );
}
