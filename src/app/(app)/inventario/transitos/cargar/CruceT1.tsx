"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { Selector } from "@/components/Selector";
import { clasificar, cruzarT1, leerT1, sumarHora, type Estado, type FilaT1, type ItemT1, type LecturaT1, type TransitoT1 } from "@/modulos/transitos/t1";

/**
 * TRÁNSITOS · CARGAR › TIEMPOS T1. Se sube el Excel de Tiempos T1 (hoja Registro) y se cruza con los tránsitos por
 * N° de ENTREGA, validando la PLACA y que la ubicación diga ATENDIDO. El sistema propone y tú confirmas:
 *   · llegó HOY y está en tránsito → «Pendiente ingreso SAP» con «VH ingresó a las HH:MM» (marcada);
 *   · llegó OTRO DÍA → tú escoges la novedad (sin marcar);
 *   · ya tiene novedad → no se toca; si la marcas, solo se le suma la hora a la observación;
 *   · lo que no cuadra (placa, ubicación, entrega repetida, posible error al digitar) → para revisar el Excel.
 * ORIGEN BARRANQUILLA va aparte: es gestión nuestra, no de transporte.
 */

type Avisar = { bien: (t: string) => void; mal: (t: string) => void };
const hoyBogota = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota" }).format(new Date());
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const dm = (iso: string | null) => (iso ? new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "short" }) : "—");

const GRUPOS: { estado: Estado; titulo: string; dice: string }[] = [
  { estado: "hoy", titulo: "Llegaron hoy → Pendiente ingreso SAP", dice: "Entraron hoy (ATENDIDO, o en una Nave descargando) y estaban en tránsito. Quedan como «Pendiente ingreso SAP» con la hora de ingreso." },
  { estado: "sin_arribar", titulo: "Estaban «Sin arribar» y ya llegaron → Pendiente ingreso SAP", dice: "Tenían Transporte · Sin arribar y el T1 dice ATENDIDO o en una Nave. Pasan a «Pendiente ingreso SAP» con la hora de ingreso y la cantidad real igual a lo facturado." },
  { estado: "otro_dia", titulo: "Llegaron otro día · tú decides la novedad", dice: "Entraron antes de hoy y siguen en tránsito. Escoge la novedad para las que marques." },
  { estado: "con_novedad", titulo: "Llegaron, pero ya tienen novedad", dice: "No se les cambia la novedad. Si las marcas, solo se les suma la hora de ingreso a la observación." },
  { estado: "ya_pendiente", titulo: "Ya estaban en Pendiente ingreso SAP", dice: "Si las marcas, se les suma la hora de ingreso a la observación (lo que ya decía se conserva)." },
  { estado: "revisar", titulo: "Revisar en el Excel", dice: "No cuadran con el T1. Corrige el Excel y vuelve a subirlo, o escoge la fila correcta cuando la entrega está repetida." },
];

async function alPortapapeles(texto: string) {
  try { await navigator.clipboard.writeText(texto); return true }
  catch {
    const t = document.createElement("textarea"); t.value = texto; t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select();
    const ok = document.execCommand("copy"); t.remove(); return ok;
  }
}

