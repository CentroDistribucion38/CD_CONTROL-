import "server-only";
import { createClient } from "@/lib/supabase/server";
import { maestroInventario } from "../fefo";
import { todas } from "../paginas";
import type { FotoBodega } from "./tipos";
import { armarFoto, type Fila } from "./armar";

/* =====================================================================
   LO QUE HAY EN LA BODEGA, POR MÓDULO — para la Bodega 3D.

   LO ÚLTIMO CONTADO EN CADA UBICACIÓN (vista `v_bodega3d_foto`): de cada
   ubicación valen los renglones del último recorrido enviado que la contó,
   menos lo retirado después. Sumar todos los recorridos del mes daría la
   bodega tres veces llena; quedarse con el último de cada sitio es lo que
   de verdad está en el piso.

   SE SUMAN ESTIBAS EQUIVALENTES (estibas + cajas sueltas / factor): la
   capacidad del maestro está en estibas, como en «Módulos pasados de
   capacidad» del tablero.
   ===================================================================== */

export async function fotoBodega3D(): Promise<FotoBodega> {
  const m = await maestroInventario();
  const vacia: FotoBodega = { bodega: null, desde: null, hasta: null, recorridos: 0, modulos: {}, fuera: [], falta: m.falta };
  if (m.falta) return vacia;

  /* La misma bodega que el tablero: la primera activa que tenga ubicaciones. */
  const conUbi = new Set(m.ubicaciones.map((u) => u.bodega_id));
  const bodega = m.bodegas.find((b) => b.activo && conUbi.has(b.id)) ?? m.bodegas[0] ?? null;

  const supabase = await createClient();
  const r = await todas<Fila>((d, h) => supabase.from("v_bodega3d_foto")
    .select("conteo,t_recorrido,ubicacion_id,ubicacion,calle,modulo,codigo,material,tipo_material,familia,estibas_eq,total_cajas,vencimiento,dias_para_vencer,dias_para_salir,averia,pnc,conto,contado_en,lado")
    .order("id").range(d, h));
  if (r.error) return { ...vacia, falta: /v_bodega3d_foto|does not exist|relation/i.test(r.error) };

  return armarFoto(r.data, m.ubicaciones, bodega);
}
