"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { Selector, type OpcionSel } from "@/components/Selector";
import { traducirError } from "@/lib/errores";
import type { PendienteVert, VertidoVert } from "@/modulos/vertimiento/datos";
import type { ProductoVert } from "@/modulos/vertimiento/leer";

/**
 * VERTER — tres cosas y un botón: qué SKU, cuántas cajas, registrar.
 *
 *  · Solo salen los SKU que tienen pendiente, con cuántas cajas quedan. Si el producto no está en la lista, se puede
 *    buscar en el maestro: todo lo que se vierta de ese queda «de más».
 *  · Si se pasa de lo que hay, deja registrar, pero pide por qué. Lo de más queda en Control para hacerle seguimiento.
 *  · Lugar (BTS), turno, fecha y quién: los pone el sistema.
 */

const MOTIVOS = [
  "Producto que no estaba en el inventario",
  "Error en el inventario inicial",
  "Error de conteo",
  "Otro",
];
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hora = (ts: string) => new Date(ts).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });
/** El turno del CD por la hora de Colombia: 1 (6–14), 2 (14–22), 3 (22–6). El que se guarda lo pone la base. */
function turnoAhora() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", hour12: false }).format(new Date())) % 24;
  return h >= 6 && h < 14 ? 1 : h >= 14 && h < 22 ? 2 : 3;
}
const fechaLarga = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" });

