"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useConfirmar } from "@/components/Confirmar";
import { Selector, type OpcionSel } from "@/components/Selector";
import { traducirError } from "@/lib/errores";
import type { PendienteVert, TrasladoVert, UbicacionVert, VertidoVert } from "@/modulos/vertimiento/datos";
import type { ProductoVert } from "@/modulos/vertimiento/leer";

/**
 * VERTER — la tarjeta de trabajo del operario, con dos hojas:
 *
 *  · VERTER EN BTS: solo salen los SKU que ya están en BTS, con cuánto hay. Cajas y sueltas (el sistema convierte), los
 *    isotanques que se llenaron y registrar. Si se pasa de lo que hay en BTS, deja registrar pero pide por qué: queda en
 *    Control para seguimiento.
 *  · PASAR A BTS: lo que está en BODEGA 38, CARNAVAL, EXPORTACIÓN… se trae a BTS antes de verterlo. Se escoge el SKU, de
 *    dónde sale y cuánto; no deja sacar más de lo que hay ahí.
 *
 *  Al lado (abajo en el celular): el pendiente total, lo listo en BTS, lo que falta traer, lo de hoy y lo que más hay
 *  (tocable). Lugar, día, turno y quién: los pone el sistema.
 */

type Modo = "verter" | "traer";
const MOTIVOS = ["Producto que no estaba en el inventario", "Error en el inventario inicial", "Error de conteo", "Otro"];
const SIN_TRASLADO = "No se registró el traslado a BTS";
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
/** «12 cj + 3 und» cuando se sabe cuántas van por caja; si no, las cajas con un decimal. */
function cj(x: number, upc: number | null | undefined) {
  if (!upc || upc <= 1) return `${nf1.format(x)} cj`;
  let entera = Math.floor(x + 1e-6);
  let sueltas = Math.round((x - entera) * upc);
  if (sueltas >= upc) { entera += 1; sueltas = 0 }
  return sueltas ? `${nf0.format(entera)} cj + ${sueltas} und` : `${nf0.format(entera)} cj`;
}

const Ico = {
  lugar: <svg viewBox="0 0 24 24"><path d="M12 21s-6.5-6.1-6.5-11A6.5 6.5 0 0 1 18.5 10c0 4.9-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></svg>,
  dia: <svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" /><path d="M3.5 9.5h17M8 3v4M16 3v4" /></svg>,
  reloj: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>,
  persona: <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6" /></svg>,
  ir: <svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  gota: <svg viewBox="0 0 24 24"><path d="M12 3c2.9 3.6 4.8 6.2 4.8 8.6a4.8 4.8 0 0 1-9.6 0C7.2 9.2 9.1 6.6 12 3Z" /><path d="M4.5 20.5h15" /></svg>,
  camion: <svg viewBox="0 0 24 24"><path d="M3 6.5h11v10H3zM14 10h4l3 3.5v3h-7" /><circle cx="7" cy="18" r="1.8" /><circle cx="17.5" cy="18" r="1.8" /></svg>,
  gotaG: <svg viewBox="0 0 48 48"><path d="M24 6c5.8 7.2 9.6 12.4 9.6 17.2a9.6 9.6 0 0 1-19.2 0C14.4 18.4 18.2 13.2 24 6Z" /><path d="M9 41h30M16 35.5h16" /></svg>,
};

