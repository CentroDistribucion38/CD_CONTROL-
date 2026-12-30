import { misPermisos } from "@/lib/permisos";
import { createClient } from "@/lib/supabase/server";
import { usuarioActual } from "@/lib/sesion";
import { hoyBogota, leerCargas, leerCorreo, leerListas, leerTransitos } from "@/modulos/transitos/datos";
import { semaforoDe } from "@/modulos/transitos/ag40";
import { conTraspasos } from "@/modulos/transitos/traspasos-tr";
import "../fefo.css";
import "./transitos.css";
import { FaltaSql } from "./FaltaSql";
import { Transitos } from "./Transitos";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · TRÁNSITOS. La ZLTIC del día cruzada con portería (ZCR1), el ETA del centro y el maestro, y la novedad
 * que se le pone a cada renglón: se escogen varios a la vez —como en Excel— y se les pone tipo, causal y observación.
 */
export default async function TransitosPage() {
  const [permisos, listas, datos, cargas, user, correo] = await Promise.all([misPermisos(), leerListas(), leerTransitos(), leerCargas(), usuarioActual(), leerCorreo()]);
  if (listas.falta || datos.falta) return <FaltaSql ojo="INVENTARIO · TRÁNSITOS" />;
  let yo = "Tú";
  if (user) {
    const sb = await createClient();
    const { data } = await sb.from("perfiles").select("nombre, usuario").eq("id", user.id).maybeSingle();
    yo = (data?.nombre as string | null)?.trim() || (data?.usuario as string | null) || yo;
  }
  const ultima = cargas.find((c) => c.tipo === "zltic") ?? null;
  /* Las entregas de las placas de traspaso llevan en la Observación a dónde van (de Traspasos). */
  const filas = await conTraspasos(datos.filas);
  return (
    <div className="fe tr">
      <Transitos filasIniciales={filas} error={datos.error} tipos={listas.tipos} causales={listas.causales}
                 hoy={hoyBogota()} yo={yo} ultima={ultima} semaforo={semaforoDe(correo)} ahora0={Date.now()}
                 puedeEditar={permisos.puedeEditar("/inventario/transitos")}
                 puedeCargar={permisos.puedeVer("/inventario/transitos/cargar")} />
    </div>
  );
}
