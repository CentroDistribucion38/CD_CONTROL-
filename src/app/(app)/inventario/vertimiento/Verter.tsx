"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { Selector, type OpcionSel } from "@/components/Selector";
import { traducirError } from "@/lib/errores";
import type { PendienteVert, VertidoVert } from "@/modulos/vertimiento/datos";
import type { ProductoVert } from "@/modulos/vertimiento/leer";

/**
 * VERTER — la tarjeta de trabajo del operario.
 *
 *  · Arriba, lo que pone el sistema y no se escribe: BTS, el día, el turno y quién registra.
 *  · 1 · qué SKU (solo los que tienen pendiente; o, a la derecha, tocar uno de «lo que más falta»). Al escogerlo se ve
 *    cuánto queda y una barra con lo que se va a llevar este registro.
 *  · 2 · cuántas cajas, con botones rápidos (+1, +5, +10, «Todo»).
 *  · Si se pasa de lo que hay, deja registrar pero pide por qué: queda en Control para seguimiento.
 *  · A la derecha (abajo en el celular): el pendiente de BTS, lo vertido hoy por todos y por ti, lo que más falta y lo tuyo.
 */

const MOTIVOS = ["Producto que no estaba en el inventario", "Error en el inventario inicial", "Error de conteo", "Otro"];
const HORARIO: Record<number, string> = { 1: "6:00 – 14:00", 2: "14:00 – 22:00", 3: "22:00 – 6:00" };
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hora = (ts: string) => new Date(ts).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });
function turnoAhora() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", hour12: false }).format(new Date())) % 24;
  return h >= 6 && h < 14 ? 1 : h >= 14 && h < 22 ? 2 : 3;
}
const fechaLarga = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "");

const Ico = {
  lugar: <svg viewBox="0 0 24 24"><path d="M12 21s-6.5-6.1-6.5-11A6.5 6.5 0 0 1 18.5 10c0 4.9-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></svg>,
  dia: <svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" /><path d="M3.5 9.5h17M8 3v4M16 3v4" /></svg>,
  reloj: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>,
  persona: <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6" /></svg>,
  ir: <svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  gota: <svg viewBox="0 0 48 48"><path d="M24 6c5.8 7.2 9.6 12.4 9.6 17.2a9.6 9.6 0 0 1-19.2 0C14.4 18.4 18.2 13.2 24 6Z" /><path d="M9 41h30M16 35.5h16" /></svg>,
};