/** La tarjeta de la pantalla Cargar: escoger el T1 y abrir el cruce. */
export function TarjetaT1({ transitos, pendienteId, tipos, puedeEditar, avisar }: {
  transitos: TransitoT1[]; pendienteId: string | null; tipos: { id: string; nombre: string }[]; puedeEditar: boolean; avisar: Avisar;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [abierto, setAbierto] = useState<{ archivo: string; lectura: LecturaT1 } | null>(null);
  const entregas = useMemo(() => new Set(transitos.map((t) => t.entrega)).size, [transitos]);

  async function escoger(lista: FileList | null) {
    const a = lista?.[0];
    if (!a) return;
    setLeyendo(true);
    try {
      const buf = await a.arrayBuffer();
      await new Promise((r) => setTimeout(r, 30));
      const lectura = leerT1(buf);
      if (lectura.aviso && !lectura.filas.length) { avisar.mal(`${a.name}: ${lectura.aviso}`); return }
      setAbierto({ archivo: a.name, lectura });
    } catch (e) {
      avisar.mal(`No pude leer ${a.name}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLeyendo(false);
      if (entrada.current) entrada.current.value = "";
    }
  }

  return (
    <section className="tr-t1" aria-label="Tiempos T1">
      <div className="tr-t1-txt">
        <h2>Tiempos T1 <span className="tr-etq bien">Cruce</span></h2>
        <p>Sube el Excel de Tiempos T1 y se cruza por <b>N° de entrega</b> y <b>placa</b> con las {nf0.format(entregas)} entregas en tránsito: lo que dice <b>ATENDIDO</b> o está en una <b>NAVE</b> descargando se propone como llegado. Nada se guarda hasta que confirmes, y lo que ya tiene novedad no se cambia.</p>
      </div>
      {puedeEditar && (
        <>
          <input ref={entrada} type="file" accept=".xlsx,.xlsm,.xls" onChange={(e) => escoger(e.target.files)} />
          <button type="button" className="btn" disabled={leyendo || !entregas} onClick={() => entrada.current?.click()}>
            {leyendo ? "Leyendo el T1…" : "Escoger T1"}
          </button>
        </>
      )}
      {abierto && <CruceT1 archivo={abierto.archivo} lectura={abierto.lectura} transitos={transitos} pendienteId={pendienteId} tipos={tipos}
                            cerrar={() => setAbierto(null)} avisar={avisar} />}
    </section>
  );
}

function CruceT1({ archivo, lectura, transitos, pendienteId, tipos, cerrar, avisar }: {
  archivo: string; lectura: LecturaT1; transitos: TransitoT1[]; pendienteId: string | null; tipos: { id: string; nombre: string }[];
  cerrar: () => void; avisar: Avisar;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [pedir, dialogo] = useConfirmar();
  const caja = useRef<HTMLDivElement>(null);
  const hoy = useMemo(() => hoyBogota(), []);
  const cruce = useMemo(() => cruzarT1(transitos, lectura.filas, hoy, pendienteId), [transitos, lectura.filas, hoy, pendienteId]);
  /* La fila que escogiste para una entrega repetida en el T1. */
  const [escogida, setEscogida] = useState<Record<string, FilaT1>>({});
  const items = useMemo(() => cruce.items.map((it) => {
    const f = escogida[it.entrega];
    return f && it.motivo === "repetida" ? { ...clasificar(it, f, hoy, pendienteId), escogidaDe: it.opciones } : { ...it, escogidaDe: undefined as FilaT1[] | undefined };
  }), [cruce.items, escogida, hoy, pendienteId]);
  const [lado, setLado] = useState<"transporte" | "interna">("transporte");
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(cruce.items.filter((it) =>
    it.estado === "hoy" || it.estado === "sin_arribar" || (it.estado === "ya_pendiente" && it.posiciones.every((p) => !/VH ingres[oó]/i.test(p.observacion ?? "")))).map((it) => it.entrega)));
  const [tipoOtro, setTipoOtro] = useState(pendienteId ?? "");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    caja.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      /* Con la confirmación abierta, Escape solo la cierra a ella. */
      if (e.key === "Escape" && !guardando && document.querySelectorAll(".cf-velo").length < 2) cerrar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [cerrar, guardando]);

  const delLado = items.filter((it) => (lado === "interna") === it.interna);
  const cuenta = (interna: boolean) => items.filter((it) => it.interna === interna && it.estado !== "revisar").length;
  const revisarN = (interna: boolean) => items.filter((it) => it.interna === interna && it.estado === "revisar").length;
  const aplicables = items.filter((it) => it.estado !== "revisar" && marcadas.has(it.entrega));
  const faltaTipo = aplicables.some((it) => it.estado === "otro_dia") && !tipoOtro;

  function alternar(e: string) { setMarcadas((m) => { const n = new Set(m); if (n.has(e)) n.delete(e); else n.add(e); return n }) }
  function todasDe(lista: ItemT1[], on: boolean) { setMarcadas((m) => { const n = new Set(m); for (const it of lista) if (on) n.add(it.entrega); else n.delete(it.entrega); return n }) }

  function cambiosDe(it: ItemT1) {
    const c: { entrega: string; pos: string; tipo_id: string | null; causal_id: string | null; observacion: string }[] = [];
    for (const p of it.posiciones) {
      const observacion = sumarHora(p.observacion, it.hora);
      if (it.estado === "hoy" || it.estado === "sin_arribar") c.push({ entrega: it.entrega, pos: p.pos, tipo_id: pendienteId, causal_id: null, observacion });
      else if (it.estado === "otro_dia") c.push({ entrega: it.entrega, pos: p.pos, tipo_id: tipoOtro, causal_id: null, observacion });
      /* Con novedad: se deja tal cual el tipo y la causal; solo se suma la hora. */
      else if (p.tipo_id && observacion !== (p.observacion ?? "").trim()) c.push({ entrega: it.entrega, pos: p.pos, tipo_id: p.tipo_id, causal_id: p.causal_id, observacion });
    }
    return c;
  }

  async function aplicar() {
    if (!aplicables.length || faltaTipo) return;
    if (!pendienteId && aplicables.some((it) => it.estado === "hoy" || it.estado === "sin_arribar")) { avisar.mal("No encuentro el tipo «Pendiente ingreso SAP» en Configuración."); return }
    const cambios = aplicables.flatMap(cambiosDe);
    if (!cambios.length) { avisar.bien("No hay nada que cambiar: las marcadas ya tenían la hora."); return }
    const n = (e: Estado) => aplicables.filter((it) => it.estado === e).length;
    const ok = await pedir({
      titulo: `Guardar ${nf0.format(aplicables.length)} entregas del T1`,
      dice: <>
        {n("hoy") + n("sin_arribar") > 0 && <>{nf0.format(n("hoy") + n("sin_arribar"))} pasan a <b>Pendiente ingreso SAP</b> con la cantidad real igual a lo facturado. </>}
        {n("otro_dia") > 0 && <>{nf0.format(n("otro_dia"))} pasan a <b>{tipos.find((t) => t.id === tipoOtro)?.nombre}</b>. </>}
        {n("con_novedad") + n("ya_pendiente") > 0 && <>{nf0.format(n("con_novedad") + n("ya_pendiente"))} conservan su novedad y solo se les suma la hora. </>}
        Son {nf0.format(cambios.length)} posiciones.
      </>,
      confirmar: "Guardar",
    });
    if (!ok) return;
    setGuardando(true);
    const { error } = await supabase.rpc("tr_guardar", { p_cambios: cambios });
    if (error) { setGuardando(false); avisar.mal(error.message); return }
    /* Lo que pasa a «Pendiente ingreso SAP» ya llegó: la cantidad real es lo facturado (en Novedades ya no hay que
       ponerla una por una). */
    const reales = aplicables.filter((it) => it.estado === "hoy" || it.estado === "sin_arribar")
      .flatMap((it) => it.posiciones.filter((p) => p.cantidad != null && p.cantidad >= 0).map((p) => ({ entrega: it.entrega, pos: p.pos, cantidad: Number(p.cantidad) })));
    let fallo = 0;
    for (const r of reales) {
      const { error: e2 } = await supabase.rpc("tr_poner_real", { p_entrega: r.entrega, p_pos: r.pos, p_cantidad: r.cantidad });
      if (e2) fallo++;
    }
    setGuardando(false);
    if (fallo) avisar.mal(`${fallo} posiciones quedaron sin cantidad real (tu rol no puede ponerla o ya no tienen novedad).`);
    avisar.bien(`T1: ${nf0.format(aplicables.length)} entregas guardadas (${nf0.format(cambios.length)} posiciones)`);
    router.refresh();
    cerrar();
  }

  async function copiarRevisar() {
    const lista = items.filter((it) => it.estado === "revisar");
    const texto = lista.map((it) => `${it.entrega}\t${it.placa ?? ""}\t${it.interna ? "Barranquilla · " : ""}${it.detalle ?? ""}`).join("\r\n");
    if (await alPortapapeles(texto)) avisar.bien(`${nf0.format(lista.length)} para revisar copiadas`);
    else avisar.mal("No se pudo copiar.");
  }

  return (
    <>
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="tr-t1-titulo" onClick={(e) => { if (e.target === e.currentTarget && !guardando) cerrar() }}>
      <div className="cf-caja tr-toolbox tr-t1m" ref={caja} tabIndex={-1}>
        <p className="tr-tb-ojo">TIEMPOS T1 · CRUCE CON TRÁNSITOS</p>
        <h2 id="tr-t1-titulo">Lo que ya llegó</h2>
        <p className="tr-t1-de">{archivo} · hoja {lectura.hoja} · {nf0.format(lectura.filas.length)} ingresos con entrega{lectura.desde && <> · del {dm(lectura.desde)} al {dm(lectura.hasta)}</>}</p>
        {lectura.hasta && lectura.hasta < hoy && (
          <p className="tr-t1-ojo">El T1 llega hasta el {dm(lectura.hasta)}: lo que entró después no sale aquí. Sube el T1 de hoy para ver lo de hoy.</p>
        )}

        <div className="tr-tb-lado" role="group" aria-label="Qué ver">
          <button type="button" className={lado === "transporte" ? "on" : ""} onClick={() => setLado("transporte")}>
            Transporte · {nf0.format(cuenta(false))}{revisarN(false) > 0 && <em className="mal"> · {nf0.format(revisarN(false))} revisar</em>}
          </button>
          <button type="button" className={lado === "interna" ? "on" : ""} onClick={() => setLado("interna")}>
            Gestión interna · Barranquilla · {nf0.format(cuenta(true))}{revisarN(true) > 0 && <em className="mal"> · {nf0.format(revisarN(true))} revisar</em>}
          </button>
        </div>
        {lado === "interna" && <p className="tr-t1-nota">Origen Barranquilla: traspasos nuestros. Van aparte y no hacen parte del correo de transporte.</p>}

        <div className="tr-t1-cuerpo">
          {delLado.length === 0 && <p className="fe-vacio">Ninguna entrega {lado === "interna" ? "de origen Barranquilla" : "de transporte"} sale en este T1.</p>}
          {GRUPOS.map((g) => {
            const lista = delLado.filter((it) => it.estado === g.estado);
            if (!lista.length) return null;
            const revisar = g.estado === "revisar";
            const todasOn = lista.every((it) => marcadas.has(it.entrega));
            return (
              <section key={g.estado} className={"tr-t1-grupo" + (revisar ? " revisar" : "")}>
                <header>
                  {!revisar && <input type="checkbox" checked={todasOn} onChange={(e) => todasDe(lista, e.target.checked)} aria-label={`Marcar todas: ${g.titulo}`} />}
                  <div><h3>{g.titulo} <em>{nf0.format(lista.length)}</em></h3><p>{g.dice}</p></div>
                  {g.estado === "otro_dia" && (
                    <Selector valor={tipoOtro} onCambiar={setTipoOtro} ariaLabel="Novedad para las que llegaron otro día" vacio="Escoge la novedad…"
                              opciones={tipos.map((t) => ({ valor: t.id, etiqueta: t.nombre }))} className="tr-t1-sel" />
                  )}
                </header>
                <div className="fe-tabla">
                  <table>
                    <thead><tr>{!revisar && <th aria-label="Marcar" />}<th>Entrega</th><th>Placa</th><th>Salió</th>{revisar ? <th>Qué pasa</th> : <><th>Ingresó (T1)</th><th>Novedad hoy</th><th>Queda</th></>}</tr></thead>
                    <tbody>
                      {lista.map((it) => (
                        <tr key={it.entrega} className={marcadas.has(it.entrega) && !revisar ? "on" : ""}>
                          {!revisar && <td><input type="checkbox" checked={marcadas.has(it.entrega)} onChange={() => alternar(it.entrega)} aria-label={`Marcar ${it.entrega}`} /></td>}
                          <td><b>{it.entrega}</b>{it.posiciones.length > 1 && <span className="tr-t1-pos"> · {it.posiciones.length} pos</span>}</td>
                          <td><b>{it.placa ?? "—"}</b></td>
                          <td>{dm(it.fecha_sm)}</td>
                          {revisar ? (
                            <td className="tr-t1-det">
                              {it.detalle}
                              {it.motivo === "repetida" && it.opciones && (
                                <span className="tr-t1-opc">
                                  {it.opciones.map((f) => (
                                    <button key={f.fila} type="button" className="tr-mini" onClick={() => { setEscogida((m) => ({ ...m, [it.entrega]: f })); setMarcadas((m) => new Set(m).add(it.entrega)) }}>
                                      Usar fila {f.fila}: {f.placa} · {dm(f.fecha)} {f.horaN1 ?? ""} · {f.ubicacion || "—"}
                                    </button>
                                  ))}
                                </span>
                              )}
                            </td>
                          ) : (
                            <>
                              <td>{it.t1 ? <>{dm(it.t1.fecha)} · <b>{it.t1.horaN1 ?? "—"}</b>{it.escogidaDe && <span className="tr-t1-pos"> · fila {it.t1.fila} (escogida) <button type="button" className="tr-mini" onClick={() => setEscogida((m) => { const n = { ...m }; delete n[it.entrega]; return n })}>Cambiar</button></span>}</> : "—"}</td>
                              <td>{it.tipo ?? "Sin novedad"}{it.causal && <span className="tr-t1-pos"> · {it.causal}</span>}</td>
                              <td className="tr-t1-queda">
                                {it.estado === "hoy" || it.estado === "sin_arribar" ? "Pendiente ingreso SAP" : it.estado === "otro_dia" ? (tipos.find((t) => t.id === tipoOtro)?.nombre ?? "—") : "Igual"}
                                <span>{sumarHora(it.posiciones[0]?.observacion ?? null, it.hora)}</span>
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
          {cruce.sinNoticia > 0 && <p className="tr-ayuda">{nf0.format(cruce.sinNoticia)} entregas en tránsito no salen en este T1 (todavía no han llegado o el T1 no las trae).</p>}
        </div>

        <div className="cf-botones">
          {items.some((it) => it.estado === "revisar") && <button type="button" className="cf-btn plano" onClick={copiarRevisar} disabled={guardando}>Copiar lo de revisar</button>}
          <button type="button" className="cf-btn plano" onClick={cerrar} disabled={guardando}>Cerrar</button>
          <button type="button" className="cf-btn" onClick={aplicar} disabled={!aplicables.length || faltaTipo || guardando}>
            {guardando ? "Guardando…" : faltaTipo ? "Escoge la novedad" : `Guardar ${nf0.format(aplicables.length)} entregas`}
          </button>
        </div>
      </div>
    </div>
    {/* La confirmación va DESPUÉS del cruce: las dos ventanas usan el mismo velo y la que va de último queda encima.
        Antes iba primero y quedaba escondida detrás: «Guardar» parecía no hacer nada. */}
    {dialogo}
    </>
  );
}
