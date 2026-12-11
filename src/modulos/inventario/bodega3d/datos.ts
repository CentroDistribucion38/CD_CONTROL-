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

/** El día de hoy en Colombia, AAAA-MM-DD. */
export const hoyCo = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

/**
 * LA FOTO DE UN DÍA: «debe mostrar siempre el del día; si quiero ver otro, selecciono la fecha». Lo contado ese día
 * (último recorrido cerrado de cada ubicación ese día). Sin `dia`, hoy; si hoy todavía no hay ningún recorrido
 * cerrado, se muestra el último día que sí tiene, y se dice.
 */
export async function fotoBodega3D(dia?: string | null): Promise<FotoBodega> {
  const m = await maestroInventario();
  const vacia: FotoBodega = { bodega: null, desde: null, hasta: null, recorridos: 0, modulos: {}, fuera: [], falta: m.falta };
  if (m.falta) return vacia;

  /* La misma bodega que el tablero: la primera activa que tenga ubicaciones. */
  const conUbi = new Set(m.ubicaciones.map((u) => u.bodega_id));
  const bodega = m.bodegas.find((b) => b.activo && conUbi.has(b.id)) ?? m.bodegas[0] ?? null;

  const supabase = await createClient();
  const rd = await supabase.rpc("bodega3d_dias", { p_bodega: bodega?.id ?? null });
  if (rd.error) return { ...vacia, falta: /bodega3d_dias|does not exist|function/i.test(rd.error.message) };
  const dias = ((rd.data ?? []) as { dia: string; recorridos: number; ubicaciones: number }[]).map((d) => ({ dia: String(d.dia).slice(0, 10), recorridos: d.recorridos, ubicaciones: d.ubicaciones }));

  const pedido = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : hoyCo();
  const usar = dias.some((d) => d.dia === pedido) ? pedido : (dias[0]?.dia ?? pedido);

  const r = await todas<Fila>((d, h) => supabase.rpc("bodega3d_foto_dia", { p_dia: usar, p_bodega: bodega?.id ?? null })
    .select("conteo,t_recorrido,ubicacion_id,ubicacion,calle,modulo,codigo,material,tipo_material,familia,estibas_eq,total_cajas,vencimiento,dias_para_vencer,dias_para_salir,averia,pnc,conto,contado_en,lado")
    .order("id").range(d, h) as unknown as PromiseLike<{ data: Fila[] | null; error: { message: string } | null }>);
  if (r.error) return { ...vacia, falta: /bodega3d_foto_dia|does not exist|function/i.test(r.error), dias };

  return { ...armarFoto(r.data, m.ubicaciones, bodega), dia: usar, pedido: usar !== pedido ? pedido : null, dias };
}
