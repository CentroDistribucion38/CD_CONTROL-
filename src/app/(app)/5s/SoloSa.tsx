import Link from "next/link";
import { misPermisos } from "@/lib/permisos";

/**
 * 5S Y PTL SE ABRE POR PANTALLA. Cada pantalla (Inspeccionar, Cronograma, Plan de acción, Historial, Tablero, Maestro)
 * pregunta aquí si quien entra la tiene: el super administrador siempre; los demás, si se la dieron en Roles o en
 * Usuarios (ver o editar). null = adelante; si no, lo que se muestra en su lugar.
 * La base pregunta lo mismo: s5_ve() para leer y s5_edita(pantalla) para guardar.
 */
export async function soloSa(ruta: string): Promise<React.ReactNode | null> {
  const p = await misPermisos();
  if (p.manda || p.puedeVer(ruta)) return null;
  return (
    <div className="s5">
      <header className="s5-cab"><div><p className="s5-ojo">EVALUACIONES · 5S Y PTL</p><h1>Sin acceso a esta pantalla</h1></div></header>
      <p className="s5-vacio">
        Esta pantalla de 5S no está habilitada para ti. El super administrador te la puede dar en <b>Administración › Usuarios</b> o en tu rol.
        {p.puedeVer("/5s/acciones") && <> Los informes que te enviaron y tus acciones están en <Link href="/5s/acciones">5S y PTL › Acciones</Link>.</>}
      </p>
    </div>
  );
}
