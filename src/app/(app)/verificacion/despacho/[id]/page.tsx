import { PaginaCamion } from "../../_comun/paginas";
export const dynamic = "force-dynamic";
/** DESPACHO · EL CAMIÓN — verificación en muelle estiba por estiba. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PaginaCamion tipo="despacho" id={(await params).id} />;
}
