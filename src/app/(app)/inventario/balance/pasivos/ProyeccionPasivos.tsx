"use client";

/**
 * PASIVOS · PROYECCIÓN DE BAJA (31 dic 2026). «Que nos diga qué movimientos debemos hacer de acuerdo a los almacenes …
 * así como el Cuadre SAP, que me deje copiar y pegar».
 *
 * Arriba lo principal: los movimientos para SAP, por almacén (AG22 y AG18), partidos en documentos de a 9 con
 * «Códigos» / «Cantidades» para pegar y «Hecho en SAP». Marcar «Hecho en SAP» lo DESCUENTA de la Base de ese día
 * (renglón manual negativo BAJA PROYECTADA, ver hechoProyeccion en actions.ts): así el informe y el histórico salen
 * con el pasivo real. La marca vive en la base, la ven todos; quitarla devuelve el descuento. Debajo el detalle por material (proyectado, ya de baja, saldo,
 * bloqueado BAJA de cada almacén, cuánto sale de cada uno y lo que falta). Al final, cerrado: cargar o quitar la
 * proyección y el historial.
 *
 * La proyección se sube UNA vez: el saldo se va gastando solo con las bajas reales del Casco desde «vigente desde».
 */
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import CampoFecha from "@/components/CampoFecha";
import { useConfirmar } from "@/components/Confirmar";
import type { FilaPasivo } from "@/modulos/pasivos/datos";
import { calcularProyeccion, cuentaComoBloqueado, enDocumentos, esHechoProyeccion, POSICIONES_SAP, type MovimientoProy } from "@/modulos/pasivos/proyeccion";
import type { ProyeccionPasivos as DatosProy } from "@/modulos/pasivos/proyeccion-leer";
import { leerFilasProyeccion, type MaterialProyectado } from "@/modulos/inventario/proyeccion-baja";
import { cargarProyeccion, cargasProyeccion, quitarProyeccion, type CargaProyeccion } from "../actions";
import { hechoProyeccion } from "./actions";
import { descargarPlantillaProyeccion } from "../plantilla-proyeccion";

const n = (x: number) => x ? x.toLocaleString("es-CO", { maximumFractionDigits: 0 }) : "—";
const dia = (f: string | null | undefined) => {
  if (!f) return "—";
  const [a, m, d] = f.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
};

type Alm = "AG22" | "AG18";
const cant = (f: MovimientoProy, a: Alm) => a === "AG22" ? f.mover_ag22 : f.mover_ag18;

