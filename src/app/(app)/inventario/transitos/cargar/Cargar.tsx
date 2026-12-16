"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { useAvisos } from "@/components/Aviso";
import { leerMb51, leerZcr1, leerZexi, leerZltic, type FilaMb51, type FilaZcr1, type FilaZexi, type FilaZltic, type Lectura } from "@/modulos/transitos/leer";
import type { CargaTr } from "@/modulos/transitos/datos";
import { ordenTransito, posNum } from "@/modulos/transitos/orden";

/**
 * TRÁNSITOS · CARGAR LAS TRES TRANSACCIONES.
 *
 *   ZLTIC  — los tránsitos de hoy. REEMPLAZA la de ayer (las novedades no se pierden: van por entrega + posición).
 *   ZCR1   — las entradas de portería. SE ACUMULA: lo que ya estaba no entra dos veces.
 *   ZEXI   — el stock del almacén de tránsito. REEMPLAZA.
 *   MB51   — las entradas al AG40 (mov. 101) por entrega: desde qué día y hora está cada una en el AG40. REEMPLAZA (se
 *            sube a diario). Las entregas para pedirla en SAP se copian con el ícono de la ZLTIC.
 *
 * Igual que en casco › Registrar: se escoge el archivo, se VE lo que se leyó, y solo al apretar «Cargar» se guarda.
 */

type Tipo = "zltic" | "mb51" | "zcr1" | "zexi";
/* VARIAS PARTES: la ZLTIC (y cualquiera de las tres) a veces baja de SAP en varios archivos. Se escogen juntos o se
   van agregando; se leen por separado, se juntan y lo repetido entre partes entra una sola vez. */
type Parte<T> = { archivo: string; tam: number; lectura: Lectura<T> };
type Junta<T> = { partes: Parte<T>[]; archivo: string; repetidas: number; lectura: Lectura<T> };
type Previa =
  | ({ tipo: "zltic" } & Junta<FilaZltic>)
  | ({ tipo: "zcr1" } & Junta<FilaZcr1>)
  | ({ tipo: "zexi" } & Junta<FilaZexi>)
  | ({ tipo: "mb51" } & Junta<FilaMb51>);

const LLAVE: { [K in Tipo]: (f: K extends "zltic" ? FilaZltic : K extends "zcr1" ? FilaZcr1 : K extends "mb51" ? FilaMb51 : FilaZexi) => string } = {
  zltic: (f) => `${f.entrega}|${posNum(f.pos)}`,
  zcr1: (f) => `${f.no_entrada}|${f.documento}|${f.documento2}|${f.placa}`,
  zexi: (f) => `${f.material}|${f.centro}|${f.almacen}`,
  mb51: (f) => `${f.documento}|${f.posicion}|${f.clase}|${f.material}|${f.referencia}`,
};
function juntar<T>(partes: Parte<T>[], llave: (f: T) => string): Junta<T> {
  const vistas = new Set<string>();
  const filas: T[] = [];
  let repetidas = 0, descartadas = 0;
  for (const p of partes) {
    descartadas += p.lectura.descartadas;
    for (const f of p.lectura.filas) { const k = llave(f); if (vistas.has(k)) { repetidas++; continue } vistas.add(k); filas.push(f) }
  }
  const avisos = partes.filter((p) => p.lectura.aviso).map((p) => partes.length > 1 ? `${p.archivo}: ${p.lectura.aviso}` : p.lectura.aviso!);
  const fechas = partes.map((p) => p.lectura.fechaArchivo).filter(Boolean).sort() as string[];
  const nombres = partes.map((p) => p.archivo).join(" + ");
  return {
    partes, repetidas, archivo: nombres.length > 180 ? `${partes.length} partes: ${nombres.slice(0, 160)}…` : nombres,
    lectura: { filas, descartadas, aviso: avisos.length ? avisos.join(" · ") : null, fechaArchivo: fechas.at(-1) ?? null },
  };
}

