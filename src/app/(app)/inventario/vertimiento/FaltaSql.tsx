/** La pantalla que sale mientras no se ha corrido el SQL del vertimiento en Supabase. */
export function FaltaSql({ ojo }: { ojo: string }) {
  return (
    <div className="fe">
      <section className="cabeza"><div>
        <p className="ojo">{ojo}</p>
        <h1>Falta crear esta parte en Supabase</h1>
        <p className="sub">
          Abre el editor de SQL y corre <b>supabase/migraciones/2026-11-vertimiento.sql</b>. Se puede correr varias veces sin
          romper nada. Después, en Admin → Roles, da permiso a «Verter» (el operario) y a «Registro» (quien carga el inventario inicial y la baja).
        </p>
      </div></section>
    </div>
  );
}
