import { createClient } from "@/lib/supabase/server";
import { misPermisos } from "@/lib/permisos";
import { materialesCasco, sitiosCasco } from "@/modulos/casco/datos";
import "../../fefo.css";
import "../casco.css";
import "./registrar.css";
import { Registrar } from "./Registrar";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · CASCO DE VIDRIO · REGISTRAR.
 *
 * «Dentro de Registrar debe estar si haré un MOVIMIENTO o una BAJA. Empezamos por la baja: es la hoja
 *  de baja, donde la cantidad la tenemos en unidades; con el maestro y sus factores la convertimos
 *  a estibas.»
 *
 * De aquí se alimenta CONTROL (las cuatro tablas): lo que se registra aquí se suma allá, y de allá
 * sale el tablero. La cuenta la hace la base (`casco_registrar_bajas`).
 */
export default async function RegistrarCascoPage() {
  const [permisos, sitios, materiales] = await Promise.all([misPermisos(), sitiosCasco(), materialesCasco()]);

  if (sitios.sinTabla) {
    return (
      <div className="fe">
        <section className="cabeza"><div>
          <p className="ojo">INVENTARIO · CASCO DE VIDRIO · REGISTRAR</p>
          <h1>Falta crear esta parte en Supabase</h1>
          <p className="sub">
            Abre el editor de SQL y corre <b>supabase/migraciones/2026-10-casco-de-vidrio.sql</b> y después
            <b> 2026-10-casco-registrar-baja.sql</b>. Se pueden correr varias veces sin romper nada.
          </p>
        </div></section>
      </div>
    );
  }

  /* HOY, EN HORA DE COLOMBIA: es el día de Control al que se suma por defecto. */
  /* ¿QUIÉN HIZO CADA MOVIMIENTO? Lo ve solo quien tenga el permiso especial «ver quién», que reparte el dueño de
     la plataforma (no sale en Roles: un super administrador sin él no lo ve). Sin el SQL corrido, nadie lo ve. */
  const supabase = await createClient();
  const [{ data: puede }, { data: dueno }] = await Promise.all([
    supabase.rpc("control_puedo", { p_que: "ver_quien" }), supabase.rpc("control_soy_dueno"),
  ]);
  let gente: Record<string, string> | null = null;
  if (puede === true) {
    const { data } = await supabase.from("perfiles").select("id, nombre, usuario");
    gente = Object.fromEntries((data ?? []).map((p) => [p.id as string, (p.nombre as string | null) || (p.usuario as string | null) || "Sin nombre"]));
  }
  const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota" }).format(new Date());

  return (
    <div className="fe cas reg">
      <Registrar
        sitios={sitios.lista}
        materiales={materiales}
        puedeEditar={permisos.puedeEditar("/inventario/casco/registrar")}
        hoy={hoy}
        gente={gente}
        dueno={dueno === true}
      />
    </div>
  );
}
