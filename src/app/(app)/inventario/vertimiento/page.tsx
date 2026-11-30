import { misPermisos } from "@/lib/permisos";
import { usuarioActual } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";
import { hoyBogota, leerPendiente, leerTraslados, leerUbicaciones, leerVertidos, productosVert } from "@/modulos/vertimiento/datos";
import "../fefo.css";
import "../casco/casco.css";
import "./vertimiento.css";
import { FaltaSql } from "./FaltaSql";
import { Verter } from "./Verter";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · VERTIMIENTO · VERTER — lo que usa el operario, en el celular.
 *
 * «Quien registra lo que se vierte es el operario: un registro sencillo, entendible, de lo que se vierta, y eso es lo
 *  que se descuenta del inventario.» «El vertimiento solo se hace en BTS: solo me deja verter lo que tengo en inventario,
 *  y si se vierte de más que deje registrar pero que en Control quede la evidencia.»
 *
 * El lugar (BTS), la hora, la fecha y el turno no se escriben: los pone el servidor.
 */
export default async function VerterPage() {
  const hoy = hoyBogota();
  const [permisos, yo, pendiente, productos, vertidosHoy, ubicaciones, trasladosHoy] = await Promise.all([
    misPermisos(), usuarioActual(), leerPendiente(), productosVert(), leerVertidos(hoy), leerUbicaciones(), leerTraslados(hoy),
  ]);
  if (pendiente.sinTabla) return <FaltaSql ojo="INVENTARIO · VERTIMIENTO · VERTER" />;
  if (ubicaciones.falta) return <FaltaSql ojo="INVENTARIO · VERTIMIENTO · VERTER" archivos={["2026-11-vertimiento-traslado.sql"]} />;
  let nombre = "—";
  if (yo) {
    const sb = await createClient();
    const { data } = await sb.from("perfiles").select("nombre, usuario").eq("id", yo.id).maybeSingle();
    nombre = data?.nombre || data?.usuario || yo.email || "—";
  }
  return (
    <div className="fe cas vt">
      <Verter
        pendiente={pendiente.lista}
        productos={productos}
        mios={vertidosHoy.lista.filter((v) => v.creado_por === yo?.id)}
        hoyTodos={vertidosHoy.lista}
        ubicaciones={ubicaciones.lista}
        trasladosHoy={trasladosHoy}
        yo={yo?.id ?? null}
        nombre={nombre}
        hoy={hoy}
        error={pendiente.error}
        puedeVerter={permisos.puedeEditar("/inventario/vertimiento")}
        puedeCargar={permisos.puedeEditar("/inventario/vertimiento/cargar")}
      />
    </div>
  );
}
