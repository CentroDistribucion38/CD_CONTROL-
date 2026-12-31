/**
 * AÑO NUEVO — el guion de los fuegos artificiales de la entrada (ver components/entrada/AnoNuevo.tsx).
 *
 * Es UN solo guion para la imagen y el sonido: cada cohete sale a su hora, explota a su hora y en su sitio, y
 * el sonido (lib/bienvenida.ts → fuegosArtificiales) toca el silbido y el estallido en esos mismos segundos.
 * Así lo que se ve y lo que se oye van juntos.
 *
 *   t   segundo del estallido, contado desde que arranca la entrada
 *   x,y dónde estalla, en fracción de la pantalla (0,0 arriba a la izquierda)
 *   sube cuánto tarda el cohete en subir (s); 0 = estalla sin cohete (el que está detrás de la B)
 *   tam tamaño relativo de la explosión
 */
export type Tipo = "peonia" | "crisantemo" | "sauce" | "anillo" | "palmera" | "brillo";
export type Color = "oro" | "rojo" | "blanco" | "plata";
export type Disparo = { t: number; x: number; y: number; sube: number; tipo: Tipo; colores: Color[]; tam: number };

export const DISPAROS: Disparo[] = [
  { t: 0.85, x: 0.17, y: 0.24, sube: 0.75, tipo: "peonia", colores: ["rojo", "oro"], tam: 0.9 },
  { t: 1.0, x: 0.83, y: 0.2, sube: 0.8, tipo: "crisantemo", colores: ["oro"], tam: 0.95 },
  /* El grande, detrás de la B, justo cuando aparece. */
  { t: 1.15, x: 0.5, y: 0.36, sube: 0, tipo: "crisantemo", colores: ["oro", "blanco"], tam: 1.45 },
  { t: 1.65, x: 0.3, y: 0.12, sube: 0.85, tipo: "anillo", colores: ["blanco", "oro"], tam: 0.8 },
  { t: 1.8, x: 0.72, y: 0.1, sube: 0.85, tipo: "peonia", colores: ["rojo"], tam: 0.85 },
  { t: 2.25, x: 0.09, y: 0.42, sube: 0.7, tipo: "palmera", colores: ["oro"], tam: 0.85 },
  { t: 2.4, x: 0.91, y: 0.4, sube: 0.7, tipo: "peonia", colores: ["blanco", "rojo"], tam: 0.85 },
  { t: 2.85, x: 0.38, y: 0.09, sube: 0.9, tipo: "crisantemo", colores: ["rojo", "oro"], tam: 0.9 },
  { t: 3.0, x: 0.63, y: 0.14, sube: 0.9, tipo: "anillo", colores: ["oro"], tam: 0.85 },
  /* El remate: una ráfaga a lo ancho. */
  { t: 3.4, x: 0.12, y: 0.18, sube: 0.8, tipo: "peonia", colores: ["oro", "rojo"], tam: 0.8 },
  { t: 3.45, x: 0.88, y: 0.16, sube: 0.8, tipo: "peonia", colores: ["rojo", "blanco"], tam: 0.8 },
  { t: 3.55, x: 0.28, y: 0.3, sube: 0.75, tipo: "brillo", colores: ["plata"], tam: 0.85 },
  { t: 3.6, x: 0.72, y: 0.28, sube: 0.75, tipo: "brillo", colores: ["plata"], tam: 0.85 },
  { t: 3.7, x: 0.45, y: 0.08, sube: 0.9, tipo: "crisantemo", colores: ["oro"], tam: 0.9 },
  { t: 3.75, x: 0.57, y: 0.1, sube: 0.9, tipo: "peonia", colores: ["rojo", "oro"], tam: 0.9 },
  { t: 3.85, x: 0.05, y: 0.3, sube: 0.8, tipo: "anillo", colores: ["rojo"], tam: 0.7 },
  { t: 3.9, x: 0.95, y: 0.3, sube: 0.8, tipo: "anillo", colores: ["oro"], tam: 0.7 },
  /* La corona: un sauce dorado enorme que cae despacio mientras la B se va a su sitio. */
  { t: 4.25, x: 0.5, y: 0.13, sube: 0.95, tipo: "sauce", colores: ["oro"], tam: 1.5 },
];

/** Cuándo aparece la B (con el estallido de detrás), cuándo vuela a su sitio y cuándo se acaba la entrada (ms). */
export const ANO_NUEVO_B = 1150;
export const ANO_NUEVO_VUELA = 4800;
export const ANO_NUEVO_TERMINA = 5700;

/* Cuándo arrancó la entrada (performance.now). La entrada se pinta con el HTML del servidor, antes de que cargue la
   app: lo marca AnoNuevo.tsx con el reloj de sus animaciones CSS, y con eso los fuegos, el vuelo de la B y el sonido
   (que en iPhone suena con el primer toque) se ponen al día. */
let inicio: number | null = null;
export const marcarInicioAnoNuevo = (t: number = performance.now()) => { inicio = t };
export const segundosDesdeInicio = () => (inicio == null ? 0 : (performance.now() - inicio) / 1000);
/** ¿Salió la escena en esta carga? (si no, el sonido no tiene con qué ir al compás). */
export const huboEscenaAnoNuevo = () => inicio != null;
