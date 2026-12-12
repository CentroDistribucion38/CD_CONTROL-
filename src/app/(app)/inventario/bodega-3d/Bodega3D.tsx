"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type PointerEvent as EvPuntero, type MouseEvent as EvRaton } from "react";
import type { FotoBodega, Plano, DatoModulo, MaterialEnModulo } from "@/modulos/inventario/bodega3d/tipos";
import { llaveDe } from "@/modulos/inventario/bodega3d/tipos";
import type { PlanoCrudo } from "@/modulos/inventario/bodega3d/plano";
import { planUnificar, type PlanUnificar } from "@/modulos/inventario/bodega3d/unificar";
import type { Encuadre, Escena, Modo, Vista } from "./escena";
import { COLOR_FRANJA, COLOR_SOBRE, colorConteo, colorMixeo, colorOcupacion, colorSku } from "./colores";
import { Minimapa } from "./Minimapa";
import { useRouter } from "next/navigation";
import { Selector } from "@/components/Selector";

/* =====================================================================
   INVENTARIO · BODEGA 3D — la AG22 · Bodega 38 como es, con lo que tiene.

   ARRIBA las cifras; cada una abre el modo que la explica (tocar «Riesgo
   FEFO» pinta la bodega por fecha de salida). EN EL CENTRO la bodega.
   AL LADO, la ficha del módulo que se toca. ABAJO, cerrado, lo que no cabe
   en el plano. Nada se inventa: lo que no está contado no se pinta.
   ===================================================================== */
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const pct = (x: number) => `${nf.format(Math.round(x * 100))} %`;
const fechaCorta = (s: string | null) => {
  if (!s) return "—";
  const d = new Date(s.length <= 10 ? `${s}T12:00:00` : s);
  return d.toLocaleDateString("es-CO", { day: "numeric", month: "short" }).replace(".", "");
};

/** «jueves 11 de dic» — el día del conteo, en el encabezado. */
const diaLargo = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "short" }).replace(".", "");
const hoyCo = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

/** Los modos de la pantalla: los de la escena más «Unificar» (la escena lo pinta como Mixeo, resaltando lo que se mueve). */
type ModoUI = Modo | "unificar";
const MODOS: { k: ModoUI; t: string; que: string }[] = [
  { k: "ocupacion", t: "Ocupación", que: "Cada módulo según lo que tiene contra su capacidad del maestro." },
  { k: "producto", t: "Producto", que: "Un color por SKU: se ve dónde está cada producto." },
  { k: "mixeo", t: "Mixeo", que: "Cada lado del módulo (derecha e izquierda) por cuántos SKU tiene: verde un solo SKU, ámbar dos, rojo tres o más." },
  { k: "unificar", t: "Unificar", que: "Lo que el sistema propone mover para juntar cada SKU, dejar lados puros y liberar espacio." },
  { k: "fefo", t: "Riesgo FEFO", que: "Por fecha de salida: lo rojo y naranja debe salir primero." },
  { k: "conteo", t: "Último conteo", que: "Días desde que se contó cada módulo." },
  { k: "novedades", t: "Novedades", que: "Avería y PNC encontradas al contar." },
];

/* LOS ÍCONOS del encuadre y la vuelta: el mismo trazo que los del zoom. */
const ic = (d: string) => <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" /></svg>;
const IC_ENCUADRE = ic("M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M10 10h4v4h-4z");
const IC_GIRO = ic("M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4");
const IC_PAUSA = ic("M9 6v12M15 6v12");
const icv = (d: string) => <svg viewBox="0 0 32 24" width="40" height="30" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>;
const ENCUADRES: { k: Encuadre; t: string; ic: React.ReactNode }[] = [
  { k: "arriba", t: "Desde arriba", ic: icv("M8 3h16v18H8zM12 6h8v3h-8zM12 11h8v3h-8zM12 16h8v2h-8z") },
  { k: "tres4", t: "En 3/4", ic: icv("M16 3l11 5v9l-11 5-11-5V8zM5 8l11 5 11-5M16 13v9") },
  { k: "frente", t: "De frente", ic: icv("M4 21L12 5h8l8 16zM10 13h12M7 17h18") },
  { k: "lado", t: "De lado", ic: icv("M2 20h28M4 20V9h7v11M13 20V7h7v13M22 20v-9h6v9") },
];
/** Velocidad de la vuelta automática, en vueltas por minuto. */
const VELOCIDADES = [{ v: 0.5, t: "Lenta" }, { v: 1, t: "Normal" }, { v: 2, t: "Rápida" }, { v: 4, t: "Muy rápida" }];

/** Cuántos SKU distintos tiene una lista (lo que pesa algo). */
const skusDe = (mats: MaterialEnModulo[]) => mats.filter((x) => x.estibas > 0).length;
const MIXEO_TXT = (n: number) => (n <= 1 ? "Puro" : n === 2 ? "Mixeado · 2 SKU" : `Mixeado · ${n} SKU`);

const FRANJA_TXT: Record<string, string> = {
  vencido: "Vencido", pasado: "Fuera de despacho", semana: "0–7 días", quince: "8–15 días", mes: "16–30 días", ok: "+30 días", sinfecha: "Sin fecha",
};

type Props = { foto: FotoBodega };

