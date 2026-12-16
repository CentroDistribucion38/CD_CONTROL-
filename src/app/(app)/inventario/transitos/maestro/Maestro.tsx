"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { useAvisos } from "@/components/Aviso";
import { usePedirTexto } from "@/components/PedirTexto";
import type { CausalNov, CentroTr, CorreoTr, MaterialTr, TipoNov } from "@/modulos/transitos/datos";

/**
 * TRÁNSITOS · MAESTRO. Lo que el cruce necesita y cambia poco:
 *   · Novedades — los TIPOS (Transporte, Troque, SAP…) y las CAUSALES de cada uno. Lo que sale en las listas de la tabla.
 *   · Centros   — a qué CD pertenece cada centro de origen y cuántos días de ETA tiene (de ahí sale A TIEMPO / ATRASADO).
 *   · Materiales — unidades por estiba, grupo y familia (para las estibas y el resumen).
 * Nada se borra que esté en uso: un tipo o una causal se APAGA y deja de salir en la lista, pero lo ya puesto se conserva.
 */

type Hoja = "novedades" | "correo" | "centros" | "materiales";
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function Maestro({ tipos, causales, centros, materiales, usados, puedeEditar, correo }: {
  tipos: TipoNov[]; causales: CausalNov[]; centros: CentroTr[]; materiales: MaterialTr[]; correo: CorreoTr;
  usados: Record<string, number>; puedeEditar: boolean;
}) {
  const [hoja, setHoja] = useState<Hoja>("novedades");
  return (
    <>
      <section className="cabeza"><div>
        <p className="ojo">INVENTARIO · TRÁNSITOS · MAESTRO</p>
        <h1>Maestro de tránsitos</h1>
        <p className="sub">Los tipos de novedad y sus causales, el ETA de cada centro y el maestro de materiales. Lo que cambies aquí se ve de una vez en Tránsitos.</p>
      </div></section>
      <div className="fe-barra">
        <div className="fe-pes" role="tablist" style={{ flexWrap: "wrap" }}>
          {([["novedades", "Novedades", tipos.length], ["correo", "Correo", correo.para.length + correo.cc.length], ["centros", "Centros y ETA", centros.length], ["materiales", "Materiales", materiales.length]] as [Hoja, string, number][]).map(([h, n, c]) => (
            <button key={h} type="button" role="tab" aria-selected={hoja === h} className={hoja === h ? "on" : ""} onClick={() => setHoja(h)}>{n} <em>{nf0.format(c)}</em></button>
          ))}
        </div>
      </div>
      {hoja === "novedades" && <Novedades tipos={tipos} causales={causales} usados={usados} puedeEditar={puedeEditar} />}
      {hoja === "centros" && <Centros centros={centros} puedeEditar={puedeEditar} />}
      {hoja === "materiales" && <Materiales materiales={materiales} puedeEditar={puedeEditar} />}
      {hoja === "correo" && <Correo correo={correo} puedeEditar={puedeEditar} />}
    </>
  );
}

