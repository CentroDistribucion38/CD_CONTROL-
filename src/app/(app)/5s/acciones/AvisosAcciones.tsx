"use client";

/**
 * 5S Y PTL · ACCIONES — AVISOS AL CELULAR DE ESTE EQUIPO.
 * Con esto le llega al celular (o al computador): «Te enviaron el informe…», «Te asignaron una acción…» y «… cerró la
 * acción, califícala». Usa la misma suscripción de CONTROL que Tiempos GPS (/api/notificaciones + /sw.js): quien ya
 * los activó allá, ya los tiene aquí. Ventana propia de la app; nada de cuadros del navegador.
 */
import { useCallback, useEffect, useState } from "react";
import { CabezaVentana } from "../CabezaVentana";

type Estado = "no-soporta" | "bloqueado" | "activo" | "inactivo" | null;

const llave = (b64: string) => {
  const p = "=".repeat((4 - (b64.length % 4)) % 4), s = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const esIphone = () => typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
const instalada = () => typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);

async function estadoAqui(): Promise<Estado> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "no-soporta";
  if (Notification.permission === "denied") return "bloqueado";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "activo" : "inactivo";
}

/** El botón de la cabecera: dice si este equipo recibe avisos y abre la ventana. */
export function BotonAvisos() {
  const [aqui, setAqui] = useState<Estado>(null);
  const [abierta, setAbierta] = useState(false);
  useEffect(() => { estadoAqui().then(setAqui).catch(() => setAqui("no-soporta")) }, []);
  return (
    <>
      <button type="button" className={"s5-bt s5a-avisos" + (aqui === "activo" ? " si" : "")} onClick={() => setAbierta(true)}
              title={aqui === "activo" ? "Este equipo recibe los avisos" : "Activar los avisos en este equipo"}>
        <svg viewBox="0 0 24 24" aria-hidden><path d="M6 10a6 6 0 0 1 12 0v4l2 3H4l2-3z" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>
        <span>{aqui === "activo" ? "Avisos activos" : "Activar avisos"}</span>
        <i aria-hidden />
      </button>
      {abierta && <VentanaAvisos aqui={aqui} setAqui={setAqui} cerrar={() => setAbierta(false)} />}
    </>
  );
}

