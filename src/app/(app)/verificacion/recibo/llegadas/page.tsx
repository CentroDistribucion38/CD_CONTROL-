import { PaginaTorre } from "../../_comun/paginas";
export const dynamic = "force-dynamic";
/** RECIBO · TORRE DE CONTROL — carga los camiones que llegan. */
export default async function Page({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  return <PaginaTorre tipo="recibo" dias={(await searchParams).dias} />;
}
