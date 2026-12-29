"use server";

import { misPermisos } from "@/lib/permisos";
import { renglonesBase, type Renglon } from "@/modulos/inventario/fefo";

/** «La base» abre solo con el último día enviado; los renglones de días atrás se piden aquí cuando se escogen en el calendario. */
export async function cargarRenglonesBase(ids: string[]): Promise<{ filas: Renglon[]; error: string | null }> {
  const permisos = await misPermisos();
  if (!permisos.puedeVer("/inventario/base")) return { filas: [], error: "Esta pantalla no es para tu rol." };
  const limpios = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))].slice(0, 200);
  return renglonesBase(limpios);
}
