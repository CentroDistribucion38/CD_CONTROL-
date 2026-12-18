"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirmar } from "@/components/Confirmar";
import type { ViajeConductor } from "@/modulos/traspasos/gps/recorridos";
import { ajustesArranque, ajustesNativo, empezarNativo, enApp, mandarNativo, olvidarArranque, pararNativo, pararRespaldoArranque, recordarArranque, type LugarNativo } from "./nativo";

/* ===================================================================
   COMPARTIR UBICACIÓN — el celular del conductor manda su posición cada ~10 s.
   · En el navegador: mientras esté activo se pide mantener la pantalla encendida (si el celular se bloquea o se
     cambia de aplicación, el navegador pausa el GPS y se deja de reportar).
   · En la app CONTROL Conductor (Android): el GPS lo lleva Android en segundo plano y sigue con el celular bloqueado
     (ver nativo.ts). Si la app se vuelve a abrir con un seguimiento activo, se retoma sola.
   =================================================================== */
/** Qué hacer cuando el navegador niega la ubicación: en iPhone no hay candado, se arregla en Ajustes. */
/** Qué dijo el GPS, en palabras del conductor: «no disponible» casi siempre es la ubicación del celular apagada. */
function motivoGps(err: GeolocationPositionError): string {
  if (err.code === err.POSITION_UNAVAILABLE) return "El celular no está dando la ubicación: revisa que la Ubicación esté encendida (bájala desde arriba de la pantalla) y que esté en «precisa».";
  if (err.code === err.TIMEOUT) return "No llega la señal GPS. Sal a un sitio abierto, lejos de techos, y espera un momento.";
  return "No encuentro la señal GPS. Sal a un sitio abierto…";
}

function sinPermisoWeb(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) {
    const nav = /CriOS/.test(ua) ? "Chrome" : /FxiOS/.test(ua) ? "Firefox" : /EdgiOS/.test(ua) ? "Edge" : null;
    return nav
      ? `El iPhone no le da la ubicación a ${nav}. Ve a Ajustes → Privacidad y seguridad → Localización (activada) → ${nav} → «Mientras se usa la app» y «Ubicación exacta» encendida. Vuelve aquí, recarga la página y toca Empezar.`
      : "El iPhone no le da la ubicación a Safari. Ve a Ajustes → Privacidad y seguridad → Localización (activada) → Sitios web de Safari → «Mientras se usa la app» y «Ubicación exacta» encendida. Luego en Safari toca el botón a la izquierda de la dirección → Ajustes del sitio web → Ubicación → Permitir. Recarga y toca Empezar.";
  }
  return "Dale permiso de ubicación a esta página (candado junto a la dirección → Ubicación → Permitir), recarga y vuelve a empezar.";
}

const CADA_MS = 10_000;
const PRECISION_MAX_M = 50;   // igual que en el servidor: con más error no se puede decir en qué zona está
type Fix = { lat: number; lng: number; precision: number; velocidad: number | null; rumbo: number | null; en: number };
type Ultimo = { hora: string; zona: string | null; precision: number };
type Seguimiento = { id: string; estado: "en_curso" | "llego" | "cancelado"; km: number; destino: string | null; llegoAhora: boolean };
const RECARGAR_MS = 30_000;

