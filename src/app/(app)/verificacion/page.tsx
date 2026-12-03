import Link from "next/link";
import "../inventario/fefo.css";
import "./_comun/verificacion.css";
import { misPermisos } from "@/lib/permisos";
import { MODULOS, entradaDeRama } from "@/modulos/registro";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * LA PORTADA DE VERIFICACIÓN — dos ramas: RECIBO (el camión que llega) y DESPACHO (el que sale).
 * Las dos llenan el camión estiba por estiba desde el celular, pero con maestros distintos: recibo con el área de
 * trabajo (envase, cajas, canasta con envase = boom ↔ código) y despacho con el producto terminado y su factor de
 * estiba; despacho además pasa por facturación. Cada tarjeta dice lo que está abierto en su rama.
 */
export default async function VerificacionPortada() {
  const [permisos, supabase] = await Promise.all([misPermisos(), createClient()]);
  const modulo = MODULOS.find((m) => m.id === "verificacion")!;
  const ramas = (modulo.ramas ?? []).filter((r) => modulo.secciones.some((s) => s.rama === r.id && permisos.puedeVer(s.ruta)));

  const cuenta = async (tipo: string, estados: string[]) => {
    const { count, error } = await supabase.from("recibo_viajes").select("id", { count: "exact", head: true }).eq("tipo", tipo).in("estado", estados);
    return error ? null : count ?? 0;
  };
  const [rAb, dAb, dFac] = await Promise.all([
    cuenta("recibo", ["por_verificar", "verificando"]), cuenta("despacho", ["por_verificar", "verificando"]), cuenta("despacho", ["cerrado"]),
  ]);
  const cifra: Record<string, { n: number; u: string; pie: string } | null> = {
    recibo: rAb == null ? null : { n: rAb, u: rAb === 1 ? "camión" : "camiones", pie: "por verificar o a medias" },
    despacho: dAb == null ? null : { n: dAb, u: dAb === 1 ? "camión" : "camiones", pie: dFac ? `por verificar · ${dFac} esperan factura` : "por verificar, nada esperando factura" },
  };

  return (
    <div className="fe rc">
      <section className="vf-cabeza">
        <p className="ojo">VERIFICACIÓN · CD38 AG01</p>
        <h1>¿Qué vas a verificar?</h1>
        <p className="sub">
          Dos camiones y dos maestros: lo que <b>llega</b> se verifica contra el área de trabajo (envase, cajas y canasta
          con envase, boom ↔ código) y lo que <b>sale</b> contra el producto terminado y su factor de estiba, y después
          contra la <b>factura</b>. Los dos se llenan estiba por estiba desde el celular.
        </p>
      </section>
      <div className="vf-ramas">
        {ramas.map((r) => {
          const c = cifra[r.id];
          return (
            <Link key={r.id} href={entradaDeRama(modulo, r, permisos.puedeVer)} className="vf-rama">
              <span className="corte" aria-hidden />
              <span className="rot">{r.eyebrow}</span>
              <span className="nom">{r.nombre}</span>
              <span className="des">{r.descripcion}</span>
              {c && <span className="cifra-rama"><b>{c.n}</b><i>{c.u}</i><em>{c.pie}</em></span>}
              <span className="entrar">Entrar <svg viewBox="0 0 24 24" fill="none"
                strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h13M13 7l5 5-5 5" /></svg></span>
            </Link>
          );
        })}
      </div>
      {ramas.length === 0 && <p className="rc-vacio">Tu rol no tiene abierta ninguna rama de Verificación. Pídela en Administración → Roles.</p>}
      {rAb == null && <p className="rc-vacio">Falta correr en Supabase el SQL de Verificación (supabase/modulos/verificacion.sql).</p>}
    </div>
  );
}
