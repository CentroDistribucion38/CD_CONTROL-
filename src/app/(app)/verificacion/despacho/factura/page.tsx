import { PaginaFactura } from "../../_comun/paginas";
export const dynamic = "force-dynamic";
/** DESPACHO · FACTURACIÓN — verificación con factura. */
export default async function Page({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  return <PaginaFactura dias={(await searchParams).dias} />;
}