/* ============================== NOVEDADES ============================== */
function Novedades({ tipos, causales, usados, puedeEditar }: { tipos: TipoNov[]; causales: CausalNov[]; usados: Record<string, number>; puedeEditar: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedirTexto, ventana] = usePedirTexto();
  const [nuevoTipo, setNuevoTipo] = useState("");
  const [nuevas, setNuevas] = useState<Record<string, string>>({});
  const [correoNuevo, setCorreoNuevo] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  /** La causal cuyo «Avisar a» propio se está editando (toolbox). */
  const [causalCorreo, setCausalCorreo] = useState<{ c: CausalNov; t: TipoNov } | null>(null);

  async function hacer(p: PromiseLike<{ error: { message: string } | null }>, bien: string) {
    setOcupado(true);
    const { error } = await p;
    setOcupado(false);
    if (error) { avisar.mal(error.message); return false }
    avisar.bien(bien); router.refresh(); return true;
  }
  async function crearTipo() {
    const n = nuevoTipo.trim(); if (!n) return;
    if (await hacer(supabase.from("tr_tipos").insert({ nombre: n, orden: (tipos.at(-1)?.orden ?? 0) + 10 }), `Tipo «${n}» creado`)) setNuevoTipo("");
  }
  async function crearCausal(t: TipoNov) {
    const n = (nuevas[t.id] ?? "").trim(); if (!n) return;
    const orden = Math.max(0, ...causales.filter((c) => c.tipo_id === t.id).map((c) => c.orden)) + 10;
    if (await hacer(supabase.from("tr_causales").insert({ tipo_id: t.id, nombre: n, orden }), `Causal «${n}» agregada a ${t.nombre}`)) setNuevas((x) => ({ ...x, [t.id]: "" }));
  }
  async function renombrar(tabla: "tr_tipos" | "tr_causales", id: string, actual: string) {
    const n = await pedirTexto({ titulo: `Cambiar el nombre de «${actual}»`, rotulo: "Nombre nuevo", marcador: actual, confirmar: "Cambiar" });
    if (!n || n === actual) return;
    await hacer(supabase.from(tabla).update({ nombre: n }).eq("id", id), `Ahora se llama «${n}»`);
  }
  const prender = (tabla: "tr_tipos" | "tr_causales", id: string, activo: boolean, nombre: string) =>
    hacer(supabase.from(tabla).update({ activo }).eq("id", id), activo ? `«${nombre}» vuelve a salir en la lista` : `«${nombre}» ya no sale en la lista`);

  return (
    <>
      {avisos}{ventana}
      {causalCorreo && (
        <CorreosCausal causal={causalCorreo.c} tipo={causalCorreo.t} cerrar={() => setCausalCorreo(null)}
                       guardar={(correos, texto) => hacer(supabase.from("tr_causales").update({ correos, texto: texto || null }).eq("id", causalCorreo.c.id),
                         correos.length ? `${causalCorreo.t.nombre} › ${causalCorreo.c.nombre}: tabla aparte para ${correos.length} ${correos.length === 1 ? "persona" : "personas"}` : `${causalCorreo.c.nombre} vuelve a la tabla de ${causalCorreo.t.nombre}`)} />
      )}
      <div className="tr-tipos">
        {tipos.map((t) => {
          const cs = causales.filter((c) => c.tipo_id === t.id);
          return (
            <section key={t.id} className={"tr-tipo" + (t.activo ? "" : " apagado")}>
              <div className="cab">
                <div className="nom"><h3>{t.nombre}</h3><em>{nf0.format(usados[t.id] ?? 0)} renglones con esta novedad · {nf0.format(cs.length)} {cs.length === 1 ? "causal" : "causales"}</em></div>
                {puedeEditar && <>
                  <button type="button" className="tr-mini" disabled={ocupado} onClick={() => renombrar("tr_tipos", t.id, t.nombre)}>Renombrar</button>
                  <button type="button" className="tr-mini" disabled={ocupado} onClick={() => prender("tr_tipos", t.id, !t.activo, t.nombre)}>{t.activo ? "Apagar" : "Prender"}</button>
                </>}
              </div>
              <ul>
                {cs.length === 0 && <li className="vacio">Sin causales: se puede poner el tipo solo.</li>}
                {cs.map((c) => (
                  <li key={c.id} className={c.activo ? "" : "apagado"}>
                    <span>{c.nombre}
                      {(c.correos ?? []).length > 0 && <small className="tr-causal-quien" title={(c.correos ?? []).join(", ")}>✉ {(c.correos ?? []).length === 1 ? c.correos![0].split("@")[0] : `${c.correos!.length} correos`} · tabla aparte</small>}
                    </span>
                    {puedeEditar && <button type="button" className="tr-mini" disabled={ocupado} onClick={() => setCausalCorreo({ c, t })}
                                            title="A quién va esta causal en el correo: si tiene sus propias personas, sale en su propia tabla">Avisar a</button>}
                    {puedeEditar && <>
                      <button type="button" className="tr-mini" disabled={ocupado} onClick={() => renombrar("tr_causales", c.id, c.nombre)}>Renombrar</button>
                      <button type="button" className="tr-mini" disabled={ocupado} onClick={() => prender("tr_causales", c.id, !c.activo, c.nombre)}>{c.activo ? "Apagar" : "Prender"}</button>
                    </>}
                  </li>
                ))}
              </ul>
              <div className="tr-tipo-mas">
                <TextoTipo tipo={t} puedeEditar={puedeEditar} ocupado={ocupado}
                           guardar={(texto) => hacer(supabase.from("tr_tipos").update({ texto }).eq("id", t.id), `Texto de ${t.nombre} guardado`)} />
                <div className="fila"><span>Tabla en el Resumen</span>
                  <div className="tr-seg">
                    {(["entrega", "item"] as const).map((d) => (
                      <button key={d} type="button" className={(t.detalle ?? "entrega") === d ? "on" : ""} disabled={!puedeEditar || ocupado}
                              onClick={() => (t.detalle ?? "entrega") !== d && hacer(supabase.from("tr_tipos").update({ detalle: d }).eq("id", t.id), `${t.nombre}: tabla por ${d === "item" ? "ítem" : "entrega"}`)}>
                        Por {d === "item" ? "ítem" : "entrega"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="fila"><span>Sale en el correo</span>
                  <div className="tr-seg">
                    {([true, false] as const).map((v) => (
                      <button key={String(v)} type="button" className={(t.en_correo !== false) === v ? "on" : ""} disabled={!puedeEditar || ocupado}
                              onClick={() => (t.en_correo !== false) !== v && hacer(supabase.from("tr_tipos").update({ en_correo: v }).eq("id", t.id), v ? `${t.nombre} vuelve a salir en el correo` : `${t.nombre} ya no sale en el correo`)}>
                        {v ? "Sí" : "No"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="fila arriba"><span>Avisar a</span>
                  <div className="tr-correos">
                    {(t.correos ?? []).length === 0 && <em>Nadie</em>}
                    {(t.correos ?? []).map((c) => (
                      <span key={c} className="tr-correo">{c}
                        {puedeEditar && <button type="button" aria-label={`Quitar ${c}`} disabled={ocupado}
                                                onClick={() => hacer(supabase.from("tr_tipos").update({ correos: (t.correos ?? []).filter((x) => x !== c) }).eq("id", t.id), `Quitado ${c}`)}>×</button>}
                      </span>
                    ))}
                  </div>
                </div>
                {puedeEditar && (
                  <form className="nueva" onSubmit={(e) => {
                    e.preventDefault();
                    const c = (correoNuevo[t.id] ?? "").trim();
                    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c)) { avisar.mal("Ese correo no está bien escrito."); return }
                    if ((t.correos ?? []).some((x) => x.toLowerCase() === c.toLowerCase())) { avisar.info("Ese correo ya está."); return }
                    void hacer(supabase.from("tr_tipos").update({ correos: [...(t.correos ?? []), c] }).eq("id", t.id), `${c} agregado a ${t.nombre}`).then((ok) => { if (ok) setCorreoNuevo((x) => ({ ...x, [t.id]: "" })) });
                  }}>
                    <input className="tr-campo" type="email" value={correoNuevo[t.id] ?? ""} onChange={(e) => setCorreoNuevo((x) => ({ ...x, [t.id]: e.target.value }))} placeholder="correo@ab-inbev.com" aria-label={`Nuevo correo para ${t.nombre}`} />
                    <button type="submit" className="tr-mini" disabled={ocupado || !(correoNuevo[t.id] ?? "").trim()}>Agregar correo</button>
                  </form>
                )}
              </div>
              {puedeEditar && (
                <form className="nueva" onSubmit={(e) => { e.preventDefault(); crearCausal(t) }}>
                  <input className="tr-campo" value={nuevas[t.id] ?? ""} onChange={(e) => setNuevas((x) => ({ ...x, [t.id]: e.target.value }))} placeholder="Nueva causal…" aria-label={`Nueva causal de ${t.nombre}`} />
                  <button type="submit" className="tr-mini" disabled={ocupado || !(nuevas[t.id] ?? "").trim()}>Agregar</button>
                </form>
              )}
            </section>
          );
        })}
      </div>
      {puedeEditar && (
        <form className="tr-nuevo-tipo" onSubmit={(e) => { e.preventDefault(); crearTipo() }}>
          <input className="tr-campo" value={nuevoTipo} onChange={(e) => setNuevoTipo(e.target.value)} placeholder="Nuevo tipo de novedad (p. ej. Calidad)" aria-label="Nuevo tipo de novedad" />
          <button type="submit" className="btn" disabled={ocupado || !nuevoTipo.trim()}>Crear tipo</button>
        </form>
      )}
    </>
  );
}

/* ============================== CENTROS ============================== */
type FilaCentro = CentroTr & { nueva?: boolean };
function Centros({ centros, puedeEditar }: { centros: CentroTr[]; puedeEditar: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [pedir, dialogo] = useConfirmar();
  const [avisar, avisos] = useAvisos();
  const [filas, setFilas] = useState<FilaCentro[]>(centros);
  const [q, setQ] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const original = useMemo(() => new Map(centros.map((c) => [c.centro, c])), [centros]);
  const cambiadas = filas.filter((f) => { const o = original.get(f.centro); return f.nueva || !o || o.cd !== f.cd || o.eta_dias !== f.eta_dias });
  const cds = useMemo(() => [...new Set(centros.map((c) => c.cd))].sort(), [centros]);
  const visibles = filas.filter((f) => !q.trim() || sinTilde(`${f.centro} ${f.cd}`).includes(sinTilde(q.trim())));
  const poner = (i: number, cambio: Partial<FilaCentro>) => setFilas((fs) => fs.map((f, j) => j === i ? { ...f, ...cambio } : f));

  async function guardar() {
    const malas = cambiadas.filter((f) => !f.centro.trim() || !f.cd.trim() || !Number.isFinite(f.eta_dias) || f.eta_dias < 0);
    if (malas.length) { avisar.mal("Cada centro necesita código, CD y días de ETA (0 o más)."); return }
    setOcupado(true);
    const { error } = await supabase.from("tr_centros").upsert(cambiadas.map((f) => ({ centro: f.centro.trim(), cd: f.cd.trim(), eta_dias: Math.round(f.eta_dias) })));
    setOcupado(false);
    if (error) { avisar.mal(error.message); return }
    avisar.bien(`${nf0.format(cambiadas.length)} centro${cambiadas.length === 1 ? "" : "s"} guardado${cambiadas.length === 1 ? "" : "s"}`);
    setFilas((fs) => fs.map((f) => ({ ...f, nueva: false })));
    router.refresh();
  }
  async function borrar(f: FilaCentro) {
    if (f.nueva) { setFilas((fs) => fs.filter((x) => x !== f)); return }
    if (!await pedir({ titulo: `Quitar el centro ${f.centro}`, dice: "Los tránsitos de ese centro quedarán «SIN ETA» hasta que lo vuelvas a crear.", confirmar: "Quitar", peligro: true })) return;
    const { error } = await supabase.from("tr_centros").delete().eq("centro", f.centro);
    if (error) { avisar.mal(error.message); return }
    setFilas((fs) => fs.filter((x) => x.centro !== f.centro));
    avisar.bien(`Centro ${f.centro} quitado`); router.refresh();
  }

  return (
    <>
      {dialogo}{avisos}
      <div className="fe-barra">
        <label className="fe-busca"><span className="sr">Buscar centro</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Centro o CD…" /></label>
        {puedeEditar && <button type="button" className="btn plano" onClick={() => { setQ(""); setFilas((fs) => [{ centro: "", cd: cds[0] ?? "", eta_dias: 1, nueva: true }, ...fs]) }}>Agregar centro</button>}
      </div>
      <div className="tr-caja fe-tabla tr-maestro-tabla">
        <datalist id="tr-cds">{cds.map((c) => <option key={c} value={c} />)}</datalist>
        <table style={{ minWidth: 520 }}>
          <thead><tr><th>Centro de origen</th><th>Ciudad / CD</th><th className="n">ETA (días)</th>{puedeEditar && <th />}</tr></thead>
          <tbody>
            {visibles.length === 0 && <tr><td className="nada" colSpan={4}>Nada con esa búsqueda.</td></tr>}
            {visibles.map((f) => {
              const i = filas.indexOf(f);
              const o = original.get(f.centro);
              const cambio = f.nueva || !o || o.cd !== f.cd || o.eta_dias !== f.eta_dias;
              return (
                <tr key={f.nueva ? `n${i}` : f.centro} className={cambio ? "cambiada" : ""}>
                  <td>{f.nueva && puedeEditar ? <input className="tr-campo" value={f.centro} onChange={(e) => poner(i, { centro: e.target.value.toUpperCase() })} placeholder="Ej. 3012" aria-label="Centro" /> : <b>{f.centro}</b>}</td>
                  <td>{puedeEditar ? <input className="tr-campo" list="tr-cds" value={f.cd} onChange={(e) => poner(i, { cd: e.target.value.toUpperCase() })} aria-label={`CD de ${f.centro}`} /> : f.cd}</td>
                  <td className="n">{puedeEditar ? <input className="tr-campo num" type="number" min={0} inputMode="numeric" value={Number.isFinite(f.eta_dias) ? f.eta_dias : ""} onChange={(e) => poner(i, { eta_dias: e.target.value === "" ? NaN : Number(e.target.value) })} aria-label={`ETA de ${f.centro}`} /> : f.eta_dias}</td>
                  {puedeEditar && <td className="n"><button type="button" className="tr-mini" onClick={() => borrar(f)}>Quitar</button></td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {puedeEditar && cambiadas.length > 0 && (
        <div className="tr-guardar-barra">
          <span>{nf0.format(cambiadas.length)} cambio{cambiadas.length === 1 ? "" : "s"} sin guardar</span>
          <button type="button" className="btn plano" disabled={ocupado} onClick={() => setFilas(centros)}>Descartar</button>
          <button type="button" className="btn" disabled={ocupado} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar"}</button>
        </div>
      )}
    </>
  );
}

/* ============================== MATERIALES ============================== */
type FilaMat = MaterialTr & { nueva?: boolean };
const PASO = 200;
function Materiales({ materiales, puedeEditar }: { materiales: MaterialTr[]; puedeEditar: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [filas, setFilas] = useState<FilaMat[]>(materiales);
  const [q, setQ] = useState("");
  const [cuantas, setCuantas] = useState(PASO);
  const [sinFactor, setSinFactor] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const original = useMemo(() => new Map(materiales.map((m) => [m.material, m])), [materiales]);
  const difiere = (f: FilaMat) => { const o = original.get(f.material); return !!f.nueva || !o || o.unidades_estiba !== f.unidades_estiba || (o.grupo ?? "") !== (f.grupo ?? "") || (o.familia ?? "") !== (f.familia ?? "") || (o.descripcion ?? "") !== (f.descripcion ?? "") };
  const cambiadas = filas.filter(difiere);
  const grupos = useMemo(() => [...new Set(materiales.map((m) => m.grupo).filter(Boolean))].sort() as string[], [materiales]);
  const familias = useMemo(() => [...new Set(materiales.map((m) => m.familia).filter(Boolean))].sort() as string[], [materiales]);
  const visibles = useMemo(() => {
    const t = sinTilde(q.trim());
    return filas.filter((f) => (f.nueva || !t || sinTilde(`${f.material} ${f.descripcion ?? ""} ${f.grupo ?? ""} ${f.familia ?? ""}`).includes(t)) && (!sinFactor || !f.unidades_estiba));
  }, [filas, q, sinFactor]);
  const poner = (f: FilaMat, cambio: Partial<FilaMat>) => setFilas((fs) => fs.map((x) => x === f ? { ...x, ...cambio } : x));
  const faltan = filas.filter((f) => !f.unidades_estiba).length;

  async function guardar() {
    if (cambiadas.some((f) => !/^\d+$/.test(f.material.trim()))) { avisar.mal("El código de material va solo con números."); return }
    setOcupado(true);
    const { error } = await supabase.from("tr_materiales").upsert(cambiadas.map((f) => ({
      material: f.material.trim(), descripcion: f.descripcion?.trim() || null, unidades_estiba: f.unidades_estiba && f.unidades_estiba > 0 ? f.unidades_estiba : null,
      grupo: f.grupo?.trim() || null, familia: f.familia?.trim() || null,
    })));
    setOcupado(false);
    if (error) { avisar.mal(error.message); return }
    avisar.bien(`${nf0.format(cambiadas.length)} material${cambiadas.length === 1 ? "" : "es"} guardado${cambiadas.length === 1 ? "" : "s"}`);
    setFilas((fs) => fs.map((f) => ({ ...f, nueva: false })));
    router.refresh();
  }

  return (
    <>
      {avisos}
      <div className="fe-barra">
        <label className="fe-busca"><span className="sr">Buscar material</span>
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setCuantas(PASO) }} placeholder="Material, descripción, grupo, familia…" /></label>
        <label className="fe-check"><input type="checkbox" checked={sinFactor} onChange={(e) => setSinFactor(e.target.checked)} /> Sin unidades por estiba ({nf0.format(faltan)})</label>
        {puedeEditar && <button type="button" className="btn plano" onClick={() => setFilas((fs) => [{ material: "", descripcion: "", unidades_estiba: null, grupo: "", familia: "", nueva: true }, ...fs])}>Agregar material</button>}
      </div>
      <div className="tr-caja fe-tabla tr-maestro-tabla">
        <datalist id="tr-grupos">{grupos.map((g) => <option key={g} value={g} />)}</datalist>
        <datalist id="tr-familias">{familias.map((g) => <option key={g} value={g} />)}</datalist>
        <table style={{ minWidth: 820 }}>
          <thead><tr><th>Material</th><th>Descripción</th><th className="n">Unid. por estiba</th><th>Grupo</th><th>Familia</th></tr></thead>
          <tbody>
            {visibles.length === 0 && <tr><td className="nada" colSpan={5}>Nada con esa búsqueda.</td></tr>}
            {visibles.slice(0, cuantas).map((f, i) => (
              <tr key={f.nueva ? `n${i}` : f.material} className={difiere(f) ? "cambiada" : ""}>
                <td>{f.nueva && puedeEditar ? <input className="tr-campo" value={f.material} inputMode="numeric" onChange={(e) => poner(f, { material: e.target.value.replace(/\D/g, "") })} placeholder="Código" aria-label="Material" style={{ maxWidth: 120 }} /> : <b>{f.material}</b>}</td>
                <td>{puedeEditar ? <input className="tr-campo" value={f.descripcion ?? ""} onChange={(e) => poner(f, { descripcion: e.target.value })} aria-label={`Descripción de ${f.material}`} /> : f.descripcion}</td>
                <td className="n">{puedeEditar
                  ? <input className="tr-campo num" type="number" min={0} step="any" value={f.unidades_estiba ?? ""} onChange={(e) => poner(f, { unidades_estiba: e.target.value === "" ? null : Number(e.target.value) })} aria-label={`Unidades por estiba de ${f.material}`} />
                  : f.unidades_estiba == null ? "—" : nf0.format(f.unidades_estiba)}</td>
                <td>{puedeEditar ? <input className="tr-campo" list="tr-grupos" value={f.grupo ?? ""} onChange={(e) => poner(f, { grupo: e.target.value })} aria-label={`Grupo de ${f.material}`} /> : f.grupo}</td>
                <td>{puedeEditar ? <input className="tr-campo" list="tr-familias" value={f.familia ?? ""} onChange={(e) => poner(f, { familia: e.target.value })} aria-label={`Familia de ${f.material}`} /> : f.familia}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {visibles.length > cuantas && <div className="tr-mas"><button type="button" className="btn plano" onClick={() => setCuantas((c) => c + PASO)}>Ver más ({nf0.format(visibles.length - cuantas)})</button></div>}
      </div>
      {puedeEditar && cambiadas.length > 0 && (
        <div className="tr-guardar-barra">
          <span>{nf0.format(cambiadas.length)} cambio{cambiadas.length === 1 ? "" : "s"} sin guardar</span>
          <button type="button" className="btn plano" disabled={ocupado} onClick={() => setFilas(materiales)}>Descartar</button>
          <button type="button" className="btn" disabled={ocupado} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar"}</button>
        </div>
      )}
    </>
  );
}

/* ============================== EL TEXTO DE CADA TIPO EN EL CORREO ============================== */
function TextoTipo({ tipo, puedeEditar, ocupado, guardar }: { tipo: TipoNov; puedeEditar: boolean; ocupado: boolean; guardar: (t: string) => Promise<boolean> }) {
  const [v, setV] = useState(tipo.texto ?? "");
  const cambio = v.trim() !== (tipo.texto ?? "").trim();
  return (
    <div className="fila arriba"><span>Texto en el correo</span>
      {puedeEditar ? (
        <div className="tr-texto-tipo">
          <textarea className="tr-campo" rows={2} value={v} onChange={(e) => setV(e.target.value)} placeholder="Ej. @Nombre Apellido favor confirmar…" aria-label={`Texto del correo para ${tipo.nombre}`} />
          {cambio && <button type="button" className="tr-mini" disabled={ocupado} onClick={() => guardar(v.trim())}>Guardar texto</button>}
        </div>
      ) : <em>{tipo.texto || "Sin texto"}</em>}
    </div>
  );
}

/* ============================== EL CORREO (Para, CC, saludo, texto del PT) ============================== */
function Correo({ correo, puedeEditar }: { correo: CorreoTr; puedeEditar: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [c, setC] = useState<CorreoTr>(correo);
  type Campo = "para" | "cc" | "correos_pt" | "para_zexi" | "cc_zexi";
  const [nuevo, setNuevo] = useState<Record<Campo, string>>({ para: "", cc: "", correos_pt: "", para_zexi: "", cc_zexi: "" });
  const [ocupado, setOcupado] = useState(false);
  const cambio = JSON.stringify(c) !== JSON.stringify(correo);
  const valido = (t: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t);
  function agregar(campo: Campo) {
    const lista = nuevo[campo].split(/[;,\s]+/).map((x) => x.trim()).filter(Boolean);
    const malos = lista.filter((x) => !valido(x));
    if (malos.length) { avisar.mal(`No está bien escrito: ${malos.join(", ")}`); return }
    /* Para y CC no se repiten entre sí; «Avisar a» del producto en tránsito es otra lista (puede repetir a alguien del Para). */
    const ya = new Set((campo === "correos_pt" ? c.correos_pt : campo === "para_zexi" || campo === "cc_zexi" ? [...c.para_zexi, ...c.cc_zexi] : [...c.para, ...c.cc]).map((x) => x.toLowerCase()));
    setC((x) => ({ ...x, [campo]: [...x[campo], ...lista.filter((m) => !ya.has(m.toLowerCase()))] }));
    setNuevo((x) => ({ ...x, [campo]: "" }));
  }
  /* El semáforo: rojo siempre después del ámbar. */
  const semMal = !(c.ag40_alerta_h > 0) || !(c.ag40_rojo_h > c.ag40_alerta_h);
  async function guardar() {
    if (semMal) { avisar.mal("En el semáforo del AG40, el rojo tiene que ser más horas que el ámbar."); return }
    setOcupado(true);
    let { error } = await supabase.from("tr_correo").upsert({ id: 1, ...c });
    /* Si todavía no se corrió el SQL de la MB51, se guarda lo demás y se avisa del semáforo. */
    let sinSemaforo = false;
    if (error && /ag40_/.test(error.message)) {
      const { ag40_alerta_h: _a, ag40_rojo_h: _r, ...resto } = c;
      void _a; void _r;
      ({ error } = await supabase.from("tr_correo").upsert({ id: 1, ...resto }));
      sinSemaforo = !error;
    }
    setOcupado(false);
    if (error) { avisar.mal(/tr_correo/.test(error.message) ? "Falta correr en Supabase el SQL 2026-12-transitos-correo.sql." : error.message); return }
    if (sinSemaforo) avisar.info("Correo guardado. El semáforo del AG40 se guarda cuando se corra el SQL TR-mb51-ag40.sql.");
    else avisar.bien("Correo guardado");
    router.refresh();
  }
  const lista = (campo: Campo, titulo: string, ayuda?: string) => (
    <section className="tr-caja tr-correo-caja">
      <h3>{titulo} <em>{c[campo].length}</em></h3>
      {ayuda && <p className="tr-ayuda">{ayuda}</p>}
      <div className="tr-correos">
        {c[campo].length === 0 && <em>Nadie</em>}
        {c[campo].map((m) => (
          <span key={m} className="tr-correo">{m}
            {puedeEditar && <button type="button" aria-label={`Quitar ${m}`} onClick={() => setC((x) => ({ ...x, [campo]: x[campo].filter((y) => y !== m) }))}>×</button>}
          </span>
        ))}
      </div>
      {puedeEditar && (
        <form className="nueva" onSubmit={(e) => { e.preventDefault(); agregar(campo) }}>
          <input className="tr-campo" value={nuevo[campo]} onChange={(e) => setNuevo((x) => ({ ...x, [campo]: e.target.value }))} placeholder="correo@ab-inbev.com (puedes pegar varios separados por ;)" aria-label={`Agregar a ${titulo}`} />
          <button type="submit" className="tr-mini" disabled={!nuevo[campo].trim()}>Agregar</button>
        </form>
      )}
    </section>
  );
  return (
    <>
      {avisos}
      <p className="tr-ayuda">A quién va el correo de «Tránsitos abiertos» (el ícono del sobre en el Resumen lo abre con esta gente) y el saludo. El texto de cada sección se pone en Novedades, en la tarjeta de cada tipo.</p>
      <div className="tr-correo-dos">
        {lista("para", "Para")}
        {lista("cc", "CC")}
      </div>
      <section className="tr-caja tr-correo-caja">
        <label className="tr-correo-campo"><span>Saludo</span>
          <input className="tr-campo" value={c.saludo} disabled={!puedeEditar} onChange={(e) => setC((x) => ({ ...x, saludo: e.target.value }))} /></label>
        <label className="tr-correo-campo"><span>Texto del producto en tránsito</span>
          <input className="tr-campo" value={c.texto_pt} disabled={!puedeEditar} onChange={(e) => setC((x) => ({ ...x, texto_pt: e.target.value }))} /></label>
      </section>
      {lista("correos_pt", "Avisar a · producto en tránsito", "A quién se le asigna la tabla de producto en tránsito: salen con su @ antes del texto (como en cada novedad) y se suman al Para.")}
      <h3 className="tr-correo-2">2.º correo · Relación de inventario ZLTIC contra AG40</h3>
      <p className="tr-ayuda">El ícono del sobre con el 2 en el Resumen abre este correo con esta gente y deja copiada la relación del cruce ZEXI.</p>
      <div className="tr-correo-dos">
        {lista("para_zexi", "Para")}
        {lista("cc_zexi", "CC")}
      </div>
      <section className="tr-caja tr-correo-caja">
        <label className="tr-correo-campo"><span>Texto de la relación (se le agrega solo «, sin novedades» o «, con N novedades»)</span>
          <input className="tr-campo" value={c.texto_zexi} disabled={!puedeEditar} onChange={(e) => setC((x) => ({ ...x, texto_zexi: e.target.value }))} /></label>
      </section>
      <h3 className="tr-correo-2">Tiempo en AG40 · semáforo</h3>
      <p className="tr-ayuda">Cuánto lleva cada entrega desde que entró al AG40 (la MB51 que se sube en Cargar). Sale en Tránsitos, en las tablas del correo y en el Excel con este color.</p>
      <section className="tr-caja tr-correo-caja">
        <div className="tr-semaforo">
          <label>Ámbar desde (horas)
            <input className="tr-campo" type="number" min={1} step={1} inputMode="numeric" value={c.ag40_alerta_h || ""} disabled={!puedeEditar}
                   onChange={(e) => setC((x) => ({ ...x, ag40_alerta_h: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} /></label>
          <label>Rojo desde (horas)
            <input className="tr-campo" type="number" min={1} step={1} inputMode="numeric" value={c.ag40_rojo_h || ""} disabled={!puedeEditar}
                   onChange={(e) => setC((x) => ({ ...x, ag40_rojo_h: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} /></label>
          {semMal
            ? <p className="tr-ayuda" style={{ color: "var(--fe-mal)", margin: 0 }}>El rojo tiene que ser más horas que el ámbar.</p>
            : (
              <div className="vista" aria-label="Así se verá">
                <span className="tr-etq bien">Menos de {c.ag40_alerta_h} h</span>
                <span className="tr-etq ojo">De {c.ag40_alerta_h} a {c.ag40_rojo_h} h</span>
                <span className="tr-etq mal">Más de {c.ag40_rojo_h} h</span>
              </div>
            )}
        </div>
      </section>
      {puedeEditar && cambio && (
        <div className="tr-guardar-barra">
          <span>Cambios sin guardar en el correo</span>
          <button type="button" className="btn plano" disabled={ocupado} onClick={() => setC(correo)}>Descartar</button>
          <button type="button" className="btn" disabled={ocupado} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar"}</button>
        </div>
      )}
    </>
  );
}

/**
 * «AVISAR A» DE UNA CAUSAL (toolbox). «Maquila es con Frideth»: si una causal tiene sus propias personas, sus renglones
 * salen en el correo en su PROPIA tabla («REVISIÓN · MAQUILA») dirigida a ellas, y el resto del tipo sigue con las del
 * tipo. Sin personas, la causal vuelve a la tabla de su tipo. El texto es opcional: si se deja vacío, se usa el del
 * tipo sin sus @menciones.
 */
function CorreosCausal({ causal, tipo, cerrar, guardar }: {
  causal: CausalNov; tipo: TipoNov; cerrar: () => void;
  guardar: (correos: string[], texto: string) => Promise<boolean>;
}) {
  const [correos, setCorreos] = useState<string[]>(causal.correos ?? []);
  const [nuevo, setNuevo] = useState("");
  const [texto, setTexto] = useState(causal.texto ?? "");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [cerrar]);
  function agregar() {
    const lista = nuevo.split(/[;,\s]+/).map((x) => x.trim()).filter(Boolean);
    if (!lista.length) return;
    const malos = lista.filter((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    if (malos.length) { setError(`No está bien escrito: ${malos.join(", ")}`); return }
    const ya = new Set(correos.map((x) => x.toLowerCase()));
    setCorreos([...correos, ...lista.filter((x) => !ya.has(x.toLowerCase()))]);
    setNuevo(""); setError(null);
  }
  async function listo() {
    setGuardando(true);
    const ok = await guardar(correos, texto.trim());
    setGuardando(false);
    if (ok) cerrar();
  }
  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="tr-cc-titulo" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="cf-caja tr-toolbox">
        <p className="tr-tb-ojo">{tipo.nombre.toUpperCase()} › {causal.nombre.toUpperCase()}</p>
        <h2 id="tr-cc-titulo">Avisar a</h2>
        <p className="tr-cc-ayuda">Con personas aquí, los renglones de <b>{causal.nombre}</b> salen en el correo en su <b>propia tabla</b> («{tipo.nombre.toUpperCase()} · {causal.nombre.toUpperCase()}») dirigida a ellas, y van al Para. Sin nadie, siguen en la tabla de {tipo.nombre}.</p>
        <form onSubmit={(e) => { e.preventDefault(); if (nuevo.trim()) agregar(); else void listo() }}>
          <div className="tr-tb-campo"><span>Correos</span>
            <div className="tr-correos">
              {correos.length === 0 && <em>Nadie · va con {tipo.nombre}</em>}
              {correos.map((c) => <span key={c} className="tr-correo">{c}<button type="button" aria-label={`Quitar ${c}`} onClick={() => setCorreos(correos.filter((x) => x !== c))}>×</button></span>)}
            </div>
          </div>
          <div className="tr-tb-dos" style={{ gridTemplateColumns: "1fr auto" }}>
            <input className="tr-campo" type="text" value={nuevo} onChange={(e) => setNuevo(e.target.value)} placeholder="frideth.garcia@ab-inbev.com" aria-label="Correo nuevo" />
            <button type="button" className="tr-mini" onClick={agregar} disabled={!nuevo.trim()}>Agregar</button>
          </div>
          {error && <p className="tr-cc-mal" role="alert">{error}</p>}
          <label className="tr-tb-campo"><span>Texto en el correo (opcional)</span>
            <textarea className="tr-campo" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)}
                      placeholder={`Si lo dejas vacío: el de ${tipo.nombre} sin sus @menciones. Las personas de arriba se ponen solas con su @.`} />
          </label>
          <div className="cf-botones">
            <button type="button" className="cf-btn plano" onClick={cerrar}>Cancelar</button>
            <button type="submit" className="cf-btn" disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