export function ProyeccionPasivos({ filas, diaBase, datos, puedeEditar }: {
  filas: FilaPasivo[]; diaBase: string | null; datos: DatosProy; puedeEditar: boolean;
}) {
  const router = useRouter();
  const [pedir, confirmar] = useConfirmar();
  const [copiado, setCopiado] = useState<string | null>(null);
  const [marcando, iniciarMarca] = useTransition();
  const [errMarca, setErrMarca] = useState<string | null>(null);
  /* Lo ya hecho en SAP: los renglones manuales negativos de la Base de ese día, por almacén y código. */
  const hechos = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of filas) if (f.fecha === diaBase && esHechoProyeccion(f)) m.set(`${f.almacen}|${f.codigo}`, (m.get(`${f.almacen}|${f.codigo}`) ?? 0) - f.unidades);
    return m;
  }, [filas, diaBase]);
  const docHecho = (doc: MovimientoProy[], a: Alm) => doc.every((f) => hechos.has(`${a}|${f.codigo}`));
  const marcarHecho = (doc: MovimientoProy[], a: Alm, hecho: boolean) => {
    if (!diaBase || !puedeEditar) return;
    setErrMarca(null);
    iniciarMarca(async () => {
      const r = await hechoProyeccion(diaBase, a, doc.map((f) => ({ codigo: f.codigo, unidades: cant(f, a) })), !hecho);
      if (r.error) { setErrMarca(r.error); return }
      router.refresh();
    });
  };

  /* El bloqueado del día de la Base: estado BAJA, que suma y va al cuadre SAP. */
  const movs = useMemo(() => {
    if (!diaBase || !datos.materiales.length) return [];
    const bloq = filas.filter((f) => f.fecha === diaBase && cuentaComoBloqueado(f))
      .map((f) => ({ codigo: f.codigo, almacen: f.almacen, unidades: f.unidades, descripcion: f.descripcion }));
    return calcularProyeccion(datos.materiales, datos.bajas, bloq);
  }, [filas, diaBase, datos]);

  const tot = movs.reduce((t, f) => ({
    proy: t.proy + f.proyectado, ya: t.ya + f.ya_de_baja, saldo: t.saldo + f.saldo, b22: t.b22 + f.bloq_ag22, b18: t.b18 + f.bloq_ag18,
    m22: t.m22 + f.mover_ag22, m18: t.m18 + f.mover_ag18, falta: t.falta + f.falta,
  }), { proy: 0, ya: 0, saldo: 0, b22: 0, b18: 0, m22: 0, m18: 0, falta: 0 });
  const conFalta = movs.filter((f) => f.falta > 0);
  /* HL por unidad de cada código, sacado de la misma Base (v_pasivos_base: HL = unidades × HL del Maestro). */
  const hlUn = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of filas) if (!m.has(f.codigo) && f.hl != null && f.unidades) m.set(f.codigo, f.hl / f.unidades);
    return m;
  }, [filas]);
  const hl = (codigo: string, u: number) => { const k = hlUn.get(codigo); return k == null ? null : u * k };
  const h2 = (x: number | null) => x == null ? "—" : x.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const totFaltaHl = conFalta.reduce((t, f) => t + (hl(f.codigo, f.falta) ?? 0), 0);

  /* COPIAR PARA SAP, POR COLUMNA, igual que el Cuadre SAP: los códigos (columna Material) y luego las cantidades,
     uno por renglón y sin puntos de miles. */
  async function copiar(xs: MovimientoProy[], a: Alm, que: "codigos" | "cantidades", cual: string) {
    const texto = xs.map((f) => que === "codigos" ? f.codigo : String(cant(f, a))).join("\r\n");
    try { await navigator.clipboard.writeText(texto) }
    catch {
      const t = document.createElement("textarea"); t.value = texto; t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select(); try { document.execCommand("copy") } finally { t.remove() }
    }
    setCopiado(cual); window.setTimeout(() => setCopiado((c) => (c === cual ? null : c)), 2200);
  }
  const botonCopiar = (xs: MovimientoProy[], a: Alm, que: "codigos" | "cantidades", cual: string) => (
    <button type="button" className={"pp-copiar" + (copiado === cual ? " ok" : "")} onClick={() => void copiar(xs, a, que, cual)}
            title={que === "codigos" ? "Copia la columna de códigos (Material)" : "Copia la columna de cantidades"}>
      {copiado === cual ? "✓ Copiado" : (
        <><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="1.5" /><path d="M5 15V5a1 1 0 0 1 1-1h10" /></svg> {que === "codigos" ? "Códigos" : "Cantidades"}</>
      )}
    </button>
  );

  const bloqueAlm = (a: Alm) => {
    const docs = enDocumentos(movs, (f) => cant(f, a));
    const faltan = docs.filter((d) => !docHecho(d, a)).length;
    const descontado = [...hechos].filter(([k]) => k.startsWith(`${a}|`)).reduce((t, [, u]) => t + u, 0);
    const total = a === "AG22" ? tot.m22 : tot.m18;
    return (
      <section className="pp-alm" aria-label={`Movimientos en ${a}`}>
        <header className="pp-alm-cab">
          <div>
            <h3>Sacar del bloqueado · {a}</h3>
            <small>{a === "AG22" ? "Bodega 38 · primero de aquí" : "Fábrica · lo que AG22 no alcanza"}</small>
          </div>
          <span className="pp-alm-tot"><b>{n(total)}</b> un · {docs.reduce((t, d) => t + d.length, 0)} materiales</span>
          {docs.length > 0 && <span className={"pp-falta" + (faltan ? "" : " ok")}>{faltan ? `${faltan} de ${docs.length} ${docs.length === 1 ? "documento" : "documentos"} por hacer` : "✓ Todo hecho en SAP"}</span>}
          {descontado > 0 && <small className="pp-descontado">✓ {n(descontado)} un descontadas de la Base del {dia(diaBase)}: el informe ya sale sin ellas</small>}
        </header>
        {docs.length === 0 ? <p className="pp-vacio">Nada que mover en {a}.</p> : docs.map((doc, i) => {
          const k = `${a}-${i}`, hecho = docHecho(doc, a);
          return (
            <div key={k} className={"pp-doc" + (hecho ? " hecho" : "")}>
              <div className="pp-doc-bar">
                <b>Documento {i + 1}</b>
                <small>posiciones {i * POSICIONES_SAP + 1}–{i * POSICIONES_SAP + doc.length} · {doc.length} de {POSICIONES_SAP}</small>
                <span className="pp-doc-acc">
                  {botonCopiar(doc, a, "codigos", `${k}-c`)}
                  {botonCopiar(doc, a, "cantidades", `${k}-q`)}
                  <label className="pp-doc-hecho" title={hecho ? "Quitar la marca devuelve el descuento a la Base" : "Lo descuenta de la Base de ese día (y del informe)"}>
                    <input type="checkbox" checked={hecho} disabled={!puedeEditar || marcando} onChange={() => marcarHecho(doc, a, hecho)} /> Hecho en SAP
                  </label>
                </span>
              </div>
              <table className="pp-t">
                <tbody>
                  {doc.map((f) => (
                    <tr key={f.codigo}><td className="mono">{f.codigo}</td><td>{f.descripcion ?? ""}</td><td className="n">{n(cant(f, a))}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </section>
    );
  };

  return (
    <div className="pp">
      <div className="pp-cab">
        <div>
          <b>{datos.carga && datos.materiales.length ? <>Proyección vigente desde el {dia(datos.carga.desde)}</> : "Sin proyección vigente"}</b>
          <small>
            {datos.carga && datos.materiales.length
              ? <>{datos.carga.archivo ? `${datos.carga.archivo} · ` : ""}{datos.carga.cargado_nombre ? `cargó ${datos.carga.cargado_nombre} · ` : ""}bloqueado de la Base del <b>{dia(diaBase)}</b> · bajas reales del {dia(datos.carga.desde)} al {dia(diaBase)}</>
              : "Carga la plantilla (CODIGO y CANTIDAD en unidades) abajo, en «Cargar proyección»."}
          </small>
        </div>
      </div>
      {datos.error && <p className="pp-msg mal" role="alert">{datos.error}</p>}
      {errMarca && <p className="pp-msg mal" role="alert">No se pudo marcar: {errMarca}</p>}
      {datos.materiales.length > 0 && !diaBase && <p className="pp-msg mal" role="alert">No hay Base de Pasivos en estas fechas: trae el balance del día para saber de dónde sale.</p>}

      {movs.length > 0 && (<>
        <div className="pp-movs">{bloqueAlm("AG22")}{bloqueAlm("AG18")}</div>

        <div className="bal-tabla-wrap">
          <table className="bal-tabla bal-hoja pp-tabla">
            <thead>
              <tr>
                <th>Código</th><th>Descripción</th>
                <th className="r">Proyectado</th><th className="r" title="Bajas reales del Casco desde «vigente desde»">Ya de baja</th><th className="r">Saldo</th>
                <th className="r">Bloq. AG22</th><th className="r">Bloq. AG18</th>
                <th className="r">Sale AG22</th><th className="r">Sale AG18</th><th className="r">Falta</th>
              </tr>
            </thead>
            <tbody>
              {movs.map((f) => (
                <tr key={f.codigo} className={f.falta > 0 ? "pp-con-falta" : ""}>
                  <td>{f.codigo}</td><td>{f.descripcion ?? <span className="pp-gris">no está en la Base de ese día</span>}</td>
                  <td className="r">{n(f.proyectado)}</td><td className="r">{n(f.ya_de_baja)}</td><td className="r"><b>{n(f.saldo)}</b></td>
                  <td className="r">{n(f.bloq_ag22)}</td><td className="r">{n(f.bloq_ag18)}</td>
                  <td className="r"><b>{n(f.mover_ag22)}</b></td><td className="r"><b>{n(f.mover_ag18)}</b></td>
                  <td className={"r" + (f.falta > 0 ? " pp-rojo" : "")}>{n(f.falta)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>Total · {movs.length} materiales</td>
                <td className="r">{n(tot.proy)}</td><td className="r">{n(tot.ya)}</td><td className="r">{n(tot.saldo)}</td>
                <td className="r">{n(tot.b22)}</td><td className="r">{n(tot.b18)}</td>
                <td className="r">{n(tot.m22)}</td><td className="r">{n(tot.m18)}</td><td className="r">{n(tot.falta)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {conFalta.length > 0 && (
          <details className="pp-det pp-det-mal">
            <summary>{conFalta.length} {conFalta.length === 1 ? "material no alcanza" : "materiales no alcanzan"} en el bloqueado BAJA · faltan {n(tot.falta)} un · {h2(totFaltaHl)} HL</summary>
            <div className="bal-tabla-wrap pp-falta-wrap">
              <table className="bal-tabla bal-hoja pp-tabla">
                <thead>
                  <tr>
                    <th>Código</th><th>Descripción</th>
                    <th className="r">Saldo (un)</th><th className="r">Saldo (HL)</th><th className="r">Bloq. AG22</th><th className="r">Bloq. AG18</th>
                    <th className="r">Falta (un)</th><th className="r">Falta (HL)</th>
                  </tr>
                </thead>
                <tbody>
                  {conFalta.map((f) => (
                    <tr key={f.codigo}>
                      <td>{f.codigo}</td><td>{f.descripcion ?? ""}</td>
                      <td className="r">{n(f.saldo)}</td><td className="r">{h2(hl(f.codigo, f.saldo))}</td><td className="r">{n(f.bloq_ag22)}</td><td className="r">{n(f.bloq_ag18)}</td>
                      <td className="r pp-rojo">{n(f.falta)}</td><td className="r pp-rojo">{h2(hl(f.codigo, f.falta))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>Total · {conFalta.length} materiales</td>
                    <td className="r">{n(conFalta.reduce((t, f) => t + f.saldo, 0))}</td>
                    <td className="r">{h2(conFalta.reduce((t, f) => t + (hl(f.codigo, f.saldo) ?? 0), 0))}</td>
                    <td className="r">{n(conFalta.reduce((t, f) => t + f.bloq_ag22, 0))}</td>
                    <td className="r">{n(conFalta.reduce((t, f) => t + f.bloq_ag18, 0))}</td>
                    <td className="r">{n(tot.falta)}</td>
                    <td className="r">{h2(totFaltaHl)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </details>
        )}
      </>)}

      {puedeEditar && <CargarProyeccion diaBase={diaBase} hayVigente={!!datos.carga && datos.materiales.length > 0} pedir={pedir} alCambiar={() => router.refresh()} />}
      {confirmar}
    </div>
  );
}

function CargarProyeccion({ diaBase, hayVigente, pedir, alCambiar }: {
  diaBase: string | null; hayVigente: boolean; pedir: ReturnType<typeof useConfirmar>[0]; alCambiar: () => void;
}) {
  const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota" }).format(new Date());
  const [desde, setDesde] = useState(diaBase ?? hoy);
  const [leido, setLeido] = useState<{ archivo: string; materiales: MaterialProyectado[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cargas, setCargas] = useState<CargaProyeccion[] | null>(null);
  const [guardando, iniciar] = useTransition();
  const archivo = useRef<HTMLInputElement>(null);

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
      setCargas(null); alCambiar();
    });
  }
  async function quitar() {
    if (!(await pedir({ titulo: "¿Quitar la proyección?", dice: <>Desde el <b>{dia(desde)}</b> ya no hay proyección: no sale ningún movimiento. Las cargas anteriores quedan en el historial.</>, confirmar: "Quitar proyección", peligro: true }))) return;
    iniciar(async () => {
      const r = await quitarProyeccion(desde);
      if (r.error) { setError(r.error); return }
      setAviso(`Proyección quitada desde el ${dia(desde)}.`);
      setCargas(null); alCambiar();
    });
  }

  return (
    <details className="pp-det" open={!hayVigente} onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && !cargas) cargasProyeccion().then((r) => { setCargas(r.cargas); if (r.error) setError(r.error) }) }}>
      <summary>Cargar proyección</summary>
      <div className="pp-cargar">
        <label className="pp-campo"><span>Vigente desde</span>
          <CampoFecha value={desde} onChange={(e) => setDesde(e.target.value)} aria-label="Vigente desde" /></label>
        <button type="button" className="btn plano" onClick={() => archivo.current?.click()} disabled={guardando}>{leido ? leido.archivo : "Escoger Excel"}</button>
        <input ref={archivo} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void leer(f) }} />
        {leido && <span className="pp-leido">{leido.materiales.length} materiales · {n(leido.materiales.reduce((t, m) => t + m.unidades, 0))} unidades</span>}
        <button type="button" className="btn" onClick={subir} disabled={!leido || guardando || !desde}>{guardando ? "Guardando…" : "Cargar proyección"}</button>
        <span className="pp-esp" />
        <button type="button" className="pp-link" onClick={() => void descargarPlantillaProyeccion()}>Descargar plantilla</button>
        {hayVigente && <button type="button" className="pp-link mal" onClick={() => void quitar()} disabled={guardando}>Quitar desde esta fecha</button>}
      </div>
      <p className="pp-nota">Se sube una sola vez. Desde «vigente desde» las bajas reales del Casco (sorting y presorting) van gastando el saldo; no hay que volver a subirla cada día.</p>
      {aviso && <p className="pp-msg ok" role="status">{aviso}</p>}
      {error && <p className="pp-msg mal" role="alert">{error}</p>}
      {cargas && cargas.length > 0 && (
        <table className="pp-t pp-hist">
          <thead><tr><th>Vigente desde</th><th>Archivo</th><th className="n">Materiales</th><th>Cargó</th></tr></thead>
          <tbody>{cargas.map((c) => <tr key={c.desde}><td>{dia(c.desde)}</td><td>{c.archivo ?? "—"}</td><td className="n">{c.materiales || "quitada"}</td><td>{c.cargado_nombre ?? "—"}</td></tr>)}</tbody>
        </table>
      )}
    </details>
  );
}
