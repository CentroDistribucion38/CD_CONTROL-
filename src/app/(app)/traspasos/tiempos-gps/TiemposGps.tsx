"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { traducirError } from "@/lib/errores";
import { useConfirmar } from "@/components/Confirmar";
import { centro, circuloComoPoligono, leerUbicacion, type Punto } from "@/modulos/traspasos/gps/geo";
import { duracion, flujosEntreZonas, tiemposPorZona, tramosDe, type Visita, type Zona } from "@/modulos/traspasos/gps/motor";
import { COLORES_ZONA, type Instantanea, type VehiculoVivo, type VisitaGps } from "@/modulos/traspasos/gps/tipos";
import { Demo, ZONAS_DEMO } from "@/modulos/traspasos/gps/demo";
import { placaClave } from "@/modulos/traspasos/gps/plan";
import { clasificarParadas, OCIO_ZONA_S, PARADA_VIA_S, type Parada, type ParadaBase } from "@/modulos/traspasos/gps/paradas";
import { MapaGps, type CapaBase, type FlujoMapa, type ParadaMapa, type RutaMapa, type VehiculoMapa, type ZonaMapa } from "./MapaGps";
import { alertasDe, calorPorHora, corto, esLarga, SIN_SENAL_S, lineaDeTiempo, normalesDe } from "@/modulos/traspasos/gps/seguimiento";
import { LineaTiempo, CalorEspera } from "./LineaTiempo";
import { AvisosCelular } from "./AvisosCelular";
import { ElegirColor } from "./ElegirColor";
import { BaseDatos, type MovBD } from "./BaseDatos";
import { textoDireccion, textoReferencia, useLugares } from "@/modulos/traspasos/gps/lugar";

/* ===================================================================
   TIEMPOS GPS — el mapa de los vehículos y sus tiempos por zona

   Las zonas son «cuadritos» en el mapa (Fábrica, Bodega 38, Arenosa, Exportación…): se dibujan aquí o se
   traen de las geocercas de Traccar. Cuando un vehículo ENTRA a una zona se marca el inicio; cuando SALE se
   marca el final y queda EN TRÁNSITO hasta que entra a la siguiente. De ahí salen los tiempos de cada zona
   y los flujos (de dónde a dónde va y cuánto tarda).
   SOLO GEOCERCAS: nada se amarra a los viajes de facturación. Fuera de las zonas y en movimiento el vehículo va
   en tránsito y se le traza la ruta; quieto 40 min o más dentro de una zona es OCIO; quieto 15 min o más fuera de
   las zonas es una PARADA EN VÍA. Por placa se ve su flujo (zona → tramo → zona) y dónde se demora.
   Sin Traccar conectado la pantalla corre en MODO DEMO, con vehículos simulados que no se guardan.
   =================================================================== */
type Rango = "hoy" | "24h" | "7d";
type Pestania = "ahora" | "placas" | "tiempos" | "ocio" | "flujos" | "zonas";
/** La ruta de una placa: [lat, lng, segundos epoch]. */
type PuntoRuta = [number, number, number];
/** Trae todas las filas de a 1.000 (lo máximo que entrega Supabase por consulta). */
async function todas<T>(arma: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, max = 30_000) {
  const out: T[] = [];
  for (let a = 0; a < max; a += 1000) {
    const r = await arma(a, a + 999);
    if (r.error) return { data: out, error: r.error };
    out.push(...(r.data ?? []));
    if ((r.data?.length ?? 0) < 1000) break;
  }
  return { data: out, error: null as { message: string } | null };
}

/** Un paso del flujo de una placa: una estancia en una zona (con su ocio) o un tramo entre zonas (con sus paradas en vía). */
type Paso =
  | { tipo: "zona"; zona: string; color: string; ini: string; fin: string | null; segundos: number; normal: number | null; larga: boolean; ocio: Parada[] }
  | { tipo: "tramo"; origen: string; destino: string | null; ini: string; fin: string | null; segundos: number; normal: number | null; larga: boolean; via: Parada[] };

const RANGOS: [Rango, string][] = [["hoy", "Hoy"], ["24h", "24 horas"], ["7d", "7 días"]];
const hoyBogota = () => new Date().toLocaleDateString("sv", { timeZone: "America/Bogota" });
/** Un vehículo que lleva 15 min sin mandar ubicación ya no se toma como "dentro" ni "en tránsito". */
const MUDO_S = 15 * 60;
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" });
/** Duración como h:mm (3:35) para las tablas. */
const hm = (s: number | null | undefined) => (s == null || !Number.isFinite(s) ? "—" : `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`);
const TIPO_ALERTA: Record<string, string> = { espera: "Espera larga", parado: "Parado en vía", tramo: "Tramo largo", senal: "Sin señal" };
/** La hora, y la fecha si no es de hoy («Sin señal desde 28 oct 02:23 p. m.» y no solo «02:23 p. m.»). */
const cuando = (iso: string) => {
  const dia = new Date(iso).toLocaleDateString("sv", { timeZone: "America/Bogota" });
  return dia === hoyBogota() ? hhmm(iso) : `${new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short", timeZone: "America/Bogota" })} ${hhmm(iso)}`;
};
const desdeDe = (r: Rango): string => {
  if (r === "24h") return new Date(Date.now() - 24 * 3600_000).toISOString();
  if (r === "7d") return new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
  return new Date(hoyBogota() + "T00:00:00-05:00").toISOString();
};
const GRIS = "#8a94a0", AMBAR = "#ffc20e";
/* Cada vehículo con su color (distinto de los otros que están en el mapa). Sale de la placa, así el mismo vehículo
   tiene el mismo color cada día; si dos chocan, el segundo toma el siguiente libre. */
const COLORES_VEH = ["#1f6feb", "#e8590c", "#7c3aed", "#0ca678", "#d6336c", "#0b7285", "#f59f00", "#5c940d", "#c2255c", "#3b5bdb", "#862e9c", "#2b8a3e"];
function coloresDe(placas: string[]): Map<string, string> {
  const h = (t: string) => { let x = 0x811c9dc5; for (let i = 0; i < t.length; i++) { x ^= t.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0 } return x };
  const out = new Map<string, string>(), usados = new Set<number>();
  for (const p of [...placas].sort()) {
    let k = h(p) % COLORES_VEH.length;
    for (let n = 0; n < COLORES_VEH.length && usados.has(k); n++) k = (k + 1) % COLORES_VEH.length;
    usados.add(k); out.set(p, COLORES_VEH[k]);
  }
  return out;
}
/* Íconos de la pantalla (trazo o relleno, rectos). El camión es el de los vehículos. */
const Ico = {
  pin: (c: string) => <svg className="k-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-7.2 7-12a7 7 0 1 0-14 0c0 4.8 7 12 7 12z" fill={c} /><circle cx="12" cy="10" r="2.6" fill="#fff" /></svg>,
  camion: (c: string, b = "#fff") => <svg className="k-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M1 6h13v10H1zM14 9h5l4 4v3h-9z" fill={c} /><circle cx="5.5" cy="17.5" r="2.3" fill={c} stroke={b} strokeWidth="1.4" /><circle cx="18" cy="17.5" r="2.3" fill={c} stroke={b} strokeWidth="1.4" /><path d="M16 10.5h2.6l2 2.3H16z" fill={b} /></svg>,
  pausa: (c: string) => <svg className="k-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill={c} /><rect x="8.5" y="7.5" width="2.4" height="9" fill="#fff" /><rect x="13.1" y="7.5" width="2.4" height="9" fill="#fff" /></svg>,
  reloj: (c: string) => <svg className="k-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="none" stroke={c} strokeWidth="2.6" /><path d="M12 7v5l3 2" stroke={c} strokeWidth="2.6" fill="none" /></svg>,
  alerta: (c: string) => <svg className="k-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 23 21H1z" fill={c} /><rect x="11" y="8" width="2" height="7" fill="#fff" /><rect x="11" y="16.5" width="2" height="2" fill="#fff" /></svg>,
  /* trazo pequeño, para listas y casillas */
  t: (d: string) => <svg className="t-ic" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>,
};
const D_RELOJ = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2", D_PERSONA = "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 4-6 8-6s8 2 8 6",
  D_CAMION = "M1 6h13v10H1zM14 9h5l4 4v3h-9M5.5 15.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 15.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z", D_PAUSA = "M9 5v14M15 5v14", D_CONO = "M12 3v4M8 21l2-14h4l2 14z",
  D_PIN = "M12 21s6.5-6.3 6.5-11a6.5 6.5 0 1 0-13 0c0 4.7 6.5 11 6.5 11zM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z", D_BANDERA = "M5 21V4M5 4h12l-2.5 4L17 12H5",
  D_SENAL = "M12 20h0M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 14 0M2 9.5a15 15 0 0 1 20 0";
