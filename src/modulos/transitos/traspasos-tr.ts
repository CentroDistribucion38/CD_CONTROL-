import { createClient } from "@/lib/supabase/server";
import type { Transito } from "./datos";

/**
 * TRÁNSITOS · LAS ENTREGAS DE LAS PLACAS DE TRASPASO, CON SU DESTINO.
 *
 * Mientras una entrega de traspaso está en tránsito, SAP solo dice que salió del almacén de origen y entró al AG40: el
 * destino está en los «Sellos» de la entrega (VL02N › Textos), que no sale en ninguna transacción de lista. Pero el
 * destino ya está en CONTROL: el patio registra el viaje en Traspasos (origen, destino, tipo, carga) y facturación le
 * pone el número de entrega. Con ese número se cruza.
 *
 * Solo para las placas del maestro de Traspasos (Traspasos › Maestro › Placas, las activas): si mañana agregan o
 * apagan una, aquí se entera solo. El texto va en la Observación del renglón como AUTOMÁTICO: se ve, se copia, se
 * filtra y sale en el Excel, pero NO se guarda como novedad (una novedad sin tipo no existe, y esto no es una novedad).
 *
 *   Con viaje registrado:   «TRASPASO · CARNAVAL (AG07) → BODEGA 38 · Envase 36»
 *   Sin viaje con esa entrega todavía (facturación no le ha puesto el número):
 *                           «TRASPASO · EN ESPERA · sin documento en Traspasos …» y, si la placa tiene un viaje
 *                           registrado sin entrega, cuál es, para saber a dónde va.
 */

const limpia = (s: string | null | undefined) => (s ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
const nfC = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** «29 dic 07:51» en hora de Colombia. */
const horaBog = (ts: string | null) => {
  if (!ts) return "";
  const d = new Date(new Date(ts).getTime() - 5 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCDate()} ${MES[d.getUTCMonth()]} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};

type ViajeTr = { placa: string | null; origen: string | null; destino: string | null; tipo: string | null; carga: number | null; factura_documento: string | null; hora: string | null; fecha: string | null };

export async function conTraspasos(filas: Transito[]): Promise<Transito[]> {
  try {
    const sb = await createClient();
    const { data: pl, error } = await sb.from("traspasos_placas").select("placa").eq("activo", true);
    if (error || !pl?.length) return filas;
    const placas = new Set((pl as { placa: string }[]).map((p) => limpia(p.placa)));
    const nuestras = filas.filter((f) => placas.has(limpia(f.placa)));
    if (!nuestras.length) return filas;

    const entregas = [...new Set(nuestras.map((f) => f.entrega))];
    const susPlacas = [...new Set(nuestras.map((f) => limpia(f.placa)))];
    const desde = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
    const cols = "placa, origen, destino, tipo, carga, factura_documento, hora, fecha";
    const [vi, pe, pu, ti] = await Promise.all([
      sb.from("traspasos_viajes").select(cols).in("factura_documento", entregas).neq("estado", "anulado"),
      sb.from("traspasos_viajes").select(cols).in("placa", susPlacas).is("factura_documento", null).eq("estado", "registrado")
        .eq("vacio", false).gte("fecha", desde).order("hora", { ascending: false }),
      sb.from("traspasos_puntos").select("clave, nombre"),
      sb.from("traspasos_tipos").select("clave, nombre"),
    ]);
    if (vi.error) return filas;

    const punto = new Map(((pu.data ?? []) as { clave: string; nombre: string }[]).map((p) => [p.clave, p.nombre]));
    const tipo = new Map(((ti.data ?? []) as { clave: string; nombre: string }[]).map((t) => [t.clave, t.nombre]));
    const lugar = (c: string | null) => (c ? punto.get(c) ?? c : "—");
    const porEntrega = new Map(((vi.data ?? []) as ViajeTr[]).map((v) => [limpia(v.factura_documento), v]));
    const pendientes = new Map<string, ViajeTr[]>();
    for (const v of (pe.data ?? []) as ViajeTr[]) {
      const k = limpia(v.placa);
      pendientes.set(k, [...(pendientes.get(k) ?? []), v]);
    }

    const texto = (f: Transito): string => {
      const v = porEntrega.get(limpia(f.entrega));
      if (v) {
        const t = v.tipo ? tipo.get(v.tipo) ?? v.tipo : "";
        return `TRASPASO · ${lugar(v.origen)}${f.origen ? ` (${f.origen})` : ""} → ${lugar(v.destino)}${t ? ` · ${t}` : ""}${v.carga ? ` ${nfC.format(v.carga)}` : ""}`;
      }
      const p = pendientes.get(limpia(f.placa)) ?? [];
      if (p.length === 1) {
        const x = p[0], t = x.tipo ? tipo.get(x.tipo) ?? x.tipo : "";
        return `TRASPASO · EN ESPERA · sin documento en Traspasos · viaje ${horaBog(x.hora)} ${lugar(x.origen)} → ${lugar(x.destino)}${t ? ` (${t})` : ""} sin entrega`;
      }
      if (p.length > 1) return `TRASPASO · EN ESPERA · sin documento en Traspasos · ${p.length} viajes de ${limpia(f.placa)} sin entrega`;
      return "TRASPASO · EN ESPERA · sin documento en Traspasos (la entrega no está registrada)";
    };

    const cache = new Map<string, string>();
    return filas.map((f) => {
      if (!placas.has(limpia(f.placa))) return f;
      const k = `${f.entrega}|${limpia(f.placa)}`;
      if (!cache.has(k)) cache.set(k, texto(f));
      return { ...f, obs_traspaso: cache.get(k)! };
    });
  } catch {
    return filas;
  }
}
