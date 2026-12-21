"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { sellar } from "@/lib/evidencia";
import { Selector } from "@/components/Selector";
import { useAvisos } from "@/components/Aviso";
import { usePedirTexto } from "@/components/PedirTexto";
import { diaCorto, horaCorta, vencida, type Accion, type Evidencia, type Falla, type Ocurrencia } from "@/modulos/ocurrencias/tipos";
import { estadoAccion } from "../actions";
import { FormAccion } from "../FormAccion";

type Filtro = "abiertas" | "vencidas" | "mias" | "hechas" | "canceladas" | "todas";
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function Acciones({ hoy, acciones, ocurrencias, fallas, usuarios, reuniones, firmas, yo, puede }: {
  hoy: string; acciones: Accion[]; ocurrencias: Ocurrencia[]; fallas: Falla[]; usuarios: { id: string; nombre: string }[];
  reuniones: string[]; firmas: Record<string, string>; yo: string | null; puede: boolean;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedirTexto, pidiendo] = usePedirTexto();
  const [ocupado, iniciar] = useTransition();
  const [filtro, setFiltro] = useState<Filtro>("abiertas");
  const [resp, setResp] = useState("");
  const [reunion, setReunion] = useState("");
  const [q, setQ] = useState("");
  const [editar, setEditar] = useState<Accion | null>(null);
  const [cerrar, setCerrar] = useState<Accion | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);

  const oc = useMemo(() => new Map(ocurrencias.map((o) => [o.id, o])), [ocurrencias]);
  const fa = useMemo(() => new Map(fallas.map((f) => [f.id, f])), [fallas]);
  const vivas = acciones.filter((a) => oc.get(a.ocurrencia_id)?.etapa !== "anulada");

  const cuenta = (f: Filtro) => vivas.filter((a) => pasa(a, f)).length;
  function pasa(a: Accion, f: Filtro) {
    switch (f) {
      case "abiertas": return a.estado === "abierta";
      case "vencidas": return vencida(a, hoy);
      case "mias": return a.estado === "abierta" && !!yo && a.responsable_id === yo;
      case "hechas": return a.estado === "hecha";
      case "canceladas": return a.estado === "cancelada";
      default: return true;
    }
  }
  const lista = useMemo(() => {
    const b = sinTilde(q.trim());
    return vivas.filter((a) => {
      if (!pasa(a, filtro)) return false;
      if (resp && a.responsable_id !== resp) return false;
      if (reunion && a.reunion !== reunion) return false;
      if (b) {
        const o = oc.get(a.ocurrencia_id);
        const f = o?.falla_id ? fa.get(o.falla_id) : null;
        if (!sinTilde([a.accion, a.responsable, o?.codigo, f?.fallo, o?.falla_nueva].filter(Boolean).join(" ")).includes(b)) return false;
      }
      return true;
    }).sort((x, y) => (x.estado === "abierta" ? 0 : 1) - (y.estado === "abierta" ? 0 : 1) || x.fecha_limite.localeCompare(y.fecha_limite));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vivas, filtro, resp, reunion, q, oc, fa, hoy, yo]);

  const abiertas = vivas.filter((a) => a.estado === "abierta").length;
  const venc = vivas.filter((a) => vencida(a, hoy)).length;
  const cerradas = vivas.filter((a) => a.estado === "hecha");
  const aTiempo = cerradas.filter((a) => (a.hecha_en ?? "").slice(0, 10) <= a.fecha_limite).length;

  const chips: { k: Filtro; n: string }[] = [
    { k: "abiertas", n: "Abiertas" }, { k: "vencidas", n: "Vencidas" }, { k: "mias", n: "Mías" },
    { k: "hechas", n: "Hechas" }, { k: "canceladas", n: "Canceladas" }, { k: "todas", n: "Todas" },
  ];
  const responsables = [...new Map(vivas.filter((a) => a.responsable_id).map((a) => [a.responsable_id!, a.responsable])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], "es"));

  return (
    <div className="fe oc">
      {avisos}{pidiendo}
      <section className="cabeza">
        <div>
          <p className="ojo">OCURRENCIAS · ACCIONES</p>
          <h1>Acciones</h1>
          <p className="sub">Todas las acciones de las ocurrencias: quién, en qué reunión se sigue y para cuándo. Se editan con historial.</p>
        </div>
      </section>

      <div className="oc-kpis">
        <button type="button" className={"oc-kpi" + (filtro === "abiertas" ? " on" : "")} onClick={() => setFiltro("abiertas")}><span>Abiertas</span><b>{abiertas}</b><small>por cumplir</small></button>
        <button type="button" className={"oc-kpi" + (venc ? " mal" : "") + (filtro === "vencidas" ? " on" : "")} onClick={() => setFiltro("vencidas")}><span>Vencidas</span><b>{venc}</b><small>con el plazo pasado</small></button>
        <div className="oc-kpi bien"><span>A tiempo</span><b>{cerradas.length ? `${Math.round((100 * aTiempo) / cerradas.length)} %` : "—"}</b><small>{aTiempo} de {cerradas.length} hechas en plazo</small></div>
      </div>

      <div className="oc-filtros">
        {chips.map((c) => <button key={c.k} type="button" className={"oc-chip" + (filtro === c.k ? " on" : "")} onClick={() => setFiltro(c.k)}>{c.n} <i>{cuenta(c.k)}</i></button>)}
        <Selector valor={resp} onCambiar={setResp} vacio="Todos los responsables" ariaLabel="Responsable"
                  opciones={[{ valor: "", etiqueta: "Todos los responsables" }, ...responsables.map(([id, n]) => ({ valor: id, etiqueta: n }))]} />
        <Selector valor={reunion} onCambiar={setReunion} vacio="Todas las reuniones" ariaLabel="Reunión"
                  opciones={[{ valor: "", etiqueta: "Todas las reuniones" }, ...reuniones.map((r) => ({ valor: r, etiqueta: r }))]} />
        <input className="oc-buscar" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar acción, persona o código" aria-label="Buscar" />
      </div>

      {lista.length === 0 ? <p className="oc-vacio">{acciones.length ? "Nada con esos filtros." : "Todavía no hay acciones. Nacen del 5W de cada ocurrencia."}</p> : (
        <div className="oc-tabla-caja">
          <table className="oc-tabla">
            <thead><tr><th>Acción</th><th className="ocultar-cel">Ocurrencia</th><th>Responsable</th><th className="ocultar-cel">Reunión</th><th>Plazo</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {lista.flatMap((a) => {
                const o = oc.get(a.ocurrencia_id);
                const f = o?.falla_id ? fa.get(o.falla_id) : null;
                const v = vencida(a, hoy);
                const filas = [
                  <tr key={a.id}>
                    <td><span className="fallo">{a.accion}</span><span className="sub">{a.tipo === "preventiva" ? "Preventiva" : "Correctiva"}{a.historial.length > 1 ? ` · ${a.historial.length - 1} cambio${a.historial.length > 2 ? "s" : ""}` : ""}</span></td>
                    <td className="ocultar-cel">{o ? <Link className="cod" href={`/ocurrencias/${o.id}`}>{o.codigo}</Link> : "—"}<span className="sub">{f?.fallo ?? o?.falla_nueva ?? ""}</span></td>
                    <td>{a.responsable}</td>
                    <td className="ocultar-cel">{a.reunion ?? "—"}</td>
                    <td style={{ whiteSpace: "nowrap", color: v ? "var(--oc-mal)" : undefined, fontWeight: v ? 700 : undefined }}>{diaCorto(a.fecha_limite)}</td>
                    <td><span className={"oc-tag " + (a.estado === "hecha" ? "bien" : a.estado === "cancelada" ? "gris" : v ? "mal" : "amb")}>
                      {a.estado === "hecha" ? "Hecha" : a.estado === "cancelada" ? "Cancelada" : v ? "Vencida" : "Abierta"}</span></td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button type="button" className="oc-link" onClick={() => setAbierta(abierta === a.id ? null : a.id)}>{abierta === a.id ? "Cerrar" : "Ver"}</button>
                      {puede && a.estado === "abierta" && <>{" · "}<button type="button" className="oc-link" onClick={() => setEditar(a)}>Editar</button>
                        {" · "}<button type="button" className="oc-link" onClick={() => setCerrar(a)}>Hecha</button></>}
                    </td>
                  </tr>,
                ];
                if (abierta === a.id) filas.push(
                  <tr key={a.id + "-d"}><td colSpan={7} style={{ background: "var(--fe-fondo)" }}>
                    <div style={{ display: "grid", gap: 12 }}>
                      {a.cierre && <p className="oc-solo"><b>{a.estado === "hecha" ? "Qué se hizo: " : "Por qué se canceló: "}</b>{a.cierre}</p>}
                      {a.evidencias.length > 0 && (
                        <div className="oc-fotos">{a.evidencias.map((e) => (
                          <div key={e.ruta} className="oc-foto">{e.tipo === "pdf" ? <span className="pdf">PDF</span> : firmas[e.ruta] ? <img src={firmas[e.ruta]} alt={e.nombre} /> : <span className="pdf">Foto</span>}
                            {firmas[e.ruta] && <a href={firmas[e.ruta]} target="_blank" rel="noreferrer" aria-label={`Abrir ${e.nombre}`} />}</div>
                        ))}</div>
                      )}
                      <ol className="oc-hist">{[...a.historial].reverse().map((h, i) => <li key={i}><time>{diaCorto(h.en)} {horaCorta(h.en)}</time><div><b>{h.nombre ?? "—"}</b> · {h.cambio}</div></li>)}</ol>
                      {puede && (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {a.estado === "abierta" && <button type="button" className="oc-bt chico mal" disabled={ocupado} onClick={async () => {
                            const m = await pedirTexto({ titulo: "Cancelar la acción", dice: a.accion, rotulo: "Por qué se cancela", minimo: 4, largo: true, confirmar: "Cancelar acción", cancelar: "Volver", peligro: true });
                            if (m) iniciar(async () => { const r = await estadoAccion({ id: a.id, estado: "cancelada", cierre: m }); if (r.error) avisar.mal(r.error); else { avisar.bien("Acción cancelada"); router.refresh() } });
                          }}>Cancelar acción</button>}
                          {a.estado !== "abierta" && <button type="button" className="oc-bt chico" disabled={ocupado} onClick={() => iniciar(async () => {
                            const r = await estadoAccion({ id: a.id, estado: "abierta" }); if (r.error) avisar.mal(r.error); else { avisar.bien("Acción abierta otra vez"); router.refresh() }
                          })}>Volver a abrir</button>}
                        </div>
                      )}
                    </div>
                  </td></tr>,
                );
                return filas;
              })}
            </tbody>
          </table>
        </div>
      )}

      {editar && (
        <div className="cf-velo" role="dialog" aria-modal="true" aria-label="Editar acción" onClick={(e) => { if (e.target === e.currentTarget) setEditar(null) }}>
          <div className="cf-caja oc-ventana">
            <h2>Editar acción</h2>
            <FormAccion ocurrenciaId={editar.ocurrencia_id} inicial={editar} usuarios={usuarios} reuniones={reuniones} hoy={hoy}
                        alCancelar={() => setEditar(null)} alGuardar={(m) => { avisar.bien(m); setEditar(null); router.refresh() }} />
          </div>
        </div>
      )}
      {cerrar && <Cierre a={cerrar} alCerrar={() => setCerrar(null)} alListo={(m) => { avisar.bien(m); setCerrar(null); router.refresh() }} />}
    </div>
  );
}

