import { PaginaTorre } from "../../_comun/paginas";
export const dynamic = "force-dynamic";
/** DESPACHO · TORRE DE CONTROL — carga los camiones que salen. */
export default async function Page({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  return <PaginaTorre tipo="despacho" dias={(await searchParams).dias} />;
}
