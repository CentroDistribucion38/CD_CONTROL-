"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

/**
 * LA CAMPANITA DEL SUPER ADMINISTRADOR.
 *
 * «Cuando yo actualizo un conteo o algo, que me salga en la campanita que hubo una modificación. Solo a los
 * super admin.» Cada cambio a lo ENVIADO en La base (un renglón editado, renglones o un FEFO eliminados) lo
 * anota la base sola (bd_novedades, con disparadores); aquí se ve quién, qué y cuándo. El número rojo son
 * las que no ha visto; al abrir, quedan vistas.
 *
 * Se pregunta al cargar, cada minuto, al volver a la pestaña y apenas el editor del renglón guarda
 * (evento «bd-cambio»). Solo se pinta para quien administra la plataforma (lo decide el cascarón) y la base
 * igual no le entrega nada a nadie más.
 */

type Novedad = {
  id: number; en: string; tipo: "editado" | "eliminado" | "fefo_eliminado";
  recorrido: string | null; sku: string | null; material: string | null; ubicacion: string | null;
  cuantos: number | null; antes: Record<string, unknown> | null; despues: Record<string, unknown> | null;
  quien: string; nueva: boolean;
};

const CADA = 60 * 1000;
const NOMBRE: Record<string, string> = {
  sku: "Código", material: "Material", ubicacion: "Ubicación", estibas: "Estibas", saldo: "Saldo", cajas: "Cajas", unidades: "Unid. sueltas",
  vencimiento: "Vence", fabricacion: "Fabricación", rotacion: "Rota", averia: "Avería", pnc: "PNC", pnc_rotulo: "Rótulo",
  pnc_bloqueo: "Bloqueo mecánico", estado_envase: "Estado", nota: "Observación", pasado: "En la BD",
};
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const valor = (k: string, v: unknown) =>
  v == null || v === "" ? "—" : typeof v === "boolean" ? (k === "pasado" ? (v ? "Pasado" : "Por pasar") : v ? "Sí" : "No")
    : typeof v === "number" ? nf.format(v) : String(v);

function hace(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "ahora";
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  return new Date(iso).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function Texto({ n }: { n: Novedad }) {
  const que = n.sku ? <><b className="camp-mono">{n.sku}</b> {n.material}{n.ubicacion ? ` · ${n.ubicacion}` : ""}</> : null;
  if (n.tipo === "fefo_eliminado") return <p><b>{n.quien}</b> eliminó el FEFO <b className="camp-mono">{n.recorrido}</b> completo</p>;
  if (n.tipo === "eliminado") {
    const c = Number((n.antes as { cajas?: number } | null)?.cajas ?? 0);
    return (
      <>
        <p><b>{n.quien}</b> eliminó {n.cuantos === 1 ? "un renglón" : `${n.cuantos} renglones`} de <b className="camp-mono">{n.recorrido}</b></p>
        <small>{que}{que && c ? " · " : ""}{c ? `${nf.format(c)} cajas` : ""}</small>
      </>
    );
  }
  const d = n.despues ?? {}, a = n.antes ?? {};
  const cambios = Object.keys(d).filter((k) => k !== "material").map((k) => `${NOMBRE[k] ?? k}: ${valor(k, a[k])} → ${valor(k, d[k])}`);
  return (
    <>
      <p><b>{n.quien}</b> editó {que ?? "un renglón"} <span className="camp-gris">({n.recorrido})</span></p>
      {cambios.length > 0 && <small>{cambios.join(" · ")}</small>}
    </>
  );
}

export function Campana() {
  const [lista, setLista] = useState<Novedad[]>([]);
  const [sinVer, setSinVer] = useState(0);
  const [abierta, setAbierta] = useState(false);
  const [falta, setFalta] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  const leer = useCallback(async () => {
    const { data, error } = await createClient().rpc("bd_novedades_leer", { p_limite: 30 });
    if (error) { if (/bd_novedades_leer/i.test(error.message)) setFalta(true); return }
    const x = data as { sin_ver: number; lista: Novedad[] };
    setFalta(false); setLista(x.lista ?? []); setSinVer(Number(x.sin_ver ?? 0));
  }, []);

  useEffect(() => {
    void leer();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void leer() }, CADA);
    const vis = () => { if (document.visibilityState === "visible") void leer() };
    const cambio = () => void leer();
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("bd-cambio", cambio);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", vis); window.removeEventListener("bd-cambio", cambio) };
  }, [leer]);

  /* Al abrir: se ven las nuevas resaltadas y quedan vistas en la base (el número se apaga). */
  async function abrir() {
    const va = !abierta;
    setAbierta(va);
    if (va) {
      await leer();
      if (sinVer > 0 || lista.some((n) => n.nueva)) {
        await createClient().rpc("bd_novedades_visto");
        setSinVer(0);
      }
    } else setLista((l) => l.map((n) => ({ ...n, nueva: false })));
  }

  /* Clic afuera o Esc cierra. */
  useEffect(() => {
    if (!abierta) return;
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) { setAbierta(false); setLista((l) => l.map((n) => ({ ...n, nueva: false }))) } };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierta(false) };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", esc) };
  }, [abierta]);

  return (
    <div className="camp" ref={caja}>
      <button type="button" className={"camp-bt" + (sinVer > 0 ? " hay" : "")} onClick={() => void abrir()} aria-expanded={abierta}
              aria-label={sinVer > 0 ? `Cambios en La base: ${sinVer} sin ver` : "Cambios en La base"} title="Cambios en La base">
        <Bell size={17} strokeWidth={2.2} aria-hidden="true" />
        {sinVer > 0 && <span className="camp-num" aria-hidden="true">{sinVer > 99 ? "99+" : sinVer}</span>}
      </button>
      {abierta && (
        <div className="camp-panel" role="dialog" aria-label="Cambios en La base">
          <header>
            <div><p className="camp-ojo">Solo super administrador</p><h2>Cambios en La base</h2></div>
            <Link href="/inventario/base" className="camp-ir" onClick={() => setAbierta(false)}>Ir a la BD</Link>
          </header>
          {falta ? (
            <p className="camp-vacio">Falta correr <b>supabase/migraciones/2026-11-bd-campanita.sql</b> en Supabase.</p>
          ) : lista.length === 0 ? (
            <p className="camp-vacio">Todavía no hay cambios. Cuando alguien edite o elimine algo ya enviado en La base, sale aquí.</p>
          ) : (
            <ol>
              {lista.map((n) => (
                <li key={n.id} className={n.nueva ? "nueva" : undefined}>
                  <span className={"camp-tipo " + n.tipo} aria-hidden="true" />
                  <div><Texto n={n} /><time dateTime={n.en}>{hace(n.en)}</time></div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
