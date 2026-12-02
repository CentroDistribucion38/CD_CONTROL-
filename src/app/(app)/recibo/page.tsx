import "../inventario/fefo.css";
import "./recibo.css";
import { misPermisos } from "@/lib/permisos";
import { usuarioActual } from "@/lib/sesion";
import { viajesRecibo } from "@/modulos/recibo/datos";
import { Falta } from "./Falta";
import { Verificar } from "./Verificar";

export const dynamic = "force-dynamic";

/**
 * RECIBO · VERIFICAR — lo que ve el verificador en el celular: las placas que le cargó la torre de control.
 * Escoge una y llena el camión. Arriba las que le asignaron a él; después las de cualquiera; al final, cerradas.
 */
export default async function VerificarPage() {
  const desde = new Date(Date.now() - 36 * 3600_000).toISOString();
  const [d, permisos, yo] = await Promise.all([viajesRecibo(desde), misPermisos(), usuarioActual()]);
  if (d.error) return <Falta falta={d.falta} error={d.error} />;
  return (
    <div className="fe rc">
      <section className="cabeza">
        <div>
          <p className="ojo">RECIBO · VERIFICAR</p>
          <h1>Escoge la placa</h1>
          <p className="sub">Los camiones que cargó la torre de control. Tocas la placa y llenas el camión estiba por estiba.</p>
        </div>
      </section>
      <Verificar viajes={d.viajes.filter((v) => v.estado !== "anulado")} yo={yo?.id ?? null} puedeEditar={permisos.puedeEditar("/recibo")} />
    </div>
  );
}
