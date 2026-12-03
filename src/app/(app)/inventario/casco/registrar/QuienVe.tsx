"use client";

/**
 * QUIÉN PUEDE «VER QUIÉN» — solo lo abre el dueño de la plataforma. Es un permiso especial: no sale en Roles ni en
 * Usuarios, así que un super administrador al que no se le dé no lo ve ni sabe que existe.
 */
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { traducirError } from "@/lib/errores";

type Fila = { usuario: string; nombre: string | null; login: string | null; rol: string | null; ver_quien: boolean; dueno: boolean };

export function QuienVe({ cerrar }: { cerrar: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [falla, setFalla] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [guardando, setGuardando] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase.rpc("control_especiales_lista");
      if (error) { setFalla(traducirError(error.message)); setFilas([]); return }
      setFilas((data ?? []) as Fila[]);
    })();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [supabase, cerrar]);

  const poner = async (f: Fila, si: boolean) => {
    setGuardando(f.usuario);
    const { error } = await supabase.rpc("control_especial_poner", { p_usuario: f.usuario, p_ver_quien: si });
    setGuardando(null);
    if (error) { setFalla(traducirError(error.message)); return }
    setFalla(null);
    setFilas((l) => (l ?? []).map((x) => (x.usuario === f.usuario ? { ...x, ver_quien: si } : x)));
  };

  const t = q.trim().toLowerCase();
  const vistas = (filas ?? []).filter((f) => !t || `${f.nombre ?? ""} ${f.login ?? ""} ${f.rol ?? ""}`.toLowerCase().includes(t));
  const conPermiso = (filas ?? []).filter((f) => f.ver_quien || f.dueno).length;

  return (
    <div className="reg-velo" role="dialog" aria-modal="true" aria-label="Quién puede ver quién hizo cada movimiento" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="reg-modal">
        <header>
          <div>
            <p className="reg-modal-ojo">PERMISO ESPECIAL · SOLO TÚ LO REPARTES</p>
            <h2>¿Quién puede ver quién hizo cada movimiento?</h2>
            <p className="cas-nota">No sale en Roles ni en Usuarios: a quien no se lo des, no le aparece el ícono «Ver quién», aunque sea super administrador.</p>
          </div>
          <button type="button" className="reg-modal-x" aria-label="Cerrar" onClick={cerrar}>×</button>
        </header>
        <input type="search" className="reg-modal-q" placeholder="Buscar persona, usuario o rol…" value={q} onChange={(e) => setQ(e.target.value)} />
        {falla && <p className="cas-aviso mal">{falla}</p>}
        <div className="reg-modal-l">
          {filas === null && <p className="cas-nota">Cargando…</p>}
          {vistas.map((f) => (
            <label key={f.usuario} className={f.dueno ? "dueno" : ""}>
              <input type="checkbox" checked={f.ver_quien || f.dueno} disabled={f.dueno || guardando === f.usuario}
                     onChange={(e) => void poner(f, e.target.checked)} />
              <span><b>{f.nombre || f.login || "Sin nombre"}</b><small>{f.login ?? ""}{f.rol ? ` · ${f.rol}` : ""}</small></span>
              {f.dueno && <em>Tú</em>}
            </label>
          ))}
          {filas !== null && vistas.length === 0 && <p className="cas-nota">Nadie con «{q}».</p>}
        </div>
        <footer><span className="cas-nota">{conPermiso} {conPermiso === 1 ? "persona lo ve" : "personas lo ven"}</span><button type="button" className="btn" onClick={cerrar}>Listo</button></footer>
      </div>
    </div>
  );
}