/** DAR LA ACCIÓN POR HECHA: qué se hizo y, si hay, la foto. */
function Cierre({ a, alCerrar, alListo }: { a: Accion; alCerrar: () => void; alListo: (m: string) => void }) {
  const [texto, setTexto] = useState("");
  const [fotos, setFotos] = useState<{ blob: Blob; url: string; nombre: string; pdf: boolean }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();
  const inp = useRef<HTMLInputElement>(null);

  async function agregar(e: React.ChangeEvent<HTMLInputElement>) {
    const fs = Array.from(e.target.files ?? []); e.target.value = "";
    for (const f of fs.slice(0, 6)) {
      try {
        const pdf = f.type === "application/pdf";
        const blob = pdf ? f : (await sellar(f, { titulo: "ACCIÓN", ubi: null, direccion: "", etiqueta: "CIERRE" })).blob;
        setFotos((x) => [...x, { blob, url: URL.createObjectURL(blob), nombre: f.name, pdf }]);
      } catch (err) { setError(err instanceof Error ? err.message : "No se pudo leer el archivo.") }
    }
  }
  function guardar() {
    if (texto.trim().length < 4) { setError("Cuenta qué se hizo."); return }
    setError(null);
    iniciar(async () => {
      const sb = createClient();
      const ev: Evidencia[] = [...a.evidencias];
      for (const f of fotos) {
        const ruta = `${a.ocurrencia_id}/acc-${a.id.slice(0, 8)}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${f.pdf ? "pdf" : "jpg"}`;
        const { error } = await sb.storage.from("ocurrencias").upload(ruta, f.blob, { contentType: f.pdf ? "application/pdf" : "image/jpeg" });
        if (error) { setError(error.message); return }
        ev.push({ ruta, nombre: f.nombre.slice(0, 120), tipo: f.pdf ? "pdf" : "foto", bytes: f.blob.size, en: new Date().toISOString() });
      }
      const r = await estadoAccion({ id: a.id, estado: "hecha", cierre: texto, evidencias: ev });
      if (r.error) { setError(r.error); return }
      alListo("Acción hecha");
    });
  }
  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-label="Dar la acción por hecha" onClick={(e) => { if (e.target === e.currentTarget) alCerrar() }}>
      <div className="cf-caja oc-ventana">
        <h2>Dar la acción por hecha</h2>
        <p className="cf-dice">{a.accion}</p>
        <div className="oc-campos">
          <label className="oc-campo ancho"><span>Qué se hizo <small>(obligatorio)</small></span>
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={1000} /></label>
          <div className="oc-campo ancho"><span>Evidencia <small>(opcional)</small></span>
            <div className="oc-fotos">
              {fotos.map((f, i) => <div key={i} className="oc-foto">{f.pdf ? <span className="pdf">PDF</span> : <img src={f.url} alt={f.nombre} />}
                <button type="button" aria-label="Quitar" onClick={() => setFotos((x) => x.filter((_, k) => k !== i))}>×</button></div>)}
              <button type="button" className="oc-subir" onClick={() => inp.current?.click()}>+ Foto o PDF</button>
            </div>
            <input ref={inp} type="file" accept="image/*,application/pdf" multiple hidden onChange={agregar} />
          </div>
          {error && <p className="oc-campo ancho" role="alert" style={{ color: "var(--oc-mal)", fontSize: 13, margin: 0 }}>{error}</p>}
        </div>
        <div className="cf-botones">
          <button type="button" className="cf-btn plano" onClick={alCerrar} disabled={ocupado}>Volver</button>
          <button type="button" className="cf-btn" onClick={guardar} disabled={ocupado}>{ocupado ? "Guardando…" : "Dar por hecha"}</button>
        </div>
      </div>
    </div>
  );
}
