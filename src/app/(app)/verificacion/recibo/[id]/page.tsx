import { PaginaCamion } from "../../_comun/paginas";
export const dynamic = "force-dynamic";
/** RECIBO · EL CAMIÓN — estiba por estiba. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PaginaCamion tipo="recibo" id={(await params).id} />;
}
