import Link from "next/link";
import { misPermisos } from "@/lib/permisos";

/**
 * 5S ES DEL SUPER ADMINISTRADOR, MENOS «ACCIONES».
 * A quien se le envía un informe o se le asigna una acción se le abre 5S y PTL › Acciones, y con eso puede entrar al
 * módulo; el resto de pantallas (inspeccionar, plan, historial, tablero, maestro, cronograma) siguen siendo solo del
 * super administrador. Cada una lo pregunta aquí: null = adelante; si no, lo que se muestra en su lugar.
 * (La base tampoco le entrega a nadie más nada que no sea suyo: RLS con s5_ve() y s5_me_toca().)
 */
export async function soloSa(): Promise<React.ReactNode | null> {
  const p = await misPermisos();
  if (p.manda) return null;
  return (
    <div className="s5">
      <header className="s5-cab"><div><p className="s5-ojo">EVALUACIONES · 5S Y PTL</p><h1>Solo el super administrador</h1></div></header>
      <p className="s5-vacio">
        Esta pantalla es del <b>super administrador</b>. Los informes que te enviaron y tus acciones están en{" "}
        <Link href="/5s/acciones">5S y PTL › Acciones</Link>.
      </p>
    </div>
  );
}