const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const cuando = (ts: string) => new Date(ts).toLocaleString("es-CO", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const corto = (iso: string | null) => iso ? new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const dm = (iso: string) => new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "short" });
const TANDA = 2000;

const INFO: Record<Tipo, { nombre: string; modo: string; reemplaza: boolean; que: string }> = {
  zltic: { nombre: "ZLTIC", modo: "Reemplaza", reemplaza: true, que: "Listado de tránsitos intercompañías, tal como baja de SAP (.XLS). La de hoy reemplaza la de ayer; las novedades puestas se conservan. Borra lo agregado a mano en el Cruce ZEXI." },
  zcr1: { nombre: "ZCR1", modo: "Acumula", reemplaza: false, que: "Entradas de portería. Se va sumando: lo que ya estaba (misma entrada, documentos y placa) no entra dos veces." },
  zexi: { nombre: "ZEXI", modo: "Reemplaza", reemplaza: true, que: "Stock del almacén de tránsito por material, para el cruce contra la ZLTIC. Es una existencia nueva: borra lo agregado a mano en el cruce." },
  mb51: { nombre: "MB51", modo: "Reemplaza", reemplaza: true, que: "Entradas al AG40 (mov. 101) por entrega. Con ella se sabe el día y la hora en que cada entrega entró al AG40 y cuánto tiempo lleva. Copia las entregas con el ícono de la ZLTIC, pégalas en «Referencia» de la MB51 y sube lo que baje." },
};
/** Las tarjetas en el orden del proceso: la MB51 se pide con las entregas de la ZLTIC, por eso va justo después. */
const ORDEN: Tipo[] = ["zltic", "mb51", "zcr1", "zexi"];