export function Verter({ pendiente, productos, ubicaciones, mios, hoyTodos, trasladosHoy, yo, nombre, hoy, error, puedeVerter, puedeCargar }: {
  pendiente: PendienteVert[]; productos: ProductoVert[]; ubicaciones: UbicacionVert[]; mios: VertidoVert[]; hoyTodos: VertidoVert[];
  trasladosHoy: TrasladoVert[]; yo: string | null; nombre: string; hoy: string; error: string | null; puedeVerter: boolean; puedeCargar: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [pedir, dialogo] = useConfirmar();
  const campo = useRef<HTMLInputElement>(null);
  const [modo, setModo] = useState<Modo>("verter");
  const [sku, setSku] = useState("");
  const [desde, setDesde] = useState("");
  const [cajas, setCajas] = useState("");
  const [sueltas, setSueltas] = useState("");
  const [iso, setIso] = useState("");
  const [motivo, setMotivo] = useState("");
  const [otro, setOtro] = useState("");
  const [todos, setTodos] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "mal"; texto: string } | null>(null);
  const [turno, setTurno] = useState(1);
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => { setTurno(turnoAhora()); const t = setInterval(() => { setTurno(turnoAhora()); setAhora(Date.now()) }, 30000); return () => clearInterval(t) }, []);

  /* ---------- LO QUE HAY Y DÓNDE ---------- */
  const upcDe = useMemo(() => new Map(productos.map((p) => [p.sku, p.unidades_por_caja])), [productos]);
  const pend = useMemo(() => new Map(pendiente.map((p) => [p.sku, p])), [pendiente]);
  const nombreDe = (s: string) => pend.get(s)?.descripcion || productos.find((x) => x.sku === s)?.nombre || s;
  const hlDe = (s: string) => pend.get(s)?.hl_caja ?? ubicaciones.find((u) => u.sku === s)?.hl_caja ?? null;
  const bts = useMemo(() => new Map(ubicaciones.filter((u) => u.ubicacion === "BTS").map((u) => [u.sku, u.cajas])), [ubicaciones]);
  const fuera = useMemo(() => {
    const m = new Map<string, { ubicacion: string; cajas: number }[]>();
    for (const u of ubicaciones) if (u.ubicacion !== "BTS") m.set(u.sku, [...(m.get(u.sku) ?? []), { ubicacion: u.ubicacion, cajas: u.cajas }]);
    for (const l of m.values()) l.sort((a, b) => b.cajas - a.cajas);
    return m;
  }, [ubicaciones]);
  const sumaFuera = (s: string) => (fuera.get(s) ?? []).reduce((t, x) => t + x.cajas, 0);
  const hl = (s: string, c: number) => c * (hlDe(s) ?? 0);

  const enBts = useMemo(() => [...bts.entries()].map(([s, c]) => ({ sku: s, cajas: c, hl: hl(s, c) })).sort((a, b) => b.hl - a.hl || b.cajas - a.cajas), [bts]); // eslint-disable-line react-hooks/exhaustive-deps
  const porTraer = useMemo(() => ubicaciones.filter((u) => u.ubicacion !== "BTS").map((u) => ({ ...u, hl: u.cajas * (u.hl_caja ?? 0) })).sort((a, b) => b.hl - a.hl || b.cajas - a.cajas), [ubicaciones]);

  const opciones: OpcionSel[] = useMemo(() => {
    if (modo === "traer") {
      return [...fuera.keys()].sort((a, b) => hl(b, sumaFuera(b)) - hl(a, sumaFuera(a))).map((s) => ({
        valor: s, etiqueta: nombreDe(s), codigo: s, nota: (fuera.get(s) ?? []).map((x) => `${x.ubicacion}: ${cj(x.cajas, upcDe.get(s))}`).join(" · "),
      }));
    }
    const base = enBts.map((x) => ({ valor: x.sku, etiqueta: nombreDe(x.sku), codigo: x.sku, nota: `En BTS: ${cj(x.cajas, upcDe.get(x.sku))}${sumaFuera(x.sku) > 0 ? ` · por traer: ${cj(sumaFuera(x.sku), upcDe.get(x.sku))}` : ""}` }));
    if (!todos) return base;
    const ya = new Set(base.map((o) => o.valor));
    const sinTraer = [...fuera.keys()].filter((s) => !ya.has(s)).map((s) => { ya.add(s); return { valor: s, etiqueta: nombreDe(s), codigo: s, nota: `No está en BTS · en ${(fuera.get(s) ?? []).map((x) => x.ubicacion).join(", ")}` } });
    const resto = productos.filter((p) => !ya.has(p.sku)).map((p) => ({ valor: p.sku, etiqueta: p.nombre || p.sku, codigo: p.sku, nota: "Sin pendiente: todo lo que viertas queda de más" }));
    return [...base, ...sinTraer, ...resto];
  }, [modo, enBts, fuera, todos, productos]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- LA CANTIDAD: cajas + sueltas ---------- */
  const upc = upcDe.get(sku) ?? null;
  const conSueltas = !!upc && upc > 1;
  const c = Number(cajas.replace(",", ".")) || 0;
  const u = conSueltas ? Math.floor(Number(sueltas) || 0) : 0;
  const n = c + (conSueltas ? u / upc! : 0);
  const unidades = conSueltas ? Math.round(c * upc! + u) : null;
  const valida = Number.isFinite(n) && n > 0.0005;
  const hlCaja = hlDe(sku);

  const hay = modo === "verter" ? bts.get(sku) ?? 0 : (fuera.get(sku) ?? []).find((x) => x.ubicacion === desde)?.cajas ?? 0;
  const deMas = modo === "verter" && valida && n - hay > 0.0005 ? n - hay : 0;
  const pasado = modo === "traer" && valida && n - hay > 0.0005;
  const motivos = sumaFuera(sku) > 0 ? [SIN_TRASLADO, ...MOTIVOS] : MOTIVOS;
  const motivoFinal = motivo === "Otro" ? (otro.trim() ? `Otro: ${otro.trim()}` : "") : motivo;
  const isoN = Math.max(0, Number(iso.replace(",", ".")) || 0);
  const listo = puedeVerter && !!sku && valida && !enviando && (modo === "verter" ? deMas === 0 || !!motivoFinal : !!desde && !pasado);

  const limpiar = () => { setSku(""); setDesde(""); setCajas(""); setSueltas(""); setIso(""); setMotivo(""); setOtro(""); setTodos(false) };
  const cambiarModo = (m: Modo) => { if (m !== modo) { setModo(m); limpiar(); setAviso(null) } };
  const escoger = (v: string, d?: string) => {
    setSku(v); setMotivo(""); setOtro(""); setAviso(null); setCajas(""); setSueltas("");
    const l = fuera.get(v) ?? [];
    setDesde(d ?? (l.length === 1 ? l[0].ubicacion : ""));
    setTimeout(() => campo.current?.focus(), 30);
  };
  const ponerCajas = (x: number) => {
    if (!conSueltas) { setCajas(x > 0 ? String(Math.round(x * 1000) / 1000) : ""); setSueltas(""); return }
    let e = Math.floor(x + 1e-6), s = Math.round((x - e) * upc!);
    if (s >= upc!) { e += 1; s = 0 }
    setCajas(e > 0 || s > 0 ? String(e) : ""); setSueltas(s ? String(s) : "");
  };

  /* ---------- REGISTRAR ---------- */
  const registrar = async () => {
    if (!listo) return;
    if (modo === "verter" && deMas > 0) {
      const ok = await pedir({
        titulo: `¿Registrar ${cj(n, upc)}? Son ${cj(deMas, upc)} de más`,
        dice: <>En BTS hay <b>{cj(hay, upc)}</b> de este SKU. Lo de más queda en Control con tu nombre y el motivo («{motivoFinal}») para hacerle seguimiento.</>,
        confirmar: "Registrar de todas formas", cancelar: "Revisar",
      });
      if (!ok) return;
    }
    setEnviando(true); setAviso(null);
    if (modo === "verter") {
      const { data, error: e } = await supabase.rpc("vert_verter", {
        p_sku: sku, p_cajas: Math.round(n * 1e6) / 1e6, p_motivo: deMas > 0 ? motivoFinal : null, p_unidades: unidades, p_isotanques: isoN,
      });
      setEnviando(false);
      if (e) { setAviso({ tipo: "mal", texto: traducirError(e.message) }); return }
      const r = data as { de_mas: number; quedan: number; hl: number };
      setAviso({
        tipo: "ok",
        texto: `Registrado: ${cj(n, upc)} de ${nombreDe(sku)} (${nf2.format(Number(r.hl))} HL)${isoN ? ` · ${nf1.format(isoN)} isotanque${isoN === 1 ? "" : "s"}` : ""}.`
          + (Number(r.de_mas) > 0 ? ` ${cj(Number(r.de_mas), upc)} de más quedaron en Control para seguimiento.` : ` En BTS quedan ${cj(Number(r.quedan), upc)}.`),
      });
    } else {
      const { error: e } = await supabase.rpc("vert_trasladar", { p_sku: sku, p_desde: desde, p_cajas: Math.round(n * 1e6) / 1e6, p_unidades: unidades, p_nota: null });
      setEnviando(false);
      if (e) { setAviso({ tipo: "mal", texto: traducirError(e.message) }); return }
      setAviso({ tipo: "ok", texto: `Listo: ${cj(n, upc)} de ${nombreDe(sku)} pasaron de ${desde} a BTS. Ya se pueden verter.` });
    }
    limpiar();
    router.refresh();
  };

  /* ---------- LO TUYO DE HOY (vertido y traslados), lo último arriba ---------- */
  const mioTraslados = trasladosHoy.filter((t) => t.creado_por === yo);
  const lista = [
    ...mios.map((v) => ({ k: "v" as const, id: v.id, ts: v.creado_en, sku: v.sku, desc: v.descripcion, cajas: v.cajas, de_mas: v.de_mas, iso: v.isotanques, desde: "" })),
    ...mioTraslados.map((t) => ({ k: "t" as const, id: t.id, ts: t.creado_en, sku: t.sku, desc: t.descripcion, cajas: t.cajas, de_mas: 0, iso: 0, desde: t.desde })),
  ].sort((a, b) => b.ts.localeCompare(a.ts));
  const quitar = async (x: (typeof lista)[number]) => {
    const ok = await pedir({
      titulo: x.k === "v" ? `¿Quitar el vertimiento de ${cj(x.cajas, upcDe.get(x.sku))} de ${x.sku}?` : `¿Quitar el traslado de ${cj(x.cajas, upcDe.get(x.sku))} de ${x.sku}?`,
      dice: x.k === "v" ? <>Las cajas vuelven a BTS y al pendiente por verter.</> : <>Las cajas vuelven a {x.desde}. Si ya se vertieron en BTS, primero hay que quitar ese vertimiento.</>,
      confirmar: "Quitar", cancelar: "Cancelar", peligro: true,
    });
    if (!ok) return;
    const { error: e } = await supabase.rpc(x.k === "v" ? "vert_anular" : "vert_anular_traslado", { p_id: x.id });
    if (e) { setAviso({ tipo: "mal", texto: traducirError(e.message) }); return }
    setAviso({ tipo: "ok", texto: `Se quitó el registro de ${x.sku}.` });
    router.refresh();
  };

  /* ---------- LAS CIFRAS DEL LADO ---------- */
  const totPend = pendiente.reduce((t, p) => t + p.pendiente * (p.hl_caja ?? 0), 0);
  const totPendCj = pendiente.reduce((t, p) => t + p.pendiente, 0);
  const totBts = enBts.reduce((t, x) => t + x.hl, 0);
  const totFuera = porTraer.reduce((t, x) => t + x.hl, 0);
  const hoyHl = hoyTodos.reduce((t, v) => t + (v.hl ?? 0), 0);
  const hoyIso = hoyTodos.reduce((t, v) => t + (v.isotanques ?? 0), 0);
  const mioHl = mios.reduce((t, v) => t + (v.hl ?? 0), 0);
  const top = modo === "verter"
    ? enBts.slice(0, 6).map((x) => ({ key: x.sku, sku: x.sku, donde: "", cajas: x.cajas, v: x.hl || x.cajas }))
    : porTraer.slice(0, 6).map((x) => ({ key: x.sku + x.ubicacion, sku: x.sku, donde: x.ubicacion, cajas: x.cajas, v: x.hl || x.cajas }));
  const maxTop = Math.max(...top.map((x) => x.v), 1);
  const sinNada = modo === "verter" ? enBts.length === 0 && !todos : porTraer.length === 0;

  /* La barra del SKU escogido: lo que hay (en BTS o en la ubicación de origen), lo que se lleva este registro y lo de más. */
  const escala = Math.max(hay, valida ? n : 0, 0.0001);

  return (
    <>
      {dialogo}
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · VERTIMIENTO · VERTER</p>
          <h1>{modo === "verter" ? "Registrar vertimiento" : "Pasar producto a BTS"}</h1>
          <p className="sub">
            {modo === "verter" ? "Solo se vierte lo que está en BTS. Escoge el SKU, escribe cajas y sueltas, y registra." : "Lo que está en BODEGA 38, CARNAVAL o EXPORTACIÓN se trae a BTS antes de verterlo."}
            {puedeCargar ? <> <Link href="/inventario/vertimiento/control">Ver Control</Link>.</> : null}
          </p>
        </div>
      </section>
      {error && <p className="vt-aviso mal">{traducirError(error)}</p>}
      {!puedeVerter && <p className="vt-aviso">Tu rol puede ver esta pantalla pero no registrar. Pide el permiso de «Verter» en Roles.</p>}

      <div className="vt-v">
        <div className="vt-pane">
          <div className="vt-modos" role="tablist" aria-label="Qué vas a registrar">
            <button type="button" role="tab" aria-selected={modo === "verter"} className={modo === "verter" ? "on" : ""} onClick={() => cambiarModo("verter")}>
              {Ico.gota}<span>Verter en BTS<small>{enBts.length} SKU listos · {nf1.format(totBts)} HL</small></span>
            </button>
            <button type="button" role="tab" aria-selected={modo === "traer"} className={modo === "traer" ? "on" : ""} onClick={() => cambiarModo("traer")}>
              {Ico.camion}<span>Pasar a BTS<small>{nf1.format(totFuera)} HL por traer</small></span>
            </button>
          </div>
          <div className="vt-pane-cab">
            <span className="vt-chip lugar">{Ico.lugar}{modo === "verter" ? "BTS" : "→ BTS"}</span>
            <span className="vt-chip">{Ico.dia}{fechaLarga(hoy)}</span>
            <span className="vt-chip">{Ico.reloj}Turno {turno} <small>{HORARIO[turno]}</small></span>
            <span className="vt-chip">{Ico.persona}{nombre}</span>
          </div>

          <div className="vt-pane-cuerpo">
            <div className="vt-paso"><span><i>1</i>{modo === "verter" ? "¿Qué SKU viertes?" : "¿Qué SKU pasas a BTS?"}</span>
              <em>{modo === "verter" ? `${enBts.length} en BTS` : `${fuera.size} fuera de BTS`}</em></div>
            {sinNada ? (
              <div className="vt-vacio-v">
                {Ico.gotaG}
                <b>{modo === "verter" ? "No hay nada en BTS para verter" : "No hay nada por traer a BTS"}</b>
                <span>{modo === "verter"
                  ? porTraer.length ? <>Hay {nf1.format(totFuera)} HL en otras ubicaciones. <button type="button" className="reg-link vt-enlace" onClick={() => cambiarModo("traer")}>Pásalos a BTS</button> y aquí salen.</>
                    : puedeCargar ? <>Carga el inventario inicial en <Link href="/inventario/vertimiento/cargar">Registro</Link>.</> : "Cuando carguen el inventario inicial, aquí salen los SKU."
                  : "Todo lo pendiente ya está en BTS."}</span>
              </div>
            ) : (
              <Selector valor={sku} onCambiar={(v) => escoger(v)} opciones={opciones} vacio="Busca por código o nombre…" buscar ariaLabel="SKU" />
            )}
            {modo === "verter" && (
              <button type="button" className="vt-otro" onClick={() => setTodos((t) => !t)}>
                {todos ? "Ver solo lo que está en BTS" : "¿No está en la lista? Buscar en todo el maestro"}
              </button>
            )}

            {modo === "traer" && sku && (
              <div className="vt-bloque">
                <div className="vt-paso"><span><i>2</i>¿De dónde sale?</span></div>
                <div className="vt-desde">
                  {(fuera.get(sku) ?? []).map((x) => (
                    <button key={x.ubicacion} type="button" className={x.ubicacion === desde ? "on" : ""} onClick={() => { setDesde(x.ubicacion); setTimeout(() => campo.current?.focus(), 30) }}>
                      <b>{x.ubicacion}</b><span>{cj(x.cajas, upc)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {sku && (modo === "verter" || desde) && (
              <div className="vt-prod">
                <div><span className="cod">{sku}</span><h3>{nombreDe(sku)}</h3>
                  <span className="fam">{pend.get(sku)?.familia ?? "Sin pendiente en el inventario"}{upc ? ` · ${upc} und por caja` : ""}{hlCaja ? ` · ${nf2.format(hlCaja)} HL por caja` : ""}</span></div>
                <div className="hay"><b>{cj(hay, upc)}</b><small>{modo === "verter" ? "en BTS" : `en ${desde}`}</small></div>
                <div className="vt-medidor">
                  <div className="barra" aria-hidden>
                    <span className="p" style={{ width: `${(hay / escala) * 100}%` }} />
                    {valida && <span className="r" style={{ left: 0, width: `${(Math.min(n, hay) / escala) * 100}%` }} />}
                    {(deMas > 0 || pasado) && <span className="m" style={{ left: `${(hay / escala) * 100}%`, width: `${((n - hay) / escala) * 100}%` }} />}
                  </div>
                  <div className="vt-ley-m">
                    <span><i style={{ background: "#FFE7A8" }} />{modo === "verter" ? "En BTS" : `En ${desde}`}</span>
                    <span><i style={{ background: "var(--vt-ambar)" }} />Este registro</span>
                    {(deMas > 0 || pasado) && <span><i style={{ background: "repeating-linear-gradient(-45deg, #C8102E 0 3px, #F6C9D0 3px 6px)" }} />{modo === "verter" ? "De más" : "No hay tanto"}</span>}
                  </div>
                  <p>
                    <span>{modo === "verter" && sumaFuera(sku) > 0 ? <>Fuera de BTS: <b>{cj(sumaFuera(sku), upc)}</b></> : modo === "verter" ? <>Pendiente total: <b>{cj(pend.get(sku)?.pendiente ?? 0, upc)}</b></> : <>Ya en BTS: <b>{cj(bts.get(sku) ?? 0, upc)}</b></>}</span>
                    <span>{valida ? deMas > 0 ? <>Este registro: <b>{cj(deMas, upc)} de más</b></> : pasado ? <b>En {desde} no hay tanto</b> : <>Después quedan <b>{cj(hay - n, upc)}</b></> : "Escribe la cantidad"}</span>
                  </p>
                </div>
              </div>
            )}

            {!sinNada && (modo === "verter" || desde || !sku) && <>
              <div className="vt-bloque">
                <div className="vt-paso"><span><i>{modo === "verter" ? 2 : 3}</i>¿Cuánto?</span>{sku && <em>{modo === "verter" ? "En BTS" : `En ${desde || "…"}`}: {cj(hay, upc)}</em>}</div>
                <div className={"vt-cant" + (conSueltas ? " dos" : "")}>
                  <div className={"vt-num" + (deMas > 0 || pasado ? " mas" : "")}>
                    <button type="button" onClick={() => setCajas(String(Math.max(c - 1, 0) || ""))} disabled={!sku || c <= 0} aria-label="Una caja menos">−</button>
                    <label>
                      <input ref={campo} inputMode={conSueltas ? "numeric" : "decimal"} value={cajas} placeholder="0" disabled={!sku} aria-label="Cajas"
                             onChange={(e) => setCajas(e.target.value.replace(conSueltas ? /[^\d]/g : /[^\d.,]/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") void registrar() }} />
                      <span>CAJAS</span>
                    </label>
                    <button type="button" onClick={() => setCajas(String(c + 1))} disabled={!sku} aria-label="Una caja más">+</button>
                  </div>
                  {conSueltas && (
                    <div className="vt-num vt-sueltas">
                      <label>
                        <input inputMode="numeric" value={sueltas} placeholder="0" disabled={!sku} aria-label="Unidades sueltas"
                               onChange={(e) => { const v = e.target.value.replace(/[^\d]/g, ""); setSueltas(v) }} onKeyDown={(e) => { if (e.key === "Enter") void registrar() }} />
                        <span>SUELTAS</span>
                      </label>
                    </div>
                  )}
                </div>
                {conSueltas && u >= upc! && <p className="vt-nota-c">{u} sueltas son {Math.floor(u / upc!)} caja{Math.floor(u / upc!) === 1 ? "" : "s"} completa{Math.floor(u / upc!) === 1 ? "" : "s"}{u % upc! ? ` y ${u % upc!} sueltas` : ""}: se suman así.</p>}
                <div className="vt-rapidos">
                  {[5, 10, 20, 50].map((k) => <button key={k} type="button" disabled={!sku} onClick={() => setCajas(String(c + k))}>+{k} cj</button>)}
                  {valida && <button type="button" onClick={() => { setCajas(""); setSueltas("") }}>Borrar</button>}
                  <button type="button" className="todo" disabled={!sku || hay <= 0} onClick={() => ponerCajas(hay)}>Todo ({cj(hay, upc)})</button>
                </div>
              </div>

              {modo === "verter" && (
                <div className="vt-bloque vt-iso">
                  <div className="vt-paso"><span><i>3</i>Isotanques llenados</span><em>opcional</em></div>
                  <div className="vt-iso-c">
                    <button type="button" onClick={() => setIso(String(Math.max(isoN - 1, 0) || ""))} disabled={!sku || isoN <= 0} aria-label="Un isotanque menos">−</button>
                    <input inputMode="decimal" value={iso} placeholder="0" disabled={!sku} aria-label="Isotanques" onChange={(e) => setIso(e.target.value.replace(/[^\d.,]/g, ""))} />
                    <button type="button" onClick={() => setIso(String(isoN + 1))} disabled={!sku} aria-label="Un isotanque más">+</button>
                    <span>Los que se llenaron con este vertimiento. Salen en el tablero por día y turno.</span>
                  </div>
                </div>
              )}

              {modo === "verter" && sku && valida && deMas > 0 && (
                <div className="vt-de-mas" role="alert">
                  <b>Son {cj(deMas, upc)} de más</b>
                  En BTS {hay > 0 ? <>hay <strong>{cj(hay, upc)}</strong></> : "no hay"} de este SKU{sumaFuera(sku) > 0 ? <> (y <strong>{cj(sumaFuera(sku), upc)}</strong> en otras ubicaciones: ¿faltó pasarlas a BTS?)</> : null}. Puedes registrarlo, pero queda en Control como evidencia, con tu nombre. ¿Por qué?
                  <div style={{ marginTop: 8 }}>
                    <Selector valor={motivo} onCambiar={setMotivo} opciones={motivos.map((m) => ({ valor: m, etiqueta: m }))} vacio="Escoge el motivo…" buscar={false} ariaLabel="Motivo de lo vertido de más" />
                  </div>
                  {motivo === "Otro" && <input value={otro} onChange={(e) => setOtro(e.target.value)} placeholder="Escribe el motivo" aria-label="Otro motivo" />}
                </div>
              )}
              {pasado && <p className="vt-aviso mal" style={{ margin: "14px 0 0" }}>En {desde} solo hay {cj(hay, upc)} de este SKU. Revisa la cantidad o escoge otra ubicación.</p>}

              <button type="button" className="vt-ir" disabled={!listo} onClick={() => void registrar()}>
                <span>
                  {enviando ? "Registrando…" : !sku ? "Escoge el SKU" : modo === "traer" && !desde ? "Escoge de dónde sale" : !valida ? "Escribe la cantidad"
                    : modo === "verter" ? deMas > 0 && !motivoFinal ? "Escoge por qué es de más" : `Registrar ${cj(n, upc)}`
                    : pasado ? "No hay tanto" : `Pasar ${cj(n, upc)} a BTS`}
                  {listo ? <><br /><small>{hlCaja ? `${nf2.format(n * hlCaja)} HL · ` : ""}{modo === "verter" ? `BTS · turno ${turno}${isoN ? ` · ${nf1.format(isoN)} isotanque${isoN === 1 ? "" : "s"}` : ""}` : `${desde} → BTS`}</small></> : null}
                </span>
                {Ico.ir}
              </button>
            </>}
            {aviso && <p className={"vt-aviso " + aviso.tipo} role="status" style={{ margin: "12px 0 0" }}>{aviso.texto}</p>}
          </div>
        </div>

        <aside className="vt-lado">
          <div className="vt-kpis">
            <div className="uno"><span className="vt-k">Pendiente por verter</span><b>{nf1.format(totPend)}<small>HL</small></b><small>{nf0.format(totPendCj)} cajas · {pendiente.filter((p) => p.pendiente > 0).length} SKU</small></div>
            <div><span className="vt-k">Listo en BTS</span><b>{nf1.format(totBts)}<small>HL</small></b><small>{enBts.length} SKU</small></div>
            <div><span className="vt-k">Por traer a BTS</span><b>{nf1.format(totFuera)}<small>HL</small></b><small>{[...new Set(porTraer.map((x) => x.ubicacion))].join(" · ") || "nada"}</small></div>
            <div><span className="vt-k">Hoy · todos</span><b>{nf1.format(hoyHl)}<small>HL</small></b><small>{nf1.format(hoyIso)} isotanque{hoyIso === 1 ? "" : "s"}</small></div>
            <div><span className="vt-k">Hoy · tú</span><b>{nf1.format(mioHl)}<small>HL</small></b><small>{lista.length} registro{lista.length === 1 ? "" : "s"}</small></div>
          </div>

          {top.length > 0 && (
            <div className="vt-panel">
              <h3>{modo === "verter" ? "Lo que más hay en BTS" : "Lo que más falta traer"} <em>toca uno para escogerlo</em></h3>
              <div className="vt-top">
                {top.map((x) => (
                  <button key={x.key} type="button" className={x.sku === sku && (!x.donde || x.donde === desde) ? "on" : ""} onClick={() => escoger(x.sku, x.donde || undefined)}>
                    <span className="n1"><code>{x.sku}</code>{nombreDe(x.sku)}</span>
                    <span className="n2">{cj(x.cajas, upcDe.get(x.sku))}</span>
                    {x.donde && <span className="n3">{x.donde}</span>}
                    <span className="bar"><i style={{ width: `${(x.v / maxTop) * 100}%` }} /></span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="vt-panel vt-hoy">
            <h3>Lo tuyo hoy <em>{mios.length ? `${nf2.format(mioHl)} HL vertidos` : ""}</em></h3>
            {lista.length === 0 ? <p>Todavía no has registrado nada hoy.</p> : (
              <ol>
                {lista.map((x) => {
                  const reciente = ahora - new Date(x.ts).getTime() < 15 * 60 * 1000;
                  return (
                    <li key={x.k + x.id}>
                      <time>{hora(x.ts)}</time>
                      <span className="q">
                        <span className={"vt-tipo " + x.k}>{x.k === "v" ? "Vertido" : `${x.desde} → BTS`}</span>
                        <code>{x.sku}</code>{x.desc}
                        {x.de_mas > 0 && <> <span className="vt-flag">+{cj(x.de_mas, upcDe.get(x.sku))} de más</span></>}
                      </span>
                      <span className="c">{cj(x.cajas, upcDe.get(x.sku))}</span>
                      {reciente || puedeCargar ? <button type="button" className="vt-quitar" onClick={() => void quitar(x)}>Quitar</button> : <span />}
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
