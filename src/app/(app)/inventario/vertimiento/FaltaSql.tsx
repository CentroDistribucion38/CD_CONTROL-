/** La pantalla que sale mientras no se ha corrido el SQL del vertimiento en Supabase. */
export function FaltaSql({ ojo, archivos = ["2026-11-vertimiento.sql", "2026-11-vertimiento-traslado.sql", "2026-11-vertimiento-hl.sql"] }: { ojo: string; archivos?: string[] }) {
  return (
    <div className="fe">
      <section className="cabeza"><div>
        <p className="ojo">{ojo}</p>
        <h1>Falta crear esta parte en Supabase</h1>
        <p className="sub">
          Abre el editor de SQL y corre{archivos.length > 1 ? ", en este orden," : ""} {archivos.map((a, i) => <span key={a}>{i > 0 && (i === archivos.length - 1 ? " y " : ", ")}<b>supabase/migraciones/{a}</b></span>)}.
          Se pueden correr varias veces sin romper nada. Después, en Admin → Roles, da permiso a «Verter» (el operario) y a «Registro»
          (quien carga el inventario inicial y la baja).
        </p>
      </div></section>
    </div>
  );
}