export function Cargar({ cargas, actuales, entregas, conAg40, puedeEditar }: {
  cargas: CargaTr[]; actuales: { zltic: number; zcr1: number; zexi: number; mb51: number | null; ultimaZcr1: string | null };
  /** Las entregas de la ZLTIC de hoy (para copiarlas a la MB51) y cuáles ya tienen entrada al AG40. */
  entregas: string[]; conAg40: string[]; puedeEditar: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [pedir, dialogo] = useConfirmar();
  const [avisar, avisos] = useAvisos();
  const entradas = { zltic: useRef<HTMLInputElement>(null), zcr1: useRef<HTMLInputElement>(null), zexi: useRef<HTMLInputElement>(null), mb51: useRef<HTMLInputElement>(null) };
  const [copiado, setCopiado] = useState(false);
  const faltaSqlMb51 = actuales.mb51 == null;

  /** Las entregas de la ZLTIC, una por renglón: se pegan tal cual en la selección múltiple de «Referencia» de la MB51. */
  async function copiarEntregas() {
    if (!entregas.length) return;
    const texto = entregas.join("\r\n");
    try { await navigator.clipboard.writeText(texto) }
    catch {
      const t = document.createElement("textarea"); t.value = texto; t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove();
    }
    setCopiado(true); setTimeout(() => setCopiado(false), 1800);
    avisar.bien(`${nf0.format(entregas.length)} entregas copiadas: pégalas en la MB51, en «Referencia» › selección múltiple`);
  }
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [leyendo, setLeyendo] = useState<Tipo | null>(null);
  const [cargando, setCargando] = useState<string | null>(null);

  /** Lee uno o varios archivos. Si ya hay partes de esa misma transacción en pantalla, se AGREGAN (el mismo archivo
   *  escogido dos veces reemplaza al anterior, no se duplica). */
  async function escoger(tipo: Tipo, lista: FileList | null) {
    const archivos = lista ? [...lista] : [];
    if (!archivos.length) return;
    setLeyendo(tipo);
    const antes = (previa?.tipo === tipo ? previa.partes : []) as Parte<unknown>[];
    const nuevas: Parte<unknown>[] = [];
    try {
      for (const a of archivos) {
        const buf = await a.arrayBuffer();
        /* Se deja respirar a la pantalla antes de leer: un ZCR1 de 17.000 filas tarda unos segundos. */
        await new Promise((r) => setTimeout(r, 30));
        try {
          const lectura = tipo === "zltic" ? leerZltic(buf) : tipo === "zcr1" ? leerZcr1(buf) : tipo === "mb51" ? leerMb51(buf) : leerZexi(buf);
          nuevas.push({ archivo: a.name, tam: a.size, lectura: lectura as Lectura<unknown> });
        } catch (e) {
          avisar.mal(`No pude leer ${a.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      const todas = [...antes.filter((p) => !nuevas.some((n) => n.archivo === p.archivo && n.tam === p.tam)), ...nuevas];
      if (todas.length) armar(tipo, todas);
    } finally {
      setLeyendo(null);
      const r = entradas[tipo].current; if (r) r.value = "";
    }
  }
  function armar(tipo: Tipo, partes: Parte<unknown>[]) {
    if (!partes.length) { setPrevia(null); return }
    if (tipo === "zltic") setPrevia({ tipo, ...juntar(partes as Parte<FilaZltic>[], LLAVE.zltic) });
    else if (tipo === "zcr1") setPrevia({ tipo, ...juntar(partes as Parte<FilaZcr1>[], LLAVE.zcr1) });
    else if (tipo === "mb51") setPrevia({ tipo, ...juntar(partes as Parte<FilaMb51>[], LLAVE.mb51) });
    else setPrevia({ tipo, ...juntar(partes as Parte<FilaZexi>[], LLAVE.zexi) });
  }

  async function cargar() {
    if (!previa || !previa.lectura.filas.length) return;
    const n = previa.lectura.filas.length;
    const info = INFO[previa.tipo];
    const antes = actuales[previa.tipo] ?? 0;
    if (info.reemplaza && antes > 0) {
      const ok = await pedir({
        titulo: `Cargar la ${info.nombre} nueva`,
        dice: <>Los {nf0.format(antes)} renglones de la {info.nombre} actual se reemplazan por estos {nf0.format(n)}.{previa.tipo === "zltic" && " Las novedades puestas se conservan por entrega y posición."}</>,
        confirmar: "Reemplazar",
      });
      if (!ok) return;
    }
    if (previa.tipo === "zltic") {
      setCargando("Guardando…");
      const { data, error } = await supabase.rpc("tr_cargar_zltic", { p_filas: previa.lectura.filas, p_archivo: previa.archivo });
      setCargando(null);
      if (error) { avisar.mal(error.message); return }
      avisar.bien(`ZLTIC cargada: ${nf0.format(Number(data))} renglones`);
    } else if (previa.tipo === "zexi") {
      setCargando("Guardando…");
      const { data, error } = await supabase.rpc("tr_cargar_zexi", { p_filas: previa.lectura.filas, p_archivo: previa.archivo });
      setCargando(null);
      if (error) { avisar.mal(error.message); return }
      avisar.bien(`ZEXI cargada: ${nf0.format(Number(data))} materiales`);
    } else if (previa.tipo === "mb51") {
      /* La MB51 va en tandas; la primera borra la anterior y las demás se suman a la MISMA carga. */
      const filas = previa.lectura.filas;
      let carga: string | null = null, n = 0;
      for (let i = 0; i < filas.length; i += TANDA) {
        setCargando(`Guardando ${nf0.format(Math.min(i + TANDA, filas.length))} de ${nf0.format(filas.length)}…`);
        const { data, error } = await supabase.rpc("tr_cargar_mb51", { p_filas: filas.slice(i, i + TANDA), p_archivo: previa.archivo, p_carga: carga });
        if (error) {
          setCargando(null);
          avisar.mal(/tr_cargar_mb51/.test(error.message) ? "Falta correr en Supabase el SQL TR-mb51-ag40.sql." : i ? `Se guardaron ${nf0.format(i)} filas y paró: ${error.message}` : error.message);
          router.refresh();
          return;
        }
        const r = (data ?? {}) as { n?: number; carga?: string };
        carga = r.carga ?? carga; n += Number(r.n ?? 0);
      }
      setCargando(null);
      const cruzan = new Set(filas.filter((f) => f.clase === "101").map((f) => f.referencia));
      const deHoy = entregas.filter((e) => cruzan.has(e)).length;
      avisar.bien(`MB51 cargada: ${nf0.format(n)} movimientos · ${nf0.format(deHoy)} de ${nf0.format(entregas.length)} entregas de la ZLTIC ya tienen entrada al AG40`);
    } else {
      /* La ZCR1 puede traer miles de filas: va en tandas, todas en la MISMA carga. */
      const filas = previa.lectura.filas;
      let carga: string | null = null, nuevas = 0;
      for (let i = 0; i < filas.length; i += TANDA) {
        setCargando(`Guardando ${nf0.format(Math.min(i + TANDA, filas.length))} de ${nf0.format(filas.length)}…`);
        const { data, error } = await supabase.rpc("tr_cargar_zcr1", { p_filas: filas.slice(i, i + TANDA), p_archivo: previa.archivo, p_carga: carga });
        if (error) {
          setCargando(null);
          avisar.mal(i ? `Se guardaron ${nf0.format(i)} filas y paró: ${error.message}` : error.message);
          router.refresh();
          return;
        }
        const r = (data ?? {}) as { nuevas?: number; carga?: string };
        carga = r.carga ?? carga; nuevas += Number(r.nuevas ?? 0);
      }
      setCargando(null);
      avisar.bien(`ZCR1: ${nf0.format(nuevas)} entradas nuevas de ${nf0.format(filas.length)} (${nf0.format(filas.length - nuevas)} ya estaban)`);
    }
    setPrevia(null);
    router.refresh();
  }

  const ultima = (t: Tipo) => cargas.find((c) => c.tipo === t) ?? null;

  return (
    <>
      {dialogo}{avisos}
      <section className="cabeza"><div>
        <p className="ojo">INVENTARIO · TRÁNSITOS · CARGAR</p>
        <h1>Cargar transacciones</h1>
        <p className="sub">Las de SAP. Escoges el archivo, ves lo que se leyó y solo al apretar «Cargar» se guarda.
          {" "}Para ver lo cargado y corregir lo que vino mal (cantidades en 0, una fecha), ve a <Link href="/inventario/transitos/datos">Datos</Link>.</p>
      </div></section>

      <div className="tr-tres cuatro">
        {ORDEN.map((t) => {
          const info = INFO[t], u = ultima(t);
          const sinSql = t === "mb51" && faltaSqlMb51;
          return (
            <section key={t} className={"tr-trans" + (previa?.tipo === t ? " on" : "")}>
              <div className="arriba">
                <h2>{info.nombre}</h2>
                <span className={"tr-etq " + (info.reemplaza ? "ojo" : "bien")}>{info.modo}</span>
                {t === "zltic" && entregas.length > 0 && (
                  <button type="button" className={"tr-ico fuerte tr-copia-ent" + (copiado ? " hecho" : "")} onClick={copiarEntregas}
                          title={`Copiar las ${nf0.format(entregas.length)} entregas para la MB51`} aria-label={`Copiar las ${nf0.format(entregas.length)} entregas para la MB51`}>
                    {copiado
                      ? <svg viewBox="0 0 24 24" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                      : <svg viewBox="0 0 24 24" aria-hidden><rect x="8" y="8" width="13" height="13" /><path d="M16 8V3H3v13h5" /><path d="M11 12h7M11 15h7M11 18h4" /></svg>}
                  </button>
                )}
              </div>
              <p className="que">{info.que}</p>
              <p className="ultima">
                {t === "zcr1"
                  ? <><b>{nf0.format(actuales.zcr1)}</b> entradas guardadas{actuales.ultimaZcr1 && <> · la más reciente del <b>{corto(actuales.ultimaZcr1)}</b></>}</>
                  : t === "mb51"
                    ? sinSql
                      ? <>Falta correr en Supabase el SQL <b>TR-mb51-ag40.sql</b>.</>
                      : <><b>{nf0.format(actuales.mb51 ?? 0)}</b> movimientos · <b>{nf0.format(conAg40.length)}</b> de <b>{nf0.format(entregas.length)}</b> entregas con entrada al AG40</>
                    : <><b>{nf0.format(actuales[t] ?? 0)}</b> {t === "zltic" ? <>renglones hoy · <b>{nf0.format(entregas.length)}</b> entregas</> : "registros hoy"}</>}
                <br />
                {u ? <>Última carga: {cuando(u.creado_en)} · {u.quien}</> : "Nunca se ha cargado."}
              </p>
              {t === "mb51" && !sinSql && entregas.length > 0 && (
                <div className="tr-medidor" role="img" aria-label={`${conAg40.length} de ${entregas.length} entregas con entrada al AG40`}>
                  <span style={{ width: `${Math.round((conAg40.length / entregas.length) * 100)}%` }} />
                </div>
              )}
              {puedeEditar && !sinSql && (
                <>
                  <input ref={entradas[t]} type="file" multiple accept={t === "zltic" ? ".xls,.xlsx,.xlsm,.txt" : ".xls,.xlsx,.xlsm"} onChange={(e) => escoger(t, e.target.files)} />
                  <button type="button" className={"btn" + (previa?.tipo === t ? " plano" : "")} disabled={!!leyendo || !!cargando} onClick={() => entradas[t].current?.click()}>
                    {leyendo === t ? "Leyendo…" : previa?.tipo === t ? "Agregar otra parte" : `Escoger ${info.nombre}`}
                  </button>
                </>
              )}
            </section>
          );
        })}
      </div>

      {!puedeEditar && <p className="fe-vacio">Puedes ver lo cargado, pero tu rol no puede subir archivos.</p>}

      {puedeEditar && !previa && <p className="tr-ayuda">Si SAP te la baja en partes, escógelas todas juntas (Ctrl+clic) o ve agregando: se juntan y lo repetido entra una sola vez.</p>}

      {previa && <Vista previa={previa} cargando={cargando} cargar={cargar} cancelar={() => setPrevia(null)} entregas={entregas}
                        quitarParte={(i) => armar(previa.tipo, (previa.partes as Parte<unknown>[]).filter((_, j) => j !== i))} />}

      <details className="tr-plegable">
        <summary>Historial de cargas <em>{nf0.format(cargas.length)}</em></summary>
        <div className="dentro fe-tabla">
          <table>
            <thead><tr><th>Cuándo</th><th>Transacción</th><th>Archivo</th><th className="n">Filas</th><th className="n">Nuevas</th><th>Quién</th></tr></thead>
            <tbody>
              {cargas.length === 0 && <tr><td className="nada" colSpan={6}>Todavía no hay cargas.</td></tr>}
              {cargas.map((c) => (
                <tr key={c.id}>
                  <td>{cuando(c.creado_en)}</td><td><b>{INFO[c.tipo].nombre}</b></td><td>{c.archivo ?? "—"}</td>
                  <td className="n">{nf0.format(c.filas)}</td><td className="n">{nf0.format(c.nuevas)}</td><td>{c.quien}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="tr-ayuda">Ya cargadas, revisa en <Link href="/inventario/transitos">Tránsitos</Link> y en <Link href="/inventario/transitos/zexi">Cruce ZEXI</Link>.</p>
    </>
  );
}

function Vista({ previa, cargando, cargar, cancelar, quitarParte, entregas }: { previa: Previa; cargando: string | null; cargar: () => void; cancelar: () => void; quitarParte: (i: number) => void; entregas: string[] }) {
  const { lectura } = previa;
  const n = lectura.filas.length;
  /* La ZLTIC se ve ya organizada como quedará en Tránsitos: por día, placa, entrega y posición. */
  const muestra = (previa.tipo === "zltic" ? [...previa.lectura.filas].sort(ordenTransito) : lectura.filas).slice(0, 60);
  let extra: { rot: string; val: string }[] = [];
  if (previa.tipo === "zltic") {
    const f = previa.lectura.filas;
    const fechas = f.map((x) => x.fecha_sm).filter(Boolean).sort() as string[];
    extra = [
      { rot: "Facturas", val: nf0.format(new Set(f.map((x) => x.factura)).size) },
      { rot: "Salidas", val: fechas.length ? `${dm(fechas[0])} → ${dm(fechas[fechas.length - 1])}` : "—" },
    ];
  } else if (previa.tipo === "mb51") {
    const f = previa.lectura.filas;
    const refs = new Set(f.filter((x) => x.clase === "101").map((x) => x.referencia));
    const fechas = f.map((x) => x.fecha_entrada).filter(Boolean).sort() as string[];
    extra = [
      { rot: "Entregas", val: nf0.format(new Set(f.map((x) => x.referencia)).size) },
      { rot: "Cruzan con la ZLTIC", val: `${nf0.format(entregas.filter((e) => refs.has(e)).length)} de ${nf0.format(entregas.length)}` },
      { rot: "Entradas del", val: fechas.length ? `${dm(fechas[0])} → ${dm(fechas[fechas.length - 1])}` : "—" },
    ];
  } else if (previa.tipo === "zcr1") {
    const f = previa.lectura.filas;
    const fechas = f.map((x) => x.f_entrada).filter(Boolean).sort() as string[];
    extra = [{ rot: "Entradas del", val: fechas.length ? `${dm(fechas[0])} → ${dm(fechas[fechas.length - 1])}` : "—" }];
  } else {
    extra = [{ rot: "Total", val: nf0.format(previa.lectura.filas.reduce((a, x) => a + x.total, 0)) }];
  }
  return (
    <section className="tr-previa" aria-label="Lo que se leyó">
      <div className="cab">
        <div>
          <h2>{INFO[previa.tipo].nombre} · lo que se leyó</h2>
          <p>{previa.partes.length === 1 ? previa.partes[0].archivo : `${previa.partes.length} partes juntas`}{lectura.fechaArchivo && <> · generado el {corto(lectura.fechaArchivo)}</>}</p>
        </div>
        <div className="tr-cifras">
          <div>Filas<b>{nf0.format(n)}</b></div>
          {extra.map((e) => <div key={e.rot}>{e.rot}<b>{e.val}</b></div>)}
          {previa.repetidas > 0 && <div>Repetidas entre partes<b>{nf0.format(previa.repetidas)}</b></div>}
          {lectura.descartadas > 0 && <div className="mal">Descartadas<b>{nf0.format(lectura.descartadas)}</b></div>}
        </div>
      </div>
      {previa.partes.length > 1 && (
        <ul className="tr-partes" aria-label="Partes">
          {previa.partes.map((pt, i) => (
            <li key={pt.archivo + i}>
              <b>{pt.archivo}</b>
              <span>{nf0.format(pt.lectura.filas.length)} {previa.tipo === "zexi" ? "materiales" : previa.tipo === "zcr1" ? "entradas" : previa.tipo === "mb51" ? "movimientos" : "renglones"}</span>
              <button type="button" className="tr-mini" disabled={!!cargando} onClick={() => quitarParte(i)} aria-label={`Quitar ${pt.archivo}`}>Quitar</button>
            </li>
          ))}
        </ul>
      )}
      {lectura.aviso && <p className="aviso">{lectura.aviso}</p>}
      {n > 0 && (
        <div className="fe-tabla">
          <table>
            {previa.tipo === "zltic" && (
              <>
                <thead><tr><th>Fecha S.M.</th><th>Placa</th><th>Entrega</th><th className="n">Pos</th><th>Factura</th><th>Material</th><th>Descripción</th><th>Origen</th><th className="n">Cantidad</th><th>UMB</th></tr></thead>
                <tbody>{(muestra as FilaZltic[]).map((f, i) => (
                  <tr key={i}><td>{corto(f.fecha_sm)}</td><td><b>{f.placa}</b></td><td>{f.entrega}</td><td className="n">{posNum(f.pos)}</td><td>{f.factura}</td><td><b>{f.material}</b></td><td>{f.descripcion}</td><td>{f.alm_origen}</td><td className="n">{nf0.format(f.cantidad)}</td><td>{f.umb}</td></tr>
                ))}</tbody>
              </>
            )}
            {previa.tipo === "zcr1" && (
              <>
                <thead><tr><th>Placa</th><th>F. entrada</th><th>H. entrada</th><th>Documento</th><th className="n">Caj ent</th><th>F. salida</th><th>Documento 2</th><th>No entrada</th><th>Supervisor</th></tr></thead>
                <tbody>{(muestra as FilaZcr1[]).map((f, i) => (
                  <tr key={i}><td><b>{f.placa}</b></td><td>{corto(f.f_entrada)}</td><td>{f.h_entrada?.slice(0, 5)}</td><td>{f.documento}</td><td className="n">{f.caj_ent == null ? "" : nf0.format(f.caj_ent)}</td><td>{corto(f.f_salida)}</td><td>{f.documento2}</td><td>{f.no_entrada}</td><td>{f.supervisor}</td></tr>
                ))}</tbody>
              </>
            )}
            {previa.tipo === "mb51" && (
              <>
                <thead><tr><th>Entrega (referencia)</th><th>Material</th><th>Descripción</th><th>Mov.</th><th>Almacén</th><th className="n">Cantidad</th><th>UM</th><th>Entrada</th><th>Documento</th></tr></thead>
                <tbody>{(muestra as FilaMb51[]).map((f, i) => (
                  <tr key={i}><td><b>{f.referencia}</b></td><td><b>{f.material}</b></td><td>{f.texto}</td><td>{f.clase}</td><td>{f.almacen}</td><td className="n">{nf0.format(f.cantidad)}</td><td>{f.um}</td><td>{corto(f.fecha_entrada)} · {f.hora_entrada?.slice(0, 5)}</td><td>{f.documento}</td></tr>
                ))}</tbody>
              </>
            )}
            {previa.tipo === "zexi" && (
              <>
                <thead><tr><th>Material</th><th>Descripción</th><th>Centro</th><th>Almacén</th><th className="n">Libre</th><th className="n">Control cal.</th><th className="n">Bloqueado</th><th className="n">Total</th><th>UMB</th></tr></thead>
                <tbody>{(muestra as FilaZexi[]).map((f, i) => (
                  <tr key={i}><td><b>{f.material}</b></td><td>{f.descripcion}</td><td>{f.centro}</td><td>{f.almacen}</td><td className="n">{nf0.format(f.libre)}</td><td className="n">{nf0.format(f.control_cal)}</td><td className="n">{nf0.format(f.bloqueado)}</td><td className="n"><b>{nf0.format(f.total)}</b></td><td>{f.umb}</td></tr>
                ))}</tbody>
              </>
            )}
          </table>
        </div>
      )}
      {n > muestra.length && <p className="tr-ayuda" style={{ padding: "8px 18px 0" }}>Se muestran las primeras {muestra.length} de {nf0.format(n)}.</p>}
      <div className="pie">
        <button type="button" className="btn plano" disabled={!!cargando} onClick={cancelar}>Cancelar</button>
        <button type="button" className="btn" disabled={!n || !!cargando} onClick={cargar}>{cargando ?? `Cargar ${nf0.format(n)} ${previa.tipo === "zexi" ? "materiales" : previa.tipo === "zcr1" ? "entradas" : previa.tipo === "mb51" ? "movimientos" : "renglones"}`}</button>
      </div>
    </section>
  );
}
