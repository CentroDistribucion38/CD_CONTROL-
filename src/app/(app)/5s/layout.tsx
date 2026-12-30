import { misPermisos } from "@/lib/permisos";
import { MODULOS } from "@/modulos/registro";
import "./cinco-s.css";

/**
 * 5S Y PTL SE ABRE POR PANTALLA. Entra al módulo quien manda o quien tenga ALGUNA de sus pantallas (dada en Roles o en
 * Usuarios); cada pantalla vuelve a preguntar por la suya (SoloSa.tsx) y la base no entrega nada a quien no la tiene.
 * Acciones sigue igual: a quien se le envía un informe o se le asigna una acción se le abre sola.
 */
const RUTAS_5S = MODULOS.find((m) => m.id === "cinco-s")?.secciones.map((s) => s.ruta) ?? ["/5s/acciones"];

export default async function Layout5S({ children }: { children: React.ReactNode }) {
  const permisos = await misPermisos();
  if (!permisos.manda && !RUTAS_5S.some((r) => permisos.puedeVer(r))) {
    return (
      <div className="s5">
        <header className="s5-cab"><div><p className="s5-ojo">EVALUACIONES · 5S Y PTL</p><h1>Sin acceso</h1></div></header>
        <p className="s5-vacio">Todavía no tienes pantallas de 5S y PTL. El super administrador te las puede dar en <b>Administración › Usuarios</b>; cuando te envíen un informe o te asignen una acción, aquí te aparece.</p>
      </div>
    );
  }
  return children;
}