export function Verter({ pendiente, productos, mios, nombre, hoy, error, puedeVerter, puedeCargar }: {
  pendiente: PendienteVert[]; productos: ProductoVert[]; mios: VertidoVert[]; nombre: string; hoy: string; error: string | null;
  puedeVerter: boolean; puedeCargar: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [pedir, dialogo] = useConfirmar();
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
  const conPendiente = useMemo(() => pendiente.filter((p) => p.pendiente > 0).sort((a, b) => b.pendiente * (b.hl_caja ?? 0) - a.pendiente * (a.hl_caja ?? 0)), [pendiente]);
  const opciones: OpcionSel[] = useMemo(() => {
    const base = conPendiente.map((p) => ({ valor: p.sku, etiqueta: p.descripcion || p.sku, codigo: p.sku, nota: `Quedan ${nf1.format(p.pendiente)} cajas · ${p.familia}` }));
    if (!todos) return base;
    const ya = new Set(base.map((o) => o.valor));
    return [...base, ...productos.filter((p) => !ya.has(p.sku)).map((p) => ({ valor: p.sku, etiqueta: p.nombre || p.sku, codigo: p.sku, nota: "Sin pendiente: todo lo que viertas queda de más" }))];
  }, [conPendiente, productos, todos]);

  const p = porSku.get(sku);
  const hay = p?.pendiente ?? 0;
  const n = Number(cajas.replace(",", "."));
  const valida = Number.isFinite(n) && n > 0;
  const deMas = valida ? Math.max(n - hay, 0) : 0;
  const hlCaja = p?.hl_caja ?? null;
  const motivoFinal = motivo === "Otro" ? otro.trim() ? `Otro: ${otro.trim()}` : "" : motivo;
  const listo = puedeVerter && !!sku && valida && (deMas === 0 || !!motivoFinal) && !enviando;
  const totalHoy = mios.reduce((t, v) => t + (v.hl ?? 0), 0);

  const paso = (d: number) => {
    const v = Math.max((valida ? n : 0) + d, 0);
    setCajas(v ? String(v) : "");
  };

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
      texto: `Registrado: ${nf1.format(n)} cajas de ${p?.descripcion ?? sku} (${nf2.format(Number(r.hl))} HL).`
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

  return (
    <>
      {dialogo}
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · VERTIMIENTO</p>
          <h1>Registrar vertimiento</h1>
          <p className="sub">Lo que registres se descuenta del pendiente por verter{puedeCargar ? <> (<Link href="/inventario/vertimiento/control">ver Control</Link>)</> : null}.</p>
        </div>
      </section>

      <div className="vt-verter">
        {error && <p className="vt-aviso mal">{traducirError(error)}</p>}
        {!puedeVerter && <p className="vt-aviso">Tu rol puede ver esta pantalla pero no registrar vertimiento. Pide el permiso de «Verter» en Roles.</p>}

        <div className="vt-lugar">
          <div><span className="vt-k">Lugar</span><b>BTS</b></div>
          <span>Solo se vierte en BTS<br />{fechaLarga(hoy)} · Turno {turno}</span>
        </div>

        <div className="vt-paso"><span>1 · ¿Qué SKU viertes?</span><em>{conPendiente.length} con pendiente</em></div>
        {conPendiente.length === 0 && !todos ? (
          <p className="vt-aviso">No hay nada pendiente por verter. {puedeCargar ? <>Carga el inventario inicial en <Link href="/inventario/vertimiento/cargar">Inventario inicial y baja</Link>.</> : "Avísale a quien carga el inventario inicial."}</p>
        ) : (
          <Selector valor={sku} onCambiar={(v) => { setSku(v); setMotivo(""); setOtro("") }} opciones={opciones} vacio="Busca por código o nombre…" buscar ariaLabel="SKU que viertes" />
        )}
        <button type="button" className="reg-link" style={{ marginTop: 6, background: "none", border: 0, padding: 0, color: "var(--fe-gris)", textDecoration: "underline", cursor: "pointer", fontSize: 12.5 }}
                onClick={() => setTodos((t) => !t)}>
          {todos ? "Ver solo los que tienen pendiente" : "¿No está en la lista? Buscar en todo el maestro"}
        </button>

        <div className="vt-paso"><span>2 · ¿Cuántas cajas?</span>{sku && <em>Hay {nf1.format(hay)} en inventario</em>}</div>
        <div className={"vt-num" + (deMas > 0 ? " mas" : "")}>
          <button type="button" onClick={() => paso(-1)} disabled={!sku || !valida} aria-label="Una caja menos">−</button>
          <input inputMode="decimal" value={cajas} placeholder="0" disabled={!sku} aria-label="Cajas vertidas"
                 onChange={(e) => setCajas(e.target.value.replace(/[^\d.,]/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") void registrar() }} />
          <button type="button" onClick={() => paso(1)} disabled={!sku} aria-label="Una caja más">+</button>
        </div>

        {sku && valida && deMas === 0 && (
          <div className="vt-res">
            <b>{hlCaja ? nf2.format(n * hlCaja) : "—"} HL</b>
            <div>Quedan <b style={{ font: "inherit", fontWeight: 800 }}>{nf1.format(hay - n)}</b> cajas de este SKU por verter{!hlCaja && " · el maestro no trae HL de este SKU"}</div>
          </div>
        )}
        {sku && valida && deMas > 0 && (
          <div className="vt-de-mas" role="alert">
            <b>Son {nf1.format(deMas)} cajas de más</b>
            En inventario {hay > 0 ? <>quedan <strong>{nf1.format(hay)}</strong></> : "no hay"} de este SKU. Puedes registrarlo, pero queda en Control como evidencia, con tu nombre. ¿Por qué?
            <div style={{ marginTop: 8 }}>
              <Selector valor={motivo} onCambiar={setMotivo} opciones={MOTIVOS.map((m) => ({ valor: m, etiqueta: m }))} vacio="Escoge el motivo…" buscar={false} ariaLabel="Motivo de lo vertido de más" />
            </div>
            {motivo === "Otro" && (
              <input value={otro} onChange={(e) => setOtro(e.target.value)} placeholder="Escribe el motivo" aria-label="Otro motivo"
                     style={{ marginTop: 8, width: "100%", minHeight: 44, padding: "0 12px", border: "1px solid var(--fe-linea)", borderRadius: 0, font: "500 14px var(--fe-texto)" }} />
            )}
          </div>
        )}

        <div className="vt-auto">
          <span>Lugar<b>BTS</b></span>
          <span>Turno<b>{turno}</b></span>
          <span>Registra<b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nombre}</b></span>
        </div>

        <button type="button" className="vt-ir" disabled={!listo} onClick={() => void registrar()}>
          {enviando ? "Registrando…" : !sku ? "Escoge el SKU" : !valida ? "Escribe las cajas" : deMas > 0 && !motivoFinal ? "Escoge por qué es de más" : `Registrar ${nf1.format(n)} caja${n === 1 ? "" : "s"}`}
        </button>
        {aviso && <p className={"vt-aviso " + aviso.tipo} role="status" style={{ marginTop: 12 }}>{aviso.texto}</p>}

        <div className="vt-hoy">
          <div className="vt-paso"><span>Lo tuyo hoy</span><em>{mios.length ? `${nf0.format(mios.length)} registro${mios.length === 1 ? "" : "s"} · ${nf2.format(totalHoy)} HL` : "Nada todavía"}</em></div>
          {mios.length > 0 && (
            <ol>
              {mios.map((v) => {
                const reciente = ahora - new Date(v.creado_en).getTime() < 15 * 60 * 1000;
                return (
                  <li key={v.id}>
                    <time>{hora(v.creado_en)}</time>
                    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      <b>{v.sku}</b> {v.descripcion}{v.de_mas > 0 && <> <span className="vt-flag">+{nf1.format(v.de_mas)} de más</span></>}
                    </span>
                    <span style={{ fontWeight: 800 }}>{nf1.format(v.cajas)} cj</span>
                    {reciente || puedeCargar ? <button type="button" className="vt-quitar" onClick={() => void quitar(v)}>Quitar</button> : <span />}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </>
  );
}
