/**
 * /conductor — LA PÁGINA PARA DESCARGAR «CONTROL CONDUCTOR». Pública (sin iniciar sesión): es el link que se manda
 * por WhatsApp o se muestra en QR. Un botón grande baja el APK directo (sin pasar por la página de GitHub) y debajo van
 * los 4 pasos para dejarla funcionando. El APK es siempre la última versión publicada en Releases.
 */
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import qrcode from "qrcode-generator";
import "./conductor.css";

export const metadata: Metadata = {
  title: "CONTROL Conductor · Descargar",
  description: "La app de los conductores de Traspasos: sigue el viaje sola, con el celular bloqueado.",
};
export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

const REPO = "CentroDistribucion38/CD_CONTROL-";
const APK = `https://github.com/${REPO}/releases/latest/download/control-conductor.apk`;

/** Versión y tamaño de la última app publicada (se revisa a lo sumo una vez por hora). */
async function ultima(): Promise<{ version: string | null; mb: number | null; fecha: string | null }> {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" }, next: { revalidate: 3600 },
    });
    if (!r.ok) return { version: null, mb: null, fecha: null };
    const d = await r.json() as { name?: string; published_at?: string; assets?: { name: string; size: number }[] };
    const a = d.assets?.find((x) => x.name === "control-conductor.apk");
    const version = d.name?.match(/\d+(\.\d+)+/)?.[0] ?? null;
    return { version, mb: a ? Math.round(a.size / 104857.6) / 10 : null, fecha: d.published_at ?? null };
  } catch { return { version: null, mb: null, fecha: null } }
}

/** El QR de esta misma página, en SVG (recto, negro sobre blanco). */
function qrSvg(texto: string): string {
  const q = qrcode(0, "M"); q.addData(texto); q.make();
  const n = q.getModuleCount(), m = 2;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#111"/></svg>`;
}

export default async function Conductor() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "cd-control-one.vercel.app";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const aqui = `${proto}://${host}/conductor`;
  const { version, mb, fecha } = await ultima();
  const wa = `https://wa.me/?text=${encodeURIComponent(`Descarga la app CONTROL Conductor para los viajes de Traspasos: ${aqui}`)}`;
  const cuando = fecha ? new Date(fecha).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Bogota" }) : null;

  return (
    <main className="cdr">
      <header className="cdr-cab">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/marca/logo-b-hd.png" alt="" width={48} height={48} />
        <div>
          <small>CONTROL · Traspasos</small>
          <h1>CONTROL Conductor</h1>
        </div>
      </header>

      <section className="cdr-baja">
        <p>La app que lleva el viaje sola: marca la salida y la llegada sin tocar nada, aunque el celular esté bloqueado.</p>
        <a className="cdr-boton" href={APK} download="control-conductor.apk">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden><path d="M12 3v12m0 0-5-5m5 5 5-5M4 19h16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" /></svg>
          Descargar la app
        </a>
        <span className="cdr-dato">
          Android{version ? ` · versión ${version}` : ""}{mb ? ` · ${String(mb).replace(".", ",")} MB` : ""}{cuando ? ` · ${cuando}` : ""}
        </span>
        <p className="cdr-ios">¿Tienes iPhone? Esta app es solo para Android.</p>
      </section>

      <section className="cdr-pasos">
        <h2>Para dejarla funcionando</h2>
        <ol>
          <li>
            <b>Descárgala</b>
            <span>Toca <i>Descargar la app</i>. Si Chrome pregunta si quieres conservar el archivo, toca <i>Descargar de todas formas</i>.</span>
          </li>
          <li>
            <b>Instálala</b>
            <span>Abre el archivo <i>control-conductor.apk</i> (en la notificación o en Descargas). Si sale <i>Instalar apps desconocidas</i>, actívalo para Chrome y toca <i>Instalar</i>.</span>
          </li>
          <li>
            <b>Entra con tu usuario y la placa</b>
            <span>Abre <i>CONTROL Conductor</i>, inicia sesión con el usuario que te dieron, escribe la placa del vehículo y toca <i>Empezar a compartir</i>.</span>
          </li>
          <li>
            <b>Dale los permisos</b>
            <span>Ubicación: <i>Permitir todo el tiempo</i>. Notificaciones: <i>Permitir</i>. En Ajustes → Apps → CONTROL Conductor → Batería: <i>Sin restricciones</i>.</span>
          </li>
        </ol>
        <p className="cdr-listo">Listo. Desde ahí no tienes que tocar nada: el viaje arranca al salir y se cierra al llegar.</p>
      </section>

      <section className="cdr-compartir">
        <div className="cdr-qr" dangerouslySetInnerHTML={{ __html: qrSvg(aqui) }} aria-label="Código QR de esta página" role="img" />
        <div>
          <h2>Pásala a otro conductor</h2>
          <p>Que escanee este código con la cámara, o mándale el link.</p>
          <a className="cdr-wa" href={wa}>Enviar por WhatsApp</a>
          <code>{aqui.replace(/^https?:\/\//, "")}</code>
        </div>
      </section>
    </main>
  );
}
