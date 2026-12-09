/**
 * /conductor/manifest — el «manifest» de CONTROL Conductor para iPhone (y Android sin la app): al «Agregar a inicio»
 * desde Compartir ubicación, el ícono se llama CONTROL Conductor y abre directo esa pantalla, sin la barra de Safari.
 */
export const dynamic = "force-static";

export function GET() {
  return Response.json({
    name: "CONTROL Conductor",
    short_name: "Conductor",
    description: "Sigue el viaje del vehículo para Tiempos GPS de Traspasos.",
    start_url: "/traspasos/compartir-ubicacion",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#000000",
    theme_color: "#000000",
    lang: "es-CO",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
}
