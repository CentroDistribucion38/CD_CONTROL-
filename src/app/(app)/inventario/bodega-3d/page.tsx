import { misPermisos } from "@/lib/permisos";
import { fotoBodega3D } from "@/modulos/inventario/bodega3d/datos";
import { Bodega3D } from "./Bodega3D";
import "./bodega3d.css";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · BODEGA 3D.
 *
 * La AG22 · Bodega 38 en 3D: el plano del layout 2026 (a piso, no
 * estantería) con lo último contado de cada ubicación encima. Se alimenta
 * de los inventarios —lo último contado en cada ubicación— y no tiene datos propios:
 * si algo se ve raro aquí, está raro en el conteo.
 *
 * POR AHORA SOLO PARA QUIEN MANDA (`soloManda` en el registro): está en
 * pruebas y nadie más la ve hasta que se decida mostrarla.
 */
export default async function Bodega3DPage() {
  const p = await misPermisos();
  if (!p.manda) {
    return (
      <div className="b3">
        <p className="b3-aviso">Esta pantalla todavía está en pruebas.</p>
      </div>
    );
  }
  const foto = await fotoBodega3D();
  return <Bodega3D foto={foto} />;
}