function VentanaAvisos({ aqui, setAqui, cerrar }: { aqui: Estado; setAqui: (e: Estado) => void; cerrar: () => void }) {
  const [publica, setPublica] = useState<string | null | undefined>(undefined);
  const [falta, setFalta] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; mal?: boolean } | null>(null);

  const cargar = useCallback(async () => {
    const b = await fetch("/api/notificaciones", { cache: "no-store" }).then((r) => r.json()).catch(() => ({}));
    setPublica((b as { publica?: string | null }).publica ?? null);
    setFalta((b as { falta?: string | null }).falta ?? null);
  }, []);
  useEffect(() => { void cargar() }, [cargar]);

  async function activar() {
    if (!publica) { setMsg({ t: falta ?? "El servidor todavía no tiene las llaves de avisos.", mal: true }); return }
    setOcupado("activar"); setMsg(null);
    try {
      const permiso = await Notification.requestPermission();
      if (permiso !== "granted") { setAqui(permiso === "denied" ? "bloqueado" : "inactivo"); setMsg({ t: "No se dio el permiso de notificaciones.", mal: true }); return }
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: llave(publica) }));
      const equipo = `${esIphone() ? "iPhone" : /android/i.test(navigator.userAgent) ? "Android" : "Computador"} · ${new Date().toLocaleDateString("es-CO")}`;
      const r = await fetch("/api/notificaciones", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "suscribir", sub: sub.toJSON(), equipo }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ t: (j as { error?: string }).error ?? "No se pudo activar.", mal: true }); return }
      setAqui("activo"); setMsg({ t: "Listo: este equipo recibe los avisos. Toca «Probar» para ver cómo llegan." });
    } catch (e) { setMsg({ t: `No se pudo activar: ${e instanceof Error ? e.message : e}`, mal: true }) }
    finally { setOcupado(null) }
  }
  async function quitar() {
    setOcupado("quitar");
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/notificaciones", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "quitar", endpoint: sub.endpoint }) }).catch(() => null);
      await sub.unsubscribe().catch(() => false);
    }
    setOcupado(null); setAqui("inactivo"); setMsg({ t: "Este equipo ya no recibe avisos." });
  }
  async function probar() {
    setOcupado("probar");
    const r = await fetch("/api/notificaciones", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "probar" }) }).catch(() => null);
    const j = (r ? await r.json().catch(() => ({})) : { error: "Sin conexión." }) as { error?: string; enviados?: number };
    setOcupado(null);
    setMsg(j.error ? { t: j.error, mal: true } : j.enviados ? { t: `Aviso de prueba enviado a ${j.enviados} ${j.enviados === 1 ? "equipo" : "equipos"}.` } : { t: "No tienes equipos activos: actívalo primero aquí.", mal: true });
  }

  return (
    <div className="s5-velo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) cerrar() }}
         onKeyDown={(e) => { if (e.key === "Escape" && !ocupado) cerrar() }}>
      <div className="s5-mo s5a-av" role="dialog" aria-modal="true" aria-label="Avisos al celular">
        <CabezaVentana ojo="5S Y PTL · ACCIONES" titulo="Avisos al celular" cerrar={() => { if (!ocupado) cerrar() }} />
        <div className="s5-mo-b s5a-av-b">
          <ul className="s5a-av-lista" aria-label="Qué avisos llegan">
            <li><b>Te enviaron un informe</b><span>Cuando el super administrador te manda un informe para que le abras acciones.</span></li>
            <li><b>Te asignaron una acción</b><span>Qué hay que hacer y para cuándo es el cierre.</span></li>
            <li><b>Cerraron una acción tuya</b><span>A quien la asignó, para que califique el cierre.</span></li>
          </ul>

          {msg && <p className={"s5-aviso" + (msg.mal ? " mal" : "")} role="status">{msg.t}</p>}

          <div className="s5a-av-aqui">
            <p className="s5-ojo">ESTE EQUIPO</p>
            {aqui === "no-soporta" ? (
              <p className="nota">{esIphone() && !instalada()
                ? <>En iPhone los avisos solo funcionan con CONTROL en la pantalla de inicio: en Safari toca <b>Compartir → Agregar a inicio</b>, abre CONTROL desde ese ícono y vuelve aquí.</>
                : "Este navegador no permite avisos. Usa Chrome en Android o en el computador."}</p>
            ) : aqui === "bloqueado" ? (
              <p className="nota">Las notificaciones de CONTROL están <b>bloqueadas</b> en este navegador. Actívalas en la configuración del sitio (el candado junto a la dirección → Notificaciones → Permitir) y vuelve aquí.</p>
            ) : (
              <div className="fila">
                <span className={"estado" + (aqui === "activo" ? " si" : "")}>{aqui === "activo" ? "Recibe los avisos" : aqui === null ? "Revisando…" : "Sin avisos"}</span>
                {aqui === "activo" ? (<>
                  <button type="button" className="s5-bt osc" disabled={!!ocupado} onClick={() => void probar()}>{ocupado === "probar" ? "Enviando…" : "Probar"}</button>
                  <button type="button" className="s5-bt" disabled={!!ocupado} onClick={() => void quitar()}>Quitar de este equipo</button>
                </>) : (
                  <button type="button" className="s5-bt osc" disabled={!!ocupado || aqui === null || publica === undefined} onClick={() => void activar()}>{ocupado === "activar" ? "Activando…" : "Activar avisos aquí"}</button>
                )}
              </div>
            )}
            {publica === null && falta && <p className="s5-aviso mal">{falta}</p>}
            <p className="nota">Se activa una vez por equipo (celular o computador). Si ya los activaste en Tiempos GPS, ya te llegan también estos.</p>
          </div>
        </div>
        <footer className="s5-mo-f">
          <button type="button" className="s5-bt" disabled={!!ocupado} onClick={cerrar}>Cerrar</button>
        </footer>
      </div>
    </div>
  );
}
