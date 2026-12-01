import { misPermisos } from "@/lib/permisos";
import "./cinco-s.css";

/**
 * 5S ES DEL SUPER ADMINISTRADOR. «Que nadie que no sea super admin pueda ver lo de 5S.»
 * La única excepción es 5S y PTL › Acciones: a quien se le ENVÍA un informe o se le ASIGNA una acción se le abre esa
 * pantalla (y el informe que le toca). Aquí se deja pasar a quien manda o tiene Acciones; cada pantalla solo del super
 * administrador lo vuelve a preguntar (SoloSa.tsx) y la base no le entrega a nadie más nada que no sea suyo.
 */
export default async function Layout5S({ children }: { children: React.ReactNode }) {
  const permisos = await misPermisos();
  if (!permisos.manda && !permisos.puedeVer("/5s/acciones")) {
    return (
      <div className="s5">
        <header className="s5-cab"><div><p className="s5-ojo">EVALUACIONES · 5S Y PTL</p><h1>Sin acceso</h1></div></header>
        <p className="s5-vacio">El módulo 5S y PTL es del <b>super administrador</b>. Cuando te envíen un informe o te asignen una acción, aquí te aparece.</p>
      </div>
    );
  }
  return children;
}
