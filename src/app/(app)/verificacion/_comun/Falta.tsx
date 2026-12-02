/** Lo que sale si falta correr el SQL del módulo o la base devolvió un error. */
export function Falta({ falta, error }: { falta: boolean; error: string | null }) {
  return (
    <div className="fe rc">
      <section className="cabeza"><div>
        <p className="ojo">RECIBO</p>
        <h1>{falta ? "Falta crear las tablas" : "No se pudo leer"}</h1>
        <p className="sub">{falta ? "Corre supabase/modulos/recibo.sql en el SQL Editor de Supabase y vuelve a abrir esta pantalla." : error}</p>
      </div></section>
    </div>
  );
}
