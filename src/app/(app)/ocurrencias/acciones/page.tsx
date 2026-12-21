import { createClient } from "@/lib/supabase/server";
import { misPermisos } from "@/lib/permisos";
import { leerOcurrencias } from "@/modulos/ocurrencias/datos";
import { hoyBogota } from "@/modulos/ocurrencias/tipos";
import { Falta } from "../comunes";
import { Acciones } from "./Acciones";

export const dynamic = "force-dynamic";

/** OCURRENCIAS · ACCIONES: todas las acciones del módulo, para seguirlas, editarlas y cerrarlas. */
export default async function PaginaAcciones() {
  const p = await misPermisos();
  if (!p.puedeVer("/ocurrencias/acciones")) return <Falta ojo="OCURRENCIAS · ACCIONES" falta={false} error="No tienes la pantalla Acciones de Ocurrencias." />;
  const d = await leerOcurrencias(p.manda);
  if (d.error) return <Falta ojo="OCURRENCIAS · ACCIONES" falta={d.falta} error={d.error} />;
  /* Las fotos de cierre son privadas: se firman por un rato. */
  const rutas = d.acciones.flatMap((a) => a.evidencias.map((e) => e.ruta));
  const firmas: Record<string, string> = {};
  if (rutas.length) {
    const { data } = await (await createClient()).storage.from("ocurrencias").createSignedUrls(rutas.slice(0, 500), 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) firmas[s.path] = s.signedUrl;
  }
  return (
    <Acciones hoy={hoyBogota()} acciones={d.acciones} ocurrencias={d.ocurrencias} fallas={d.fallas}
              usuarios={d.usuarios} reuniones={d.reuniones.filter((r) => r.activo).map((r) => r.nombre)} firmas={firmas}
              yo={d.yo?.id ?? null}
              puede={p.puedeEditar("/ocurrencias/acciones") || p.puedeEditar("/ocurrencias")} />
  );
}