const hora = (ms: number) => new Date(ms).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "America/Bogota" });
const hm = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }) : "—";
const km = (n: number) => `${n.toLocaleString("es-CO", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km`;
const minutos = (a: string, b: string | null) => { const m = Math.max(0, Math.round(((b ? Date.parse(b) : Date.now()) - Date.parse(a)) / 60000)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min` };
const limpiar = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, "");
const leerPlaca = () => { try { return localStorage.getItem("gps_placa") ?? "" } catch { return "" } };
const guardarPlaca = (p: string) => { try { localStorage.setItem("gps_placa", p) } catch { /* sin almacenamiento */ } };
/** En la app: si quedó compartiendo, al volver a abrirla se retoma sola. */
const marcarActivo = (si: boolean) => { try { if (si) localStorage.setItem("gps_activo", "1"); else localStorage.removeItem("gps_activo") } catch { /* nada */ } };
const estabaActivo = () => { try { return localStorage.getItem("gps_activo") === "1" } catch { return false } };

/** `placaFija`: la placa del usuario que entró (fsv898 → FSV898). Con ella no se escribe ni se cambia la placa: manda
 *  siempre como su vehículo, aunque el celular tenga guardada otra placa de antes. */
export function Compartir({ conViajes = false, placaFija = null }: { conViajes?: boolean; placaFija?: string | null }) {
  const [placa, setPlaca] = useState("");
  const [viajes, setViajes] = useState<ViajeConductor[] | null>(null);
  const [errViajes, setErrViajes] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [llegada, setLlegada] = useState<string | null>(null);
  const [pedir, dialogo] = useConfirmar();
  const [activo, setActivo] = useState(false);
  const [ultimo, setUltimo] = useState<Ultimo | null>(null);
  const [enviados, setEnviados] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);
  const [mal, setMal] = useState<string | null>(null);
  const [esperando, setEsperando] = useState(false);

  const watchRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fixRef = useRef<Fix | null>(null);
  const enviadoRef = useRef(0);
  const lockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const placaRef = useRef("");
  const cargarRef = useRef<(() => Promise<void>) | null>(null);

  /* ¿Estamos dentro de la app CONTROL Conductor? */
  const [app, setApp] = useState(false);
  const nativoRef = useRef<{ id: string | null; url: string | null; ultimo: number }>({ id: null, url: null, ultimo: 0 });
  /* RESPALDO DEL GPS: si a los 20 s no llegó ni una lectura, se pide también la ubicación del navegador (la que usa
     Wi-Fi y antenas además del GPS: llega bajo techo). Antes se quedaba en «Buscando señal GPS…» para siempre. */
  const respaldoRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recibioRef = useRef(false);
  /* DIAGNÓSTICO a la vista: qué dio cada fuente (para saber, con una foto de la pantalla, dónde está el problema). */
  const [diag, setDiag] = useState<{ app: string; nav: string }>({ app: "—", nav: "sin usar" });
  const [sinPermiso, setSinPermiso] = useState(false);
  /* Sin «Permitir todo el tiempo», Android no deja retomar el GPS solo al prender el celular. */
  const [sinTodoElTiempo, setSinTodoElTiempo] = useState(false);
  /* SIN SEÑAL: si a los 25 s de empezar el GPS no ha dado ni una lectura (ni error), se dice qué revisar. El GPS del
     celular a veces no avisa nada: ubicación apagada, permiso «aproximada» en vez de «precisa», o bajo techo. */
  const [sinSenal, setSinSenal] = useState(false);
  /* `detectado`: hasta saber si es la app o el navegador no se retoma nada (si no, la app arrancaría el GPS web). */
  const [detectado, setDetectado] = useState(false);
  useEffect(() => { if (placaFija) guardarPlaca(placaFija); setPlaca(placaFija ?? leerPlaca()); setApp(enApp()); setDetectado(true) }, [placaFija]);
  /* MODO VIAJE (navegador, sobre todo iPhone): mientras se comparte, una pantalla oscura y simple tapa todo. */
  const [tapa, setTapa] = useState(true);
  /* La hora grande del modo viaje (se actualiza cada 15 s). */
  const ahoraHm = () => new Date().toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "America/Bogota" });
  const [reloj, setReloj] = useState("");
  useEffect(() => { setReloj(ahoraHm()); const i = setInterval(() => setReloj(ahoraHm()), 15_000); return () => clearInterval(i) }, []);

  const pedirPantalla = useCallback(async () => {
    try {
      const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      if (wl) lockRef.current = await wl.request("screen");
    } catch { /* el celular no lo permite: se avisa en pantalla */ }
  }, []);

  const mandar = useCallback(async () => {
    const f = fixRef.current;
    if (!f || f.en === enviadoRef.current) return;
    if (f.precision > PRECISION_MAX_M) { setAviso(`Tu ubicación tiene ±${Math.round(f.precision)} m de error: todavía no sirve. Usa el celular con el GPS encendido (un computador no alcanza) y sal a un sitio abierto.`); return }
    enviadoRef.current = f.en;
    const r = await fetch("/api/traspasos/gps/celular", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ placa: placaRef.current, lat: f.lat, lng: f.lng, precision: f.precision, velocidad: f.velocidad, rumbo: f.rumbo }),
    }).catch(() => null);
    if (!r) { setAviso("Sin internet. Sigo intentando…"); return }
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; zona?: string | null; error?: string; debil?: boolean; recorrido?: Seguimiento | null };
    if (!r.ok || j.ok === false) { if (j.debil) setAviso(j.error ?? "Señal débil."); else setMal(j.error ?? "No se pudo enviar."); return }
    setMal(null); setAviso(null);
    const rec = j.recorrido;
    if (rec) {
      setViajes((vs) => vs?.map((v) => v.recorrido?.id === rec.id ? { ...v, recorrido: { ...v.recorrido, km: rec.km, estado: rec.estado, fin: rec.llegoAhora ? new Date().toISOString() : v.recorrido.fin, cierre: rec.llegoAhora ? "geocerca" : v.recorrido.cierre } } : v) ?? vs);
      if (rec.llegoAhora) { setLlegada(`Llegaste a ${rec.destino ?? "tu destino"}. El viaje quedó cerrado: marca el siguiente cuando salgas.`); void cargarRef.current?.() }
    }
    setUltimo({ hora: hora(Date.now()), zona: j.zona ?? null, precision: f.precision });
    setEnviados((n) => n + 1);
  }, []);

  /* `olvidar`: el conductor lo paró a propósito → al volver a abrir NO se retoma. Al salir de la pantalla no se olvida. */
  const parar = useCallback((olvidar: boolean = true) => {
    if (respaldoRef.current) { clearTimeout(respaldoRef.current); respaldoRef.current = null }
    if (nativoRef.current.id) { void pararNativo(nativoRef.current.id); nativoRef.current.id = null }
    if (olvidar) { marcarActivo(false); void olvidarArranque() }
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    void lockRef.current?.release().catch(() => {}); lockRef.current = null;
    setActivo(false); setEsperando(false);
  }, []);

  /* Al volver de Ajustes: se vuelve a mirar si ya quedó «Permitir todo el tiempo». */
  useEffect(() => {
    if (!sinTodoElTiempo) return;
    const volver = () => {
      if (document.visibilityState !== "visible" || !nativoRef.current.url) return;
      void recordarArranque(nativoRef.current.url, placaRef.current).then((todo) => setSinTodoElTiempo(todo === false));
    };
    document.addEventListener("visibilitychange", volver);
    return () => document.removeEventListener("visibilitychange", volver);
  }, [sinTodoElTiempo]);

  /* EN LA APP: GPS de Android en segundo plano + envío nativo (sigue con el celular bloqueado). */
  const empezarApp = useCallback(async (p: string) => {
    setMal(null); setAviso(null); setEnviados(0); setUltimo(null); setSinPermiso(false);
    placaRef.current = p; guardarPlaca(p); setPlaca(p);
    const c = await fetch(`/api/traspasos/gps/app-traccar?placa=${encodeURIComponent(p)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { ok?: boolean; url?: string; falta?: string } | null;
    if (!c?.ok || !c.url) { setMal(c?.falta ?? "No se pudo preparar el envío. Revisa el internet y vuelve a intentar."); return }
    nativoRef.current = { id: null, url: c.url, ultimo: 0 };
    setActivo(true); setEsperando(true); marcarActivo(true);
    /* ARRANQUE SOLO: si el celular se apaga, al prender el GPS se retoma sin abrir la app. La pantalla ya sigue: se apaga
       el seguimiento que arrancó solo al prender (si lo hay) para no mandar dos veces. */
    void pararRespaldoArranque();
    void recordarArranque(c.url, p).then((todo) => setSinTodoElTiempo(todo === false));
    let fallo = "";
    recibioRef.current = false;
    const alLugar = (l?: LugarNativo, e?: { code?: string; message?: string }) => {
      if (e) {
        setEsperando(false);
        setDiag((d) => ({ ...d, app: `error ${e.code ?? ""} ${e.message ?? ""}`.trim() }));
        if (e.code === "NOT_AUTHORIZED") { setSinPermiso(true); setMal("CONTROL Conductor no tiene permiso de ubicación.") }
        else setAviso(e.message ?? "No encuentro la señal GPS…");
        return;
      }
      if (!l) return;
      recibioRef.current = true;
      setDiag((d) => ({ ...d, app: `lectura ±${Math.round(l.accuracy)} m` }));
      setEsperando(false);
      fixRef.current = { lat: l.latitude, lng: l.longitude, precision: l.accuracy, velocidad: l.speed != null && l.speed >= 0 ? l.speed * 3.6 : null, rumbo: l.bearing, en: l.time ?? Date.now() };
      const ahora = Date.now();
      if (ahora - nativoRef.current.ultimo < CADA_MS - 2000) return;
      if (l.accuracy > PRECISION_MAX_M) { setAviso(`Tu ubicación tiene ±${Math.round(l.accuracy)} m de error: espera a tener mejor señal GPS.`); return }
      nativoRef.current.ultimo = ahora;
      void mandarNativo(nativoRef.current.url!, p, l).then((ok) => {
        if (!ok) { setAviso("Sin internet. Sigo intentando…"); return }
        setAviso(null); setMal(null);
        setUltimo({ hora: hora(Date.now()), zona: null, precision: l.accuracy });
        setEnviados((n) => n + 1);
      });
    };
    /* RESPALDO, ARRANCA YA (no espera al GPS de la app): el 14/12 en un celular la app nunca contestó (el arranque del GPS
       se quedó colgado) y no salía ni la ubicación ni un error. La ubicación del navegador de la app (GPS del sistema,
       Wi-Fi y antenas) arranca a los 3 s en paralelo y se manda por el camino de la página, sin depender del puente nativo. */
    setDiag({ app: "arrancando…", nav: "empieza en 3 s" });
    if (respaldoRef.current) clearTimeout(respaldoRef.current);
    respaldoRef.current = setTimeout(() => {
      if (recibioRef.current) return;
      if (!("geolocation" in navigator)) { setDiag((d) => ({ ...d, nav: "este celular no lo permite" })); return }
      setDiag((d) => ({ ...d, nav: "buscando…" }));
      enviadoRef.current = 0; fixRef.current = null;
      if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          setDiag((d) => ({ ...d, nav: `lectura ±${Math.round(pos.coords.accuracy)} m` }));
          if (recibioRef.current) return;   /* si el GPS de la app ya está dando, manda él */
          fixRef.current = { lat: pos.coords.latitude, lng: pos.coords.longitude, precision: pos.coords.accuracy, velocidad: pos.coords.speed != null ? pos.coords.speed * 3.6 : null, rumbo: pos.coords.heading != null && !Number.isNaN(pos.coords.heading) ? pos.coords.heading : null, en: pos.timestamp };
          setEsperando(false);
          if (enviadoRef.current === 0) void mandar();
        },
        (err) => { setDiag((d) => ({ ...d, nav: `error ${err.code}: ${err.message || "sin detalle"}` })); if (!recibioRef.current) setAviso(motivoGps(err)) },
        { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
      );
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => { if (!recibioRef.current) void mandar() }, CADA_MS);
    }, 3_000);

    /* El GPS de la app, con tope de espera: si en 10 s no contesta, se dice y sigue el respaldo. */
    const tope = new Promise<"tarde">((ok) => setTimeout(() => ok("tarde"), 10_000));
    const id = await Promise.race([empezarNativo(p, alLugar).catch((e: unknown) => { fallo = e instanceof Error ? e.message : String(e ?? ""); return null }), tope]);
    if (id === "tarde") { setDiag((d) => ({ ...d, app: "no contesta (sigue el respaldo)" })); return }
    if (!id) { setDiag((d) => ({ ...d, app: `no arrancó${fallo ? `: ${fallo}` : ""} (sigue el respaldo)` })); return }
    nativoRef.current.id = id;
    setDiag((d) => ({ ...d, app: d.app.startsWith("lectura") ? d.app : "arrancó, sin lecturas" }));
  }, [mandar]);

  /* EN EL NAVEGADOR (iPhone o sin la app): GPS mientras la pantalla esté abierta y encendida.
     `armarWeb` (re)engancha el GPS: al empezar y cada vez que la pantalla vuelve (el iPhone suelta el GPS al
     bloquearse y no siempre lo retoma solo). */
  const armarWeb = useCallback(() => {
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setDiag((d) => ({ ...d, nav: `lectura ±${Math.round(pos.coords.accuracy)} m` }));
        fixRef.current = { lat: pos.coords.latitude, lng: pos.coords.longitude, precision: pos.coords.accuracy, velocidad: pos.coords.speed != null ? pos.coords.speed * 3.6 : null, rumbo: pos.coords.heading != null && !Number.isNaN(pos.coords.heading) ? pos.coords.heading : null, en: pos.timestamp };
        setEsperando(false);
        if (enviadoRef.current === 0) void mandar();
      },
      (err) => {
        setEsperando(false);
        setDiag((d) => ({ ...d, nav: `error ${err.code}: ${err.message || "sin detalle"}` }));
        /* sin permiso: se para pero NO se olvida, para que al volver a abrir (ya con el permiso) retome solo */
        if (err.code === err.PERMISSION_DENIED) { setMal(sinPermisoWeb()); parar(false) }
        else setAviso(motivoGps(err));
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30_000 },
    );
    /* Respaldo: si a los 20 s el GPS no ha dado nada, se pide una ubicación rápida (Wi-Fi y antenas). Si es precisa,
       sirve y se manda; si no, por lo menos dice cuánto error tiene en vez de quedarse «buscando». */
    if (respaldoRef.current) clearTimeout(respaldoRef.current);
    respaldoRef.current = setTimeout(() => {
      if (fixRef.current) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (fixRef.current) return;
          fixRef.current = { lat: pos.coords.latitude, lng: pos.coords.longitude, precision: pos.coords.accuracy, velocidad: null, rumbo: null, en: pos.timestamp };
          setEsperando(false);
          void mandar();
        },
        (err) => { if (!fixRef.current) { if (err.code === err.PERMISSION_DENIED) { setMal(sinPermisoWeb()); parar(false) } else setAviso(motivoGps(err)) } },
        { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 },
      );
    }, 20_000);
  }, [mandar, parar]);

  const empezarWeb = useCallback((p: string) => {
    if (!("geolocation" in navigator)) { setMal("Este celular no permite ubicación en el navegador."); return }
    setMal(null); setAviso(null); setEnviados(0); setUltimo(null); enviadoRef.current = 0; fixRef.current = null;
    placaRef.current = p; guardarPlaca(p); setPlaca(p);
    setActivo(true); setEsperando(true); setTapa(true); marcarActivo(true);
    armarWeb();
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => void mandar(), CADA_MS);
    void pedirPantalla();
  }, [armarWeb, mandar, pedirPantalla]);

  const empezar = useCallback(() => {
    const p = placaFija ?? limpiar(placa);
    if (!/^[A-Z0-9]{5,7}$/.test(p)) { setMal("Escribe la placa del vehículo (por ejemplo ABC123)."); return }
    if (app) void empezarApp(p); else empezarWeb(p);
  }, [placa, placaFija, app, empezarApp, empezarWeb]);

  /* Sin botón para apagarlo: una vez empieza, el conductor no puede dejar de compartir desde la pantalla (decisión de
     Control). Solo se detiene si se niega el permiso de ubicación. */
  useEffect(() => {
    if (!activo || !esperando) { setSinSenal(false); return }
    const t = setTimeout(() => setSinSenal(true), 25_000);
    return () => clearTimeout(t);
  }, [activo, esperando]);
  const ayudaSenal = sinSenal ? (
    <>Todavía no llega la señal GPS. Revisa tres cosas: que la <b>ubicación del celular</b> esté encendida; que el permiso de {app ? "CONTROL Conductor" : "este navegador"} diga <b>«Permitir todo el tiempo»</b> (o «Mientras se usa») con <b>«Usar ubicación precisa»</b> activado; y que estés en un <b>sitio abierto</b>: bajo techo el GPS casi nunca llega.
      {app && <> <button type="button" className="cu-mini fuerte" onClick={() => void ajustesNativo()}>Abrir ajustes</button></>}
      <small style={{ display: "block", marginTop: 8, fontSize: 11.5, opacity: 0.8 }}>Diagnóstico · {app ? `GPS de la app: ${diag.app} · ` : ""}ubicación del navegador: {diag.nav}</small></>
  ) : null;

  /* SE RETOMA SOLO: si se cerró la pantalla (o el ícono de inicio en iPhone) con el seguimiento activo, al volver a
     abrirla sigue compartiendo con la placa guardada, sin tocar «Empezar». Vale en la app y en el navegador. */
  useEffect(() => {
    if (!detectado || activo || !estabaActivo()) return;
    const p = placaFija ?? limpiar(leerPlaca());
    if (!/^[A-Z0-9]{5,7}$/.test(p)) return;
    if (app) void empezarApp(p); else empezarWeb(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detectado]);

  /* Al volver a la pantalla, se pide otra vez mantenerla encendida (el celular la suelta al cambiar de app). */
  /* Y si estuvo más de un minuto bloqueado o en otra app, se le dice: en ese tiempo no se mandó su ubicación
     (y en Tiempos GPS salió «sin señal»). Se manda una posición enseguida para retomar. */
  const ocultoDesde = useRef<number | null>(null);
  const [pausa, setPausa] = useState<string | null>(null);
  useEffect(() => {
    const v = () => {
      if (app) return;   /* en la app el GPS sigue con el celular bloqueado */
      if (document.hidden) { if (activo) ocultoDesde.current = Date.now(); return }
      if (!activo) return;
      void pedirPantalla();
      armarWeb(); enviadoRef.current = 0;   /* GPS enganchado de nuevo: la primera lectura se manda enseguida */
      const d = ocultoDesde.current ? Date.now() - ocultoDesde.current : 0;
      ocultoDesde.current = null;
      if (d >= 60_000) { setPausa(`Estuviste ${Math.round(d / 60_000)} min con la pantalla bloqueada o en otra app: en ese tiempo no se mandó tu ubicación. Deja esta pantalla abierta y encendida mientras manejas.`); void mandar() }
    };
    document.addEventListener("visibilitychange", v);
    return () => document.removeEventListener("visibilitychange", v);
  }, [activo, pedirPantalla, mandar, app, armarWeb]);
  useEffect(() => () => parar(false), [parar]);

  /* ---------- PARTE 2: LOS VIAJES DE LA PLACA (en prueba, solo superadmin) ---------- */
  const placaLista = /^[A-Z0-9]{5,7}$/.test(placa) ? placa : "";
  const cargar = useCallback(async () => {
    if (!conViajes || !placaLista) return;
    const r = await fetch(`/api/traspasos/gps/conductor?placa=${encodeURIComponent(placaLista)}`, { cache: "no-store" }).catch(() => null);
    if (!r) { setErrViajes("Sin internet: no pude traer tus viajes."); return }
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; viajes?: ViajeConductor[]; error?: string };
    if (!r.ok || !j.ok) { setErrViajes(j.error ?? "No pude traer tus viajes."); return }
    setErrViajes(null); setViajes(j.viajes ?? []);
  }, [conViajes, placaLista]);
  useEffect(() => { cargarRef.current = cargar }, [cargar]);
  useEffect(() => {
    setViajes(null); setErrViajes(null);
    if (!conViajes || !placaLista) return;
    const t = setTimeout(() => void cargar(), 400);
    const i = setInterval(() => { if (!document.hidden) void cargar() }, RECARGAR_MS);
    return () => { clearTimeout(t); clearInterval(i) };
  }, [conViajes, placaLista, cargar]);

  const accion = useCallback(async (cuerpo: Record<string, string>, clave: string) => {
    setOcupado(clave); setErrViajes(null);
    const r = await fetch("/api/traspasos/gps/conductor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ placa: placaLista, ...cuerpo }) }).catch(() => null);
    setOcupado(null);
    if (!r) { setErrViajes("Sin internet. Intenta otra vez."); return false }
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; viajes?: ViajeConductor[]; error?: string };
    if (!r.ok || !j.ok) { setErrViajes(j.error ?? "No se pudo."); void cargar(); return false }
    setViajes(j.viajes ?? []); return true;
  }, [placaLista, cargar]);

  const iniciar = async (v: ViajeConductor) => {
    setLlegada(null);
    if (!(await accion({ accion: "iniciar", viaje: v.id }, v.id))) return;
    if (!activo) empezar();
  };
  const cancelar = async (v: ViajeConductor) => {
    if (!v.recorrido) return;
    const ok = await pedir({ titulo: "¿Cancelar este viaje?", dice: <>Se deja de seguir <b>{v.origen} → {v.destino}</b> y vuelve a quedar por iniciar. Úsalo si marcaste el viaje equivocado.</>, confirmar: "Cancelar viaje", cancelar: "Seguir en camino", peligro: true });
    if (ok) await accion({ accion: "cancelar", recorrido: v.recorrido.id }, v.id);
  };
  const llegue = async (v: ViajeConductor) => {
    if (!v.recorrido) return;
    const ok = await pedir({ titulo: `¿Llegaste a ${v.destino ?? "tu destino"}?`, dice: "Este destino no tiene geocerca, así que el viaje no se cierra solo. Márcalo solo cuando estés en el sitio.", confirmar: "Sí, llegué" });
    if (ok) await accion({ accion: "llegue", recorrido: v.recorrido.id }, v.id);
  };
  const enCurso = viajes?.find((v) => v.recorrido?.estado === "en_curso") ?? null;

  const pendientes = viajes?.filter((v) => !v.recorrido || v.recorrido.estado === "cancelado") ?? [];
  const terminados = viajes?.filter((v) => v.recorrido?.estado === "llego") ?? [];
  const rc = enCurso?.recorrido ?? null;
  const estadoTxt = !activo ? null
    : esperando && !ultimo ? "Buscando señal GPS…"
    : !ultimo ? "Enviando…"
    : enCurso ? `En camino a ${enCurso.destino ?? "destino"}`
    : ultimo.zona ? `Estás en ${ultimo.zona}` : "En tránsito";

  return (
    <div className="cu">
      {/* CABEZA: quién es (la placa) y si se está compartiendo, siempre a la vista. */}
      <header className="cu-cab">
        <div>
          <p>CONTROL Conductor</p>
          <h1>{activo ? "Compartiendo el viaje" : "Compartir ubicación"}</h1>
        </div>
        {activo && <span className="cu-cab-placa"><i aria-hidden="true" />{placaRef.current || placa}</span>}
      </header>

      <div className="cu-caja">
        {/* 1 · ARRANCAR: la placa y un solo botón. Mientras se comparte no se ve: la placa ya está arriba. */}
        {!activo && (<>
          {placaFija ? (
            <div className="cu-campo cu-fija">Placa del vehículo
              <b>{placaFija}</b>
              <small>Es la placa de tu usuario. Si vas en otro vehículo, entra con el usuario de esa placa.</small>
            </div>
          ) : (
            <label className="cu-campo">Placa del vehículo
              <input value={placa} onChange={(e) => setPlaca(limpiar(e.target.value))} placeholder="ABC123" maxLength={7} autoCapitalize="characters" autoComplete="off" inputMode="text" />
            </label>
          )}
          {enCurso && <p className="cu-aviso mal" role="alert"><b>No estás mandando tu ubicación.</b> El viaje de {enCurso.origen ?? "—"} a {enCurso.destino ?? "—"} está en curso, pero el mapa no ve este vehículo. Toca <b>Empezar a compartir</b> y, cuando el celular pregunte, dale <b>Permitir</b>.</p>}
          <button type="button" className="cu-boton" onClick={empezar}>Empezar a compartir</button>
        </>)}

        {mal && <p className="cu-aviso mal" role="alert">{mal}</p>}
        {aviso && !mal && <p className="cu-aviso" role="status">{aviso}</p>}
        {ayudaSenal && !mal && <p className="cu-aviso" role="status">{ayudaSenal}</p>}
        {sinTodoElTiempo && !sinPermiso && <p className="cu-aviso" role="status">Para que el GPS <b>se retome solo cuando el celular se prenda</b>, en Ubicación escoge <b>«Permitir todo el tiempo»</b>. <button type="button" className="cu-mini fuerte" onClick={() => void ajustesArranque()}>Abrir ajustes</button></p>}
        {sinPermiso && <p className="cu-aviso mal" role="alert">Para seguir el viaje con el celular bloqueado, dale a CONTROL Conductor el permiso de ubicación <b>«Permitir todo el tiempo»</b> o «Mientras se usa la app». <button type="button" className="cu-mini fuerte" onClick={() => void ajustesNativo()}>Abrir ajustes</button></p>}
        {pausa && <p className="cu-aviso mal" role="alert">{pausa} <button type="button" className="cu-mini" onClick={() => setPausa(null)}>Entendido</button></p>}
        {llegada && <p className="cu-aviso bien" role="status">{llegada}</p>}

        {/* 2 · EL ESTADO DEL GPS, en una línea. */}
        {activo && (
          <div className={"cu-estado" + (esperando && !ultimo ? " busca" : "")} role="status" aria-live="polite">
            <div className="cu-pulso" aria-hidden="true" />
            <div>
              <b>{estadoTxt}</b>
              {ultimo && <small>Último envío {ultimo.hora} · ±{Math.round(ultimo.precision)} m · {enviados} {enviados === 1 ? "envío" : "envíos"}</small>}
            </div>
          </div>
        )}

        {/* 3 · LOS VIAJES: el que va en curso, grande; los que siguen, en lista; los hechos, cerrados. */}
        {conViajes && placaLista && (
          <section className="cu-viajes" aria-label="Tus viajes">
            {errViajes && <p className="cu-aviso mal" role="alert">{errViajes}</p>}
            {viajes === null && !errViajes && <p className="cu-vacio">Buscando tus viajes…</p>}
            {viajes?.length === 0 && <p className="cu-vacio">Todavía no tienes viajes con la salida confirmada. Cuando facturación confirme la salida, aparecen aquí.</p>}

            {enCurso && rc && (
              <article className="cu-actual" aria-label="Viaje en curso">
                <span className="cu-et">En curso</span>
                <p className="cu-actual-ruta"><span>{enCurso.origen ?? "—"}</span><i aria-hidden="true">→</i><b>{enCurso.destino ?? "—"}</b></p>
                <p className="cu-meta">{enCurso.tipoNombre ?? "Viaje"}{enCurso.vacio ? " · vacío" : enCurso.documento ? ` · doc ${enCurso.documento}` : ""}</p>
                <dl className="cu-cifras">
                  <div><dt>Desde</dt><dd>{hm(rc.inicio)}</dd></div>
                  <div><dt>Tiempo</dt><dd>{minutos(rc.inicio, null)}</dd></div>
                  <div><dt>Recorrido</dt><dd>{km(rc.km)}</dd></div>
                </dl>
                <p className={"cu-cierre" + (enCurso.geocercaDestino ? "" : " mano")}>
                  {enCurso.geocercaDestino ? <>Se cierra solo al entrar a <b>{enCurso.geocercaDestino}</b>.</> : <>{enCurso.destino ?? "El destino"} no tiene geocerca: al llegar toca <b>Llegué</b>.</>}
                </p>
                <div className="cu-botones">
                  {!enCurso.geocercaDestino && <button type="button" className="cu-boton chico" disabled={ocupado === enCurso.id} onClick={() => void llegue(enCurso)}>Llegué</button>}
                  <button type="button" className="cu-mini" disabled={ocupado === enCurso.id} onClick={() => void cancelar(enCurso)}>Cancelar viaje</button>
                </div>
              </article>
            )}

            {pendientes.length > 0 && (<>
              <div className="cu-viajes-cab">
                <h2>{enCurso ? "Siguen" : "Por hacer"} · {pendientes.length}</h2>
                <button type="button" className="cu-mini" onClick={() => void cargar()}>Actualizar</button>
              </div>
              <ol className="cu-lista">
                {pendientes.map((v, i) => (
                  <li key={v.id} className="cu-viaje">
                    <span className="cu-num" aria-hidden="true">{i + 1}</span>
                    <div className="cu-viaje-cuerpo">
                      <p className="cu-ruta"><b>{v.origen ?? "—"}</b><span aria-label="hacia">→</span><b>{v.destino ?? "—"}</b></p>
                      <p className="cu-meta">{v.tipoNombre ?? "Viaje"}{v.vacio ? " · vacío" : v.documento ? ` · doc ${v.documento}` : ""} · {v.salida ? `salida ${hm(v.salida)}` : `registrado ${hm(v.registrado)}`}</p>
                      <button type="button" className="cu-check" disabled={!!enCurso || ocupado === v.id} onClick={() => void iniciar(v)}>
                        <span className="cu-caja-check" aria-hidden="true" />
                        {ocupado === v.id ? "Iniciando…" : enCurso ? "Primero termina el viaje en curso" : "Iniciar este viaje"}
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="cu-nota">Al salir de la zona de origen el viaje arranca solo; el botón es por si quieres marcarlo antes.</p>
            </>)}

            {terminados.length > 0 && (
              <details className="cu-plegable">
                <summary>Hechos hoy · {terminados.length}</summary>
                <ul className="cu-hechos">
                  {terminados.map((v) => (
                    <li key={v.id}>
                      <b>{v.origen ?? "—"} → {v.destino ?? "—"}</b>
                      <span>Llegó {hm(v.recorrido!.fin)} · {minutos(v.recorrido!.inicio, v.recorrido!.fin)} · {km(v.recorrido!.km)}{v.recorrido!.cierre === "manual" ? " · a mano" : ""}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}

        {/* 4 · CÓMO FUNCIONA: cerrado, al final. */}
        <details className="cu-plegable">
          <summary>Cómo funciona</summary>
          <ul className="cu-notas">
            {app ? (<>
              <li><b>Puedes bloquear el celular o usar otras apps</b>: CONTROL sigue mandando la ubicación (arriba queda el aviso «CONTROL está siguiendo el viaje»).</li>
              <li>No cierres CONTROL Conductor desde las apps recientes y quítale el <b>ahorro de batería</b> (Ajustes → Apps → CONTROL Conductor → Batería → Sin restricciones).</li>
            </>) : (<>
              <li>Deja <b>esta pantalla abierta y encendida</b>, en el soporte y cargando. Si bloqueas el celular o cambias de app, se deja de mandar la ubicación.</li>
              <li>En <b>iPhone</b>, agrégala a la pantalla de inicio (botón compartir → Agregar a inicio): al abrir el ícono sigue compartiendo sola.</li>
            </>)}
            <li>En las zonas con geocerca el sistema marca solo la entrada y la salida y mide el tiempo; entre zonas va trazando tu ruta. No tienes que tocar nada.</li>
          </ul>
        </details>
      </div>

      {/* MODO VIAJE (navegador): pantalla oscura y simple mientras se comparte. Oscura para gastar menos batería con la
          pantalla encendida; el celular va en el soporte, cargando. «Ver detalle» la quita (sigue compartiendo). */}
      {activo && !app && tapa && (
        <div className="cu-modo claro" role="status" aria-live="polite">
          <div className="cu-modo-marca" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/marca/logo-b-hd.png" alt="" /><span>BAVARIA</span>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="cu-modo-agua" src="/marca/logo-b-hd.png" alt="" aria-hidden="true" />

          <div className="cu-modo-cuerpo">
            <div className="cu-modo-placa">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" fill="#ffc20e" /></svg>
              <i aria-hidden="true" />
              <b>{placaRef.current || placa}</b>
            </div>

            <div className="cu-modo-hora">
              <svg viewBox="0 0 48 32" aria-hidden="true"><path d="M8 14 13 5h22l5 9h3a3 3 0 0 1 3 3v8a2 2 0 0 1-2 2h-3a5 5 0 0 1-10 0H17a5 5 0 0 1-10 0H4a2 2 0 0 1-2-2v-8a3 3 0 0 1 3-3h3Zm6-1h20l-3-6H17l-3 6Z" fill="#fff" /><circle cx="12" cy="27" r="2.5" fill="#15171a" /><circle cx="36" cy="27" r="2.5" fill="#15171a" /></svg>
              <i aria-hidden="true" />
              <b>{reloj}</b>
            </div>
            <div className="cu-modo-que">
              <svg viewBox="0 0 48 32" aria-hidden="true"><path d="M14 2h6l-4 28H2L14 2Zm14 0h6l12 28H32L28 2Z" fill="#15171a" /><path d="M23 4h2v5h-2zm0 9h2v6h-2zm0 10h2v7h-2z" fill="#15171a" /></svg>
              <i aria-hidden="true" />
              <b>{estadoTxt}</b>
            </div>

            {enCurso && rc && (
              <div className="cu-modo-cifras">
                <div>
                  <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 13c-3 0-5 2.2-5 5 0 3.5 5 9 5 9s5-5.5 5-9c0-2.8-2-5-5-5Zm16-10c-3 0-5 2.2-5 5 0 3.5 5 9 5 9s5-5.5 5-9c0-2.8-2-5-5-5Z" fill="none" stroke="#fff" strokeWidth="2.2" /><path d="M11 25c4 0 6-2 6-5s3-5 6-5" fill="none" stroke="#fff" strokeWidth="2.2" strokeDasharray="2.5 2.5" /></svg>
                  <b>{km(rc.km)}</b>
                </div>
                <div>
                  <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12" fill="none" stroke="#fff" strokeWidth="2.6" /><path d="M16 9v8h6" fill="none" stroke="#fff" strokeWidth="2.6" /></svg>
                  <b>{minutos(rc.inicio, null)}</b>
                </div>
                <div>
                  <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 30V3" stroke="#fff" strokeWidth="2.4" /><path d="M8 4h20v14H8z" fill="#fff" /><path d="M8 4h5v4.7H8zm10 0h5v4.7h-5zM13 8.7h5v4.6h-5zm10 0h5v4.6h-5zM8 13.3h5V18H8zm10 0h5V18h-5z" fill="#15171a" /></svg>
                  <span>{enCurso.geocercaDestino ? "Se cierra solo al llegar" : "Al llegar toca Llegué"}</span>
                </div>
              </div>
            )}

            {ultimo && (
              <div className="cu-modo-fila">
                <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12" fill="none" stroke="#fff" strokeWidth="2.6" /><path d="M16 9v8h6" fill="none" stroke="#fff" strokeWidth="2.6" /></svg>
                <i aria-hidden="true" />
                <span>Último envío: <b>{ultimo.hora}</b> · ±{Math.round(ultimo.precision)} m</span>
              </div>
            )}

            {(mal || aviso || pausa) && <p className="cu-modo-aviso mal">{mal ?? pausa ?? aviso}</p>}
            {ayudaSenal && !mal && !pausa && !aviso && <p className="cu-modo-aviso mal">{ayudaSenal}</p>}
            <div className="cu-modo-aviso">
              <svg viewBox="0 0 48 42" aria-hidden="true"><path d="M24 2 46 40H2L24 2Z" fill="#ffc20e" /><path d="M22 14h4l-.6 14h-2.8L22 14Zm2 18a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8Z" fill="#15171a" /></svg>
              <i aria-hidden="true" />
              <p><b>Deja CONTROL abierto,</b> en el soporte y cargando. Si bloqueas el celular o abres otra app, se deja de mandar tu ubicación.</p>
            </div>

            <div className="cu-modo-botones">
              <button type="button" onClick={() => setTapa(false)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3 10.5l7.5 3L13.5 21 21 3Z" fill="#fff" /></svg>
                <i aria-hidden="true" />Ver detalle
              </button>
            </div>
          </div>
        </div>
      )}
      {activo && !app && !tapa && (
        <button type="button" className="cu-modo-volver" onClick={() => setTapa(true)}>Volver al modo viaje</button>
      )}
      {dialogo}
    </div>
  );
}
