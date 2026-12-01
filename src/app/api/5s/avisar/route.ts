/**
 * 5S Y PTL · AVISOS AL CELULAR de lo que se envía y se asigna.
 *   POST {tipo:"envio", inspeccion}  → a quienes se les acaba de enviar ese informe (lo pide quien lo envió).
 *   POST {tipo:"accion", id}         → al responsable de una acción recién creada o cambiada (lo pide quien la gestiona).
 *   POST {tipo:"cierre", id}         → a quien creó la acción, para que califique el cierre (lo pide quien la cerró).
 *
 * Nada se manda a ciegas: con la sesión de quien pide se lee la fila (la base solo le entrega lo suyo) y se comprueba
 * que fue él quien hizo eso hace un momento. Solo entonces se usa la llave de servicio para los avisos.
 * Si los avisos no están configurados, o la persona no los activó en su celular, no pasa nada: la pantalla igual lo muestra.
 */
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { clienteDeServicio } from "@/lib/supabase/servicio";
import { enviarAUsuarios } from "@/lib/push";

export const dynamic = "force-dynamic";

const RECIENTE_MS = 10 * 60 * 1000;
const reciente = (iso: string | null | undefined) => !!iso && Date.now() - new Date(iso).getTime() < RECIENTE_MS;
const pct = (v: number) => `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(v)} %`;
const sigla = (formato: string | null) => (formato ?? "5S").split("·")[0].trim() || "5S";
const dia = (f: string) => new Date(f + "T12:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "short" }).replace(/\./g, "");

export async function POST(req: Request) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sin sesión." }, { status: 401 });
  let c: { tipo?: string; inspeccion?: string; id?: string } = {};
  try { c = await req.json() } catch { return NextResponse.json({ error: "Datos ilegibles." }, { status: 400 }) }
  const db = clienteDeServicio();
  if (!db) return NextResponse.json({ ok: true, enviados: 0 });

  if (c.tipo === "envio" && c.inspeccion) {
    const [{ data: envs }, { data: insp }] = await Promise.all([
      sb.from("s5_envios").select("para, de, enviado_en, nota").eq("inspeccion_id", c.inspeccion),
      sb.from("s5_inspecciones").select("area, formato, cumplimiento").eq("id", c.inspeccion).maybeSingle(),
    ]);
    const para = ((envs ?? []) as { para: string; de: string | null; enviado_en: string }[])
      .filter((e) => e.de === user.id && reciente(e.enviado_en)).map((e) => e.para);
    if (!para.length || !insp) return NextResponse.json({ ok: true, enviados: 0 });
    const n = await enviarAUsuarios(db, para, {
      titulo: `Te enviaron el informe ${sigla(insp.formato)} · ${insp.area}`,
      cuerpo: `Cumplimiento ${pct(Number(insp.cumplimiento))}. Ábrelo y asigna sus acciones.`,
      url: `/5s/acciones?i=${c.inspeccion}`, etiqueta: `s5-envio-${c.inspeccion}`,
    });
    return NextResponse.json({ ok: true, enviados: n });
  }

  if ((c.tipo === "accion" || c.tipo === "cierre") && c.id) {
    const { data: a } = await sb.from("v_s5_acciones")
      .select("inspeccion_id, numero, que, area, formato, responsable, creado_por, compromiso, actualizado_en, cerrada_el, cerrada_por, cerrada_por_nombre")
      .eq("id", c.id).maybeSingle();
    if (!a) return NextResponse.json({ ok: true, enviados: 0 });
    if (c.tipo === "accion") {
      if (!a.responsable || a.responsable === user.id || !reciente(a.actualizado_en)) return NextResponse.json({ ok: true, enviados: 0 });
      const n = await enviarAUsuarios(db, [a.responsable], {
        titulo: `Te asignaron una acción · ${sigla(a.formato)} ${a.area}`,
        cuerpo: `${a.que.slice(0, 120)} — cierre el ${dia(a.compromiso)}.`,
        url: `/5s/acciones?v=mias`, etiqueta: `s5-accion-${c.id}`,
      });
      return NextResponse.json({ ok: true, enviados: n });
    }
    if (a.cerrada_por !== user.id || !reciente(a.cerrada_el) || !a.creado_por || a.creado_por === user.id) return NextResponse.json({ ok: true, enviados: 0 });
    const n = await enviarAUsuarios(db, [a.creado_por], {
      titulo: `${a.cerrada_por_nombre ?? "Alguien"} cerró la acción ${a.numero} · ${a.area}`,
      cuerpo: `${a.que.slice(0, 120)} — entra y califica el cierre.`,
      url: `/5s/acciones?i=${a.inspeccion_id}`, etiqueta: `s5-cierre-${c.id}`,
    });
    return NextResponse.json({ ok: true, enviados: n });
  }
  return NextResponse.json({ error: "Aviso desconocido." }, { status: 400 });
}
