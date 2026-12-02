import { PaginaImprimir } from "../../../_comun/imprimir";
export const dynamic = "force-dynamic";
/** RECIBO · LA ORDEN DE RECIBO IMPRESA — el formato de papel de siempre, ya lleno, con el logo de Bavaria. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PaginaImprimir tipo="recibo" id={(await params).id} />;
}
