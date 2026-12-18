/**
 * COMPARTIR UBICACIÓN DENTRO DE LA APP «CONTROL CONDUCTOR» (Android, apps/conductor).
 * La app abre esta misma pantalla, pero el GPS lo lleva Android con un servicio en primer plano: sigue mandando con el
 * celular bloqueado, en otra app o con la pantalla apagada (con el aviso fijo «CONTROL está siguiendo el viaje»).
 * Las posiciones se mandan por HTTP NATIVO (CapacitorHttp) al punto de entrada del GPS con su clave: Android frena las
 * peticiones de la página después de 5 min en segundo plano, las nativas no.
 * En el navegador normal nada de esto existe y la pantalla sigue como siempre.
 */
type Cap = { isNativePlatform?: () => boolean };
const cap = (): Cap | undefined => (typeof window !== "undefined" ? (window as unknown as { Capacitor?: Cap }).Capacitor : undefined);

/** El puente nativo de Android solo trae lo mínimo (isNativePlatform); registerPlugin vive en la librería
 *  @capacitor/core, que se carga aquí solo dentro de la app (en el navegador normal nunca se descarga). */
export const enApp = () => !!cap()?.isNativePlatform?.();

export type LugarNativo = { latitude: number; longitude: number; accuracy: number; speed: number | null; bearing: number | null; time: number | null };
type ErrorNativo = { code?: string; message?: string };
type PluginGps = {
  addWatcher: (o: { backgroundMessage?: string; backgroundTitle?: string; requestPermissions?: boolean; stale?: boolean; distanceFilter?: number },
    cb: (l?: LugarNativo, e?: ErrorNativo) => void) => Promise<string>;
  removeWatcher: (o: { id: string }) => Promise<void>;
  openSettings: () => Promise<void>;
};
type PluginHttp = { post: (o: { url: string; headers?: Record<string, string>; data?: unknown; connectTimeout?: number; readTimeout?: number }) => Promise<{ status: number; data: unknown }> };

let plugins: Promise<{ gps: PluginGps; http: PluginHttp } | null> | null = null;
function cargar() {
  if (!enApp()) return Promise.resolve(null);
  plugins ??= import("@capacitor/core")
    .then(({ registerPlugin, CapacitorHttp }) => ({ gps: registerPlugin<PluginGps>("BackgroundGeolocation"), http: CapacitorHttp as unknown as PluginHttp }))
    .catch(() => { plugins = null; return null });
  return plugins;
}
/* OJO: el plugin de Capacitor es un Proxy que responde a CUALQUIER nombre, también a «then». Si se devuelve desde una
   función async (o se le hace await), JavaScript lo toma por una promesa, llama a su «then» y se queda esperando PARA
   SIEMPRE: así estuvo el GPS de la app hasta el 14/12 (arrancaba y nunca contestaba, sin error). Por eso el plugin se
   saca del objeto de `cargar()` sin pasar nunca por un await ni por el return de una función async. */

/** Arranca el GPS en segundo plano. Devuelve el id del vigilante (para pararlo). */
export async function empezarNativo(placa: string, cb: (l?: LugarNativo, e?: ErrorNativo) => void): Promise<string | null> {
  const p = await cargar();
  if (!p) return null;
  return p.gps.addWatcher({
    backgroundTitle: "CONTROL está siguiendo el viaje",
    backgroundMessage: `Vehículo ${placa} · toca para abrir CONTROL`,
    requestPermissions: true, stale: false, distanceFilter: 0,
  }, cb);
}
export async function pararNativo(id: string | null) { if (!id) return; const p = await cargar(); await p?.gps.removeWatcher({ id }).catch(() => {}) }
export async function ajustesNativo() { const p = await cargar(); await p?.gps.openSettings().catch(() => {}) }

/** Manda una posición por HTTP nativo al punto de entrada del GPS (formato de la app de GPS: device_id + location). */
export async function mandarNativo(url: string, placa: string, l: LugarNativo): Promise<boolean> {
  const p = await cargar();
  if (!p) return false;
  try {
    const r = await p.http.post({
      url, headers: { "Content-Type": "application/json" }, connectTimeout: 15000, readTimeout: 15000,
      data: { device_id: placa, location: { timestamp: new Date(l.time ?? Date.now()).toISOString(), coords: { latitude: l.latitude, longitude: l.longitude, accuracy: l.accuracy, speed: l.speed ?? -1, heading: l.bearing ?? -1 } } },
    });
    return r.status >= 200 && r.status < 300;
  } catch { return false }
}

/* ===================================================================
   ARRANQUE SOLO AL PRENDER EL CELULAR (plugin «Arranque» de la app, desde la versión con ArranqueReceiver).
   «Si el celular que tiene el GPS se apaga, apenas prenda que vuelva a retomar el GPS solo; no es necesario que yo
   entre.» Al empezar a compartir se le deja al celular la dirección de envío y la placa; si se apaga, al prender
   Android arranca el GPS solo (aviso fijo «CONTROL está siguiendo el viaje»). Al parar a propósito se olvida.
   Con una app vieja (sin el plugin) todo esto no hace nada y no estorba.
   =================================================================== */
type EstadoArranque = { recordado: boolean; todoElTiempo: boolean };
type PluginArranque = {
  recordar: (o: { url: string; placa: string }) => Promise<EstadoArranque>;
  olvidar: () => Promise<EstadoArranque>;
  pararRespaldo: () => Promise<EstadoArranque>;
  estado: () => Promise<EstadoArranque>;
  ajustes: () => Promise<void>;
};
let arranque: Promise<{ p: PluginArranque } | null> | null = null;
/* Igual que arriba: el plugin va dentro de un objeto para que nunca pase por un await (es un Proxy que responde a «then»). */
function cargarArranque() {
  if (!enApp()) return Promise.resolve(null);
  arranque ??= import("@capacitor/core").then(({ registerPlugin }) => ({ p: registerPlugin<PluginArranque>("Arranque") })).catch(() => { arranque = null; return null });
  return arranque;
}
const conTope = <T,>(pr: Promise<T>, ms = 4000) => Promise.race([pr, new Promise<null>((ok) => setTimeout(() => ok(null), ms))]);

/** Al empezar a compartir. Devuelve si el celular ya tiene «Permitir todo el tiempo» (null = la app no lo sabe: versión vieja). */
export async function recordarArranque(url: string, placa: string): Promise<boolean | null> {
  const a = await cargarArranque();
  if (!a) return null;
  const r = await conTope(a.p.recordar({ url, placa }).catch(() => null));
  return r ? !!r.todoElTiempo : null;
}
/** El conductor lo paró a propósito: ya no se retoma al prender. */
export async function olvidarArranque() { const a = await cargarArranque(); if (a) await conTope(a.p.olvidar().catch(() => null)) }
/** La pantalla ya lleva su propio seguimiento: se apaga el que arrancó solo al prender (para no mandar doble). */
export async function pararRespaldoArranque() { const a = await cargarArranque(); if (a) await conTope(a.p.pararRespaldo().catch(() => null)) }
/** Abre los ajustes de la app (Ubicación → «Permitir todo el tiempo»). */
export async function ajustesArranque() { const a = await cargarArranque(); if (a) await conTope(a.p.ajustes().catch(() => null)); else await ajustesNativo() }
