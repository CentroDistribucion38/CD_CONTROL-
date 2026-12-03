"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import {
  ESTADOS, PLACA_OK, RUTAS, diaHora, limpiarPlaca, teclearPlaca, verPlaca,
  type Origen, type Placa, type TipoVerif, type TipoVh, type Viaje,
} from "@/modulos/recibo/comun";
import { estadoLlegada, guardarLlegada, type FormLlegada } from "./actions";
import { BuscaCentro } from "./BuscaCentro";

/* El CD destino casi siempre es el mismo: se recuerda el último que se usó en este equipo. */
const llaveCd = (t: TipoVerif) => (t === "recibo" ? "recibo.destino" : "despacho.origen");
const cdGuardado = (t: TipoVerif) => { try { return localStorage.getItem(llaveCd(t)) || "" } catch { return "" } };
const VACIO = (t: TipoVerif, tipo: string, cd = "", estibas = 36): FormLlegada =>
  ({ tipo: t, placa: "", origen: t === "despacho" ? cd : "", documento: "", transportadora: "", tipo_vh: tipo, verificador: null, destino: t === "recibo" ? cd : "", estibas });
/** «Sider · 36 estibas» → «Sider»: el número va aparte y se puede cambiar. */
const sinNumero = (n: string) => n.replace(/\s*·\s*\d+\s*estibas?/i, "").trim() || n;

/* LOS FILTROS DE LA LISTA, en el orden del proceso. */
type Grupo = "todos" | "por_verificar" | "verificando" | "verificados" | "novedad" | "anulados";
const GRUPOS: [Grupo, string][] = [["todos", "Todos"], ["por_verificar", "Por verificar"], ["verificando", "Verificando"], ["verificados", "Verificados"], ["novedad", "Con novedad"], ["anulados", "Anulados"]];
const grupoDe = (v: Viaje): Grupo => v.estado === "anulado" ? "anulados" : v.estado === "por_verificar" ? "por_verificar" : v.estado === "verificando" ? "verificando" : v.novedades ? "novedad" : "verificados";

