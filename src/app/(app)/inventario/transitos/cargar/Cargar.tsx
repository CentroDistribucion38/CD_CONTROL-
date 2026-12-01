"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { useAvisos } from "@/components/Aviso";
import { leerZcr1, leerZexi, leerZltic, type FilaZcr1, type FilaZexi, type FilaZltic, type Lectura } from "@/modulos/transitos/leer";
import type { CargaTr } from "@/modulos/transitos/datos";
import { ordenTransito, posNum } from "@/modulos/transitos/orden";

/**
 * TRÁNSITOS · CARGAR LAS TRES TRANSACCIONES.
 *
 *   ZLTIC  — los tránsitos de hoy. REEMPLAZA la de ayer (las novedades no se pierden: van por entrega + posición).
 *   ZCR1   — las entradas de portería. SE ACUMULA: lo que ya estaba no entra dos veces.
 *   ZEXI   — el stock del almacén de tránsito. REEMPLAZA.
 *
 * Igual que en casco › Registrar: se escoge el archivo, se VE lo que se leyó, y solo al apretar «Cargar» se guarda.
 */

type Tipo = "zltic" | "zcr1" | "zexi";
type Previa =
  | { tipo: "zltic"; archivo: string; lectura: Lectura<FilaZltic> }
  | { tipo: "zcr1"; archivo: string; lectura: Lectura<FilaZcr1> }
  | { tipo: "zexi"; archivo: string; lectura: Lectura<FilaZexi> };

const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const cuando = (ts: string) => new Date(ts).toLocaleString("es-CO", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const corto = (iso: string | null) => iso ? new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const dm = (iso: string) => new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "short" });
const TANDA = 2000;

const INFO: Record<Tipo, { nombre: string; modo: string; reemplaza: boolean; que: string }> = {
  zltic: { nombre: "ZLTIC", modo: "Reemplaza", reemplaza: true, que: "Listado de tránsitos intercompañías, tal como baja de SAP (.XLS). La de hoy reemplaza la de ayer; las novedades puestas se conservan." },
  zcr1: { nombre: "ZCR1", modo: "Acumula", reemplaza: false, que: "Entradas de portería. Se va sumando: lo que ya estaba (misma entrada, documentos y placa) no entra dos veces." },
  zexi: { nombre: "ZEXI", modo: "Reemplaza", reemplaza: true, que: "Stock del almacén de tránsito por material, para el cruce contra la ZLTIC." },
};

export function Cargar({ cargas, actuales, puedeEditar }: {
  cargas: CargaTr[]; actuales: { zltic: number; zcr1: number; zexi: number; ultimaZcr1: string | null }; puedeEditar: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [pedir, dialogo] = useConfirmar();
  const [avisar, avisos] = useAvisos();
  const entradas = { zltic: useRef<HTMLInputElement>(null), zcr1: useRef<HTMLInputElement>(null), zexi: useRef<HTMLInputElement>(null) };
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [leyendo, setLeyendo] = useState<Tipo | null>(null);
  const [cargando, setCargando] = useState<string | null>(null);

  async function escoger(tipo: Tipo, archivo: File | undefined) {
    if (!archivo) return;
    setLeyendo(tipo); setPrevia(null);
    try {
      const buf = await archivo.arrayBuffer();
      /* Se deja respirar a la pantalla antes de leer: un ZCR1 de 17.000 filas tarda unos segundos. */
      await new Promise((r) => setTimeout(r, 30));
      if (tipo === "zltic") setPrevia({ tipo, archivo: archivo.name, lectura: leerZltic(buf) });
      else if (tipo === "zcr1") setPrevia({ tipo, archivo: archivo.name, lectura: leerZcr1(buf) });
      else setPrevia({ tipo, archivo: archivo.name, lectura: leerZexi(buf) });
    } catch (e) {
      avisar.mal(`No pude leer ${archivo.name}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLeyendo(null);
      const r = entradas[tipo].current; if (r) r.value = "";
    }
  }

  async function cargar() {
    if (!previa || !previa.lectura.filas.length) return;
    const n = previa.lectura.filas.length;
    const info = INFO[previa.tipo];
    const antes = actuales[previa.tipo];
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
        <p className="sub">Las tres de SAP. Escoges el archivo, ves lo que se leyó y solo al apretar «Cargar» se guarda.</p>
      </div></section>

      <div className="tr-tres">
        {(["zltic", "zcr1", "zexi"] as Tipo[]).map((t) => {
          const info = INFO[t], u = ultima(t);
          return (
            <section key={t} className={"tr-trans" + (previa?.tipo === t ? " on" : "")}>
              <div className="arriba">
                <h2>{info.nombre}</h2>
                <span className={"tr-etq " + (info.reemplaza ? "ojo" : "bien")}>{info.modo}</span>
              </div>
              <p className="que">{info.que}</p>
              <p className="ultima">
                {t === "zcr1"
                  ? <><b>{nf0.format(actuales.zcr1)}</b> entradas guardadas{actuales.ultimaZcr1 && <> · la más reciente del <b>{corto(actuales.ultimaZcr1)}</b></>}</>
                  : <><b>{nf0.format(actuales[t])}</b> {t === "zltic" ? "renglones" : "registros"} hoy</>}
                <br />
                {u ? <>Última carga: {cuando(u.creado_en)} · {u.quien}</> : "Nunca se ha cargado."}
              </p>
              {puedeEditar && (
                <>
                  <input ref={entradas[t]} type="file" accept={t === "zltic" ? ".xls,.xlsx,.xlsm,.txt" : ".xls,.xlsx,.xlsm"} onChange={(e) => escoger(t, e.target.files?.[0])} />
                  <button type="button" className={"btn" + (previa?.tipo === t ? " plano" : "")} disabled={!!leyendo || !!cargando} onClick={() => entradas[t].current?.click()}>
                    {leyendo === t ? "Leyendo…" : previa?.tipo === t ? "Escoger otro archivo" : `Escoger ${info.nombre}`}
                  </button>
                </>
              )}
            </section>
          );
        })}
      </div>

      {!puedeEditar && <p className="fe-vacio">Puedes ver lo cargado, pero tu rol no puede subir archivos.</p>}

      {previa && <Vista previa={previa} cargando={cargando} cargar={cargar} cancelar={() => setPrevia(null)} />}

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

function Vista({ previa, cargando, cargar, cancelar }: { previa: Previa; cargando: string | null; cargar: () => void; cancelar: () => void }) {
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
          <p>{previa.archivo}{lectura.fechaArchivo && <> · generado el {corto(lectura.fechaArchivo)}</>}</p>
        </div>
        <div className="tr-cifras">
          <div>Filas<b>{nf0.format(n)}</b></div>
          {extra.map((e) => <div key={e.rot}>{e.rot}<b>{e.val}</b></div>)}
          {lectura.descartadas > 0 && <div className="mal">Descartadas<b>{nf0.format(lectura.descartadas)}</b></div>}
        </div>
      </div>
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
        <button type="button" className="btn" disabled={!n || !!cargando} onClick={cargar}>{cargando ?? `Cargar ${nf0.format(n)} ${previa.tipo === "zexi" ? "materiales" : previa.tipo === "zcr1" ? "entradas" : "renglones"}`}</button>
      </div>
    </section>
  );
}
