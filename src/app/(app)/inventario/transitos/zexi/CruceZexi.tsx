"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import { Selector, type OpcionSel } from "@/components/Selector";
import type { CargaTr, CruceZexi as Fila, ManualTr, MaterialTr, RangoMb51 } from "@/modulos/transitos/datos";
import { explicarConMb51, explicarPorEntrega, llaveMov, unirExplicaciones, ventanaDe, type Ag40Entregas, type Explicacion, type MovDia } from "@/modulos/transitos/explicar";
import { SubirMb51 } from "./Mb51Dia";
import { MasMb51 } from "./MasMb51";

/**
 * TRÁNSITOS · CRUCE ZEXI CONTRA ZLTIC.
 *
 * Por material: lo que SAP tiene en el almacén de tránsito (ZEXI) frente a lo que suman los renglones de la ZLTIC.
 * Si cuadra, el tránsito está completo; si no, la diferencia dice cuánto sobra (ZEXI tiene más) o falta (la ZLTIC trae
 * más de lo que hay en stock). Lo que está en una sola de las dos es lo primero que hay que revisar.
 *
 * «AGREGAR MANUAL EN UN TOOLBOX»: un SKU con su cantidad que suma al tránsito (ZLTIC) o al stock (ZEXI), para lo que
 * se sabe y SAP todavía no muestra. Entra al cruce de una vez y queda en la lista del final, con quién y cuándo.
 *
 * «MB51 DEL DÍA»: los movimientos de hoy del almacén de tránsito con el rango de horas en que se bajaron la ZLTIC y la
 * ZEXI. Si un movimiento de ese rato da exactamente la diferencia, el material CUADRA (cuenta como «Cuadra») y la observación
 * dice el documento (la referencia). No cambia las cantidades: explica por qué no cuadran.
 */

type Estado = "revisar" | Fila["estado"] | "MB51" | "todos";
type Lado = "zltic" | "zexi";
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });
const nfS = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3, signDisplay: "exceptZero" });
const cuando = (ts: string) => new Date(ts).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const NOMBRE: Record<Estado, string> = { revisar: "Por revisar", DIFERENCIA: "Diferencia", "SOLO ZEXI": "Solo ZEXI", "SOLO ZLTIC": "Solo ZLTIC", MB51: "Con MB51", CUADRA: "Cuadra", todos: "Todos" };
const LADO: Record<Lado, string> = { zltic: "Tránsito (ZLTIC)", zexi: "Stock (ZEXI)" };
/** «1.234,5» / «1234.5» / «-200» → número. Como en Colombia: punto de miles y coma decimal. */
function leerNum(t: string): number | null {
  const s = t.trim().replace(/\s/g, "");
  if (!s) return null;
  const n = Number(/,/.test(s) ? s.replace(/\./g, "").replace(",", ".") : /^\-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s);
  return Number.isFinite(n) ? n : null;
}