export function Llegadas({ tipo: tv, viajes, dias, origenes, tipos, placas, gente, puedeEditar }: {
  tipo: TipoVerif; viajes: Viaje[]; dias: number; origenes: Origen[]; tipos: TipoVh[]; placas: Placa[];
  gente: { id: string; nombre: string }[]; puedeEditar: boolean;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const [pend, start] = useTransition();
  const tipoBase = [...tipos].sort((a, b) => a.orden - b.orden).find((t) => t.activo)?.clave ?? "sider";
  const estibasDe = (clave: string) => 4 * (tipos.find((t) => t.clave === clave)?.columnas ?? 9);
  const nuevo = (cd = "") => VACIO(tv, tipoBase, cd, estibasDe(tipoBase));
  const [f, setF] = useState<FormLlegada>(() => nuevo());
  useEffect(() => {
    const d = cdGuardado(tv);
    if (d) setF((x: FormLlegada) => (tv === "recibo" ? (x.destino ? x : { ...x, destino: d }) : (x.origen ? x : { ...x, origen: d })));
  }, [tv]);
  const poner = (c: Partial<FormLlegada>) => setF((x) => ({ ...x, ...c }));
  const conocida = placas.find((p) => p.placa === limpiarPlaca(f.placa));

  /* La placa conocida trae su tipo de vehículo y, si es distinto al del tipo, cuántas estibas le caben. */
  const cambiarPlaca = (t: string) => {
    const placa = teclearPlaca(t);
    const p = PLACA_OK.test(placa) ? placas.find((x) => x.placa === placa) : undefined;
    if (!p) { poner({ placa }); return }
    const tipo = p.tipo_vh && tipos.some((x) => x.activo && x.clave === p.tipo_vh) ? p.tipo_vh : f.tipo_vh;
    poner({ placa, tipo_vh: tipo, estibas: p.columnas ? 4 * p.columnas : estibasDe(tipo) });
  };
  /* Las estibas van de 4 en 4 (2 lados × 2 niveles); escritas a mano se suben al siguiente múltiplo de 4. */
  const estibas = f.estibas ?? estibasDe(f.tipo_vh);
  const porDefecto = estibasDe(f.tipo_vh);
  const ponerEstibas = (n: number) => poner({ estibas: Math.min(120, Math.max(4, n)) });
  const [escribe, setEscribe] = useState<string | null>(null);
  const tiposVer = tipos.filter((t) => t.activo || t.clave === f.tipo_vh).sort((a, b) => a.orden - b.orden);

  const cargar = () => start(async () => {
    const r = await guardarLlegada(f);
    if (r.error) { avisar.mal(r.error); return }
    avisar.bien(f.id ? `${verPlaca(limpiarPlaca(f.placa))} actualizado.` : `${verPlaca(limpiarPlaca(f.placa))} cargado: ya le aparece al verificador de ${tv}.`);
    const cd = (tv === "recibo" ? f.destino : f.origen) ?? "";
    try { if (cd) localStorage.setItem(llaveCd(tv), cd) } catch { /* sin almacenamiento */ }
    setF(nuevo(cd)); router.refresh();
  });
  const editar = (v: Viaje) => {
    setF({ id: v.id, tipo: tv, placa: v.placa, origen: v.origen, documento: v.documento, transportadora: v.transportadora ?? "", tipo_vh: v.tipo_vh, verificador: v.verificador, destino: v.destino ?? "", estibas: 4 * v.columnas });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const accion = async (v: Viaje, a: "anular" | "reabrir" | "eliminar") => {
    const txt = { anular: ["Anular", "Deja de salirle al verificador. Lo verificado se conserva."], reabrir: ["Volver a abrir", "El verificador podrá corregir sus estibas."], eliminar: ["Eliminar", "Se borra: fue cargado por error y no tiene nada verificado."] }[a];
    if (!(await pedir({ titulo: `¿${txt[0]} ${verPlaca(v.placa)}?`, dice: txt[1], confirmar: txt[0], peligro: a !== "reabrir" }))) return;
    start(async () => {
      const r = await estadoLlegada(v.id, a);
      if (r.error) { avisar.mal(r.error); return }
      avisar.bien(`${verPlaca(v.placa)}: ${a === "anular" ? "anulado" : a === "reabrir" ? "abierto otra vez" : "eliminado"}.`); router.refresh();
    });
  };
  const nomOrigen = (c: string) => { const o = origenes.find((x) => x.codigo === c); return o ? `${o.codigo} · ${o.nombre}` : c };

  /* Filtros de la lista: estado, texto (placa, documento, CD) y verificador. */
  const [grupo, setGrupo] = useState<Grupo>("todos");
  const [q, setQ] = useState("");
  const [quien, setQuien] = useState("");
  const nomVerif = (v: Viaje) => v.verificador_nombre || (v.verificador ? gente.find((g) => g.id === v.verificador)?.nombre : null) || null;
  const cuenta = useMemo(() => {
    const m = new Map<Grupo, number>(GRUPOS.map(([g]) => [g, 0]));
    for (const v of viajes) { m.set(grupoDe(v), (m.get(grupoDe(v)) ?? 0) + 1); if (v.estado !== "anulado") m.set("todos", (m.get("todos") ?? 0) + 1) }
    return m;
  }, [viajes]);
  const quienes = useMemo(() => {
    const m = new Map<string, string>();
    for (const v of viajes) { const n = nomVerif(v); if (v.verificador && n) m.set(v.verificador, n); else if (v.verificado_por && n) m.set(v.verificado_por, n) }
    return [...m].sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [viajes]); // eslint-disable-line react-hooks/exhaustive-deps
  const vistos = useMemo(() => {
    const t = q.trim().toUpperCase().replace(/[\s-]/g, "");
    return viajes.filter((v) => {
      if (grupo === "todos" ? v.estado === "anulado" : grupoDe(v) !== grupo) return false;
      if (quien && v.verificador !== quien && v.verificado_por !== quien) return false;
      if (!t) return true;
      const cd = tv === "recibo" ? v.origen : (v.destino ?? "");
      return v.placa.includes(t) || v.documento.includes(t) || nomOrigen(cd).toUpperCase().replace(/[\s-]/g, "").includes(t);
    });
  }, [viajes, grupo, q, quien]); // eslint-disable-line react-hooks/exhaustive-deps
  const hayFiltro = grupo !== "todos" || !!q.trim() || !!quien;
  const limpiar = () => { setGrupo("todos"); setQ(""); setQuien("") };
  const falta = !PLACA_OK.test(limpiarPlaca(f.placa)) ? "La placa son 3 letras y 3 números." : !f.origen ? "Escoge el origen." : tv === "despacho" && !f.destino ? "Escoge el destino." : !/^\d{6,12}$/.test(f.documento.replace(/\s/g, "")) ? "Escribe el documento." : null;

  return (
    <>
      {avisos}{dialogo}
      {puedeEditar && (
        <section className="rc-form" aria-label={f.id ? "Corregir camión" : "Cargar camión"}>
          <label><span className="lbl">Placa</span>
            {/* SE ESCRIBE COMPLETA, sin lista: 3 letras y 3 números. Si ya vino antes, trae solo su tipo de vehículo. */}
            <input value={f.placa} onChange={(e) => cambiarPlaca(e.target.value)} placeholder="ABC123" autoCapitalize="characters" autoComplete="off" maxLength={6} className="mono" aria-describedby="rc-placa-ayuda" />
            <span className="ayuda" id="rc-placa-ayuda">{!f.placa ? "3 letras y 3 números" : !PLACA_OK.test(f.placa) ? "faltan " + (6 - f.placa.length) + (f.placa.length < 3 ? " (letras y números)" : " números") : conocida ? "placa conocida" : "placa nueva"}</span>
          </label>
          <div><span className="lbl">CD origen</span>
            <BuscaCentro valor={f.origen} centros={origenes} etiqueta="CD origen" onCambio={(c) => poner({ origen: c })} /><span className="ayuda" /></div>
          <div><span className="lbl">CD destino</span>
            <BuscaCentro valor={f.destino ?? ""} centros={origenes} etiqueta="CD destino" onCambio={(c) => poner({ destino: c })} /><span className="ayuda" /></div>
          <label><span className="lbl">No. documento</span>
            <input value={f.documento} onChange={(e) => poner({ documento: e.target.value.replace(/\D/g, "").slice(0, 12) })} inputMode="numeric" placeholder="8921773764" className="mono" />
            <span className="ayuda" /></label>
          <div><span className="lbl">Vehículo · estibas</span>
            {/* El tipo pone el número (sider 36); si este camión es distinto se cambia aquí y la placa lo recuerda. */}
            <div className="rc-vh">
              {tiposVer.length > 1
                ? <PickVehiculo tipos={tiposVer} valor={f.tipo_vh} onCambio={(c) => poner({ tipo_vh: c, estibas: estibasDe(c) })} />
                : <span className="rc-vh-tipo">{sinNumero(tiposVer[0]?.nombre ?? "Sider")}</span>}
              <div className="rc-paso" role="group" aria-label="Estibas del camión">
                <button type="button" aria-label="4 estibas menos" disabled={estibas <= 4} onClick={() => ponerEstibas(estibas - 4)}>−</button>
                <input inputMode="numeric" aria-label="Estibas" className="mono" value={escribe ?? String(estibas)}
                  onFocus={(e) => { setEscribe(String(estibas)); e.currentTarget.select() }}
                  onChange={(e) => setEscribe(e.target.value.replace(/\D/g, "").slice(0, 3))}
                  onBlur={() => { const n = Number(escribe); if (n) ponerEstibas(Math.ceil(n / 4) * 4); setEscribe(null) }}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }} />
                <button type="button" aria-label="4 estibas más" disabled={estibas >= 120} onClick={() => ponerEstibas(estibas + 4)}>+</button>
              </div>
            </div>
            <span className="ayuda">{estibas === porDefecto ? `${estibas / 4} a lo largo · lo normal` : <>{estibas / 4} a lo largo · <button type="button" className="rc-lnk" onClick={() => ponerEstibas(porDefecto)}>volver a {porDefecto}</button></>}</span>
          </div>
          <label><span className="lbl">Verificador</span>
            <select value={f.verificador ?? ""} onChange={(e) => poner({ verificador: e.target.value || null })}>
              <option value="">Cualquiera</option>
              {gente.map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
            </select><span className="ayuda" /></label>
          <div>
            <button type="button" className="rc-btn" disabled={pend || !!falta} title={falta ?? undefined} onClick={cargar}>{pend ? "Guardando…" : f.id ? "Guardar" : "+ Cargar"}</button>
            <span className="ayuda">{f.id ? <button type="button" className="rc-lnk" onClick={() => { setF(nuevo(cdGuardado(tv))) }}>cancelar</button> : ""}</span>
          </div>
        </section>
      )}

      {/* LA LISTA: una barra (periodo · buscar · verificador), las pestañas de estado pegadas a la tabla y la tabla. */}
      <section className="rc-lista" aria-label="Camiones">
        <div className="rc-fbar">
          <div className="rc-seg" role="group" aria-label="Desde cuándo">
            {[1, 7, 30].map((d) => <button key={d} type="button" aria-pressed={dias === d} onClick={() => router.push(d === 1 ? RUTAS[tv].torre : `${RUTAS[tv].torre}?dias=${d}`)}>{d === 1 ? "Hoy" : `${d} días`}</button>)}
          </div>
          <label className="rc-buscar">
            <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <span className="sr">Buscar</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar placa, documento o CD" autoComplete="off" />
          </label>
          {quienes.length > 0 && (
            <label className="rc-quien"><small>Verificador</small>
              <select value={quien} onChange={(e) => setQuien(e.target.value)} aria-label="Verificador">
                <option value="">Todos</option>
                {quienes.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="rc-tabs" role="tablist" aria-label="Estado">
          {GRUPOS.filter(([g]) => g === "todos" || g === grupo || (cuenta.get(g) ?? 0) > 0).map(([g, t]) => (
            <button key={g} type="button" role="tab" aria-selected={grupo === g} className={"g-" + g + (grupo === g ? " on" : "")} onClick={() => setGrupo(g)}>
              {t} <b>{cuenta.get(g) ?? 0}</b>
            </button>
          ))}
          <small className="rc-cuantos">{hayFiltro ? <>{vistos.length} de {cuenta.get("todos") ?? 0} · <button type="button" className="rc-lnk" onClick={limpiar}>quitar filtros</button></> : "los abiertos salen siempre"}</small>
        </div>

      {viajes.length === 0 ? <p className="rc-vacio">No hay camiones en este rango.</p> : vistos.length === 0 ? (
        <p className="rc-vacio">Ningún camión con ese filtro. <button type="button" className="rc-lnk" onClick={limpiar}>Quitar filtros</button></p>
      ) : (
        <div className="rc-scroll">
          <table className="rc-t">
            <thead><tr><th>{tv === "recibo" ? "Llegó" : "Cargado"}</th><th>Placa</th><th>{tv === "recibo" ? "Origen" : "Destino"}</th><th>Documento</th><th>Verificador</th><th>Estado</th><th>Estibas</th><th /></tr></thead>
            <tbody>
              {vistos.map((v) => (
                <tr key={v.id} className={v.estado === "anulado" ? "off" : ""}>
                  <td>{diaHora(v.llego_en)}</td>
                  <td className="mono"><b>{verPlaca(v.placa)}</b></td>
                  <td>{nomOrigen(tv === "recibo" ? v.origen : (v.destino ?? ""))}</td>
                  <td className="mono">{v.documento}</td>
                  <td>{nomVerif(v) || "—"}</td>
                  <td><span className={"rc-e " + (v.estado === "cerrado" && v.novedades ? "mal" : v.estado)}>{v.estado === "cerrado" && v.novedades ? `Con novedad · ${v.novedades}` : ESTADOS[v.estado]}</span></td>
                  <td>{v.estibas ? `${v.estibas} / ${4 * v.columnas}` : "—"}</td>
                  <td><div className="acc">
                    <Link href={`${RUTAS[tv].base}/${v.id}`} prefetch={false}>Ver</Link>
                    {v.estibas ? <a href={`${RUTAS[tv].base}/${v.id}/imprimir`} target="_blank" rel="noopener">Imprimir</a> : null}
                    {puedeEditar && v.estado !== "anulado" && <button type="button" onClick={() => editar(v)}>Editar</button>}
                    {puedeEditar && (v.estado === "cerrado" || v.estado === "facturado") && <button type="button" onClick={() => accion(v, "reabrir")}>Reabrir</button>}
                    {puedeEditar && v.estado !== "anulado" && v.estado !== "cerrado" && v.estado !== "facturado" && (v.estibas
                      ? <button type="button" className="peligro" onClick={() => accion(v, "anular")}>Anular</button>
                      : <button type="button" className="peligro" onClick={() => accion(v, "eliminar")}>Eliminar</button>)}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </section>
    </>
  );
}

/* EL VEHÍCULO: una ventanita con los tipos agrupados por posiciones (36, 40…). Los grupos salen de los tipos
   que haya en el Maestro, no están fijos. Se cierra al tocar fuera o con Escape. */
function PickVehiculo({ tipos, valor, onCambio }: { tipos: TipoVh[]; valor: string; onCambio: (clave: string) => void }) {
  const [abre, setAbre] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abre) return;
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setAbre(false) };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAbre(false) };
    document.addEventListener("mousedown", fuera); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", esc) };
  }, [abre]);
  const actual = tipos.find((t) => t.clave === valor);
  const grupos = useMemo(() => {
    const m = new Map<number, TipoVh[]>();
    for (const t of tipos) { const a = m.get(t.columnas); a ? a.push(t) : m.set(t.columnas, [t]) }
    return [...m].sort((a, b) => a[0] - b[0]);
  }, [tipos]);
  return (
    <div className="rc-pick" ref={caja}>
      <button type="button" className={"rc-pick-b" + (abre ? " ab" : "")} aria-haspopup="dialog" aria-expanded={abre} onClick={() => setAbre(!abre)}>
        <b>{actual ? `${sinNumero(actual.nombre)} · ${4 * actual.columnas}` : "Escoge"}</b><i aria-hidden>▾</i>
      </button>
      {abre && (
        <div className="rc-pick-pop" role="dialog" aria-label="Tipo de vehículo">
          {grupos.map(([col, ts]) => (
            <div key={col}>
              <div className="rc-pick-t">{4 * col} posiciones <b>{col} a lo largo</b></div>
              <div className="rc-pick-g">
                {ts.map((t) => (
                  <button key={t.clave} type="button" aria-pressed={t.clave === valor} className={t.clave === valor ? "on" : ""}
                    onClick={() => { onCambio(t.clave); setAbre(false) }}>{sinNumero(t.nombre)}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
