/** VERIFICACIÓN · LOS FORMATOS IMPRESOS: la orden de recibo y el formato de verificación de despacho. */
import "./orden.css";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fotosRecibo, maestroRecibo, viajeConEstibas, type TipoVerif } from "@/modulos/recibo/datos";
import { Orden } from "./Orden";
import { OrdenDespacho } from "./OrdenDespacho";

export async function PaginaImprimir({ tipo, id }: { tipo: TipoVerif; id: string }) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [d, m, f] = await Promise.all([viajeConEstibas(id), maestroRecibo(tipo), fotosRecibo(id)]);
  if (!d.viaje || (d.viaje.tipo ?? "recibo") !== tipo) notFound();
  const supabase = await createClient();
  const ids = [d.viaje.verificado_por, d.viaje.verificador, d.viaje.facturado_por].filter(Boolean) as string[];
  const { data: gente } = ids.length ? await supabase.from("perfiles").select("id, nombre").in("id", ids) : { data: [] };
  const nombre = (x: string | null) => (gente ?? []).find((g) => g.id === x)?.nombre as string | undefined;
  const cd = (c: string | null) => { const o = m.origenes.find((x) => x.codigo === c); return o ? `${o.codigo} · ${o.nombre}` : c ?? "" };
  const verificador = nombre(d.viaje.verificado_por) ?? nombre(d.viaje.verificador) ?? "";
  if (tipo === "despacho") {
    const usados = new Set(d.estibas.map((e) => e.codigo));
    const factores = Object.fromEntries(m.productos.filter((p) => usados.has(p.codigo)).map((p) => [p.codigo, p.factor]));
    return <OrdenDespacho viaje={d.viaje} estibas={d.estibas} factores={factores} origen={cd(d.viaje.origen)} destino={cd(d.viaje.destino)}
      verificador={verificador} facturador={nombre(d.viaje.facturado_por) ?? ""} fotos={f.fotos} />;
  }
  return <Orden viaje={d.viaje} estibas={d.estibas} materiales={m.materiales} origen={cd(d.viaje.origen)} destino={cd(d.viaje.destino)}
    verificador={verificador} fotos={f.fotos} tipoNombre={m.tipos.find((t) => t.clave === d.viaje!.tipo_vh)?.nombre ?? ""} />;
}