export function CruceZexi({ filas, error, hoy, zexi, zltic, materiales, manuales, puedeEditar, mb51, ag40, cargaMb51 }: {
  filas: Fila[]; error: string | null; hoy: string; zexi: CargaTr | null; zltic: CargaTr | null;
  materiales: MaterialTr[]; manuales: ManualTr[]; puedeEditar: boolean;
  /** La MB51 del día y su rango de horas (falta = no se ha corrido el SQL). */
  mb51: { falta: boolean; movs: MovDia[]; rango: RangoMb51 | null };
  /** La ZLTIC por entrega y la MB51 de Cargar: para cuadrar POR ENTREGA, sin mirar la hora. */
  ag40?: Ag40Entregas | null;
  /** La MB51 de Cargar (a ella se le suma la «MB51 de lo que falta»). */
  cargaMb51?: CargaTr | null;
}) {
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  useEffect(() => { if (error) avisar.mal(error) }, [error, avisar]);
  const [estado, setEstado] = useState<Estado>("revisar");
  const [q, setQ] = useState("");
  const [toolbox, setToolbox] = useState<{ material: string } | null>(null);
  const [subir, setSubir] = useState(false);
  const [mas, setMas] = useState(false);

  /* LA MB51 DEL DÍA: qué movimiento (del rango de horas) explica cada diferencia. */
  const almacenes = useMemo(() => [...new Set(filas.map((f) => f.almacen).filter(Boolean) as string[])], [filas]);
  const difs = useMemo(() => filas.filter((f) => f.diferencia !== 0).map((f) => ({ material: f.material, diferencia: f.diferencia })), [filas]);
  const zexiDespues = !zexi || !zltic || zexi.creado_en >= zltic.creado_en;
  const propuesta = useMemo(() => ventanaDe(zltic?.creado_en, zexi?.creado_en, hoy), [zltic, zexi, hoy]);
  const porHora = useMemo(() => mb51.movs.length
    ? explicarConMb51(difs, mb51.movs, almacenes, mb51.rango ? { desde: mb51.rango.desde, hasta: mb51.rango.hasta } : null, zexiDespues)
    : new Map<string, Explicacion>(), [difs, mb51, almacenes, zexiDespues]);
  /* Y POR ENTREGA, sin mirar la hora: una entrega que sigue en el AG40 y la ZLTIC no trae, o que ya salió y la ZLTIC
     todavía trae. Lo que cuadra por hora manda; esto completa el resto. */
  const explica = useMemo(() => unirExplicaciones(porHora, ag40 ? explicarPorEntrega(difs, ag40, mb51.movs, almacenes) : new Map()),
    [porHora, ag40, difs, mb51.movs, almacenes]);
  const conMb51 = mb51.movs.length > 0 || [...explica.values()].some((e) => e.lineas || e.posibles);
  const cuadraMb51 = (f: Fila) => f.estado !== "CUADRA" && !!explica.get(f.material)?.cuadra;
  /* LO QUE FALTA: la ZEXI tiene MÁS que la ZLTIC y nada lo explica todavía → hay que bajar la MB51 de esos materiales. */
  const faltan = useMemo(() => filas.filter((f) => f.diferencia > 0 && !explica.get(f.material)?.cuadra)
    .map((f) => ({ material: f.material, descripcion: f.descripcion, diferencia: f.diferencia })), [filas, explica]);
  const entregasZltic = useMemo(() => new Set((ag40?.zltic ?? []).map((z) => z.entrega)), [ag40]);
  const yaGuardados = useMemo(() => new Set((ag40?.movs ?? []).map(llaveMov)), [ag40]);

  const cuenta = useMemo(() => {
    const c: Record<Estado, number> = { revisar: 0, DIFERENCIA: 0, "SOLO ZEXI": 0, "SOLO ZLTIC": 0, MB51: 0, CUADRA: 0, todos: filas.length };
    /* Lo que cuadra con la MB51 CUENTA COMO «CUADRA» (no como diferencia): «Con MB51» es solo para ver cuáles fueron. */
    for (const f of filas) { if (cuadraMb51(f)) { c.CUADRA++; c.MB51++ } else { c[f.estado]++; if (f.estado !== "CUADRA") c.revisar++ } }
    return c;
  }, [filas, explica]); // eslint-disable-line react-hooks/exhaustive-deps
  const visibles = useMemo(() => {
    const t = sinTilde(q.trim());
    return filas
      .filter((f) => estado === "todos" || (estado === "revisar" ? f.estado !== "CUADRA" && !cuadraMb51(f) : estado === "MB51" ? cuadraMb51(f) : estado === "CUADRA" ? f.estado === "CUADRA" || cuadraMb51(f) : f.estado === estado && !cuadraMb51(f)))
      .filter((f) => !t || sinTilde(`${f.material} ${f.descripcion ?? ""} ${f.grupo ?? ""} ${f.familia ?? ""}`).includes(t))
      .sort((a, b) => Math.abs(b.diferencia) - Math.abs(a.diferencia) || a.material.localeCompare(b.material));
  }, [filas, estado, q, explica]); // eslint-disable-line react-hooks/exhaustive-deps
  const tot = useMemo(() => visibles.reduce((a, f) => ({ zexi: a.zexi + f.zexi, tr: a.tr + f.transitos, dif: a.dif + f.diferencia }), { zexi: 0, tr: 0, dif: 0 }), [visibles]);
  const pct = filas.length ? Math.round((cuenta.CUADRA / filas.length) * 100) : 0;

  /* EL EXCEL, CON EL DISEÑO DE LA CASA: banda con logo y raya ámbar, Resumen con fichas, tablas con filtro y totales.
     Lo que cuadra con un movimiento de la MB51 sale «CUADRA» (el documento queda en «Referencia MB51»). */
  const [bajando, setBajando] = useState(false);
  async function exportar() {
    setBajando(true);
    try {
      const { armarLibroCruceZexi } = await import("@/modulos/transitos/libro-cruce-zexi");
      const n = (v: string | null | undefined) => v ?? "";
      const blob = await armarLibroCruceZexi({
        fuentes: [zexi ? `ZEXI del ${cuando(zexi.creado_en)}` : "sin ZEXI", zltic ? `ZLTIC del ${cuando(zltic.creado_en)}` : "sin ZLTIC",
          conMb51 && mb51.rango ? `MB51 del día ${mb51.rango.desde}–${mb51.rango.hasta}` : ""].filter(Boolean).join(" · "),
        filtro: [estado !== "todos" ? NOMBRE[estado] : "", q.trim() ? `«${q.trim()}»` : ""].filter(Boolean).join(" · "),
        filas: visibles.map((f) => {
          const e = explica.get(f.material);
          return {
            material: f.material, descripcion: n(f.descripcion), grupo: n(f.grupo), familia: n(f.familia), centro: n(f.centro), almacen: n(f.almacen), umb: n(f.umb),
            libre: f.libre, calidad: f.control_cal, bloqueado: f.bloqueado, zexi: f.zexi, manualZexi: f.manual_zexi, zltic: f.transitos, manualZltic: f.manual_zltic,
            renglones: f.renglones, facturas: f.facturas, diferencia: f.diferencia,
            estado: cuadraMb51(f) ? "CUADRA" : f.estado,
            referencia: cuadraMb51(f) && e ? e.texto : "",
          };
        }),
        manuales: manuales.map((m) => ({ material: m.material, descripcion: n(m.descripcion), lado: LADO[m.lado], cantidad: m.cantidad, observacion: n(m.observacion), quien: n(m.creado_por_nombre), cuando: m.creado_en })),
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = `cruce-zexi-${hoy}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      avisar.mal(`No se pudo armar el Excel: ${e instanceof Error ? e.message : String(e)}`);
    } finally { setBajando(false) }
  }

  async function quitarManual(m: ManualTr) {
    const ok = await pedir({
      titulo: `Quitar ${nf0.format(m.cantidad)} de ${m.material}`,
      dice: <>Deja de sumar a {LADO[m.lado]} en el cruce{m.observacion ? <> («{m.observacion}»)</> : null}.</>,
      confirmar: "Quitar", peligro: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("tr_manual").delete().eq("id", m.id);
    if (error) { avisar.mal(error.message); return }
    avisar.bien(`Quitado ${m.material}`);
    router.refresh();
  }

  if (!filas.length && !puedeEditar) {
    return (
      <>
        {avisos}
        <section className="cabeza"><div>
          <p className="ojo">INVENTARIO · TRÁNSITOS · CRUCE ZEXI</p>
          <h1>Cruce ZEXI</h1>
          <p className="sub">No hay nada que cruzar todavía: carga la ZEXI y la ZLTIC en <Link href="/inventario/transitos/cargar">Cargar</Link>.</p>
        </div></section>
      </>
    );
  }

  return (
    <>
      {avisos}{dialogo}
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · TRÁNSITOS · CRUCE ZEXI</p>
          <h1>Cruce ZEXI</h1>
          <p className="sub">
            Stock del almacén de tránsito (ZEXI) contra lo que suman los renglones de la ZLTIC, por material.
            {zexi ? ` ZEXI del ${cuando(zexi.creado_en)}` : " Falta cargar la ZEXI"}{zltic ? ` · ZLTIC del ${cuando(zltic.creado_en)}` : " · falta la ZLTIC"}
          </p>
          {mb51.rango && conMb51 && (
            <p className="sub mb-linea">
              MB51 del día: <b>{nf0.format(mb51.movs.length)}</b> movimientos · rango <b>{mb51.rango.desde} a {mb51.rango.hasta}</b>
              {mb51.rango.subido_por_nombre ? ` · ${mb51.rango.subido_por_nombre}` : ""} · {cuando(mb51.rango.subido_en)}
              {puedeEditar && <button type="button" className="tr-mini" onClick={() => setSubir(true)}>Cambiar rango</button>}
            </p>
          )}
        </div>
        <div className={"kpi" + (cuenta.revisar ? " alarma" : "")}>
          <div className="corte" />
          <div className="rot">MATERIALES QUE CUADRAN</div>
          <div className="num">{pct} %</div>
          <div className="pie">{nf0.format(cuenta.CUADRA)} de {nf0.format(filas.length)}{cuenta.MB51 ? ` (${nf0.format(cuenta.MB51)} con la MB51)` : ""} · {nf0.format(cuenta.revisar)} por revisar</div>
        </div>
      </section>

      <div className="fe-barra">
        <div className="fe-pes" role="tablist" style={{ flexWrap: "wrap" }}>
          {(["revisar", "DIFERENCIA", "SOLO ZEXI", "SOLO ZLTIC", "CUADRA", ...(conMb51 ? ["MB51"] : []), "todos"] as Estado[]).map((e) => (
            <button key={e} type="button" role="tab" aria-selected={estado === e} className={estado === e ? "on" : ""} onClick={() => setEstado(e)}>
              {NOMBRE[e]} <em>{nf0.format(cuenta[e])}</em>
            </button>
          ))}
        </div>
        <label className="fe-busca">
          <span className="sr">Buscar</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Material, descripción, grupo, familia…" />
        </label>
        {puedeEditar && !mb51.falta && <button type="button" className="btn plano" onClick={() => setSubir(true)}>{conMb51 ? "MB51 del día" : "Subir MB51 del día"}</button>}
        {puedeEditar && faltan.length > 0 && <button type="button" className="btn plano" onClick={() => setMas(true)} title="Materiales en que la ZEXI tiene más que la ZLTIC: baja su MB51 del AG40 y el cruce los explica solo">MB51 de lo que falta ({faltan.length})</button>}
        {puedeEditar && <button type="button" className="btn" onClick={() => setToolbox({ material: "" })}>＋ Agregar manual</button>}
        <button type="button" className="btn plano" onClick={exportar} disabled={bajando}>{bajando ? "Armando Excel…" : "Exportar Excel"}</button>
      </div>

      <div className="tr-caja">
        <div className="tr-tabla">
          <table style={{ minWidth: conMb51 ? 1320 : 1020 }}>
            <thead>
              <tr>
                <th>Material</th><th>Grupo · familia</th>
                <th className="n">Libre</th><th className="n">Control cal.</th><th className="n">Bloqueado</th><th className="n">ZEXI</th>
                <th className="n">ZLTIC</th><th className="n">Diferencia</th><th>Estado</th>{conMb51 && <th>Movimiento del día (MB51)</th>}{puedeEditar && <th />}
              </tr>
            </thead>
            <tbody>
              {visibles.length === 0 && <tr><td className="nada" colSpan={11}>{estado === "revisar" ? "Todo cuadra." : "Nada con esos filtros."}</td></tr>}
              {visibles.map((f) => (
                <tr key={f.material}>
                  <td><b>{f.material}</b><span className="desc">{f.descripcion}</span></td>
                  <td>{f.grupo ?? "—"}<small>{f.familia ?? ""}</small></td>
                  <td className="n">{nf0.format(f.libre)}</td>
                  <td className="n">{nf0.format(f.control_cal)}</td>
                  <td className="n">{nf0.format(f.bloqueado)}</td>
                  <td className="n"><b>{nf0.format(f.zexi)}</b> <small>{f.manual_zexi ? <span className="tr-manual">{nfS.format(f.manual_zexi)} a mano</span> : f.umb}</small></td>
                  <td className="n"><b>{nf0.format(f.transitos)}</b>
                    <small>{f.manual_zltic ? <span className="tr-manual">{nfS.format(f.manual_zltic)} a mano · </span> : null}{nf0.format(f.renglones)} {f.renglones === 1 ? "renglón" : "renglones"} · {nf0.format(f.facturas)} fact.</small></td>
                  <td className={"n tr-dif " + (f.diferencia > 0 ? "pos" : f.diferencia < 0 ? "neg" : "cero")}>{f.diferencia === 0 ? "0" : nfS.format(f.diferencia)}</td>
                  <td>{cuadraMb51(f)
                    ? <span className="tr-etq bien" title="La diferencia la explica la MB51 (ver la columna MB51)">CUADRA</span>
                    : <span className={"tr-etq " + (f.estado === "CUADRA" ? "bien" : f.estado === "DIFERENCIA" ? "mal" : "ojo")}>{f.estado}</span>}</td>
                  {conMb51 && <td className={"mb-obs" + (explica.get(f.material)?.cuadra ? " si" : "")}>
                    {(() => {
                      const e = explica.get(f.material);
                      const pista = f.diferencia > 0 && puedeEditar ? <small className="mb-pos">Baja su MB51 del AG40 con «MB51 de lo que falta».</small> : null;
                      if (!e) return f.diferencia === 0 ? "" : pista ?? "—";
                      if (e.cuadra && e.lineas) return e.lineas.map((l, i) => <span key={i} className="mb-doc">{l}</span>);
                      if (!e.cuadra && e.posibles?.length) return <>{e.movs.length || e.delDia.length ? <small>{e.texto}</small> : null}
                        <small className="mb-pos"><b>Posibles (revisar en la MB51):</b> en el AG40 sin salida y fuera de la ZLTIC</small><small className="mb-pos"> {e.posibles.map((x, i) => <span key={i}>{x}</span>)}</small></>;
                      if (!e.cuadra && pista) return <><small>{e.texto}</small>{pista}</>;
                      return e.cuadra ? e.movs.map((m, i) => <span key={i} className="mb-doc">{m.clase || "mov."} doc <b>{m.documento}</b>{m.referencia ? <> · ref {m.referencia}</> : null} · {m.hora?.slice(0, 5) ?? "sin hora"} · {nfS.format(m.cantidad)}</span>) : <small>{e.texto}</small>;
                    })()}
                  </td>}
                  {puedeEditar && <td className="n"><button type="button" className="tr-mini" onClick={() => setToolbox({ material: f.material })} title="Agregar a mano para este material">＋ Manual</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="tr-pie-tabla">
          <span><b>{nf0.format(visibles.length)}</b> materiales · ZEXI <b>{nf0.format(tot.zexi)}</b> · ZLTIC <b>{nf0.format(tot.tr)}</b> · diferencia <b>{tot.dif === 0 ? "0" : nfS.format(tot.dif)}</b></span>
          <p className="tr-ayuda">Diferencia = ZEXI − ZLTIC. Positiva: SAP tiene stock en tránsito que la ZLTIC no explica. Negativa: la ZLTIC trae más de lo que hay.
            {conMb51 ? " «Cuadra con MB51»: un movimiento del almacén de tránsito, dentro del rango de horas en que se bajaron las transacciones, da exactamente la diferencia (ej. un Z11 que recibió la entrega después de bajar la ZLTIC). También cuadra, sin mirar la hora, cuando una entrega sigue en el AG40 (101 sin Z11) y la ZLTIC no la trae, o ya salió del AG40 (Z11) y la ZLTIC todavía la trae." : ""}</p>
        </div>
      </div>

      {manuales.length > 0 && (
        <details className="tr-plegable">
          <summary>Agregado a mano <em>{nf0.format(manuales.length)}</em></summary>
          <div className="dentro fe-tabla">
            <table style={{ minWidth: 760 }}>
              <thead><tr><th>Material</th><th>Suma a</th><th className="n">Cantidad</th><th>Observación</th><th>Quién · cuándo</th>{puedeEditar && <th />}</tr></thead>
              <tbody>
                {manuales.map((m) => (
                  <tr key={m.id}>
                    <td><b>{m.material}</b><span className="desc">{m.descripcion}</span></td>
                    <td>{LADO[m.lado]}</td>
                    <td className="n"><b>{nfS.format(m.cantidad)}</b></td>
                    <td>{m.observacion ?? "—"}</td>
                    <td>{m.creado_por_nombre ?? "—"}<small>{cuando(m.creado_en)}</small></td>
                    {puedeEditar && <td className="n"><button type="button" className="tr-mini" onClick={() => quitarManual(m)}>Quitar</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {mas && <MasMb51 materiales={faltan} entregasZltic={entregasZltic} yaGuardados={yaGuardados} carga={cargaMb51 ?? null} cerrar={() => setMas(false)} avisar={avisar} listo={() => router.refresh()} />}
      {subir && <SubirMb51 hoy={hoy} almacenes={almacenes} difs={difs} zexiDespues={zexiDespues} propuesta={propuesta}
                           actual={mb51.rango ? { desde: mb51.rango.desde, hasta: mb51.rango.hasta } : null} hayMovs={mb51.movs}
                           cerrar={() => setSubir(false)} avisar={avisar} listo={() => router.refresh()} />}
      {toolbox && <Toolbox inicial={toolbox.material} filas={filas} materiales={materiales} cerrar={() => setToolbox(null)}
                           avisar={avisar} listo={() => router.refresh()} />}
    </>
  );
}

/* ============================== EL TOOLBOX ============================== */
function Toolbox({ inicial, filas, materiales, cerrar, avisar, listo }: {
  inicial: string; filas: Fila[]; materiales: MaterialTr[]; cerrar: () => void;
  avisar: { bien: (t: string) => void; mal: (t: string) => void }; listo: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [material, setMaterial] = useState(inicial);
  const [cantidad, setCantidad] = useState("");
  const [lado, setLado] = useState<Lado>("zltic");
  const [obs, setObs] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [hechos, setHechos] = useState<{ material: string; cantidad: number; lado: Lado }[]>([]);

  /* El SKU sale de una lista: lo que está en el cruce y todo el maestro de materiales (no se escribe a mano). */
  const opciones: OpcionSel[] = useMemo(() => {
    const m = new Map<string, OpcionSel>();
    for (const f of filas) m.set(f.material, { valor: f.material, codigo: f.material, etiqueta: f.descripcion ?? f.material, nota: f.estado === "CUADRA" ? undefined : f.estado });
    for (const x of materiales) if (!m.has(x.material)) m.set(x.material, { valor: x.material, codigo: x.material, etiqueta: x.descripcion ?? x.material });
    return [...m.values()].sort((a, b) => a.valor.localeCompare(b.valor));
  }, [filas, materiales]);
  const fila = filas.find((f) => f.material === material);
  const desc = fila?.descripcion ?? materiales.find((x) => x.material === material)?.descripcion ?? null;
  const n = leerNum(cantidad);

  /* Si el material tiene diferencia, se ofrece la cantidad que lo cuadra y del lado que toca. */
  const cuadrar = fila && fila.diferencia !== 0 ? { lado: (fila.diferencia > 0 ? "zltic" : "zexi") as Lado, cantidad: Math.abs(fila.diferencia) } : null;

  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [cerrar]);

  async function agregar() {
    if (!material) { avisar.mal("Escoge el material."); return }
    if (n == null || n === 0) { avisar.mal("Escribe la cantidad (puede ser negativa para restar)."); return }
    setGuardando(true);
    const { error } = await supabase.from("tr_manual").insert({ material, descripcion: desc, cantidad: n, lado, observacion: obs.trim() || null });
    setGuardando(false);
    if (error) { avisar.mal(/tr_manual/.test(error.message) ? "Falta correr en Supabase el SQL 2026-12-transitos-manual.sql." : error.message); return }
    avisar.bien(`${material}: ${nfS.format(n)} a ${LADO[lado]}`);
    setHechos((h) => [{ material, cantidad: n, lado }, ...h]);
    setMaterial(""); setCantidad(""); setObs("");
    listo();
  }

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="tr-tb-titulo" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="cf-caja tr-toolbox">
        <p className="tr-tb-ojo">CRUCE ZEXI · AGREGAR MANUAL</p>
        <h2 id="tr-tb-titulo">Agregar SKU y cantidad</h2>
        <form onSubmit={(e) => { e.preventDefault(); if (!guardando) agregar() }}>
          <label className="tr-tb-campo"><span>Material (SKU)</span>
            <Selector valor={material} onCambiar={setMaterial} opciones={opciones} vacio="Busca por código o descripción…" buscar ariaLabel="Material" />
          </label>
          {fila && (
            <p className="tr-tb-hoy">
              Hoy: ZEXI <b>{nf0.format(fila.zexi)}</b> · ZLTIC <b>{nf0.format(fila.transitos)}</b> · diferencia <b className={fila.diferencia ? "mal" : "bien"}>{fila.diferencia ? nfS.format(fila.diferencia) : "0"}</b>
              {cuadrar && <button type="button" className="tr-mini" onClick={() => { setLado(cuadrar.lado); setCantidad(String(cuadrar.cantidad).replace(".", ",")) }}>
                Cuadrar: {nf0.format(cuadrar.cantidad)} a {cuadrar.lado === "zltic" ? "ZLTIC" : "ZEXI"}</button>}
            </p>
          )}
          <div className="tr-tb-dos">
            <label className="tr-tb-campo"><span>Cantidad</span>
              <input className="tr-campo num" style={{ maxWidth: "none" }} inputMode="decimal" value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder="Ej. 2.700 o -150" aria-invalid={cantidad !== "" && n == null} />
            </label>
            <div className="tr-tb-campo"><span>Suma a</span>
              <div className="tr-tb-lado" role="radiogroup" aria-label="Suma a">
                {(["zltic", "zexi"] as Lado[]).map((l) => (
                  <button key={l} type="button" role="radio" aria-checked={lado === l} className={lado === l ? "on" : ""} onClick={() => setLado(l)}>{LADO[l]}</button>
                ))}
              </div>
            </div>
          </div>
          <label className="tr-tb-campo"><span>Observación (opcional)</span>
            <input className="tr-campo" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ej. llegó físico, SAP no lo muestra" />
          </label>
          {hechos.length > 0 && (
            <ul className="tr-tb-hechos" aria-label="Agregados ahora">
              {hechos.map((h, i) => <li key={i}><b>{h.material}</b> {nfS.format(h.cantidad)} <span>→ {LADO[h.lado]}</span></li>)}
            </ul>
          )}
          <div className="cf-botones">
            <button type="button" className="cf-btn plano" onClick={cerrar}>{hechos.length ? "Listo" : "Cancelar"}</button>
            <button type="submit" className="cf-btn" disabled={guardando || !material || n == null || n === 0}>{guardando ? "Guardando…" : "Agregar"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
