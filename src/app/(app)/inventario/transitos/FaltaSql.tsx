/** La pantalla que sale mientras no se ha corrido el SQL de tránsitos en Supabase. */
export function FaltaSql({ ojo }: { ojo: string }) {
  return (
    <div className="fe tr">
      <section className="cabeza"><div>
        <p className="ojo">{ojo}</p>
        <h1>Falta crear esta parte en Supabase</h1>
        <p className="sub">
          Abre el editor de SQL y corre <b>supabase/migraciones/2026-12-transitos.sql</b> (ya trae lo de la tabla como Excel). Se puede correr varias veces sin
          romper nada. Después, en Admin → Roles, da permiso a «Tránsitos» (quien pone las novedades), «Cargar» (quien sube
          ZLTIC, ZCR1 y ZEXI), «Cruce ZEXI» y «Maestro».
        </p>
      </div></section>
    </div>
  );
}