export function Bodega3D({ foto }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const esc = useRef<Escena | null>(null);
  const [plano, setPlano] = useState<Plano | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modo, setModo] = useState<ModoUI>("ocupacion");
  const [entreCalles, setEntreCalles] = useState(false);
  const [planSel, setPlanSel] = useState<string | null>(null);
  const [todosPlanes, setTodosPlanes] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>("aerea");
  const [busca, setBusca] = useState("");
  const [abierta, setAbierta] = useState(false);
  const [sku, setSku] = useState<string | null>(null);
  const [resaltar, setResaltar] = useState<{ que: string; ids: Set<string> } | null>(null);
  const [pasa, setPasa] = useState<{ id: string; x: number; y: number } | null>(null);
  const [lista, setLista] = useState(true);
  const [calle, setCalle] = useState<string | null>(null);
  /* EL DÍA DEL CONTEO: siempre el de hoy; otro día se escoge en la lista (va en la dirección, ?dia=AAAA-MM-DD). */
  const router = useRouter();
  const [cargandoDia, startDia] = useTransition();
  const hoy = hoyCo();
  const opcDias = useMemo(() => (foto.dias ?? []).map((d) => ({
    valor: d.dia, etiqueta: `${d.dia === hoy ? "Hoy · " : ""}${diaLargo(d.dia)}`,
    nota: `${nf.format(d.recorridos)} ${d.recorridos === 1 ? "recorrido" : "recorridos"} · ${nf.format(d.ubicaciones)} ubicaciones`,
  })), [foto.dias, hoy]);
  const verDia = (d: string) => { if (d && d !== foto.dia) startDia(() => router.push(d === hoy ? "/inventario/bodega-3d" : `/inventario/bodega-3d?dia=${d}`)) };
  /* ENCUADRAR LO ESCOGIDO y LA VUELTA AUTOMÁTICA: la velocidad la elige la persona y se recuerda en este equipo. */
  const [encuadre, setEncuadre] = useState(false);
  const [girando, setGirando] = useState(false);
  const [vel, setVel] = useState(1);
  useEffect(() => { try { const v = Number(localStorage.getItem("b3-vel")); if (VELOCIDADES.some((x) => x.v === v)) setVel(v) } catch { /* sin almacenamiento */ } }, []);
  /* PANTALLA COMPLETA: doble clic en la bodega (o el botón ⛶). Donde el navegador no la deja (iPhone), la bodega tapa la página. */
  const cuerpo = useRef<HTMLDivElement>(null);
  const [completa, setCompleta] = useState(false);
  const [completaNativa, setCompletaNativa] = useState(false);
  useEffect(() => {
    const cambio = () => { const si = !!document.fullscreenElement; setCompletaNativa(si); if (!si) setCompleta(false) };
    document.addEventListener("fullscreenchange", cambio);
    return () => document.removeEventListener("fullscreenchange", cambio);
  }, []);
  const pantallaCompleta = () => {
    if (document.fullscreenElement) { void document.exitFullscreen(); return }
    if (completa) { setCompleta(false); return }
    const el = cuerpo.current;
    setCompleta(true);
    if (el?.requestFullscreen) el.requestFullscreen().catch(() => { /* sin permiso: queda la versión que tapa la página */ });
  };
  /* En el celular la leyenda arranca cerrada: tapa media bodega. */
  useEffect(() => { if (window.innerWidth < 640) setLista(false) }, []);

  /* EL PLANO se carga aparte (es grande y solo lo necesita esta pantalla). */
  useEffect(() => {
    let vivo = true;
    Promise.all([import("@/modulos/inventario/bodega3d/plano-ag22.json"), import("@/modulos/inventario/bodega3d/plano")])
      .then(([m, { abrirPlano }]) => { if (vivo) setPlano(abrirPlano((m.default ?? m) as unknown as PlanoCrudo)) })
      .catch(() => vivo && setError("No se pudo cargar el plano de la bodega."));
    return () => { vivo = false };
  }, []);

  /* LAS CALLES del plano, en el orden en que se recorren: A, B, C, D, E, ES y los pasivos (P). */
  const calles = useMemo(() => {
    const orden = ["A", "B", "C", "D", "E", "EST", "P"];
    const pos = (c: string) => { const i = orden.indexOf(c); return i < 0 ? 99 : i };
    return [...new Set((plano?.modulos ?? []).map((m) => m.calle))].sort((a, b) => pos(a) - pos(b) || a.localeCompare(b));
  }, [plano]);
  const calleTxt = (c: string) => (c === "EST" ? "ES" : c);

  /* Lo del maestro, por módulo del plano. */
  const datoDe = useMemo(() => {
    const m = new Map<string, DatoModulo | undefined>();
    for (const x of plano?.modulos ?? []) m.set(x.id, foto.modulos[llaveDe(x) ?? ""]);
    return m;
  }, [plano, foto.modulos]);

  /* LAS CIFRAS DE ARRIBA: solo de los módulos que están en el plano (lo de afuera va abajo, aparte). */
  const k = useMemo(() => {
    let est = 0, cap = 0, estConCap = 0, libres = 0, pasados = 0, riesgo = 0, viejos = 0, nunca = 0, novedades = 0, sobre = 0;
    const idsPasados = new Set<string>(), idsViejos = new Set<string>(), idsRiesgo = new Set<string>(), idsNov = new Set<string>();
    const calleDe = new Map((plano?.modulos ?? []).map((m) => [m.id, m.calle]));
    const deSobre = new Set((plano?.modulos ?? []).filter((m) => m.sobre).map((m) => m.id));
    for (const [id, d] of datoDe) {
      if (!d) continue;
      if (calle && calleDe.get(id) !== calle) continue;
      est += d.estibas;
      /* SOBREOCUPACIÓN: lo que hay ahí cuenta como estibas de más contra la capacidad normal, pero la zona no suma
         capacidad ni posiciones libres, y no se espera que se cuente si está vacía. */
      if (deSobre.has(id)) {
        sobre += d.estibas; estConCap += d.estibas;
        for (const x of d.materiales) {
          if (["vencido", "pasado", "semana", "quince"].includes(x.franja)) { riesgo += x.estibas; idsRiesgo.add(id) }
          if (x.averia || x.pnc) { novedades += x.estibas; idsNov.add(id) }
        }
        continue;
      }
      if (d.capacidad) {
        cap += d.capacidad; estConCap += d.estibas;
        libres += Math.max(0, d.capacidad - d.estibas);
        if (d.estibas > d.capacidad) { pasados++; idsPasados.add(id) }
      }
      for (const x of d.materiales) {
        if (["vencido", "pasado", "semana", "quince"].includes(x.franja)) { riesgo += x.estibas; idsRiesgo.add(id) }
        if (x.averia || x.pnc) { novedades += x.estibas; idsNov.add(id) }
      }
      /* SIN CONTAR ESE DÍA: módulos del plano que el día escogido no tuvieron ningún conteo. */
      if (!d.contado) { viejos++; idsViejos.add(id) }
    }
    const fuera = foto.fuera.reduce((s, f) => s + f.estibas, 0);
    return { est, cap, ocup: cap ? estConCap / cap : 0, libres, pasados, riesgo, viejos, nunca, novedades, fuera, sobre, idsPasados, idsViejos, idsRiesgo, idsNov };
  }, [datoDe, foto.fuera, calle, plano]);

  /* LA ESCENA: se arma una vez, con el plano. */
  useEffect(() => {
    if (!plano || !caja.current) return;
    let vivo = true;
    let e: Escena | null = null;
    (async () => {
      try {
        const { Escena } = await import("./escena");
        if (!vivo || !caja.current) return;
        const movil = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 760;
        const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        e = new Escena(caja.current, plano, { movil, quieto });
        e.alTocar = (id) => setSel(id);
        e.alPasar = (id, x, y) => setPasa(id ? { id, x, y } : null);
        e.alGiro = (g) => setGirando(g);
        esc.current = e;
        e.pintar({ modo: "ocupacion", datos: foto.modulos, sku: null, resaltar: null, calle: null });
      } catch {
        setError("Este equipo no pudo abrir el 3D (WebGL apagado o sin memoria).");
      }
    })();
    return () => { vivo = false; e?.destruir(); esc.current = null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plano]);

  /* Cada cambio de modo, búsqueda o resaltado vuelve a pintar las estibas. */
  const primera = useRef(true);
  useEffect(() => {
    if (primera.current) { primera.current = false; return }
    esc.current?.pintar({ modo: modo === "unificar" ? "mixeo" : modo, datos: foto.modulos, sku, resaltar: resaltar?.ids ?? null, calle });
  }, [modo, sku, resaltar, calle, foto.modulos]);
  const escogerCalle = (c: string | null) => {
    setCalle(c);
    /* La ficha abierta de un módulo de otra calle se cierra: si no, «Recorrer» llevaría a un módulo apagado. */
    if (c && sel && plano?.modulos.find((x) => x.id === sel)?.calle !== c) setSel(null);
    if (c) esc.current?.enfocarCalle(c);
    else if (!esc.current?.caminando) esc.current?.vista("aerea");
  };

  /* Escoger un módulo de otra calle cambia el filtro a su calle: si no, se llega a un módulo vacío. */
  useEffect(() => {
    const m = sel ? plano?.modulos.find((x) => x.id === sel) : null;
    if (m && calle && m.calle !== calle) setCalle(m.calle);
    esc.current?.escoger(sel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  /* EL TECLADO AL CAMINAR: flechas o WASD, Q/E de lado, Shift corre, Esc sale. No se roba las teclas de la búsqueda. */
  const caminando = vista === "recorrido";
  const [ayuda, setAyuda] = useState(false);
  useEffect(() => {
    if (!caminando) return;
    setAyuda(true);
    const fuera = window.setTimeout(() => setAyuda(false), 7000);
    const propias = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ShiftLeft", "ShiftRight"]);
    const escribiendo = (ev: KeyboardEvent) => { const t = ev.target as HTMLElement | null; return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) };
    const abajo = (ev: KeyboardEvent) => {
      if (escribiendo(ev) || !propias.has(ev.code)) return;
      ev.preventDefault(); setAyuda(false);
      esc.current?.tecla(ev.code, true);
    };
    const arriba = (ev: KeyboardEvent) => { if (propias.has(ev.code)) esc.current?.tecla(ev.code, false) };
    window.addEventListener("keydown", abajo);
    window.addEventListener("keyup", arriba);
    return () => { window.clearTimeout(fuera); window.removeEventListener("keydown", abajo); window.removeEventListener("keyup", arriba) };
  }, [caminando]);
  const cambiarVista = (v: Vista) => { setVista(v); esc.current?.vista(v) };
  /* Un botón del mando: se mueve mientras se mantiene apretado (dedo o ratón). */
  const boton = (m: { av?: number; gi?: number; la?: number }) => ({
    onPointerDown: (e: EvPuntero) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setAyuda(false); esc.current?.mando(m) },
    onPointerUp: () => esc.current?.mando(null), onPointerCancel: () => esc.current?.mando(null), onLostPointerCapture: () => esc.current?.mando(null),
    onContextMenu: (e: EvRaton) => e.preventDefault(),
  });
  useEffect(() => {
    const t = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      if (!document.fullscreenElement) setCompleta(false);
      setAbierta(false);
      setEncuadre(false);
      /* Esc primero cierra la ficha; si no hay ficha y se está caminando, sale del recorrido. */
      setSel((s) => { if (!s && esc.current?.caminando) { setVista("aerea"); esc.current?.vista("aerea") } return null });
    };
    window.addEventListener("keydown", t); return () => window.removeEventListener("keydown", t)
  }, []);

  /* Con una calle escogida, la búsqueda, la leyenda y las cifras se quedan en esa calle. */
  const enCalle = useMemo(() => {
    const ids = new Set<string>();
    for (const m of plano?.modulos ?? []) if (!calle || m.calle === calle) ids.add(m.id);
    return ids;
  }, [plano, calle]);

  /* LA BÚSQUEDA: por módulo («B30»), por SKU o por nombre de producto. */
  const opciones = useMemo(() => {
    const q = busca.trim().toUpperCase();
    if (!q || !plano) return [] as { tipo: "mod" | "sku"; id: string; t: string; n: string }[];
    const out: { tipo: "mod" | "sku"; id: string; t: string; n: string }[] = [];
    for (const m of plano.modulos) if (enCalle.has(m.id) && m.id.startsWith(q)) out.push({ tipo: "mod", id: m.id, t: m.id, n: `${nf1.format(datoDe.get(m.id)?.estibas ?? 0)} estibas` });
    const skus = new Map<string, { nombre: string; est: number; mods: number }>();
    for (const [id, d] of datoDe) for (const x of d?.materiales ?? []) {
      if (!enCalle.has(id)) continue;
      if (!x.sku.toUpperCase().startsWith(q) && !x.nombre.toUpperCase().includes(q)) continue;
      const s = skus.get(x.sku) ?? { nombre: x.nombre, est: 0, mods: 0 };
      s.est += x.estibas; s.mods++; skus.set(x.sku, s);
    }
    for (const [s, v] of [...skus].sort((a, b) => b[1].est - a[1].est)) out.push({ tipo: "sku", id: s, t: `${s} · ${v.nombre}`, n: `${nf1.format(v.est)} est. en ${v.mods} ${v.mods === 1 ? "módulo" : "módulos"}` });
    return out.slice(0, 12);
  }, [busca, plano, datoDe, enCalle]);

  const escogerOpcion = (o: { tipo: "mod" | "sku"; id: string }) => {
    setAbierta(false);
    if (o.tipo === "mod") { setSku(null); setResaltar(null); setSel(o.id); setBusca(o.id); return }
    setSku(o.id); setResaltar(null); setModo((m) => (m === "ocupacion" ? "producto" : m));
    const nom = [...datoDe.values()].flatMap((d) => d?.materiales ?? []).find((x) => x.sku === o.id)?.nombre ?? "";
    setBusca(`${o.id} · ${nom}`);
    setSel(null);
    /* Con una calle escogida, la cámara se queda en esa calle. */
    if (calle) esc.current?.enfocarCalle(calle);
    else if (!esc.current?.caminando) esc.current?.vista("aerea");
  };
  const limpiar = () => { setBusca(""); setSku(null); setResaltar(null) };

  /* LO QUE EL MAESTRO TIENE Y EL PLANO NO DIBUJA: la numeración del layout no siempre es la del maestro. Se dice, no se esconde. */
  const sinPlano = useMemo(() => {
    if (!plano) return [] as { clave: string; estibas: number; capacidad: number | null }[];
    const en = new Set(plano.modulos.map((m) => llaveDe(m)));
    return Object.values(foto.modulos).filter((d) => !en.has(d.clave) && d.estibas > 0)
      .map((d) => ({ clave: d.clave, estibas: d.estibas, capacidad: d.capacidad }))
      .sort((a, b) => a.clave.localeCompare(b.clave, "es", { numeric: true }));
  }, [plano, foto.modulos]);
  const sinPlanoEst = sinPlano.reduce((s, x) => s + x.estibas, 0);

  /* Cuánto hay del SKU buscado (en la calle, si hay una escogida) y en cuántos módulos. */
  const skuEn = useMemo(() => {
    if (!sku) return null;
    let e = 0, n = 0;
    for (const [id, d] of datoDe) {
      if (!enCalle.has(id)) continue;
      const x = d?.materiales.find((y) => y.sku === sku);
      if (x) { e += x.estibas; n++ }
    }
    return { e, n };
  }, [sku, datoDe, enCalle]);

  const ficha = sel ? plano?.modulos.find((m) => m.id === sel) ?? null : null;

  /* LO QUE SE ENCUADRA: el SKU buscado (en su calle), lo resaltado, la calle escogida o el módulo abierto; si no, toda la bodega. */
  const encuadrables = useMemo(() => {
    if (!plano) return null;
    if (sku) return plano.modulos.filter((m) => enCalle.has(m.id) && datoDe.get(m.id)?.materiales.some((x) => x.sku === sku)).map((m) => m.id);
    if (resaltar) return [...resaltar.ids].filter((id) => enCalle.has(id));
    if (calle) return plano.modulos.filter((m) => m.calle === calle).map((m) => m.id);
    if (sel) return [sel];
    return null;
  }, [plano, sku, resaltar, calle, sel, enCalle, datoDe]);
  const queEncuadra = sku ? `${busca || sku}${calle ? ` · calle ${calleTxt(calle)}` : ""}` : resaltar ? "Los módulos resaltados" : calle ? `Calle ${calleTxt(calle)}` : sel ? `Módulo ${sel}` : "Toda la bodega";
  const encuadrar = (v: Encuadre) => {
    if (esc.current?.caminando) setVista("aerea");
    esc.current?.encuadrar(encuadrables, v);
  };
  const girar = (v = vel) => { if (esc.current?.caminando) return; esc.current?.girar(girando && v === vel ? null : v) };
  const escogerVel = (v: number) => {
    setVel(v);
    try { localStorage.setItem("b3-vel", String(v)) } catch { /* sin almacenamiento */ }
    if (girando) esc.current?.girar(v);
  };
  const dato = sel ? datoDe.get(sel) : undefined;
  const capPlano = ficha ? ficha.celdas.reduce((s, c) => s + c[4], 0) : 0;
  const pasaDato = pasa ? datoDe.get(pasa.id) : undefined;

  /* LA LEYENDA del modo (y en Producto, los SKU que más ocupan). */
  const leyenda = useMemo(() => {
    if (modo === "ocupacion") return [["#8ce99a", "Menos de 50 %"], ["#2f9e44", "50–84 %"], ["#f2a900", "85–100 %"], ["#e03131", "Pasado de capacidad"], [COLOR_SOBRE, "En zona de sobreocupación"], ["#adb5bd", "Sin capacidad en el maestro"]];
    if (modo === "fefo") return Object.entries(FRANJA_TXT).map(([f, t]) => [COLOR_FRANJA[f], t]);
    if (modo === "conteo") return [[colorConteo(0), "Hoy o ayer"], [colorConteo(5), "2–7 días"], [colorConteo(10), "8–14 días"], [colorConteo(20), "Más de 14 días"], [colorConteo(null), "Nunca"]];
    if (modo === "novedades") return [["#e03131", "Avería"], ["#7048e8", "PNC"], ["#d0d5db", "Sin novedad"]];
    if (modo === "mixeo" || modo === "unificar") {
      /* Se cuentan LADOS (E10_DER, E10_IZQ); un módulo sin lados en el maestro cuenta como uno. */
      const n = [0, 0, 0];
      for (const [id, d] of datoDe) {
        if (!enCalle.has(id) || !d) continue;
        const grupos = d.lados.length ? d.lados.map((l) => l.materiales) : [d.materiales];
        for (const g of grupos) { const k = skusDe(g); if (k) n[Math.min(k, 3) - 1]++ }
      }
      return [[colorMixeo(1), `Puro · un solo SKU · ${nf.format(n[0])} lados`], [colorMixeo(2), `Mixeado · 2 SKU · ${nf.format(n[1])} lados`], [colorMixeo(3), `Mixeado · 3 o más · ${nf.format(n[2])} lados`]];
    }
    const por = new Map<string, { n: string; e: number }>();
    for (const [id, d] of datoDe) {
      if (!enCalle.has(id)) continue;
      for (const x of d?.materiales ?? []) { const v = por.get(x.sku) ?? { n: x.nombre, e: 0 }; v.e += x.estibas; por.set(x.sku, v) }
    }
    if (sku) { const v = por.get(sku); return v ? [[colorSku(sku), `${sku} · ${v.n} · ${nf1.format(v.e)} est.`]] : [] }
    return [...por].sort((a, b) => b[1].e - a[1].e).slice(0, 8).map(([s, v]) => [colorSku(s), `${s} · ${v.n}`]);
  }, [modo, datoDe, enCalle, sku]);

  /* UNIFICAR: la propuesta del sistema para juntar cada SKU y liberar lados (ver unificar.ts). */
  const unif = useMemo(() => (plano ? planUnificar(plano.modulos, foto.modulos, { entreCalles }) : null), [plano, foto.modulos, entreCalles]);
  const planesVis = useMemo(() => (unif?.planes ?? []).filter((p) => !calle || p.calle === calle), [unif, calle]);
  const idsPlan = (p: PlanUnificar) => [p.origenMod, ...p.movs.map((m) => m.destinoMod)];
  const planEscogido = planSel ? planesVis.find((p) => p.origen === planSel) ?? null : null;
  useEffect(() => {
    if (modo !== "unificar") return;
    const ids = new Set(planEscogido ? idsPlan(planEscogido) : planesVis.flatMap(idsPlan));
    setResaltar(ids.size ? { que: "unificar", ids } : null);
  }, [modo, planesVis, planEscogido]);
  const verUnificar = () => { setModo("unificar"); setSku(null); setBusca(""); setPlanSel(null); setSel(null); setVista("aerea"); esc.current?.vista("aerea") };
  const escogerPlan = (p: PlanUnificar) => {
    const ya = planSel === p.origen;
    setPlanSel(ya ? null : p.origen);
    setSel(ya ? null : p.origenMod);
    /* Después de abrir la ficha (que acerca la cámara al módulo): se encuadra el origen con sus destinos, desde arriba. */
    if (!ya) { if (esc.current?.caminando) setVista("aerea"); window.setTimeout(() => esc.current?.encuadrar(idsPlan(p), "arriba"), 60) }
  };
  const ubiTxt = (u: string) => u.replace(/_IZQ$/, " izq").replace(/_DER$/, " der");

  const irA = (m: ModoUI, ids: Set<string> | null, que: string) => {
    setModo(m); setSku(null); setBusca("");
    setResaltar(ids && ids.size ? { que, ids } : null);
    setSel(null);
    setVista("aerea");
    esc.current?.vista("aerea");
  };

  const compartir = async () => {
    const url = esc.current?.foto();
    if (!url) return;
    const a = document.createElement("a");
    a.href = url; a.download = `bodega-38-3d-${new Date().toISOString().slice(0, 10)}.png`; a.click();
  };

  return (
    <div className="b3">
      <header className="b3-cab">
        <div>
          <p className="b3-ojo">Inventario · Bodega 3D</p>
          <h1>AG22 · Bodega 38</h1>
          <p className="b3-sub">
            {foto.dia
              ? <>Lo contado el <b>{diaLargo(foto.dia)}</b>{foto.dia === hoy ? " (hoy)" : ""}: el último recorrido cerrado de ese día en cada ubicación · {nf.format(foto.recorridos)} {foto.recorridos === 1 ? "recorrido" : "recorridos"}. </>
              : <>Todavía no hay conteos cerrados. </>}
            Plano: layout 2026 de la bodega, a piso.
          </p>
          {foto.pedido && <p className="b3-sub b3-sub-ojo">{foto.pedido === hoy ? "Hoy todavía no hay recorridos cerrados" : `El ${diaLargo(foto.pedido)} no tiene recorridos cerrados`}: se muestra el último día con conteo.</p>}
        </div>
        {opcDias.length > 0 && (
          <div className={"b3-dia" + (cargandoDia ? " cargando" : "")}>
            <small>Conteo del día</small>
            <Selector ariaLabel="Día del conteo" valor={foto.dia ?? ""} onCambiar={verDia} opciones={opcDias} />
            {foto.dia !== hoy && opcDias.some((o) => o.valor === hoy) && <button type="button" onClick={() => verDia(hoy)}>Volver a hoy</button>}
          </div>
        )}
      </header>

      {foto.falta && <p className="b3-aviso mal">{foto.error ? <>No se pudo leer el conteo. La base respondió: <b>{foto.error}</b></> : "Falta preparar el inventario en Supabase: sin él no hay qué pintar."}</p>}

      <section className="b3-kpis" aria-label="Resumen de la bodega">
        <button type="button" className={modo === "ocupacion" && !resaltar ? "on" : ""} onClick={() => irA("ocupacion", null, "")}>
          <span>Ocupación</span><b>{pct(k.ocup)}</b><small>{nf.format(k.est)} de {nf.format(k.cap)} estibas</small>
          {k.sobre > 0 && <small className="b3-k-sobre">{nf1.format(k.sobre)} en sobreocupación</small>}
          <i className="b3-barra"><s style={{ width: `${Math.min(100, k.ocup * 100)}%` }} /></i>
        </button>
        <button type="button" className={modo === "unificar" ? "on" : ""} onClick={verUnificar} title="Ver qué mover para ganar espacio">
          <span>Posiciones libres</span><b>{nf.format(k.libres)}</b><small>estibas que aún caben</small>
          {unif && unif.liberadas > 0 && <small className="b3-k-unif">+{nf.format(unif.liberadas)} unificando</small>}
        </button>
        <button type="button" className={resaltar?.que === "pasados" ? "on" : ""} onClick={() => irA("ocupacion", k.idsPasados, "pasados")}>
          <span>Módulos pasados</span><b className={k.pasados ? "mal" : ""}>{nf.format(k.pasados)}</b><small>con más de lo que caben</small>
        </button>
        <button type="button" className={modo === "fefo" ? "on" : ""} onClick={() => irA("fefo", k.idsRiesgo, "riesgo")}>
          <span>Riesgo FEFO</span><b className={k.riesgo ? "mal" : ""}>{nf.format(k.riesgo)}</b><small>estibas que salen en ≤ 15 días</small>
        </button>
        <button type="button" className={modo === "conteo" ? "on" : ""} onClick={() => irA("conteo", k.idsViejos, "viejos")}>
          <span>Sin contar ese día</span><b className={k.viejos ? "mal" : ""}>{nf.format(k.viejos)}</b><small>módulos del plano sin conteo</small>
        </button>
        <button type="button" className={modo === "novedades" ? "on" : ""} onClick={() => irA("novedades", k.idsNov, "novedades")}>
          <span>Avería y PNC</span><b>{nf.format(k.novedades)}</b><small>estibas con novedad</small>
        </button>
      </section>

      <div className="b3-barra-h">
        <div className="b3-seg" role="group" aria-label="Cómo pintar la bodega">
          {MODOS.map((m) => (
            <button key={m.k} type="button" aria-pressed={modo === m.k} title={m.que} onClick={() => { if (m.k === "unificar") { verUnificar(); return } if (resaltar?.que === "unificar") setResaltar(null); setPlanSel(null); setModo(m.k); if (m.k !== "producto" && m.k !== "fefo") setSku(null) }}>{m.t}</button>
          ))}
        </div>
        <div className="b3-busca">
          <input value={busca} placeholder="Buscar módulo, SKU o producto…" aria-label="Buscar módulo, SKU o producto"
            onChange={(e) => { setBusca(e.target.value); setAbierta(true) }} onFocus={() => setAbierta(true)}
            onKeyDown={(e) => { if (e.key === "Enter" && opciones[0]) escogerOpcion(opciones[0]) }} />
          {(busca || sku) && <button type="button" className="b3-x" onClick={limpiar} aria-label="Limpiar la búsqueda">×</button>}
          {abierta && opciones.length > 0 && (
            <ul className="b3-sug" role="listbox">
              {opciones.map((o) => (
                <li key={o.tipo + o.id}><button type="button" onClick={() => escogerOpcion(o)}>
                  <b>{o.tipo === "mod" ? `Módulo ${o.t}` : o.t}</b><small>{o.n}</small></button></li>
              ))}
            </ul>
          )}
        </div>
        <div className="b3-seg" role="group" aria-label="Vista">
          {([["aerea", "Aérea"], ["plano", "Plano"], ["recorrido", "Recorrer"]] as [Vista, string][]).map(([v, t]) => (
            <button key={v} type="button" aria-pressed={vista === v} onClick={() => cambiarVista(v)} className={v === "recorrido" ? "b3-recorrer" : undefined}>
              {v === "recorrido" && <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="4.5" r="2.3" fill="currentColor" /><path d="M9.5 8.5h5l1.2 6h-1.9l-.8 7h-2l-.8-7H8.3z" fill="currentColor" /></svg>}
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="b3-calles" role="group" aria-label="Filtrar por calle">
        <span>Calle</span>
        <button type="button" aria-pressed={!calle} onClick={() => escogerCalle(null)}>Todas</button>
        {calles.map((c) => {
          const ms = plano?.modulos.filter((m) => m.calle === c) ?? [];
          let e = 0, cap = 0;
          for (const m of ms) { const d = datoDe.get(m.id); if (d) { e += d.estibas; if (d.capacidad && !m.sobre) cap += d.capacidad } }
          return (
            <button key={c} type="button" aria-pressed={calle === c} onClick={() => escogerCalle(calle === c ? null : c)} title={`Calle ${calleTxt(c)}: ${ms.length} módulos`}>
              <b>{calleTxt(c)}</b>{cap ? <small>{pct(e / cap)}</small> : null}
            </button>
          );
        })}
      </div>

      <div ref={cuerpo} className={"b3-cuerpo" + (ficha ? " con-ficha" : "") + (completa || completaNativa ? " completa" : "")}>
        <div className={"b3-lienzo" + (caminando ? " caminando" : "")}>
          <div ref={caja} className="b3-gl" onDoubleClick={(e) => { e.preventDefault(); pantallaCompleta() }} />
          {caminando && (<>
            <button type="button" className="b3-salir" onClick={() => cambiarVista("aerea")}>← Salir del recorrido</button>
            {ayuda && <p className="b3-ayuda" role="status"><b>Arrastra</b> para mirar · <b>toca el piso</b> para caminar hasta ahí · <b>toca un módulo</b> para ver qué tiene · flechas o <b>W A S D</b></p>}
            <div className="b3-mando" role="group" aria-label="Caminar">
              <button type="button" aria-label="Girar a la izquierda" {...boton({ gi: 1 })}>↺</button>
              <button type="button" aria-label="Adelante" className="fuerte" {...boton({ av: 1 })}>▲</button>
              <button type="button" aria-label="Girar a la derecha" {...boton({ gi: -1 })}>↻</button>
              <button type="button" aria-label="Un paso a la izquierda" {...boton({ la: -1 })}>◀</button>
              <button type="button" aria-label="Atrás" {...boton({ av: -1 })}>▼</button>
              <button type="button" aria-label="Un paso a la derecha" {...boton({ la: 1 })}>▶</button>
            </div>
            {plano && <Minimapa plano={plano} esc={esc} datos={datoDe} modo={modo === "unificar" ? "mixeo" : modo} />}
          </>)}
          {!plano && !error && <p className="b3-msg">Armando la bodega…</p>}
          {error && <p className="b3-msg mal">{error}</p>}
          {calle && !sku && !resaltar && !caminando && (
            <p className="b3-filtro">Calle <b>{calleTxt(calle)}</b> · {nf.format(k.est)} de {nf.format(k.cap)} estibas · {pct(k.ocup)}<button type="button" onClick={() => escogerCalle(null)}>Ver todas</button></p>
          )}
          {(sku || resaltar) && (
            <p className="b3-filtro">
              {sku ? <>{calle ? <>Calle <b>{calleTxt(calle)}</b> · </> : null}<b>{busca || sku}</b>{skuEn ? <> · {skuEn.n ? `${nf1.format(skuEn.e)} estibas en ${skuEn.n} ${skuEn.n === 1 ? "módulo" : "módulos"}` : "no hay en esta calle"}</> : null}</> : resaltar?.que === "pasados" ? <>Resaltados los <b>{resaltar.ids.size}</b> módulos pasados de capacidad</>
                : resaltar?.que === "riesgo" ? <>Resaltados los <b>{resaltar.ids.size}</b> módulos con salida en ≤ 15 días</>
                : resaltar?.que === "viejos" ? <>Resaltados los <b>{resaltar.ids.size}</b> módulos sin conteo ese día</>
                : resaltar?.que === "unificar" ? (planEscogido ? <>{planEscogido.accion === "vaciar" ? "Vaciar" : "Dejar puro"} <b>{ubiTxt(planEscogido.origen)}</b> · {planEscogido.movs.length} {planEscogido.movs.length === 1 ? "movimiento" : "movimientos"}</> : <>Unificar · <b>{planesVis.length}</b> lados para vaciar o dejar puros</>)
                : <>Resaltados los <b>{resaltar?.ids.size}</b> módulos con avería o PNC</>}
              <button type="button" onClick={() => { if (resaltar?.que === "unificar") { setModo("mixeo"); setPlanSel(null) } limpiar() }}>Ver todo</button>
            </p>
          )}
          {/* Dos grupos iguales: acercar/alejar, y pantalla completa/descargar. Todos con icono del mismo trazo y centrados. */}
          <div className="b3-zoom">
            <div className="b3-grupo">
              <button type="button" onClick={() => esc.current?.acercar(0.7)} aria-label="Acercar" title="Acercar"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" /></svg></button>
              <button type="button" onClick={() => esc.current?.acercar(1.4)} aria-label="Alejar" title="Alejar"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" /></svg></button>
            </div>
            {vista !== "recorrido" && (
              <div className="b3-grupo">
                <button type="button" className={encuadre ? "activo" : ""} onClick={() => setEncuadre((x) => !x)} aria-expanded={encuadre} aria-label="Encuadrar lo escogido" title="Encuadrar lo escogido: desde arriba, en 3/4, de frente o de lado">{IC_ENCUADRE}</button>
                <button type="button" className={girando ? "activo" : ""} onClick={() => girar()} aria-pressed={girando} aria-label={girando ? "Parar la vuelta automática" : "Vuelta automática"} title={girando ? "Parar la vuelta" : `Vuelta automática (${VELOCIDADES.find((x) => x.v === vel)?.t.toLowerCase()})`}>{girando ? IC_PAUSA : IC_GIRO}</button>
              </div>
            )}
            <div className="b3-grupo">
              <button type="button" onClick={pantallaCompleta} aria-label={completa || completaNativa ? "Salir de pantalla completa" : "Pantalla completa"} title={completa || completaNativa ? "Salir de pantalla completa (Esc)" : "Pantalla completa (o doble clic en la bodega)"}>
                {completa || completaNativa
                  ? <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" /></svg>
                  : <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" /></svg>}
              </button>
              <button type="button" onClick={compartir} aria-label="Descargar una imagen de lo que se ve" title="Descargar imagen"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" /></svg></button>
            </div>
          </div>
          {encuadre && vista !== "recorrido" && (
            <div className="b3-encuadre" role="dialog" aria-label="Encuadrar lo escogido">
              <header><small>Encuadrar</small><b>{queEncuadra}</b><button type="button" onClick={() => setEncuadre(false)} aria-label="Cerrar">×</button></header>
              <div className="b3-enc-vistas">
                {ENCUADRES.map((x) => (
                  <button key={x.k} type="button" onClick={() => encuadrar(x.k)}>{x.ic}<span>{x.t}</span></button>
                ))}
              </div>
              <div className="b3-enc-giro">
                <small>Vuelta automática</small>
                <div className="b3-enc-vel" role="group" aria-label="Velocidad de la vuelta">
                  {VELOCIDADES.map((x) => <button key={x.v} type="button" className={vel === x.v ? "activo" : ""} aria-pressed={vel === x.v} onClick={() => escogerVel(x.v)}>{x.t}</button>)}
                </div>
                <button type="button" className={"b3-enc-play" + (girando ? " activo" : "")} onClick={() => girar()}>{girando ? IC_PAUSA : IC_GIRO}{girando ? "Parar la vuelta" : "Dar la vuelta"}</button>
                <p>Gira alrededor de lo que se ve. Para sola al tomar la bodega con el mouse o el dedo.</p>
              </div>
            </div>
          )}
          <div className={"b3-leyenda" + (lista ? "" : " cerrada")}>
            <button type="button" onClick={() => setLista((x) => !x)} aria-expanded={lista}>{MODOS.find((m) => m.k === modo)?.t} {lista ? "▾" : "▸"}</button>
            {lista && <ul>{leyenda.map(([c, t]) => <li key={t}><i style={{ background: c }} />{t}</li>)}</ul>}
          </div>
          {pasa && !sel && (
            <div className="b3-tip" style={{ left: pasa.x + 14, top: pasa.y + 14 }}>
              <b>{pasa.id}</b>
              {pasaDato ? <span>{nf1.format(pasaDato.estibas)}{pasaDato.capacidad ? ` / ${nf.format(pasaDato.capacidad)}` : ""} estibas{pasaDato.capacidad ? ` · ${pct(pasaDato.estibas / pasaDato.capacidad)}` : ""}</span> : <span>No está en el maestro</span>}
              {pasaDato?.materiales[0] && <small>{pasaDato.materiales[0].nombre}{pasaDato.materiales.length > 1 ? ` y ${pasaDato.materiales.length - 1} más` : ""}</small>}
            </div>
          )}
        </div>

        {ficha && (
          <aside className="b3-ficha" aria-label={`Módulo ${ficha.id}`}>
            <div className="b3-ficha-cab">
              <div><p className="b3-ojo">Módulo</p><h2>{ficha.id}</h2>{dato?.familiaMaestro && <small>{dato.familiaMaestro}</small>}{ficha.sobre && <small className="b3-sobre">Zona de sobreocupación: se usa solo cuando la bodega está llena</small>}{ficha.aprox && <small className="b3-aprox">No está en el layout: ubicado por lógica al lado de su calle</small>}</div>
              <button type="button" onClick={() => setSel(null)} aria-label="Cerrar la ficha">×</button>
            </div>
            {!dato ? (
              <p className="b3-vacio">Este módulo está en el plano pero no en el maestro de ubicaciones: no se ha contado como «{ficha.calle} {ficha.mod ?? String(ficha.num).padStart(2, "0")}».</p>
            ) : (<>
              <div className="b3-cap">
                <div><b>{nf1.format(dato.estibas)}</b><span>{dato.capacidad ? ` de ${nf.format(dato.capacidad)} estibas` : " estibas"}</span></div>
                {dato.capacidad ? <i className="b3-barra"><s style={{ width: `${Math.min(100, (dato.estibas / dato.capacidad) * 100)}%`, background: colorOcupacion(dato.estibas / dato.capacidad) }} /></i> : null}
                <small>
                  {dato.capacidad ? `${pct(dato.estibas / dato.capacidad)} ocupado` : "Sin capacidad en el maestro"}
                  {dato.capacidad && dato.estibas > dato.capacidad ? ` · ${nf1.format(dato.estibas - dato.capacidad)} de más` : ""}
                  {` · ${nf.format(dato.cajas)} cajas · plano: ${nf1.format(capPlano)} posiciones`}
                </small>
              </div>
              <dl className="b3-dl">
                <div><dt>Contado</dt><dd>{dato.contado ? `${fechaCorta(dato.contado)} · hace ${dato.dias === 0 ? "menos de un día" : `${dato.dias} ${dato.dias === 1 ? "día" : "días"}`}` : "Nunca"}</dd></div>
                {dato.quien && <div><dt>Contó</dt><dd>{dato.quien}</dd></div>}
                <div><dt>Ubicaciones</dt><dd>{dato.ubicaciones.join(" · ")}</dd></div>
              </dl>
              {(() => {
                const item = (x: MaterialEnModulo) => (
                  <li key={x.sku}>
                    <i style={{ background: modo === "producto" || modo === "mixeo" ? colorSku(x.sku) : COLOR_FRANJA[x.franja] }} />
                    <div>
                      <b>{x.nombre}</b>
                      <small>{x.sku}{x.vence ? ` · vence ${fechaCorta(x.vence)}` : ""}{x.tipo === "ENVASE" ? " · envase" : ` · ${FRANJA_TXT[x.franja]}`}{x.averia ? " · avería" : ""}{x.pnc ? " · PNC" : ""}</small>
                    </div>
                    <span>{nf1.format(x.estibas)}<small>est.</small></span>
                  </li>
                );
                /* POR LADO: izquierda y derecha, cada una con lo suyo y si está pura o mixeada. */
                if (dato.lados.length >= 2 && dato.lados.some((l) => l.estibas > 0)) return (<>
                  <h3 className="b3-h3">Qué hay por lado · lo que sale primero arriba</h3>
                  {dato.lados.map((l) => {
                    const n = skusDe(l.materiales);
                    return (
                      <section key={l.lado} className="b3-lado">
                        <header>
                          <div><b>{l.lado === "IZQ" ? "Izquierda" : "Derecha"}</b><small>{l.ubicacion} · {nf1.format(l.estibas)}{l.capacidad ? ` de ${nf.format(l.capacidad)}` : ""} est.</small></div>
                          {n > 0 && <em style={{ borderColor: colorMixeo(n), color: n > 1 ? "#141414" : "#2b6b33" }}><i style={{ background: colorMixeo(n) }} />{MIXEO_TXT(n)}</em>}
                        </header>
                        {l.materiales.length === 0 ? <p className="b3-vacio">Vacío en la foto del inventario.</p> : <ul className="b3-mats">{l.materiales.map(item)}</ul>}
                      </section>
                    );
                  })}
                </>);
                return (<>
                  <h3 className="b3-h3">Qué hay · lo que sale primero arriba</h3>
                  {dato.materiales.length === 0 ? <p className="b3-vacio">Vacío en la foto del inventario.</p> : <ul className="b3-mats">{dato.materiales.map(item)}</ul>}
                </>);
              })()}
            </>)}
          </aside>
        )}
      </div>

      {modo === "unificar" && unif && (
        <section className="b3-unif" aria-label="Propuesta para unificar">
          <header>
            <div>
              <h3>Unificar para ganar espacio{calle ? ` · calle ${calleTxt(calle)}` : ""}</h3>
              {planesVis.length ? (
                <p>Moviendo <b>{nf1.format(planesVis.reduce((s, p) => s + p.estibas, 0))} estibas</b> en {nf.format(planesVis.reduce((s, p) => s + p.movs.length, 0))} movimientos quedan
                  {" "}<b>{nf.format(planesVis.filter((p) => p.accion === "vaciar").length)} lados libres</b> ({nf.format(planesVis.reduce((s, p) => s + (p.libera ?? 0), 0))} estibas de capacidad)
                  {" "}y <b>{nf.format(planesVis.filter((p) => p.accion === "puro").length)} lados puros</b>.</p>
              ) : <p>Con el conteo de este día no hay nada para unificar sin pasar la capacidad del maestro ni tapar un lote más viejo.</p>}
            </div>
            <div className="b3-seg" role="group" aria-label="Hasta dónde mover">
              <button type="button" aria-pressed={!entreCalles} onClick={() => { setEntreCalles(false); setPlanSel(null) }}>Dentro de la calle</button>
              <button type="button" aria-pressed={entreCalles} onClick={() => { setEntreCalles(true); setPlanSel(null) }}>Entre calles</button>
            </div>
          </header>
          {planesVis.length > 0 && (
            <table className="b3-tabla b3-unif-t">
              <thead><tr><th>Lado</th><th>Qué se logra</th><th>Qué mover</th><th>Libera</th></tr></thead>
              <tbody>
                {(todosPlanes ? planesVis : planesVis.slice(0, 20)).map((p) => (
                  <tr key={p.origen} className={planSel === p.origen ? "on" : ""} onClick={() => escogerPlan(p)}>
                    <td><button type="button" onClick={(e) => { e.stopPropagation(); escogerPlan(p) }} aria-pressed={planSel === p.origen}>{ubiTxt(p.origen)}</button></td>
                    <td>{p.sobre ? <span className="b3-u-sobre">Sale de sobreocupación</span> : p.accion === "vaciar" ? <span className="b3-u-libre">Lado libre</span> : <span className="b3-u-puro">Lado puro</span>}</td>
                    <td><ul className="b3-u-movs">{p.movs.map((m) => (
                      <li key={m.sku + m.destino}><b>{nf1.format(m.estibas)} est.</b> {m.sku} · {m.nombre} <span>→ {ubiTxt(m.destino)}</span>
                        <small>{m.fefo === "antes" ? "va adelante: vence antes" : m.fefo === "igual" ? "mismo vencimiento" : "sin fecha"}</small></li>
                    ))}</ul></td>
                    <td>{p.libera ? `${nf.format(p.libera)} est.` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {planesVis.length > 20 && <button type="button" className="b3-u-mas" onClick={() => setTodosPlanes((v) => !v)}>{todosPlanes ? "Ver solo los 20 que más rinden" : `Ver los ${nf.format(planesVis.length)}`}</button>}
          <p className="b3-u-regla">Solo junta un SKU con el mismo SKU, sin pasar la capacidad del maestro y sin dejar un lote más nuevo delante de uno más viejo. Es una propuesta con el conteo del día: confírmela en piso antes de mover.</p>
        </section>
      )}

      {sinPlano.length > 0 && (
        <details className="b3-mas">
          <summary>En el maestro pero no en el plano · {nf.format(sinPlano.length)} módulos con {nf1.format(sinPlanoEst)} estibas</summary>
          <p>Módulos que se cuentan con un número que el layout no tiene (o que el layout dibuja con otro número). No se pintan en 3D ni suman en las cifras de arriba.</p>
          <p className="b3-chips">{sinPlano.map((x) => <span key={x.clave}>{x.clave.replace(/\|(?=[A-Z])/, " ").replace("|", "")}<small>{nf1.format(x.estibas)}</small></span>)}</p>
        </details>
      )}
      {foto.fuera.length > 0 && (
        <details className="b3-mas">
          <summary>Contado fuera del plano · {nf1.format(k.fuera)} estibas en {foto.fuera.length} {foto.fuera.length === 1 ? "zona" : "zonas"}</summary>
          <p>Ubicaciones del maestro que el layout no dibuja (fábrica, bahías, carpa, exportación…). Suman en el inventario, no en la ocupación de arriba.</p>
          <table className="b3-tabla">
            <thead><tr><th>Zona</th><th>Ubicaciones</th><th>Estibas</th><th>Cajas</th></tr></thead>
            <tbody>{foto.fuera.map((f) => <tr key={f.calle}><td>{f.calle}</td><td>{nf.format(f.ubicaciones)}</td><td>{nf1.format(f.estibas)}</td><td>{nf.format(f.cajas)}</td></tr>)}</tbody>
          </table>
        </details>
      )}
    </div>
  );
}
