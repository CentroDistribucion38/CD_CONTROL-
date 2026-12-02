import { PaginaImprimir } from "../../../_comun/imprimir";
export const dynamic = "force-dynamic";
/** DESPACHO · EL FORMATO DE VERIFICACIÓN IMPRESO, con el logo de Bavaria. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PaginaImprimir tipo="despacho" id={(await params).id} />;
}