/** Hace cuánto llegó la última ubicación: «hace 40 s», «hace 12 min», «hace 2 h 5 min», «hace 3 d». */
const haceCuanto = (iso: string, ahora: number) => {
  const s = Math.max(0, Math.round((ahora - Date.parse(iso)) / 1000));
  if (s < 60) return `hace ${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return `hace ${Math.floor(h / 24)} d`;
};

export function TiemposGps({ puedeEditar }: { puedeEditar: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [pedir, dialogo] = useConfirmar();
  const [conectado, setConectado] = useState<boolean | null>(null);
  const [real, setReal] = useState<Instantanea | null>(null);
  const [puntoDeZona, setPuntoDeZona] = useState<Map<string, string | null>>(new Map());
  /* LA ZONA QUE SE ESTÁ ARMANDO O AJUSTANDO: por dirección (o tocando el mapa) se pone un círculo de N metros y luego
     se arrastran sus esquinas en el mapa hasta que encierre el patio. Con id = se está ajustando una que ya existe. */
  const [editar, setEditar] = useState<null | { id?: string; nombre: string; color: string; punto: string; centro: Punto | null; radio: number; poligono: Punto[]; llave: string }>(null);
  const [busca, setBusca] = useState<{ texto: string; cargando: boolean; resultados: { nombre: string; lat: number; lng: number }[] | null }>({ texto: "", cargando: false, resultados: null });
  const [falta, setFalta] = useState(false);
  const [rango, setRango] = useState<Rango>("hoy");
  const [capa, setCapa] = useState<CapaBase>("satelite");
  const [tab, setTab] = useState<Pestania>("ahora");
  /* Mapa (lo de siempre) o Base de datos (todo lo del periodo en tabla, con filtros por placa y Excel). */
  const [vista, setVista] = useState<"mapa" | "datos">("mapa");
  const [sel, setSel] = useState<string | null>(null);
  const [dibujo, setDibujo] = useState<null | "rect" | "poli" | "punto">(null);
  const [nueva, setNueva] = useState<{ poligono: Punto[]; nombre: string; color: string; punto: string } | null>(null);
  const [verFlujos, setVerFlujos] = useState(true);
  const [ajuste, setAjuste] = useState(0);
  const [ok, setOk] = useState<string | null>(null);
  const [mal, setMal] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [reloj, setReloj] = useState(() => Date.now());
  const [demo, setDemo] = useState<Instantanea | null>(null);
  const demoRef = useRef<Demo | null>(null);
  /* La historia de 14 días para «lo normal», las paradas del periodo, la ruta de la placa escogida y la de los que
     van en tránsito (se traza mientras andan entre zonas). */
  const [repite, setRepite] = useState(0);
  const [hist, setHist] = useState<VisitaGps[]>([]);
  const [verAvisos, setVerAvisos] = useState(false);
  const [paradasBase, setParadasBase] = useState<ParadaBase[]>([]);
  const [ruta, setRuta] = useState<{ placa: string; puntos: PuntoRuta[] } | null>(null);
  const [enVia, setEnVia] = useState<Map<string, PuntoRuta[]>>(new Map());
  /* La zona escogida en la barra «Zonas»: el mapa se encuadra en ella y las demás se apagan. */
  const [zonaSel, setZonaSel] = useState<{ id: string; n: number } | null>(null);
  const [filtroOcio, setFiltroOcio] = useState<{ zona: string; placa: string; tipo: "" | "ocio" | "via" }>({ zona: "", placa: "", tipo: "" });

  /* ------------------------------------------------------------ lo que hay en la base */
  const cargar = useCallback(async () => {
    const desde = desdeDe(rango);
    const [z, v, e, vi] = await Promise.all([
      supabase.from("gps_zonas").select("id, nombre, color, poligono, punto").eq("activa", true).order("nombre"),
      supabase.from("gps_vehiculos").select("id, nombre, placa, activo, ultimo_usuario").eq("activo", true),
      supabase.from("gps_estado").select("vehiculo_id, lat, lng, velocidad, rumbo, fix_en, zona_id"),
      supabase.from("gps_visitas").select("id, vehiculo_id, zona_id, entrada, salida").or(`entrada.gte.${desde},salida.is.null`).order("entrada", { ascending: true }).limit(8000),
    ]);
    const err = z.error ?? v.error ?? e.error ?? vi.error;
    if (err) { setFalta(/gps_|schema cache|does not exist|no existe/i.test(err.message)); if (!/gps_|schema cache|does not exist|no existe/i.test(err.message)) setMal(traducirError(err.message)); return }
    setFalta(false);
    setPuntoDeZona(new Map((z.data ?? []).map((x) => [x.id as string, (x.punto as string | null) ?? null])));
    const zonas: Zona[] = (z.data ?? []).map((x) => ({ id: x.id as string, nombre: x.nombre as string, color: x.color as string, poligono: x.poligono as Punto[] }));
    const est = new Map((e.data ?? []).map((x) => [x.vehiculo_id as string, x]));
    const vehiculos: VehiculoVivo[] = (v.data ?? []).filter((x) => est.has(x.id as string)).map((x) => {
      const s = est.get(x.id as string)!;
      return { id: x.id as string, nombre: x.nombre as string, placa: (x.placa as string | null) ?? null, lat: s.lat as number, lng: s.lng as number, velocidad: (s.velocidad as number | null) ?? null, rumbo: (s.rumbo as number | null) ?? null, fixEn: s.fix_en as string, zonaId: (s.zona_id as string | null) ?? null, quien: (x.ultimo_usuario as string | null) ?? null };
    });
    const activos = new Set((v.data ?? []).map((x) => x.id as string));
    const visitas: VisitaGps[] = (vi.data ?? []).filter((x) => activos.has(x.vehiculo_id as string)).map((x) => ({ id: String(x.id), vehiculo: x.vehiculo_id as string, zona: x.zona_id as string, entrada: x.entrada as string, salida: (x.salida as string | null) ?? null }));
    setReal({ zonas, vehiculos, visitas, ahora: new Date().toISOString(), demo: false });
  }, [supabase, rango]);

  /* LAS PARADAS del periodo (la base las calcula: quieto 15 min o más en un círculo de 40 m). */
  const cargarParadas = useCallback(async () => {
    const r = await supabase.rpc("gps_paradas", { p_desde: desdeDe(rango), p_hasta: new Date().toISOString(), p_min_seg: PARADA_VIA_S });
    if (r.error) return;
    setParadasBase(((r.data ?? []) as { placa: string; inicio: string; fin: string; segundos: number; lat: number; lng: number }[])
      .map((x) => ({ placa: x.placa, inicio: x.inicio, fin: x.fin, segundos: Number(x.segundos) || 0, lat: Number(x.lat), lng: Number(x.lng) })));
  }, [supabase, rango]);
  useEffect(() => { void cargarParadas(); const t = setInterval(() => { if (!document.hidden) void cargarParadas() }, 60_000); return () => clearInterval(t) }, [cargarParadas]);

  /* LA HISTORIA PARA «LO NORMAL»: las visitas cerradas de los últimos 14 días (una vez al abrir y cada 10 min). */
  const cargarHistoria = useCallback(async () => {
    const desde = new Date(Date.now() - 14 * 24 * 3600_000).toISOString();
    const r = await todas<{ id: number; vehiculo_id: string; zona_id: string; entrada: string; salida: string | null }>((a, b) =>
      supabase.from("gps_visitas").select("id, vehiculo_id, zona_id, entrada, salida").gte("entrada", desde).not("salida", "is", null).order("entrada", { ascending: true }).range(a, b), 20_000);
    if (!r.error) setHist(r.data.map((x) => ({ id: String(x.id), vehiculo: x.vehiculo_id, zona: x.zona_id, entrada: x.entrada, salida: x.salida })));
  }, [supabase]);
  useEffect(() => { void cargarHistoria(); const t = setInterval(() => void cargarHistoria(), 600_000); return () => clearInterval(t) }, [cargarHistoria]);

  /* ¿Hay Traccar conectado? */
  useEffect(() => {
    let vivo = true;
    fetch("/api/traspasos/gps").then((r) => r.json()).then((j: { conectado?: boolean }) => { if (vivo) setConectado(!!j.conectado) }).catch(() => { if (vivo) setConectado(false) });
    return () => { vivo = false };
  }, []);

  useEffect(() => { void cargar() }, [cargar]);

  /* Mientras la pantalla está abierta: con Traccar se sincroniza cada 15 s; sin él solo se relee la base. */
  useEffect(() => {
    if (conectado === null) return;
    const vuelta = async () => {
      if (document.hidden) return;
      if (conectado) {
        const r = await fetch("/api/traspasos/gps", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "sincronizar" }) }).catch(() => null);
        const j = r ? ((await r.json().catch(() => ({}))) as { error?: string }) : { error: "Sin conexión con el servidor." };
        setMal(j.error ?? null);
      }
      await cargar();
    };
    void vuelta();
    const t = setInterval(() => void vuelta(), conectado ? 15_000 : 10_000);
    return () => clearInterval(t);
  }, [conectado, cargar]);

  useEffect(() => { const t = setInterval(() => setReloj(Date.now()), 1000); return () => clearInterval(t) }, []);

  /* ------------------------------------------------------------ modo demo (sin Traccar) */
  const enDemo = conectado === false && (real?.vehiculos.length ?? 0) === 0;
  const zonasParaDemo = real && real.zonas.length > 0 ? real.zonas : ZONAS_DEMO;
  const llaveZonas = zonasParaDemo.map((z) => z.id).join("|");
  useEffect(() => {
    if (!enDemo) { demoRef.current = null; setDemo(null); return }
    demoRef.current = new Demo(zonasParaDemo);
    setDemo(demoRef.current.foto());
    const t = setInterval(() => { if (demoRef.current) setDemo(demoRef.current.avanzar()) }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enDemo, llaveZonas]);

  const foto: Instantanea | null = enDemo ? demo : real;
  const ahoraMs = enDemo && foto ? Date.parse(foto.ahora) : reloj;
  const ahoraIso = new Date(ahoraMs).toISOString();

  /* ------------------------------------------------------------ lo que se deriva */
  const d = useMemo(() => {
    if (!foto) return null;
    const nombreZ = new Map(foto.zonas.map((z) => [z.id, z.nombre]));
    const colorZ = new Map(foto.zonas.map((z) => [z.id, z.color]));
    const nombreV = new Map(foto.vehiculos.map((v) => [v.id, v.placa || v.nombre]));
    /* Un celular callado (15 min sin mandar) no sigue sumando tiempo en su zona: la visita abierta se cuenta hasta su
       última señal. Si no, una placa escrita mal o un celular apagado inflaba la espera promedio por horas. */
    const ahoraF = Date.parse(foto.ahora);
    const fixDe = new Map(foto.vehiculos.map((v) => [v.id, v.fixEn]));
    const callados = new Set(foto.vehiculos.filter((v) => ahoraF - Date.parse(v.fixEn) >= MUDO_S * 1000).map((v) => v.id));
    const visitasN: Visita[] = foto.visitas.filter((v) => nombreZ.has(v.zona)).map((v) => ({ vehiculo: v.vehiculo, zona: nombreZ.get(v.zona)!, entrada: v.entrada,
      salida: v.salida ?? (callados.has(v.vehiculo) && (fixDe.get(v.vehiculo) ?? "") > v.entrada ? fixDe.get(v.vehiculo)! : null) }));
    return { nombreZ, colorZ, nombreV, visitasN, callados };
  }, [foto]);

  const calc = useMemo(() => {
    if (!foto || !d) return null;
    const tiempos = tiemposPorZona(d.visitasN, ahoraIso).sort((a, b) => b.total - a.total);
    const tramos = tramosDe(d.visitasN, ahoraIso).filter((t) => t.llego || !d.callados.has(t.vehiculo));
    const flujos = flujosEntreZonas(tramos);
    const centros = new Map(foto.zonas.map((z) => [z.nombre, centro(z.poligono)]));
    const dentro = new Map<string, number>();
    const calladoV = new Set(foto.vehiculos.filter((v) => ahoraMs - Date.parse(v.fixEn) >= MUDO_S * 1000).map((v) => v.id));
    const abierta = new Map<string, VisitaGps>(), ultimaCerrada = new Map<string, VisitaGps>();
    for (const v of foto.visitas) {
      if (!v.salida) { abierta.set(v.vehiculo, v); if (!calladoV.has(v.vehiculo)) dentro.set(v.zona, (dentro.get(v.zona) ?? 0) + 1) }
      else { const u = ultimaCerrada.get(v.vehiculo); if (!u || (u.salida ?? "") < v.salida) ultimaCerrada.set(v.vehiculo, v) }
    }
    const vehs = foto.vehiculos.map((v) => {
      /* Celular que dejó de mandar: su última zona no es "dónde está ahora". Sin esto ICV82I seguía "En BODEGA 38"
         sumando minutos (y alerta de espera) horas después de su última ubicación. */
      if (ahoraMs - Date.parse(v.fixEn) >= MUDO_S * 1000) {
        const zU = v.zonaId ? d.nombreZ.get(v.zonaId) ?? null : null;
        return { v, estado: "quieto" as VehiculoMapa["estado"], color: GRIS, texto: `Sin señal desde ${cuando(v.fixEn)}${zU ? ` · última vez en ${zU}` : ""}`, segs: 0, zonaN: null, nombre: v.placa || v.nombre, desde: null as string | null };
      }
      const ab = abierta.get(v.id) ?? (v.zonaId ? foto.visitas.find((x) => x.vehiculo === v.id && x.zona === v.zonaId && !x.salida) : undefined);
      const uc = ultimaCerrada.get(v.id);
      const estado: VehiculoMapa["estado"] = ab ? "dentro" : uc ? "transito" : "quieto";
      const desdeIso = ab ? ab.entrada : uc?.salida ?? null;
      const segs = desdeIso ? Math.max(0, Math.round((ahoraMs - Date.parse(desdeIso)) / 1000)) : 0;
      const zonaN = ab ? d.nombreZ.get(ab.zona) ?? "?" : null;
      const color = ab ? d.colorZ.get(ab.zona) ?? GRIS : estado === "transito" ? AMBAR : GRIS;
      const texto = estado === "dentro" ? `En ${zonaN} · ${duracion(segs)}` : estado === "transito" ? `En tránsito desde ${d.nombreZ.get(uc!.zona) ?? "?"} · ${duracion(segs)}` : "Sin pasar por una zona";
      return { v, estado, color, texto, segs, zonaN, nombre: v.placa || v.nombre, desde: desdeIso };
    }).sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true }));
    const colV = coloresDe(vehs.map((x) => x.nombre));
    for (const x of vehs) { (x as { apagado?: boolean }).apagado = x.color === GRIS && x.texto.startsWith("Sin señal"); x.color = colV.get(x.nombre) ?? x.color }
    const enZonas = vehs.filter((x) => x.estado === "dentro").length;
    const enTransito = vehs.filter((x) => x.estado === "transito").length;
    const entradas = foto.visitas.length;
    const totalSegs = d.visitasN.reduce((t, v) => t + Math.max(0, Math.round(((v.salida ? Date.parse(v.salida) : ahoraMs) - Date.parse(v.entrada)) / 1000)), 0);
    return { tiempos, tramos, flujos, centros, dentro, vehs, enZonas, enTransito, entradas, promedio: entradas ? Math.round(totalSegs / entradas) : 0 };
  }, [foto, d, ahoraIso, ahoraMs]);
  /* DÓNDE ESTÁ CADA PLACA: dirección y punto de referencia de su última posición (solo con datos reales, no en demo). */
  const lugares = useLugares((foto?.vehiculos ?? []).map((v) => ({ id: v.id, lat: v.lat, lng: v.lng })), !enDemo);

  /* Zona de la placa escogida (donde está o donde la vio por última vez): se resalta y las demás se apagan. La
     barra «Zonas» manda sobre esto. */
  const zonaDeSel = sel ? foto?.vehiculos.find((v) => v.id === sel)?.zonaId ?? null : null;
  useEffect(() => { if (sel) setZonaSel(null) }, [sel]);
  const zonasMapa: ZonaMapa[] = useMemo(() => (foto && calc ? foto.zonas.map((z) => {
    const foco = sel ? zonaDeSel : zonaSel?.id ?? null;
    return { ...z, adentro: calc.dentro.get(z.id) ?? 0, apagada: !!foco && foco !== z.id, destacada: !!foco && foco === z.id };
  }) : []), [foto, calc, zonaSel, zonaDeSel, sel]);
  /* En el mapa solo los vehículos que mandaron ubicación en las últimas 12 h: uno de hace días (una prueba, un celular
     que ya no se usa) tapaba la etiqueta de los que sí están andando. En la pestaña Vehículos siguen todos. */
  const vehiculosMapa: VehiculoMapa[] = useMemo(() => (calc ? calc.vehs.filter((x) => ahoraMs - Date.parse(x.v.fixEn) < 12 * 3600_000).map((x) => ({ id: x.v.id, etiqueta: x.nombre,
    detalle: x.zonaN ? `En ${x.zonaN} · ${corto(x.segs)}` : x.texto.startsWith("Sin señal") ? `Sin señal desde ${hhmm(x.v.fixEn)}` : x.estado === "transito" ? `En tránsito · ${corto(x.segs)}` : "",
    lat: x.v.lat, lng: x.v.lng, rumbo: x.v.rumbo, estado: x.estado, color: x.color, apagado: (x as { apagado?: boolean }).apagado })) : []), [calc, ahoraMs]);
  const flujosMapa: FlujoMapa[] = useMemo(() => {
    if (!calc || !verFlujos) return [];
    return calc.flujos.flatMap((f) => {
      const a = calc.centros.get(f.origen), b = calc.centros.get(f.destino);
      return a && b ? [{ origen: a, destino: b, viajes: f.viajes, texto: `${f.origen} → ${f.destino} · ${f.viajes} ${f.viajes === 1 ? "viaje" : "viajes"} · ${duracion(f.promedio)} en promedio` }] : [];
    });
  }, [calc, verFlujos]);
  const colorDe = useMemo(() => new Map((calc?.vehs ?? []).map((x) => [placaClave(x.nombre), x.color])), [calc]);
  /* LAS PARADAS ya clasificadas: ocio (en zona, 40 min o más) y en vía (fuera de las zonas, 15 min o más). */
  const paradas: Parada[] = useMemo(() => (foto && !enDemo ? clasificarParadas(paradasBase, foto.zonas, ahoraMs) : []), [foto, paradasBase, ahoraMs, enDemo]);

  /* LOS QUE VAN EN TRÁNSITO: se les traza la ruta desde que salieron de la última zona (se refresca cada 20 s). */
  const enTransitoKey = calc ? calc.vehs.filter((x) => x.estado === "transito" && x.desde).map((x) => `${x.nombre}@${x.desde}`).join("|") : "";
  useEffect(() => {
    if (!enTransitoKey || enDemo) { setEnVia(new Map()); return }
    let vivo = true;
    const traer = async () => {
      const pares = enTransitoKey.split("|").map((k) => { const i = k.indexOf("@"); return [k.slice(0, i), k.slice(i + 1)] as const });
      const res = await Promise.all(pares.map(([pl, desde]) => supabase.rpc("gps_ruta", { p_placa: pl, p_desde: desde, p_hasta: new Date().toISOString() })));
      if (!vivo) return;
      const m = new Map<string, PuntoRuta[]>();
      pares.forEach(([pl], i) => { const dd = res[i].data as PuntoRuta[] | null; if (dd && dd.length > 1) m.set(pl, dd) });
      setEnVia(m);
    };
    void traer();
    const t = setInterval(() => { if (!document.hidden) void traer() }, 20_000);
    return () => { vivo = false; clearInterval(t) };
  }, [supabase, enTransitoKey, enDemo]);

  /* LA PLACA ESCOGIDA: su ruta de todo el periodo (se refresca cada 30 s). */
  const placaSel = sel ? calc?.vehs.find((x) => x.v.id === sel)?.nombre ?? null : null;
  useEffect(() => {
    if (!placaSel || enDemo) { setRuta(null); return }
    let vivo = true;
    const traer = async () => {
      const r = await supabase.rpc("gps_ruta", { p_placa: placaSel, p_desde: desdeDe(rango), p_hasta: new Date().toISOString() });
      if (vivo && !r.error) setRuta({ placa: placaSel, puntos: (r.data ?? []) as PuntoRuta[] });
    };
    void traer();
    const t = setInterval(() => { if (!document.hidden) void traer() }, 30_000);
    return () => { vivo = false; clearInterval(t) };
  }, [supabase, placaSel, rango, enDemo]);

  const rutasMapa: RutaMapa[] = useMemo(() => {
    const out: RutaMapa[] = [];
    for (const [pl, pts] of enVia) {
      if (ruta && repite > 0 && placaClave(ruta.placa) === placaClave(pl)) continue;
      if (placaSel && placaClave(placaSel) !== placaClave(pl)) continue;   /* escogida una placa, solo la suya */
      out.push({ id: `via:${pl}`, puntos: pts.map((q) => [q[0], q[1]] as Punto), enCurso: true, sel: false, color: colorDe.get(placaClave(pl)), texto: `${pl} · en tránsito desde ${hhmm(new Date(pts[0][2] * 1000).toISOString())}` });
    }
    /* La ruta completa (línea roja) solo sale cuando se pide con «Ver su ruta en el mapa». */
    if (ruta && repite > 0 && ruta.puntos.length > 1) out.push({ id: `placa:${ruta.placa}`, puntos: ruta.puntos.map((q) => [q[0], q[1]] as Punto), enCurso: false, sel: true, color: colorDe.get(placaClave(ruta.placa)), texto: `${ruta.placa} · su ruta en el periodo` });
    return out;
  }, [enVia, ruta, colorDe, placaSel, repite]);
  useEffect(() => { setRepite(0) }, [sel]);
  const puntosRuta = useMemo(() => (ruta ? ruta.puntos.map((q) => [q[0], q[1]] as Punto) : []), [ruta]);

  /* OCIO: las paradas filtradas por zona (o fuera de las zonas) y por placa; en el mapa, las de la pestaña Ocio o las
     de la placa escogida. */
  const paradasVista = useMemo(() => paradas.filter((p) => (!filtroOcio.zona || (filtroOcio.zona === "__via" ? !p.zonaId : p.zonaId === filtroOcio.zona))
    && (!filtroOcio.placa || placaClave(p.placa) === placaClave(filtroOcio.placa))), [paradas, filtroOcio]);
  const paradasMapa: ParadaMapa[] = useMemo(() => {
    const lista = tab === "ocio" ? paradasVista : placaSel ? paradas.filter((p) => placaClave(p.placa) === placaClave(placaSel)) : [];
    return lista.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, segundos: p.segundos, color: colorDe.get(placaClave(p.placa)) ?? GRIS, enVia: p.tipo === "via",
      texto: `${p.placa} · ${p.tipo === "ocio" ? `ocio en ${p.zona}` : "parado en vía"} · ${corto(p.segundos)} · ${hhmm(p.inicio)}–${p.sigue ? "sigue" : hhmm(p.fin)}` }));
  }, [tab, paradasVista, paradas, placaSel, colorDe]);
  const centroInicial: Punto = useMemo(() => (foto && foto.zonas.length ? centro(foto.zonas[0].poligono) : [10.9878, -74.7869]), [foto]);

  /* ------------------------------------------------------------ acciones sobre las zonas */
  async function guardarZona() {
    if (!nueva) return;
    const nombre = nueva.nombre.trim();
    if (!nombre) { setMal("Ponle un nombre a la zona."); return }
    setMal(null); setOcupado(true);
    const { error } = await supabase.from("gps_zonas").insert({ nombre, color: nueva.color, poligono: nueva.poligono, origen: "dibujada", punto: nueva.punto || null });
    setOcupado(false);
    if (error) { setMal(/duplicate|unique|gps_zonas_nombre/i.test(error.message) ? `Ya hay una zona llamada «${nombre}».` : /gps_zonas|schema cache|does not exist/i.test(error.message) ? "Falta correr 2026-10-traspasos-gps.sql en Supabase." : traducirError(error.message)); return }
    setNueva(null); setOk(`Zona «${nombre}» guardada. Desde ahora cuenta las entradas y salidas.`);
    await cargar(); setAjuste((n) => n + 1);
  }
  /** Busca una dirección: coordenadas o Plus Code directo; si no, OpenStreetMap (Nominatim), con las abreviaturas de las
   *  direcciones colombianas escritas completas (Cra → Carrera, Cl → Calle…). Si no encuentra el número, prueba la vía sola. */
  async function buscarDireccion(dado?: string) {
    const texto = (dado ?? busca.texto).trim();
    if (!texto) return;
    const ref: Punto = foto && foto.zonas.length ? centro(foto.zonas[0].poligono) : [10.98, -74.8];
    const directo = leerUbicacion(texto, ref);
    if (directo) { setBusca({ texto, cargando: false, resultados: null }); ponerCentro(directo); return }
    setBusca({ texto, cargando: true, resultados: null });
    const largo = texto
      .replace(/\b(cra|kra|kr|cr|carr)\.?\s*/gi, "Carrera ").replace(/\b(cll|cl|clle)\.?\s*/gi, "Calle ")
      .replace(/\b(dg|diag)\.?\s*/gi, "Diagonal ").replace(/\b(tv|tr|trans|transv)\.?\s*/gi, "Transversal ")
      .replace(/\b(av|avda)\.?\s*/gi, "Avenida ").replace(/\s*(#|no\.?|n°)\s*/gi, " # ").replace(/\s+/g, " ").trim();
    const conCiudad = (t: string) => (/,/.test(t) ? `${t}, Colombia` : `${t}, Atlántico, Colombia`);
    const vb = `${ref[1] - 0.5},${ref[0] + 0.5},${ref[1] + 0.5},${ref[0] - 0.5}`;
    const pedirN = async (q: string) => {
      const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=co&accept-language=es&viewbox=${vb}&q=${encodeURIComponent(q)}`;
      const r = await fetch(u, { headers: { Accept: "application/json" } }).catch(() => null);
      const j = r && r.ok ? ((await r.json().catch(() => [])) as { display_name: string; lat: string; lon: string }[]) : [];
      return j.map((x) => ({ nombre: x.display_name.split(",").slice(0, 4).join(",").trim(), lat: Number(x.lat), lng: Number(x.lon) }));
    };
    let res = await pedirN(conCiudad(largo));
    if (!res.length && largo.includes("#")) res = await pedirN(conCiudad(largo.split("#")[0].trim() + (largo.includes(",") ? largo.slice(largo.indexOf(",")) : "")));
    /* Un solo resultado: se pone de una el perímetro ahí. Varios: se escoge en la lista de la derecha. */
    if (res.length === 1) { setBusca((b) => ({ ...b, cargando: false, resultados: null })); ponerCentro([res[0].lat, res[0].lng]); return }
    setBusca((b) => ({ ...b, cargando: false, resultados: res }));
    if (!res.length) setMal("No encontré esa dirección. Prueba con la vía y la ciudad (Calle 30, Soledad), con coordenadas de Google Maps, o toca el sitio en el mapa.");
  }
  /** Empieza una zona nueva por dirección (desde el botón de Zonas o desde el buscador del mapa). */
  const nuevaPorDireccion = () => {
    setOk(null); setMal(null); setTab("zonas");
    setEditar({ nombre: "", color: COLORES_ZONA[(foto?.zonas.length ?? 0) % COLORES_ZONA.length], punto: "", centro: null, radio: 150, poligono: [], llave: "nueva" });
  };
  /** EL BUSCADOR DEL MAPA: escribes la dirección y Enter → se abre «Zona por dirección» con el perímetro puesto ahí. */
  const [dirMapa, setDirMapa] = useState("");
  const buscarEnMapa = () => {
    const t = dirMapa.trim();
    if (!t || dibujo || nueva) return;
    if (!editar || editar.id) nuevaPorDireccion();
    void buscarDireccion(t);
  };
  /** Pone el círculo de la zona en un sitio (o lo vuelve a armar con otro radio). */
  const ponerCentro = (c: Punto, radio = editar?.radio || 150) => setEditar((e) => e && ({ ...e, centro: c, radio, poligono: circuloComoPoligono(c, radio, 12), llave: `c${Date.now()}` }));
  async function guardarEdicion() {
    if (!editar) return;
    const nombre = editar.nombre.trim();
    if (!nombre) { setMal("Ponle un nombre a la zona."); return }
    if (editar.poligono.length < 3) { setMal("Busca la dirección o toca el sitio en el mapa."); return }
    setMal(null); setOcupado(true);
    const fila = { nombre, color: editar.color, poligono: editar.poligono, punto: editar.punto || null };
    const { error } = editar.id
      ? await supabase.from("gps_zonas").update(fila).eq("id", editar.id)
      : await supabase.from("gps_zonas").insert({ ...fila, origen: "dibujada" });
    setOcupado(false);
    if (error) { setMal(/duplicate|unique|gps_zonas_nombre/i.test(error.message) ? `Ya hay una zona llamada «${nombre}».` : traducirError(error.message)); return }
    setOk(editar.id ? `Zona «${nombre}» ajustada.` : `Zona «${nombre}» creada. Desde ahora cuenta las entradas y salidas.`);
    setEditar(null); setBusca({ texto: "", cargando: false, resultados: null }); setDirMapa("");
    await cargar();
  }
  async function quitarZona(id: string, nombre: string) {
    if (!(await pedir({ titulo: `Quitar la zona «${nombre}»`, dice: "Deja de contar entradas y salidas en ella. Lo que ya se registró se conserva.", confirmar: "Quitar zona", peligro: true }))) return;
    setOcupado(true);
    const { error } = await supabase.from("gps_zonas").update({ activa: false }).eq("id", id);
    setOcupado(false);
    if (error) { setMal(traducirError(error.message)); return }
    setOk(`Zona «${nombre}» quitada.`); await cargar();
  }
  async function traerDeTraccar() {
    setOcupado(true); setMal(null); setOk(null);
    const r = await fetch("/api/traspasos/gps", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "zonas" }) }).catch(() => null);
    const j = r ? ((await r.json().catch(() => ({}))) as { error?: string; nuevas?: number; omitidas?: number; total?: number }) : { error: "Sin conexión con el servidor." };
    setOcupado(false);
    if (j.error) { setMal(j.error); return }
    setOk(`Del servidor GPS: ${j.nuevas ?? 0} ${j.nuevas === 1 ? "zona nueva" : "zonas nuevas"}${j.omitidas ? ` (${j.omitidas} ya estaban o no sirven como zona)` : ""}.`);
    await cargar(); setAjuste((n) => n + 1);
  }
  /** Quitar una placa de la lista y del mapa (una escrita mal, una prueba, un celular que ya no se usa). Su historia
   *  se conserva; si ese celular vuelve a mandar con esa placa, vuelve a aparecer. */
  async function quitarPlaca(id: string, placa: string) {
    if (!(await pedir({ titulo: `Quitar la placa ${placa}`, dice: <>Deja de salir en la lista y en el mapa. Lo que ya registró se conserva. Si un celular vuelve a mandar con <b>{placa}</b>, aparece otra vez.</>, confirmar: "Quitar placa", peligro: true }))) return;
    const { error } = await supabase.from("gps_vehiculos").update({ activo: false }).eq("id", id);
    if (error) { setMal(traducirError(error.message)); return }
    setSel(null); setOk(`Placa ${placa} quitada.`); await cargar();
  }
  async function ponerPlaca(id: string, placa: string) {
    const { error } = await supabase.from("gps_vehiculos").update({ placa: placa.trim().toUpperCase() || null }).eq("id", id);
    if (error) setMal(traducirError(error.message)); else { setOk("Placa guardada."); await cargar() }
  }

  /* ------------------------------------------------------------ la pantalla */
  const nVeh = calc?.vehs.length ?? 0;

  /* ------------------------------------------------------------ lo normal, alertas, línea de tiempo */
  const seg3 = useMemo(() => {
    if (!foto || !d) return null;
    const vehDePlaca = new Map(foto.vehiculos.map((v) => [placaClave(v.placa || v.nombre), v.id]));
    /* parados en la vía ahora (para la alerta «parado»): una parada en vía que sigue pasando */
    const parados = new Map<string, number>();
    for (const p of paradas) if (p.tipo === "via" && p.sigue) { const v = vehDePlaca.get(placaClave(p.placa)); if (v) parados.set(v, p.segundos) }
    /* lo normal: 14 días de visitas cerradas (con nombre de zona) */
    const histN: Visita[] = hist.filter((v) => d.nombreZ.has(v.zona)).map((v) => ({ vehiculo: v.vehiculo, zona: d.nombreZ.get(v.zona)!, entrada: v.entrada, salida: v.salida }));
    const normales = normalesDe(histN);
    const hoyN = normalesDe(d.visitasN);
    const alertas = enDemo ? [] : alertasDe(d.visitasN.filter((v) => !d.callados.has(v.vehiculo)), normales, parados, d.nombreV, ahoraIso);
    /* ocio que sigue pasando y todavía no salta como espera larga */
    for (const p of paradas) {
      if (p.tipo !== "ocio" || !p.sigue) continue;
      const v = vehDePlaca.get(placaClave(p.placa));
      if (v && !alertas.some((a) => a.vehiculo === v)) alertas.push({ vehiculo: v, tipo: "espera", segundos: p.segundos, texto: `${p.placa} lleva ${corto(p.segundos)} quieto en ${p.zona}`, detalle: "ocio: 40 min o más sin moverse dentro de la zona", donde: p.zona ?? undefined });
    }
    /* sin señal en la vía: iba fuera de las zonas y dejó de mandar */
    for (const v of foto.vehiculos) {
      const s = Math.round((ahoraMs - Date.parse(v.fixEn)) / 1000);
      if (!enDemo && !v.zonaId && s >= SIN_SENAL_S && s < 2 * 3600 && foto.visitas.some((x) => x.vehiculo === v.id))
        alertas.unshift({ vehiculo: v.id, tipo: "senal", segundos: s, texto: `${v.placa || v.nombre} sin señal hace ${corto(s)}`, detalle: "iba fuera de las zonas · celular bloqueado, sin datos o CONTROL cerrado", donde: "fuera de las zonas" });
    }
    /* la ventana de la línea de tiempo: hoy de 00 a 24; si no, las últimas 24 h */
    const ini = rango === "hoy" ? desdeDe("hoy") : new Date(ahoraMs - 24 * 3600_000).toISOString();
    const fin = rango === "hoy" ? new Date(Date.parse(ini) + 24 * 3600_000).toISOString() : ahoraIso;
    const colorN = new Map(foto.zonas.map((z) => [z.nombre, z.color]));
    const filas = lineaDeTiempo(d.visitasN, colorN, normales, ini, fin, ahoraIso)
      .map((f) => ({ ...f, nombre: d.nombreV.get(f.vehiculo) ?? "—" })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true }));
    const calor = calorPorHora(d.visitasN, ahoraIso);
    return { normales, hoyN, alertas, ventana: { ini, fin }, filas, calor };
  }, [foto, d, paradas, hist, ahoraMs, ahoraIso, rango, enDemo]);

  /* POR PLACA: su flujo zona → tramo → zona, con lo que se demoró en cada paso frente a lo normal. */
  const placas = useMemo(() => {
    if (!foto || !d || !calc || !seg3) return [];
    return calc.vehs.map((x) => {
      const vis = foto.visitas.filter((v) => v.vehiculo === x.v.id && d.nombreZ.has(v.zona)).sort((a, b) => a.entrada.localeCompare(b.entrada));
      const pars = paradas.filter((p) => placaClave(p.placa) === placaClave(x.nombre));
      const topeMs = Math.min(ahoraMs, Date.parse(x.v.fixEn));
      const pasos: Paso[] = [];
      vis.forEach((v, i) => {
        const zona = d.nombreZ.get(v.zona)!;
        const fin = v.salida;
        const s = Math.max(0, Math.round(((fin ? Date.parse(fin) : topeMs) - Date.parse(v.entrada)) / 1000));
        const n = seg3.normales.zona.get(zona)?.normal ?? null;
        pasos.push({ tipo: "zona", zona, color: d.colorZ.get(v.zona) ?? GRIS, ini: v.entrada, fin, segundos: s, normal: n, larga: esLarga(s, n),
          ocio: pars.filter((p) => p.tipo === "ocio" && p.zonaId === v.zona && p.fin >= v.entrada && (!fin || p.inicio <= fin)) });
        if (!fin) return;
        const sig = vis[i + 1];
        const llega = sig?.entrada ?? null;
        const st = Math.max(0, Math.round(((llega ? Date.parse(llega) : Math.max(topeMs, Date.parse(fin))) - Date.parse(fin)) / 1000));
        const destino = sig ? d.nombreZ.get(sig.zona) ?? null : null;
        const nt = destino ? seg3.normales.tramo.get(`${zona} → ${destino}`)?.normal ?? null : null;
        pasos.push({ tipo: "tramo", origen: zona, destino, ini: fin, fin: llega, segundos: st, normal: nt, larga: !!destino && st < 4 * 3600 && esLarga(st, nt),
          via: pars.filter((p) => p.tipo === "via" && p.inicio >= fin && (!llega || p.inicio < llega)) });
      });
      const suma = (t: Paso["tipo"]) => pasos.filter((q) => q.tipo === t).reduce((a, q) => a + q.segundos, 0);
      const ocio = pars.filter((p) => p.tipo === "ocio"), via = pars.filter((p) => p.tipo === "via");
      return { id: x.v.id, placa: x.nombre, color: x.color, texto: x.texto, pasos, zonas: new Set(vis.map((v) => v.zona)).size,
        mudo: ahoraMs - Date.parse(x.v.fixEn) >= MUDO_S * 1000, fix: x.v.fixEn as string | null,
        enZona: suma("zona"), transito: suma("tramo"), ocioS: ocio.reduce((a, p) => a + p.segundos, 0), viaS: via.reduce((a, p) => a + p.segundos, 0), viaN: via.length,
        demoras: pasos.filter((q) => q.larga).length };
    }).sort((a, b) => b.demoras - a.demoras || b.ocioS - a.ocioS || a.placa.localeCompare(b.placa, "es", { numeric: true }));
  }, [foto, d, calc, seg3, paradas, ahoraMs]);
  const placaDet = placas.find((p) => p.id === sel) ?? null;

  /* BASE DE DATOS: el flujo de cada placa aplanado en filas (zona, tramo y cada parada en vía). Sin historia para
     sacar «lo normal», el tope es 45 min (el mismo que usan las alertas). */
  const movsBD: MovBD[] = useMemo(() => {
    const quien = new Map((foto?.vehiculos ?? []).map((v) => [v.id, v.quien ?? null]));
    const out: MovBD[] = [];
    for (const p of placas) {
      p.pasos.forEach((q, i) => {
        const base = { vehiculo: p.id, placa: p.placa, color: p.color, quien: quien.get(p.id) ?? null };
        if (q.tipo === "zona") {
          out.push({ ...base, key: `${p.id}:z${i}`, tipo: "zona", donde: q.zona, colorDonde: q.color, zona: q.zona, ini: q.ini, fin: q.fin, segundos: q.segundos, normal: q.normal ?? 45 * 60, larga: q.larga });
        } else {
          out.push({ ...base, key: `${p.id}:t${i}`, tipo: "transito", donde: q.destino ? `${q.origen} → ${q.destino}` : `saliendo de ${q.origen}`, colorDonde: GRIS, zona: null, ini: q.ini, fin: q.fin, segundos: q.segundos, normal: q.normal ?? (q.destino ? 45 * 60 : null), larga: q.larga });
          q.via.forEach((v, j) => out.push({ ...base, key: `${p.id}:v${i}-${j}`, tipo: "via", donde: "fuera de las zonas", colorDonde: "#e8590c", zona: null, ini: v.inicio, fin: v.sigue ? null : v.fin, segundos: v.segundos, normal: null, larga: false }));
        }
      });
    }
    return out;
  }, [placas, foto]);
  const normalesZonaBD = useMemo(() => new Map([...(seg3?.normales.zona ?? new Map())].map(([z, x]) => [z as string, (x as { normal: number | null }).normal ?? null])), [seg3]);

  /* RANKING POR ZONA: espera, ocio y qué placas se demoran más en cada una. */
  const ranking = useMemo(() => {
    if (!calc || !foto || !d) return [];
    return calc.tiempos.map((t) => {
      const ocio = paradas.filter((p) => p.tipo === "ocio" && p.zona === t.zona);
      const porV = new Map<string, number>();
      for (const v of d.visitasN) if (v.zona === t.zona) porV.set(v.vehiculo, (porV.get(v.vehiculo) ?? 0) + Math.max(0, Math.round(((v.salida ? Date.parse(v.salida) : ahoraMs) - Date.parse(v.entrada)) / 1000)));
      const top = [...porV].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([veh, s]) => ({ veh, s, placa: d.nombreV.get(veh) ?? "—" }));
      return { ...t, color: foto.zonas.find((z) => z.nombre === t.zona)?.color ?? GRIS, normal: seg3?.normales.zona.get(t.zona)?.normal ?? null,
        ocioS: ocio.reduce((a, p) => a + p.segundos, 0), ocioN: ocio.length, top };
    }).sort((a, b) => b.promedio - a.promedio);
  }, [calc, foto, d, paradas, seg3, ahoraMs]);
  const ocioTot = paradas.filter((p) => p.tipo === "ocio").reduce((a, p) => a + p.segundos, 0);
  const vistaOcio = { ocioS: paradasVista.filter((p) => p.tipo === "ocio").reduce((a, p) => a + p.segundos, 0), ocioN: paradasVista.filter((p) => p.tipo === "ocio").length,
    viaS: paradasVista.filter((p) => p.tipo === "via").reduce((a, p) => a + p.segundos, 0), viaN: paradasVista.filter((p) => p.tipo === "via").length };
  const placasConParadas = [...new Set(paradas.map((p) => p.placa))].sort();

  /** Las alertas en tabla: placa · dónde · qué · lleva (h:mm) · normal. Tocar una fila abre la placa. */
  const tablaAlertas = () => (
    seg3 && seg3.alertas.length > 0 ? (
      /* Compacta: dos líneas por alerta (placa y h:mm; qué, dónde y lo normal), sin columnas que se salgan del panel. */
      <ul className="tg-al-lista">
        {seg3.alertas.map((a, i) => (
          <li key={i} tabIndex={0} onClick={() => { setSel(a.vehiculo); setTab("placas") }} onKeyDown={(e) => { if (e.key === "Enter") { setSel(a.vehiculo); setTab("placas") } }} title={`${a.texto} · ${a.detalle}`}>
            <b className="pl">{d?.nombreV.get(a.vehiculo) ?? a.texto.split(" ")[0]}</b>
            <b className="hm">{hm(a.segundos)}</b>
            <small><span className="tipo">{a.tipo === "espera" && a.detalle.startsWith("ocio") ? "Ocio" : TIPO_ALERTA[a.tipo]}</span> · {(a.donde === "fuera de las zonas" || !a.donde) && textoReferencia(lugares.get(a.vehiculo)) ? textoReferencia(lugares.get(a.vehiculo))!.replace(/^A /, "a ").replace(/^En /, "en ") : a.donde ?? "—"}{a.normal ? ` · normal ${hm(a.normal)}` : a.tipo === "espera" ? " · normal 0:45" : ""}</small>
          </li>
        ))}
      </ul>
    ) : <p className="tg-vacio">Sin alertas: nadie pasa de lo normal.</p>
  );

  if (falta) {
    return (
      <div className="tg">
        <p className="tg-aviso mal" role="alert">Falta correr <code>supabase/migraciones/2026-10-traspasos-gps.sql</code> en Supabase para estrenar esta pantalla.</p>
      </div>
    );
  }
  return (
    <div className="tg">
      {dialogo}
      <header className="tg-cab">
        <div>
          <p className="tg-ojo">Traspasos · Tiempos GPS</p>
          <h1>Seguimiento de flota</h1>
        </div>
        <div className="tg-controles">
          <div className="tg-seg tg-vista" role="group" aria-label="Vista">
            <button type="button" aria-pressed={vista === "mapa"} onClick={() => setVista("mapa")}>Mapa</button>
            <button type="button" aria-pressed={vista === "datos"} onClick={() => setVista("datos")}>Base de datos</button>
          </div>
          <button type="button" className="tg-btn tg-btn-avisos" onClick={() => setVerAvisos(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>Avisos al celular
          </button>
          {vista === "mapa" && <div className="tg-seg" role="group" aria-label="Periodo">
            {RANGOS.map(([k, et]) => <button key={k} type="button" aria-pressed={rango === k} onClick={() => setRango(k)}>{et}</button>)}
          </div>}
          {vista === "mapa" && <div className="tg-seg" role="group" aria-label="Fondo del mapa">
            {([["calles", "Calles"], ["oscuro", "Oscuro"], ["satelite", "Satélite"]] as [CapaBase, string][]).map(([k, et]) => <button key={k} type="button" aria-pressed={capa === k} onClick={() => setCapa(k)}>{et}</button>)}
          </div>}
        </div>
      </header>

      {enDemo && <p className="tg-aviso" role="note"><b>MODO DEMO.</b> Todavía nadie está compartiendo su ubicación: estos vehículos son simulados (el reloj corre 20 veces más rápido) y nada se guarda. Para verlo de verdad, el conductor abre <b>Traspasos → Compartir ubicación</b> en su celular. Las zonas sí son de verdad: dibújalas en la pestaña «Zonas».</p>}
      {conectado && nVeh === 0 && <p className="tg-aviso" role="status">Servidor GPS conectado. Esperando la primera posición de los equipos…</p>}
      {mal && <p className="tg-aviso mal" role="alert">{mal}</p>}
      {ok && <p className="tg-aviso bien" role="status">{ok}</p>}

      <section className="tg-kpis" aria-label="Resumen">
        <div className="k-ruta">{Ico.pin("#ffc20e")}<span>mandando ubicación</span><b>{calc?.vehs.filter((x) => !(x as { apagado?: boolean }).apagado).length ?? 0}</b></div>
        <div className="k-zona">{Ico.pin("#2fa66a")}<span>en una zona</span><b>{calc?.enZonas ?? 0}</b></div>
        <div className="k-tran">{Ico.camion("#ff9100")}<span>en tránsito</span><b>{calc?.enTransito ?? 0}</b></div>
        <button type="button" className="k-viajes" onClick={() => setTab("ocio")} aria-label="Ver el ocio por zona">{Ico.pausa("#7c8590")}<span>ocio en zonas</span><b>{ocioTot ? hm(ocioTot) : "—"}</b></button>
        <div className="k-espera">{Ico.reloj("#ffc20e")}<span>espera promedio</span><b>{calc?.promedio ? hm(calc.promedio) : "—"}</b></div>
        <button type="button" className={"k-al" + (seg3?.alertas.length ? " hay" : "")} onClick={() => setTab("tiempos")} aria-label="Ver las alertas en Tiempos">
          {Ico.alerta("#e3000f")}<span>{seg3?.alertas.length === 1 ? "alerta" : "alertas"}</span><b>{seg3?.alertas.length ?? 0}</b>
        </button>
      </section>

      {verAvisos && <AvisosCelular cerrar={() => setVerAvisos(false)} />}

      {vista === "datos" ? (
        <BaseDatos supabase={supabase} movs={movsBD} enDemo={enDemo} ahoraIso={ahoraIso} normalesZona={normalesZonaBD}
          placas={placas.map((p) => ({ id: p.id, placa: p.placa, color: p.color, quien: foto?.vehiculos.find((v) => v.id === p.id)?.quien ?? null }))
            .sort((a, b) => a.placa.localeCompare(b.placa, "es", { numeric: true }))}
          zonas={(foto?.zonas ?? []).map((z) => ({ nombre: z.nombre, color: z.color }))}
          desde={desdeDe(rango)} rango={rango} rangos={RANGOS} setRango={setRango as (r: never) => void}
          alVer={(veh) => { setVista("mapa"); setSel(veh); setRepite(0); setTab("placas") }} />
      ) : (<>
      <div className="tg-cuerpo tres">
        <div className={"tg-mapa-col con-barra" + (dibujo ? " dibujando" : "")}>
          {/* LA BARRA «ZONAS»: los nombres y colores de las geocercas (no van sobre el mapa). Tocar una encuadra el mapa en ella. */}
          <div className="tg-zbar" role="group" aria-label="Zonas">
            <span className="tg-zbar-k">Zonas</span>
            <button type="button" className="tg-zc todas" aria-pressed={!zonaSel} onClick={() => { setZonaSel(null); setSel(null); setAjuste((n) => n + 1) }}>Todas</button>
            {(foto?.zonas ?? []).map((z) => (
              <button key={z.id} type="button" className="tg-zc" aria-pressed={zonaSel?.id === z.id}
                onClick={() => { setSel(null); setZonaSel((a) => (a?.id === z.id ? null : { id: z.id, n: (a?.n ?? 0) + 1 })) }}>
                <i style={{ background: z.color }} />{z.nombre}<em>{calc?.dentro.get(z.id) ?? 0}</em>
              </button>
            ))}
          </div>
          <MapaGps zonas={editar?.id ? zonasMapa.filter((z) => z.id !== editar.id) : zonasMapa} vehiculos={vehiculosMapa} flujos={flujosMapa} capa={capa} dibujo={dibujo}
                   edicion={editar && editar.poligono.length >= 3 ? { poligono: editar.poligono, color: editar.color, llave: editar.llave } : null}
                   alEditar={(p) => setEditar((e) => e && ({ ...e, poligono: p }))}
                   alDibujar={(p) => {
                     setDibujo(null);
                     if (p.length === 1) { ponerCentro(p[0]); return }
                     setNueva({ poligono: p, nombre: "", color: COLORES_ZONA[(foto?.zonas.length ?? 0) % COLORES_ZONA.length], punto: "" }); setTab("zonas");
                   }}
                   alCancelarDibujo={() => setDibujo(null)} seleccion={sel}
                   alSeleccionar={(id) => { setSel(id); setRepite(0); if (id) setTab("placas") }}
                   ajustar={ajuste} centroInicial={centroInicial}
                   rutas={rutasMapa} paradas={paradasMapa}
                   alRuta={(id) => { const pl = id.replace(/^(via|placa):/, ""); const v = calc?.vehs.find((x) => placaClave(x.nombre) === placaClave(pl)); if (v) { setSel(v.v.id); setTab("placas") } }}
                   encuadrar={ruta && repite > 0 && puntosRuta.length > 1 ? { puntos: puntosRuta, llave: `${ruta.placa}-${repite}` }
                     : zonaSel ? { puntos: foto?.zonas.find((z) => z.id === zonaSel.id)?.poligono ?? [], llave: `z:${zonaSel.id}:${zonaSel.n}` } : null}
                   repetir={ruta && repite > 0 && puntosRuta.length > 1 ? { puntos: puntosRuta, llave: `${ruta.placa}-${repite}`, etiqueta: ruta.placa } : null} />
          {dibujo && (
            <div className="tg-guia" role="status">
              {dibujo === "punto" ? "Toca en el mapa el centro del patio o la bodega." : dibujo === "rect" ? "Haz clic en una esquina y luego en la esquina opuesta." : "Haz clic en cada vértice. Doble clic o Enter para cerrar la zona."} <button type="button" onClick={() => setDibujo(null)}>Cancelar (Esc)</button>
            </div>
          )}
          {puedeEditar && !dibujo && (
            <form className="tg-mapa-busca" role="search" onSubmit={(e) => { e.preventDefault(); buscarEnMapa() }}>
              <span aria-hidden="true">⌖</span>
              <input value={dirMapa} onChange={(e) => setDirMapa(e.target.value)} disabled={!!dibujo || !!nueva || !!editar?.id}
                placeholder="Dirección para una geocerca: Cra 38 #10-50, Barranquilla" aria-label="Dirección para crear una geocerca" />
              <button type="submit" disabled={!dirMapa.trim() || busca.cargando || !!dibujo || !!nueva || !!editar?.id}>{busca.cargando ? "Buscando…" : "Buscar"}</button>
            </form>
          )}
          <div className="tg-leyenda" aria-hidden="true">
            {(() => { const vis = sel ? vehiculosMapa.filter((v) => v.id === sel) : vehiculosMapa; return <>
              {vis.length === 0 ? <span>Sin vehículos con ubicación</span> : vis.slice(0, 10).map((v) => <span key={v.id} className={v.apagado ? "apagado" : undefined}><i style={{ background: v.color }} /> {v.etiqueta}</span>)}
              {vis.some((v) => v.apagado) && <span className="apagado">claro = sin señal</span>}
            </> })()}
          </div>
        </div>

        <aside className="tg-lado">
          <div className="tg-pest" role="tablist">
            {([["ahora", "Vehículos"], ["placas", "Placas"], ["tiempos", "Tiempos"], ["ocio", "Ocio"], ["flujos", "Flujos"], ["zonas", "Zonas"]] as [Pestania, string][]).map(([k, et]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {et}{k === "placas" && placas.some((p) => p.demoras) && <i className="tg-pest-n">{placas.filter((p) => p.demoras).length}</i>}{k === "tiempos" && (seg3?.alertas.length ?? 0) > 0 && <i className="tg-pest-n mal">{seg3!.alertas.length}</i>}
              </button>
            ))}
          </div>

          {tab === "ahora" && (
            <ul className="tg-lista">
              {calc?.vehs.map((x) => {
                const abierto = sel === x.v.id;
                const tramosV = calc.tramos.filter((t) => t.vehiculo === x.v.id);
                const mudoV = ahoraMs - Date.parse(x.v.fixEn) >= MUDO_S * 1000;
                const visV = foto!.visitas.filter((v) => v.vehiculo === x.v.id).sort((a, b) => b.entrada.localeCompare(a.entrada)).slice(0, 6);
                return (
                  <li key={x.v.id} className={"tg-veh-fila" + (abierto ? " sel" : "")}>
                    <button type="button" className="tg-veh-b" onClick={() => setSel(abierto ? null : x.v.id)} aria-expanded={abierto}>
                      <i style={{ background: x.color }} />
                      <span><b>{x.nombre}</b><small>{Ico.t(D_RELOJ)}{x.texto}</small>
                        {textoDireccion(lugares.get(x.v.id)) && <small className="tg-lugar">{Ico.t(D_PIN)}{textoDireccion(lugares.get(x.v.id))}</small>}
                        {textoReferencia(lugares.get(x.v.id)) && <small className="tg-lugar ref">{Ico.t(D_BANDERA)}{textoReferencia(lugares.get(x.v.id))}</small>}
                        {x.v.fixEn && <small className={"tg-ultima" + (mudoV ? " mudo" : "")} title={mudoV ? `Más de ${MUDO_S / 60} min sin ubicación` : undefined}>
                          {Ico.t(D_SENAL)}Última ubicación: <b>{cuando(x.v.fixEn)}</b> · {haceCuanto(x.v.fixEn, ahoraMs)}</small>}
                        {x.v.quien && <small>{Ico.t(D_PERSONA)}Lo manda: {x.v.quien.split("@")[0]}</small>}</span>
                      {x.v.velocidad != null && x.v.velocidad > 3 && <em>{Math.round(x.v.velocidad)} km/h</em>}
                    </button>
                    {abierto && (
                      <div className="tg-detalle">
                        {visV.length === 0 && <p className="tg-vacio">Todavía no pasa por ninguna zona en este periodo.</p>}
                        <ol>
                          {visV.map((v) => {
                            const sig = tramosV.find((t) => t.llego === v.entrada);
                            return (
                              <li key={v.id}>
                                {sig && <div className="tg-transito">↳ en tránsito {duracion(sig.segundos)} desde {sig.origen}</div>}
                                <div><b style={{ color: d?.colorZ.get(v.zona) }}>{d?.nombreZ.get(v.zona) ?? "?"}</b> · entró {hhmm(v.entrada)}{v.salida ? ` · salió ${hhmm(v.salida)}` : mudoV ? ` · última señal ${hhmm(x.v.fixEn)}` : " · sigue adentro"}
                                  <span>{hm(Math.max(0, Math.round(((v.salida ? Date.parse(v.salida) : mudoV ? Date.parse(x.v.fixEn) : ahoraMs) - Date.parse(v.entrada)) / 1000)))}</span></div>
                              </li>
                            );
                          })}
                        </ol>
                        {puedeEditar && !enDemo && (
                          <label className="tg-placa-edit">Placa
                            <input defaultValue={x.v.placa ?? ""} maxLength={10} placeholder="ABC123" onBlur={(e) => { if (e.target.value.trim().toUpperCase() !== (x.v.placa ?? "")) void ponerPlaca(x.v.id, e.target.value) }} />
                          </label>
                        )}
                        {puedeEditar && !enDemo && (
                          <button type="button" className="tg-x" onClick={() => void quitarPlaca(x.v.id, x.nombre)}>Quitar placa</button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
              {nVeh === 0 && <li className="tg-vacio">No hay vehículos para mostrar todavía.</li>}
            </ul>
          )}

          {tab === "placas" && (
            <div className="tg-tabla-caja">
              <ul className="tg-rec">
                {placas.map((p) => (
                  <li key={p.id}>
                    <button type="button" className={"tg-rec-b" + (sel === p.id ? " sel" : "") + (p.demoras ? " mal" : "")} onClick={() => { setSel(sel === p.id ? null : p.id); setRepite(0) }} aria-pressed={sel === p.id}>
                      <span className="tg-rec-l"><i className="tg-sw" style={{ background: p.color }} /><b>{p.placa}</b> · {p.texto}</span>
                      <small>{p.zonas} {p.zonas === 1 ? "zona" : "zonas"} · en zonas <b>{corto(p.enZona)}</b> · en tránsito <b>{corto(p.transito)}</b>{p.ocioS ? <> · ocio <b>{corto(p.ocioS)}</b></> : null}{p.viaN ? ` · ${p.viaN} ${p.viaN === 1 ? "parada" : "paradas"} en vía` : ""}{p.demoras ? ` · ${p.demoras} ${p.demoras === 1 ? "demora" : "demoras"}` : ""}</small>
                    </button>
                  </li>
                ))}
                {placas.length === 0 && <li className="tg-vacio">Todavía ninguna placa manda ubicación en este periodo.</li>}
              </ul>
              <p className="tg-nota">Toca una placa: a la derecha sale su flujo zona por zona con lo que se demoró, y en el mapa su ruta y sus paradas. <b>Demora</b> = pasa 1,5 veces lo normal (mediana de 14 días) o, sin historia, 45 min.</p>
            </div>
          )}

          {tab === "ocio" && (
            <div className="tg-tabla-caja">
              <div className="tg-filtros">
                <select value={filtroOcio.zona} onChange={(e) => setFiltroOcio({ ...filtroOcio, zona: e.target.value })} aria-label="Zona">
                  <option value="">Todas las zonas y la vía</option>
                  {foto?.zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
                  <option value="__via">Fuera de las zonas (en vía)</option>
                </select>
                <select value={filtroOcio.placa} onChange={(e) => setFiltroOcio({ ...filtroOcio, placa: e.target.value })} aria-label="Placa">
                  <option value="">Todas las placas</option>
                  {placasConParadas.map((pl) => <option key={pl} value={pl}>{pl}</option>)}
                </select>
              </div>
              <div className="tg-mini">
                <div><b>{vistaOcio.ocioS ? corto(vistaOcio.ocioS) : "—"}</b><span>ocio en zonas</span></div>
                <div><b>{vistaOcio.ocioN}</b><span>{vistaOcio.ocioN === 1 ? "vez" : "veces"}</span></div>
                <div><b>{vistaOcio.viaS ? corto(vistaOcio.viaS) : "—"}</b><span>parado en vía</span></div>
                <div><b>{vistaOcio.viaN}</b><span>paradas en vía</span></div>
              </div>
              <h3 className="tg-sub">Paradas · de la más larga a la más corta</h3>
              <ul className="tg-flujos tg-paradas">
                {paradasVista.map((p) => (
                  <li key={p.id} className={p.tipo === "via" ? "via" : undefined}>
                    <div><i className="tg-sw" style={{ background: colorDe.get(placaClave(p.placa)) ?? GRIS }} /><b>{p.placa}</b> · {p.tipo === "ocio" ? <>ocio en <b>{p.zona}</b></> : "parado en vía"}{p.sigue && <span className="tg-est aviso">sigue</span>}</div>
                    <small>{hhmm(p.inicio)} → {p.sigue ? "ahora" : hhmm(p.fin)} · <b>{corto(p.segundos)}</b></small>
                  </li>
                ))}
                {paradasVista.length === 0 && <li className="tg-vacio">Sin ocio ni paradas en vía en este periodo.</li>}
              </ul>
              <p className="tg-nota"><b>Ocio</b>: {OCIO_ZONA_S / 60} min o más sin moverse (en un círculo de 40 m) dentro de una geocerca. <b>Parada en vía</b>: {PARADA_VIA_S / 60} min o más quieto fuera de las geocercas. En el mapa el círculo crece con los minutos; borde rojo = en vía.</p>
            </div>
          )}

          {tab === "tiempos" && (
            <div className="tg-tabla-caja">
              <h3 className="tg-sub">Alertas ahora</h3>
              {tablaAlertas()}

              <h3 className="tg-sub">Ranking por zona · la más demorada arriba</h3>
              <table className="tg-tabla">
                <thead><tr><th>Zona</th><th className="n">Espera</th><th className="n">Normal</th><th className="n">Ocio</th><th className="n">Ahora</th></tr></thead>
                <tbody>
                  {ranking.map((t) => (
                    <tr key={t.zona}>
                      <td><i className="tg-sw" style={{ background: t.color }} />{t.zona}<small className="tg-n">{t.visitas} {t.visitas === 1 ? "visita" : "visitas"} · la más larga {corto(t.maximo)}</small>
                        {t.top.length > 0 && <small className="tg-n">Más tiempo: {t.top.map((x, i) => <button key={x.veh} type="button" className="tg-link" onClick={() => { setSel(x.veh); setTab("placas") }}>{i ? ", " : ""}{x.placa} {corto(x.s)}</button>)}</small>}</td>
                      <td className={"n" + (esLarga(t.promedio, t.normal) ? " tg-alto" : "")}><b>{corto(t.promedio)}</b></td><td className="n">{t.normal ? corto(t.normal) : "—"}</td>
                      <td className={"n" + (t.ocioS ? " tg-alto" : "")}>{t.ocioS ? <>{corto(t.ocioS)}<small className="tg-n">{t.ocioN} {t.ocioN === 1 ? "vez" : "veces"}</small></> : "—"}</td><td className="n">{t.adentro}</td>
                    </tr>
                  ))}
                  {ranking.length === 0 && <tr><td colSpan={5} className="tg-vacio">Todavía no hay entradas a zonas en este periodo.</td></tr>}
                </tbody>
              </table>

              <h3 className="tg-sub">Tramos entre zonas</h3>
              <table className="tg-tabla">
                <thead><tr><th>Tramo</th><th className="n">Hoy</th><th className="n">Normal</th><th className="n">Viajes</th></tr></thead>
                <tbody>
                  {calc?.flujos.map((f) => {
                    const n = seg3?.normales.tramo.get(`${f.origen} → ${f.destino}`)?.normal ?? null;
                    return (
                      <tr key={f.origen + f.destino}>
                        <td>{f.origen} → {f.destino}</td>
                        <td className={"n" + (f.promedio < 4 * 3600 && esLarga(f.promedio, n) ? " tg-alto" : "")}><b>{corto(f.promedio)}</b></td><td className="n">{n ? corto(n) : "—"}</td><td className="n">{f.viajes}</td>
                      </tr>
                    );
                  })}
                  {(calc?.flujos.length ?? 0) === 0 && <tr><td colSpan={4} className="tg-vacio">Aún no hay tramos completos entre dos zonas.</td></tr>}
                </tbody>
              </table>

              {seg3 && seg3.normales.ciclo.size > 0 && (<>
                <h3 className="tg-sub">Ciclo completo (volver a la misma zona)</h3>
                <table className="tg-tabla">
                  <thead><tr><th>Desde</th><th className="n">Hoy</th><th className="n">Normal</th></tr></thead>
                  <tbody>
                    {[...seg3.normales.ciclo].map(([z, x]) => {
                      const h = seg3.hoyN.ciclo.get(z);
                      const hoyMed = h && h.n ? h.normal ?? null : null;
                      return <tr key={z}><td>{z}</td><td className={"n" + (hoyMed && esLarga(hoyMed, x.normal) ? " tg-alto" : "")}>{hoyMed ? corto(hoyMed) : h?.n ? `${h.n} ${h.n === 1 ? "vuelta" : "vueltas"}` : "—"}</td><td className="n">{x.normal ? corto(x.normal) : "—"}</td></tr>;
                    })}
                  </tbody>
                </table>
              </>)}
              <p className="tg-nota"><b>Normal</b> = la mediana de los últimos 14 días (hace falta al menos {3} casos). Una espera es larga si pasa 1,5 veces lo normal y al menos 10 min más; sin historia todavía, si pasa de 45 min. <b>Ocio</b> = {OCIO_ZONA_S / 60} min o más quieto dentro de la zona. Parado en vía = {PARADA_VIA_S / 60} min o más sin moverse fuera de las zonas.</p>
            </div>
          )}


          {tab === "flujos" && (
            <div className="tg-tabla-caja">
              <label className="tg-chk"><input type="checkbox" checked={verFlujos} onChange={(e) => setVerFlujos(e.target.checked)} /> Dibujar los flujos en el mapa</label>
              <ul className="tg-flujos">
                {calc?.flujos.map((f) => (
                  <li key={f.origen + f.destino}>
                    <div><b>{f.origen}</b> <span aria-hidden="true">→</span> <b>{f.destino}</b></div>
                    <small>{f.viajes} {f.viajes === 1 ? "viaje" : "viajes"} · promedio <b>{duracion(f.promedio)}</b> · de {duracion(f.minimo)} a {duracion(f.maximo)}</small>
                  </li>
                ))}
                {(calc?.flujos.length ?? 0) === 0 && <li className="tg-vacio">Aún no hay recorridos completos entre dos zonas.</li>}
              </ul>
              <h3 className="tg-sub">Últimos tramos en tránsito</h3>
              <ul className="tg-flujos">
                {calc?.tramos.slice(0, 12).map((t, i) => (
                  <li key={i}>
                    <div><b>{d?.nombreV.get(t.vehiculo) ?? "—"}</b> · {t.origen} <span aria-hidden="true">→</span> {t.destino || "…en camino"}</div>
                    <small>salió {hhmm(t.salio)} · {t.llego ? `llegó ${hhmm(t.llego)} · ` : ""}{duracion(t.segundos)}</small>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {tab === "zonas" && (
            <div className="tg-zonas">
              {puedeEditar ? (
                <div className="tg-acciones">
                  <button type="button" className="tg-btn fuerte" disabled={!!dibujo || !!nueva || !!editar} onClick={nuevaPorDireccion}>⌖ Zona por dirección</button>
                  <button type="button" className="tg-btn" disabled={!!dibujo || !!nueva || !!editar} onClick={() => { setOk(null); setMal(null); setDibujo("rect") }}>▭ Dibujar rectángulo</button>
                  <button type="button" className="tg-btn" disabled={!!dibujo || !!nueva || !!editar} onClick={() => { setOk(null); setMal(null); setDibujo("poli") }}>⬠ Dibujar polígono</button>
                  {conectado && <button type="button" className="tg-btn plano" disabled={ocupado} onClick={() => void traerDeTraccar()}>Traer del servidor GPS</button>}
                </div>
              ) : <p className="tg-nota">Solo ves las zonas. Para dibujarlas hace falta permiso de edición en esta pantalla (Admin → Roles).</p>}

              {editar && (
                <form className="tg-nueva tg-dir" onSubmit={(e) => { e.preventDefault(); void guardarEdicion() }}>
                  <b>{editar.id ? `Ajustar «${editar.nombre}»` : "Zona por dirección"}</b>
                  {!editar.id && (<>
                    <div className="tg-busca">
                      <input autoFocus value={busca.texto} onChange={(e) => setBusca({ ...busca, texto: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void buscarDireccion() } }}
                        placeholder="Cra 38 #10-50, Barranquilla · o coordenadas · o Plus Code" aria-label="Dirección" />
                      <button type="button" className="tg-btn" disabled={busca.cargando || !busca.texto.trim()} onClick={() => void buscarDireccion()}>{busca.cargando ? "Buscando…" : "Buscar"}</button>
                    </div>
                    {busca.resultados && busca.resultados.length > 0 && (
                      <ul className="tg-res">{busca.resultados.map((r, k) => (
                        <li key={k}><button type="button" onClick={() => { ponerCentro([r.lat, r.lng]); setBusca({ ...busca, resultados: null }) }}>{r.nombre}</button></li>
                      ))}</ul>
                    )}
                    <button type="button" className="tg-btn plano" onClick={() => setDibujo("punto")}>…o toca el sitio en el mapa</button>
                  </>)}
                  {editar.poligono.length >= 3 && (<>
                    {!editar.id && (
                      <div className="tg-radio" role="group" aria-label="Tamaño del perímetro">
                        <span>Perímetro</span>
                        {[80, 150, 250, 400].map((r) => (
                          <button key={r} type="button" aria-pressed={editar.radio === r} onClick={() => editar.centro && ponerCentro(editar.centro, r)}>{r} m</button>
                        ))}
                      </div>
                    )}
                    <p className="tg-nota">En el mapa: <b>arrastra los cuadritos</b> de las esquinas hasta que el perímetro encierre el patio · toca un <b>+</b> para agregar una esquina · doble clic en una esquina la quita.</p>
                    <input value={editar.nombre} onChange={(e) => setEditar({ ...editar, nombre: e.target.value })} placeholder="Nombre: Arenosa, Fábrica…" aria-label="Nombre de la zona" maxLength={40} />
                    <ElegirColor valor={editar.color} alCambiar={(c) => setEditar((e) => e && ({ ...e, color: c }))} />
                  </>)}
                  <div className="tg-acciones">
                    {editar.poligono.length >= 3 && <button type="submit" className="tg-btn fuerte" disabled={ocupado}>{editar.id ? "Guardar ajuste" : "Guardar zona"}</button>}
                    <button type="button" className="tg-btn plano" onClick={() => { setEditar(null); setDibujo(null); setBusca({ texto: "", cargando: false, resultados: null }) }}>Descartar</button>
                  </div>
                </form>
              )}

              {nueva && (
                <form className="tg-nueva" onSubmit={(e) => { e.preventDefault(); void guardarZona() }}>
                  <b>Zona nueva</b>
                  <input autoFocus value={nueva.nombre} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} placeholder="Nombre: Bodega 38, Arenosa…" aria-label="Nombre de la zona" maxLength={40} />
                  <ElegirColor valor={nueva.color} alCambiar={(c) => setNueva((n) => n && ({ ...n, color: c }))} />
                  <div className="tg-acciones">
                    <button type="submit" className="tg-btn fuerte" disabled={ocupado}>Guardar zona</button>
                    <button type="button" className="tg-btn plano" onClick={() => setNueva(null)}>Descartar</button>
                  </div>
                </form>
              )}

              <ul className="tg-lista-z">
                {foto?.zonas.map((z) => (
                  <li key={z.id}>
                    <i className="tg-sw" style={{ background: z.color }} /><span><b>{z.nombre}</b><small>{calc?.dentro.get(z.id) ?? 0} adentro ahora</small>
                    </span>
                    {puedeEditar && !enDemo && <span className="tg-zacc">
                      <button type="button" className="tg-x aj" disabled={!!editar || !!dibujo} onClick={() => { setOk(null); setMal(null); setEditar({ id: z.id, nombre: z.nombre, color: z.color, punto: puntoDeZona.get(z.id) ?? "", centro: centro(z.poligono), radio: 0, poligono: z.poligono, llave: z.id }) }} aria-label={`Ajustar ${z.nombre}`}>Ajustar</button>
                      <button type="button" className="tg-x" onClick={() => void quitarZona(z.id, z.nombre)} aria-label={`Quitar ${z.nombre}`}>Quitar</button>
                    </span>}
                  </li>
                ))}
                {(foto?.zonas.length ?? 0) === 0 && <li className="tg-vacio">Aún no hay zonas. Dibuja la primera.</li>}
              </ul>
              {enDemo && real && real.zonas.length === 0 && <p className="tg-nota">Estas son zonas de ejemplo. Dibuja las tuyas y la demo pasa a usarlas.</p>}
            </div>
          )}
        </aside>

        {/* EL DETALLE (derecha): la placa escogida con su flujo zona por zona; si no hay ninguna, las alertas. */}
        <section className="tg-det" aria-label="Detalle de la placa">
          {placaDet ? (<>
            <div className={"tg-det-cab" + (placaDet.mudo ? " mudo" : "")}>
              <span className="tg-placa-et">{placaDet.placa}</span>
              <small><i aria-hidden="true" />{placaDet.texto}</small>
              <button type="button" className="tg-det-x" onClick={() => { setSel(null); setRepite(0) }} aria-label="Cerrar el detalle">×</button>
            </div>
            {(() => {
              const v = foto?.vehiculos.find((x) => x.id === placaDet.id);
              const l = lugares.get(placaDet.id);
              if (!v) return null;
              return (
                <div className="tg-det-lugar">
                  <p className="tg-det-ojo">{placaDet.mudo ? "Dónde estaba (última señal)" : "Dónde está"}</p>
                  {l ? (<>
                    <b>{Ico.t(D_PIN)}{textoDireccion(l) ?? "Sin dirección en el mapa"}</b>
                    {textoReferencia(l) && <span>{Ico.t(D_BANDERA)}{textoReferencia(l)}</span>}
                  </>) : enDemo ? <span>En la demo no se busca la dirección.</span> : <span>Buscando la dirección…</span>}
                  <a href={`https://www.google.com/maps/search/?api=1&query=${v.lat},${v.lng}`} target="_blank" rel="noopener noreferrer">Abrir en Google Maps</a>
                </div>
              );
            })()}
            <div className="tg-det-cifras">
              <div><span>{Ico.t(D_RELOJ)}En zonas</span><b>{hm(placaDet.enZona)}</b></div>
              <div><span>{Ico.t(D_CAMION)}En tránsito</span><b>{hm(placaDet.transito)}</b></div>
              <div><span>{Ico.t(D_PAUSA)}Ocio</span><b>{placaDet.ocioS ? hm(placaDet.ocioS) : "—"}</b></div>
              <div><span>{Ico.t(D_CONO)}Parado en vía</span><b>{placaDet.viaN ? `${placaDet.viaN} · ${hm(placaDet.viaS)}` : "—"}</b></div>
            </div>
            <p className="tg-det-ojo">Su flujo{placaDet.pasos.length > 30 ? " · los últimos 30 pasos" : ""}</p>
            <ol className="tg-pasos">
              {placaDet.pasos.slice(-30).map((q, i) => q.tipo === "zona" ? (
                <li key={i} className={(q.fin ? "p-hecho" : "p-ahora") + (q.larga ? " mal" : "")} style={{ ["--c" as string]: q.color }}>
                  <b>{q.zona}</b>
                  <small>{hhmm(q.ini)} → {q.fin ? hhmm(q.fin) : placaDet.mudo ? `última señal ${placaDet.fix ? hhmm(placaDet.fix) : "—"}` : "sigue"} · <b>{hm(q.segundos)}</b>{q.normal ? ` (normal ${hm(q.normal)})` : ""}{q.larga ? " · demora" : ""}</small>
                  {q.ocio.map((o) => <small key={o.id} className="tg-ocio">ocio {corto(o.segundos)} · {hhmm(o.inicio)}–{o.sigue ? "ahora" : hhmm(o.fin)}</small>)}
                </li>
              ) : (
                <li key={i} className={(q.fin ? "p-hecho" : "p-ahora") + " p-tramo" + (q.larga ? " mal" : "")}>
                  <b>{q.destino ? `Tránsito a ${q.destino}` : "En tránsito"}</b>
                  <small>{hhmm(q.ini)} → {q.fin ? hhmm(q.fin) : placaDet.mudo ? `última señal ${placaDet.fix ? hhmm(placaDet.fix) : "—"}` : "ahora"} · <b>{hm(q.segundos)}</b>{q.normal ? ` (normal ${corto(q.normal)})` : ""}{q.larga ? " · demora" : ""}</small>
                  {q.via.map((o) => <small key={o.id} className="tg-ocio via">parado en vía {corto(o.segundos)} · {hhmm(o.inicio)}</small>)}
                </li>
              ))}
              {placaDet.pasos.length === 0 && <li className="p-falta"><b>Sin pasar por una zona</b><small>En este periodo no ha entrado a ninguna geocerca.</small></li>}
            </ol>
            <div className="tg-det-acc">
              <button type="button" className="tg-btn tg-btn-ruta" disabled={puntosRuta.length < 2} onClick={() => setRepite((n) => n + 1)}><svg viewBox="0 0 14 16" aria-hidden="true"><path d="M1 1l12 7-12 7z" /></svg>{repite ? "Repetir otra vez" : "Ver su ruta en el mapa"}</button>
              {repite > 0 && <button type="button" className="tg-btn" onClick={() => setRepite(0)}>Ocultar la ruta</button>}
            </div>
          </>) : (
            <div className="tg-det-vacio">
              <p className="tg-det-ojo">Alertas ahora</p>
              {tablaAlertas()}
              <p className="tg-nota">Toca una placa (en la lista, en el mapa o en la línea de tiempo) para ver aquí su flujo: en qué zonas estuvo, cuánto se demoró en cada una y en cada tramo, su ocio y sus paradas en vía.</p>
            </div>
          )}
        </section>
      </div>

      <div className="tg-abajo">
      {seg3 && (
        <LineaTiempo filas={seg3.filas} desde={seg3.ventana.ini} hasta={seg3.ventana.fin} ahora={ahoraIso} rango={rango}
          zonas={(foto?.zonas ?? []).map((z) => ({ nombre: z.nombre, color: z.color }))}
          alTocar={(veh) => { setSel(veh); setRepite(0); setTab("placas") }} />
      )}
      {seg3 && seg3.calor.size > 0 && (
        <CalorEspera calor={seg3.calor} normales={seg3.normales.zona} colores={new Map((foto?.zonas ?? []).map((z) => [z.nombre, z.color]))} />
      )}
      </div>
      </>)}
    </div>
  );
}
