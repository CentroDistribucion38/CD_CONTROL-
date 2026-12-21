import "../inventario/fefo.css";
import "./oc.css";
import { misPermisos } from "@/lib/permisos";

/**
 * OCURRENCIAS: entra quien tenga alguna de sus pantallas. Cada pantalla vuelve a preguntar lo suyo
 * (ver o editar) y la base no le entrega nada a quien no tenga el módulo.
 */
export default async function LayoutOcurrencias({ children }: { children: React.ReactNode }) {
  const p = await misPermisos();
  const alguna = ["/ocurrencias", "/ocurrencias/acciones", "/ocurrencias/tendencias", "/ocurrencias/planes"].some((r) => p.puedeVer(r));
  if (!alguna) {
    return (
      <div className="fe oc">
        <section className="cabeza"><div><p className="ojo">OCURRENCIAS</p><h1>Sin acceso</h1>
          <p className="sub">Pide en Administración › Roles que te den alguna pantalla de Ocurrencias.</p></div></section>
      </div>
    );
  }
  return children;
}