export function Verter({ pendiente, productos, mios, hoyTodos, nombre, hoy, error, puedeVerter, puedeCargar }: {
  pendiente: PendienteVert[]; productos: ProductoVert[]; mios: VertidoVert[]; hoyTodos: VertidoVert[]; nombre: string; hoy: string;
  error: string | null; puedeVerter: boolean; puedeCargar: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [pedir, dialogo] = useConfirmar();
  const campo = useRef<HTMLInputElement>(null);
  const [sku, setSku] = useState("");
  const [cajas, setCajas] = useState("");
  const [motivo, setMotivo] = useState("");
  const [otro, setOtro] = useState("");
  const [todos, setTodos] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "mal"; texto: string } | null>(null);
  const [turno, setTurno] = useState(1);
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => { setTurno(turnoAhora()); const t = setInterval(() => { setTurno(turnoAhora()); setAhora(Date.now()) }, 30000); return () => clearInterval(t) }, []);

  const porSku = useMemo(() => new Map(pendiente.map((p) => [p.sku, p])), [pendiente]);
  const conPendiente = useMemo(() => pendiente.filter((p) => p.pendiente > 0)
    .sort((a, b) => b.pendiente * (b.hl_caja ?? 0) - a.pendiente * (a.hl_caja ?? 0) || b.pendiente - a.pendiente), [pendiente]);
  const opciones: OpcionSel[] = useMemo(() => {
    const base = conPendiente.map((p) => ({ valor: p.sku, etiqueta: p.descripcion || p.sku, codigo: p.sku, nota: `Quedan ${nf1.format(p.pendiente)} cajas · ${p.familia}` }));
    if (!todos) return base;
    const ya = new Set(base.map((o) => o.valor));
    return [...base, ...productos.filter((p) => !ya.has(p.sku)).map((p) => ({ valor: p.sku, etiqueta: p.nombre || p.sku, codigo: p.sku, nota: "Sin pendiente: todo lo que viertas queda de más" }))];
  }, [conPendiente, productos, todos]);

  const totPend = useMemo(() => conPendiente.reduce((t, p) => t + p.pendiente * (p.hl_caja ?? 0), 0), [conPendiente]);
  const totPendCj = useMemo(() => conPendiente.reduce((t, p) => t + p.pendiente, 0), [conPendiente]);
  const hoyHl = hoyTodos.reduce((t, v) => t + (v.hl ?? 0), 0);
  const hoyTurno = hoyTodos.filter((v) => v.turno === turno).reduce((t, v) => t + (v.hl ?? 0), 0);
  const mioHl = mios.reduce((t, v) => t + (v.hl ?? 0), 0);
  const maxTop = conPendiente[0] ? conPendiente[0].pendiente * (conPendiente[0].hl_caja ?? 0) || conPendiente[0].pendiente : 0;

  const p = porSku.get(sku);
  const nombreSku = p?.descripcion || productos.find((x) => x.sku === sku)?.nombre || sku;
  const hay = p?.pendiente ?? 0;
  const n = Number(cajas.replace(",", "."));
  const valida = Number.isFinite(n) && n > 0;
  const deMas = valida ? Math.max(n - hay, 0) : 0;
  const hlCaja = p?.hl_caja ?? null;
  const motivoFinal = motivo === "Otro" ? (otro.trim() ? `Otro: ${otro.trim()}` : "") : motivo;
  const listo = puedeVerter && !!sku && valida && (deMas === 0 || !!motivoFinal) && !enviando;
  /* La barra del SKU: lo que entró (inicial + bajas), lo ya vertido, lo que se lleva este registro y lo de más. */
  const entro = p ? p.inicial + p.bajas : 0;
  const yaVertido = p ? Math.max(p.vertido - p.de_mas, 0) : 0;
  const escala = Math.max(entro, yaVertido + (valida ? n : 0), 1);

  const escoger = (v: string) => { setSku(v); setMotivo(""); setOtro(""); setAviso(null); setTimeout(() => campo.current?.focus(), 30) };
  const poner = (v: number) => setCajas(v > 0 ? String(Math.round(v * 1000) / 1000) : "");

  const registrar = async () => {
    if (!listo) return;
    if (deMas > 0) {
      const ok = await pedir({
        titulo: `¿Registrar ${nf1.format(n)} cajas? Son ${nf1.format(deMas)} de más`,
        dice: <>En inventario quedan <b>{nf1.format(hay)}</b> cajas de este SKU. Lo de más queda en Control con tu nombre y el motivo («{motivoFinal}») para hacerle seguimiento.</>,
        confirmar: "Registrar de todas formas", cancelar: "Revisar",
      });
      if (!ok) return;
    }
    setEnviando(true); setAviso(null);
    const { data, error: e } = await supabase.rpc("vert_verter", { p_sku: sku, p_cajas: n, p_motivo: deMas > 0 ? motivoFinal : null });
    setEnviando(false);
    if (e) { setAviso({ tipo: "mal", texto: traducirError(e.message) }); return }
    const r = data as { de_mas: number; quedan: number; hl: number };
    setAviso({
      tipo: "ok",
      texto: `Registrado: ${nf1.format(n)} cajas de ${nombreSku} (${nf2.format(Number(r.hl))} HL).`
        + (Number(r.de_mas) > 0 ? ` ${nf1.format(Number(r.de_mas))} de más quedaron en Control para seguimiento.` : ` Quedan ${nf1.format(Number(r.quedan))} cajas.`),
    });
    setSku(""); setCajas(""); setMotivo(""); setOtro(""); setTodos(false);
    router.refresh();
  };

  const quitar = async (v: VertidoVert) => {
    const ok = await pedir({
      titulo: `¿Quitar el registro de ${nf1.format(v.cajas)} cajas de ${v.sku}?`,
      dice: <>Las cajas vuelven al pendiente por verter. Úsalo si te equivocaste al registrar.</>,
      confirmar: "Quitar", cancelar: "Cancelar", peligro: true,
    });
    if (!ok) return;
    const { error: e } = await supabase.rpc("vert_anular", { p_id: v.id });
    if (e) { setAviso({ tipo: "mal", texto: traducirError(e.message) }); return }
    setAviso({ tipo: "ok", texto: `Se quitó el registro de ${v.sku}.` });
    router.refresh();
  };

  const sinNada = conPendiente.length === 0 && !todos;

  return (
    <>
      {dialogo}
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · VERTIMIENTO · VERTER</p>
          <h1>Registrar vertimiento</h1>
          <p className="sub">Escoge el SKU, escribe las cajas y registra. Se descuenta al instante del pendiente por verter{puedeCargar ? <> (<Link href="/inventario/vertimiento/control">ver Control</Link>)</> : null}.</p>
        </div>
      </section>
      {error && <p className="vt-aviso mal">{traducirError(error)}</p>}
      {!puedeVerter && <p className="vt-aviso">Tu rol puede ver esta pantalla pero no registrar vertimiento. Pide el permiso de «Verter» en Roles.</p>}

      <div className="vt-v">
        {/* ---------- EL REGISTRO ---------- */}
        <div className="vt-pane">
          <div className="vt-pane-cab">
            <span className="vt-chip lugar">{Ico.lugar}BTS</span>
            <span className="vt-chip">{Ico.dia}{fechaLarga(hoy)}</span>
            <span className="vt-chip">{Ico.reloj}Turno {turno} <small>{HORARIO[turno]}</small></span>
            <span className="vt-chip">{Ico.persona}{nombre}</span>
          </div>

          <div className="vt-pane-cuerpo">
            <div className="vt-paso"><span><i>1</i>¿Qué SKU viertes?</span><em>{conPendiente.length} con pendiente</em></div>
            {sinNada ? (
              <div className="vt-vacio-v">
                {Ico.gota}
                <b>No hay nada pendiente por verter</b>
                <span>{puedeCargar ? <>Carga el inventario inicial en <Link href="/inventario/vertimiento/cargar">Registro</Link> y aquí salen los SKU con lo que queda de cada uno.</> : "Cuando carguen el inventario inicial, aquí salen los SKU con lo que queda de cada uno."}</span>
              </div>
            ) : (
              <Selector valor={sku} onCambiar={escoger} opciones={opciones} vacio="Busca por código o nombre…" buscar ariaLabel="SKU que viertes" />
            )}
            <button type="button" className="vt-otro" onClick={() => setTodos((t) => !t)}>
              {todos ? "Ver solo los que tienen pendiente" : "¿No está en la lista? Buscar en todo el maestro"}
            </button>

            {sku && (
              <div className="vt-prod">
                <div><span className="cod">{sku}</span><h3>{nombreSku}</h3><span className="fam">{p?.familia ?? "Sin pendiente en el inventario"}{hlCaja ? ` · ${nf2.format(hlCaja)} HL por caja` : ""}</span></div>
                <div className="hay"><b>{nf1.format(hay)}</b><small>cajas en inventario</small></div>
                <div className="vt-medidor">
                  <div className="barra" aria-hidden>
                    <span className="p" style={{ width: `${(entro / escala) * 100}%` }} />
                    <span className="e" style={{ left: 0, width: `${(yaVertido / escala) * 100}%` }} />
                    {valida && <span className="r" style={{ left: `${(yaVertido / escala) * 100}%`, width: `${(Math.min(n, hay) / escala) * 100}%` }} />}
                    {deMas > 0 && <span className="m" style={{ left: `${((yaVertido + hay) / escala) * 100}%`, width: `${(deMas / escala) * 100}%` }} />}
                  </div>
                  <div className="vt-ley-m">
                    <span><i style={{ background: "var(--vt-oro)" }} />Ya vertido</span>
                    <span><i style={{ background: "var(--vt-ambar)" }} />Este registro</span>
                    <span><i style={{ background: "#FFE7A8" }} />Queda</span>
                    {deMas > 0 && <span><i style={{ background: "repeating-linear-gradient(-45deg, #C8102E 0 3px, #F6C9D0 3px 6px)" }} />De más</span>}
                  </div>
                  <p>
                    <span>Entró <b>{nf1.format(entro)}</b> · vertido <b>{nf1.format(yaVertido)}</b></span>
                    <span>{valida ? deMas > 0 ? <>Este registro: <b>{nf1.format(deMas)} de más</b></> : <>Después quedan <b>{nf1.format(hay - n)}</b></> : "Escribe las cajas"}</span>
                  </p>
                </div>
              </div>
            )}

            {!sinNada && <>
            <div className="vt-bloque">
              <div className="vt-paso"><span><i>2</i>¿Cuántas cajas?</span>{sku && <em>Hay {nf1.format(hay)} en inventario</em>}</div>
              <div className={"vt-num" + (deMas > 0 ? " mas" : "")}>
                <button type="button" onClick={() => poner((valida ? n : 0) - 1)} disabled={!sku || !valida} aria-label="Una caja menos">−</button>
                <label>
                  <input ref={campo} inputMode="decimal" value={cajas} placeholder="0" disabled={!sku} aria-label="Cajas vertidas"
                         onChange={(e) => setCajas(e.target.value.replace(/[^\d.,]/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") void registrar() }} />
                  <span>CAJAS</span>
                </label>
                <button type="button" onClick={() => poner((valida ? n : 0) + 1)} disabled={!sku} aria-label="Una caja más">+</button>
              </div>
              <div className="vt-rapidos">
                {[5, 10, 20, 50].map((k) => <button key={k} type="button" disabled={!sku} onClick={() => poner((valida ? n : 0) + k)}>+{k}</button>)}
                {valida && <button type="button" onClick={() => setCajas("")}>Borrar</button>}
                <button type="button" className="todo" disabled={!sku || hay <= 0} onClick={() => poner(hay)}>Todo lo que queda ({nf1.format(hay)})</button>
              </div>
            </div>

            {sku && valida && deMas > 0 && (
              <div className="vt-de-mas" role="alert">
                <b>Son {nf1.format(deMas)} cajas de más</b>
                En inventario {hay > 0 ? <>quedan <strong>{nf1.format(hay)}</strong></> : "no hay"} de este SKU. Puedes registrarlo, pero queda en Control como evidencia, con tu nombre. ¿Por qué?
                <div style={{ marginTop: 8 }}>
                  <Selector valor={motivo} onCambiar={setMotivo} opciones={MOTIVOS.map((m) => ({ valor: m, etiqueta: m }))} vacio="Escoge el motivo…" buscar={false} ariaLabel="Motivo de lo vertido de más" />
                </div>
                {motivo === "Otro" && <input value={otro} onChange={(e) => setOtro(e.target.value)} placeholder="Escribe el motivo" aria-label="Otro motivo" />}
              </div>
            )}

            <button type="button" className="vt-ir" disabled={!listo} onClick={() => void registrar()}>
              <span>
                {enviando ? "Registrando…" : !sku ? "Escoge el SKU" : !valida ? "Escribe las cajas" : deMas > 0 && !motivoFinal ? "Escoge por qué es de más" : `Registrar ${nf1.format(n)} caja${n === 1 ? "" : "s"}`}
                {listo && hlCaja ? <><br /><small>{nf2.format(n * hlCaja)} HL · BTS · turno {turno}</small></> : null}
              </span>
              {Ico.ir}
            </button>
            </>}
            {aviso && <p className={"vt-aviso " + aviso.tipo} role="status" style={{ margin: "12px 0 0" }}>{aviso.texto}</p>}
          </div>
        </div>

        {/* ---------- AL LADO: lo que ayuda a escoger y lo de hoy ---------- */}
        <aside className="vt-lado">
          <div className="vt-kpis">
            <div className="uno"><span className="vt-k">Pendiente por verter en BTS</span><b>{nf1.format(totPend)}<small>HL</small></b><small>{nf0.format(totPendCj)} cajas · {conPendiente.length} SKU</small></div>
            <div><span className="vt-k">Hoy · todos</span><b>{nf1.format(hoyHl)}<small>HL</small></b><small>Turno {turno}: {nf1.format(hoyTurno)} HL</small></div>
            <div><span className="vt-k">Hoy · tú</span><b>{nf1.format(mioHl)}<small>HL</small></b><small>{mios.length} registro{mios.length === 1 ? "" : "s"}</small></div>
          </div>

          {conPendiente.length > 0 && (
            <div className="vt-panel">
              <h3>Lo que más falta <em>toca uno para escogerlo</em></h3>
              <div className="vt-top">
                {conPendiente.slice(0, 6).map((x) => {
                  const v = x.pendiente * (x.hl_caja ?? 0) || x.pendiente;
                  return (
                    <button key={x.sku} type="button" className={x.sku === sku ? "on" : ""} onClick={() => escoger(x.sku)}>
                      <span className="n1"><code>{x.sku}</code>{x.descripcion}</span>
                      <span className="n2">{nf1.format(x.pendiente)} cj</span>
                      <span className="bar"><i style={{ width: `${maxTop ? (v / maxTop) * 100 : 0}%` }} /></span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="vt-panel vt-hoy">
            <h3>Lo tuyo hoy <em>{mios.length ? `${nf2.format(mioHl)} HL` : ""}</em></h3>
            {mios.length === 0 ? <p>Todavía no has registrado nada hoy.</p> : (
              <ol>
                {mios.map((v) => {
                  const reciente = ahora - new Date(v.creado_en).getTime() < 15 * 60 * 1000;
                  return (
                    <li key={v.id}>
                      <time>{hora(v.creado_en)}</time>
                      <span className="q"><code>{v.sku}</code>{v.descripcion}{v.de_mas > 0 && <> <span className="vt-flag">+{nf1.format(v.de_mas)} de más</span></>}</span>
                      <span className="c">{nf1.format(v.cajas)} cj</span>
                      {reciente || puedeCargar ? <button type="button" className="vt-quitar" onClick={() => void quitar(v)}>Quitar</button> : <span />}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
