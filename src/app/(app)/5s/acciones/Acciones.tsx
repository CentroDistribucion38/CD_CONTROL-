"use client";

/**
 * 5S Y PTL · ACCIONES — el informe enviado y lo que nace de él.
 *
 * «Una vez haga la evaluación a una calle … se lo envío a un usuario. En esa vista le debe aparecer el informe actual
 *  que se le envió, y allí ella abre acciones, se las asigna a otro usuario (del OL o el que quiera), coloca fecha de
 *  cierre, completamente editable, eliminar … y cómo fue la calificación de ese cierre.»
 *
 * TRES VISTAS, en el orden del proceso:
 *   INFORMES     el informe que le enviaron (el más reciente arriba; los anteriores en la lista), sus hallazgos y su
 *                PLAN: cada acción numerada con tipo, responsable, apertura, fecha de cierre, cierre real, días y la
 *                calificación del cierre. Quien recibió el informe abre, edita, borra, califica y reabre.
 *   MIS ACCIONES lo que le asignaron a quien entró: cerrar diciendo qué se hizo (con foto si se quiere).
 *   SEGUIMIENTO  los últimos 90 días (o el periodo que se escoja): abiertas, vencidas, % a tiempo, tiempo promedio de
 *                cierre, calificación promedio, por responsable y por semana.
 * La base decide quién ve y quién puede (s5_me_toca, s5_gestiona); aquí solo se esconden los botones que no aplican.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import { Selector, type OpcionSel } from "@/components/Selector";
import { CampoFecha } from "@/components/CampoFecha";
import { sellar, type Foto } from "@/lib/evidencia";
import {
  CALIFICACIONES, ESTADOS_ACCION, FORMATO_5S, TIPOS_ACCION, TIPO_ACCION, cortoDe, fechaLarga, hoyCo, mapaSecciones, pct, semanaIso,
  type Accion5S, type Envio5S, type EstadoAccion, type Formato5S, type Inspeccion5S, type ItemInspeccion, type TipoAccion, type UsuarioApp,
} from "@/modulos/cinco-s/cinco-s";
import { CabezaVentana } from "../CabezaVentana";
import { BotonAvisos } from "./AvisosAcciones";

type Hallazgo = ItemInspeccion & { inspeccion_id: string };
type Vista = "informes" | "mias" | "seguimiento";
type Informe = { insp: Inspeccion5S; envios: Envio5S[]; acciones: Accion5S[]; hallazgos: Hallazgo[]; ultimo: string; paraMi: Envio5S | null };
type FormAccion = { id?: string; insp: string; item: string; tipo: TipoAccion; que: string; resp: string; apertura: string; compromiso: string };
type FormCierre = { a: Accion5S; nota: string; fotos: (Foto & { k: number })[] };
type FormCalif = { a: Accion5S; n: number; nota: string };

const ORDEN: Record<EstadoAccion, number> = { vencida: 0, abierta: 1, por_calificar: 2, calificada: 3 };
const mas = (f: string, n: number) => new Date(new Date(f + "T12:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10);
const entre = (a: string, b: string) => Math.round((new Date(b + "T12:00:00Z").getTime() - new Date(a + "T12:00:00Z").getTime()) / 864e5);
const corta = (f: string) => new Date(f.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "short" }).replace(/\./g, "").replace(" de ", " ");
/** «25 nov · 11:10 am», en hora de Colombia. */
const cuando = (iso: string) => {
  const d = new Date(iso);
  const f = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota" }).format(d);
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hour12: false }).format(d).split(":").map(Number);
  return `${corta(f)} · ${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
const nf1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const prom = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const dias = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;
const avisar5s = (x: Record<string, string>) => {
  fetch("/api/5s/avisar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(x) }).catch(() => {});
};
const PERIODOS: [number, string][] = [[30, "30 días"], [90, "90 días"], [180, "6 meses"], [365, "1 año"], [0, "Todo"]];

export function Acciones({ envios, acciones, inspecciones, hallazgos, fotos, fotosCierre, usuarios, yo, manda, puedeEditar, formatos = [FORMATO_5S], inicial }: {
  envios: Envio5S[]; acciones: Accion5S[]; inspecciones: Inspeccion5S[]; hallazgos: Hallazgo[];
  fotos: Record<string, string>; fotosCierre: Record<string, string>; usuarios: UsuarioApp[];
  yo: string | null; manda: boolean; puedeEditar: boolean; formatos?: Formato5S[]; inicial: { i?: string; v?: string };
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const hoy = hoyCo();
  const secc = useMemo(() => mapaSecciones(formatos), [formatos]);
  const sigla = (i: { formato_id?: string | null; formato?: string | null }) =>
    formatos.find((f) => f.id === i.formato_id)?.clave.toUpperCase() ?? ((i.formato ?? "5S").split("·")[0].trim() || "5S");

  /* ---------------- los informes de quien entró ---------------- */
  const informes = useMemo(() => {
    const m = new Map<string, Informe>();
    for (const i of inspecciones) m.set(i.id, { insp: i, envios: [], acciones: [], hallazgos: [], ultimo: i.creado, paraMi: null });
    for (const e of envios) {
      const x = m.get(e.inspeccion_id); if (!x) continue;
      x.envios.push(e);
      if (e.enviado_en > x.ultimo) x.ultimo = e.enviado_en;
      if (e.para === yo) x.paraMi = e;
    }
    for (const a of acciones) m.get(a.inspeccion_id)?.acciones.push(a);
    for (const h of hallazgos) m.get(h.inspeccion_id)?.hallazgos.push(h);
    for (const x of m.values()) x.hallazgos.sort((a, b) => a.orden - b.orden);
    return [...m.values()].filter((x) => manda || x.paraMi).sort((a, b) => b.ultimo.localeCompare(a.ultimo));
  }, [inspecciones, envios, acciones, hallazgos, yo, manda]);
  const gestiono = useMemo(() => new Set(envios.filter((e) => e.para === yo).map((e) => e.inspeccion_id)), [envios, yo]);
  const mias = useMemo(() => acciones.filter((a) => a.responsable === yo)
    .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || a.compromiso.localeCompare(b.compromiso)), [acciones, yo]);
  const nuevos = informes.filter((x) => x.paraMi && !x.paraMi.visto_en).length;
  const misAbiertas = mias.filter((a) => !a.cerrada_el).length;

  const [vista, setVista] = useState<Vista>(() =>
    inicial.v === "mias" || inicial.v === "seguimiento" ? inicial.v
      : inicial.i ? "informes"
      : !manda && informes.length === 0 && mias.length > 0 ? "mias" : "informes");
  const [sel, setSel] = useState<string>(() => informes.find((x) => x.insp.id === inicial.i)?.insp.id ?? informes[0]?.insp.id ?? "");
  const actual = informes.find((x) => x.insp.id === sel) ?? informes[0] ?? null;

  /* Quien lo recibió lo abrió: queda visto (una vez por informe). */
  const vistos = useRef(new Set<string>());
  useEffect(() => {
    const e = vista === "informes" ? actual?.paraMi : null;
    if (!e || e.visto_en || vistos.current.has(e.inspeccion_id)) return;
    vistos.current.add(e.inspeccion_id);
    createClient().rpc("s5_visto", { p_insp: e.inspeccion_id }).then(() => {});
  }, [actual, vista]);

  /* ---------------- quién puede qué (la base lo vuelve a preguntar) ---------------- */
  const gestiona = (insp: string) => puedeEditar && (manda || gestiono.has(insp));
  const puedeCambiar = (a: Accion5S) => puedeEditar && (manda || a.creado_por === yo || gestiono.has(a.inspeccion_id));
  const puedeCerrar = (a: Accion5S) => puedeEditar && !a.cerrada_el && (a.responsable === yo || puedeCambiar(a));

  /* ---------------- ventanas ---------------- */
  const [form, setForm] = useState<FormAccion | null>(null);
  const [cierre, setCierre] = useState<FormCierre | null>(null);
  const [calif, setCalif] = useState<FormCalif | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const camara = useRef<HTMLInputElement>(null);
  const contador = useRef(1);

  function nueva(insp: string, h?: Hallazgo) {
    setForm({
      insp, item: h?.id ?? "", tipo: h?.severidad === "alta" ? "inmediata" : "correctiva",
      que: "", resp: "", apertura: hoy, compromiso: mas(hoy, h?.severidad === "alta" ? 2 : 7),
    });
  }
  function editar(a: Accion5S) {
    setForm({ id: a.id, insp: a.inspeccion_id, item: a.item_id ?? "", tipo: a.tipo, que: a.que, resp: a.responsable ?? "", apertura: a.apertura, compromiso: a.compromiso });
  }
  async function guardar() {
    if (!form) return;
    if (!form.que.trim()) { avisar.mal("Escribe qué se va a hacer."); return }
    if (!form.resp) { avisar.mal("Escoge quién la hace."); return }
    if (!form.compromiso) { avisar.mal("Escoge la fecha de cierre."); return }
    if (form.compromiso < form.apertura) { avisar.mal("La fecha de cierre no puede ser antes de la apertura."); return }
    setOcupado(true);
    const { data, error } = await createClient().rpc("s5_accion_guardar", { p: {
      id: form.id ?? null, inspeccion_id: form.insp, item_id: form.item || null, tipo: form.tipo, que: form.que.trim(),
      responsable: form.resp, apertura: form.apertura, compromiso: form.compromiso,
    } });
    setOcupado(false);
    if (error) { avisar.mal(/schema cache|s5_accion/i.test(error.message) ? "Falta correr 2026-12-cinco-s-11-acciones.sql en Supabase." : error.message); return }
    const antes = form.id ? acciones.find((a) => a.id === form.id) : null;
    if (!antes || antes.responsable !== form.resp || antes.que !== form.que.trim() || antes.compromiso !== form.compromiso) avisar5s({ tipo: "accion", id: String(data) });
    avisar.bien(`${form.id ? "Acción actualizada" : "Acción abierta"}: ${usuarios.find((u) => u.id === form.resp)?.nombre ?? "su responsable"} la cierra el ${corta(form.compromiso)}.`);
    setForm(null);
    router.refresh();
  }
  async function borrar(id: string) {
    const a = acciones.find((x) => x.id === id);
    if (!(await pedir({
      titulo: "¿Eliminar esta acción?",
      dice: <>Se borra la acción <b>{a?.numero}</b>{a?.cerrada_el ? <> con su cierre, sus fotos y su calificación</> : null}. No se puede deshacer.</>,
      confirmar: "Eliminar", peligro: true,
    }))) return;
    const sb = createClient();
    const { data, error } = await sb.rpc("s5_accion_borrar", { p_id: id });
    if (error) { avisar.mal(error.message); return }
    const rutas = (data ?? []) as string[];
    if (rutas.length) await sb.storage.from("cinco-s").remove(rutas);
    avisar.bien("Acción eliminada.");
    setForm(null);
    router.refresh();
  }

  async function tomarFoto(e: React.ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0]; e.target.value = "";
    if (!archivo || !cierre) return;
    try {
      const f = await sellar(archivo, { titulo: `${cierre.a.area} · ACCIÓN ${cierre.a.numero}`.toUpperCase(), ubi: null, direccion: "", etiqueta: sigla(cierre.a) });
      setCierre((c) => c && { ...c, fotos: [...c.fotos, { ...f, k: contador.current++ }] });
    } catch (err) {
      avisar.mal(err instanceof Error ? err.message : "No se pudo procesar esa foto.");
    }
  }
  function soltarCierre() {
    for (const f of cierre?.fotos ?? []) URL.revokeObjectURL(f.url);
    setCierre(null);
  }
  async function cerrar() {
    if (!cierre) return;
    if (!cierre.nota.trim()) { avisar.mal("Escribe qué se hizo."); return }
    setOcupado(true);
    const sb = createClient();
    const sello = Date.now();
    const rutas: string[] = [];
    for (const [i, f] of cierre.fotos.entries()) {
      const ruta = `${cierre.a.inspeccion_id}/accion-${cierre.a.id}-${sello}-${i + 1}.jpg`;
      const { error } = await sb.storage.from("cinco-s").upload(ruta, f.blob, { contentType: "image/jpeg" });
      if (error) {
        if (rutas.length) await sb.storage.from("cinco-s").remove(rutas);
        setOcupado(false);
        avisar.mal(`No subió la foto: ${error.message}. No se cerró nada; vuelve a intentar.`);
        return;
      }
      rutas.push(ruta);
    }
    const { error } = await sb.rpc("s5_accion_cerrar", { p_id: cierre.a.id, p_nota: cierre.nota.trim(), p_fotos: rutas });
    setOcupado(false);
    if (error) {
      if (rutas.length) await sb.storage.from("cinco-s").remove(rutas);
      avisar.mal(error.message);
      return;
    }
    avisar5s({ tipo: "cierre", id: cierre.a.id });
    avisar.bien(`Acción ${cierre.a.numero} cerrada. Queda por calificar.`);
    soltarCierre();
    router.refresh();
  }
  async function calificar() {
    if (!calif) return;
    if (!calif.n) { avisar.mal("Escoge la calificación."); return }
    setOcupado(true);
    const { error } = await createClient().rpc("s5_accion_calificar", { p_id: calif.a.id, p_nota: calif.n, p_comentario: calif.nota.trim() || null });
    setOcupado(false);
    if (error) { avisar.mal(error.message); return }
    avisar.bien(`Cierre calificado: ${CALIFICACIONES[calif.n - 1].t}.`);
    setCalif(null);
    router.refresh();
  }
  async function reabrir(a: Accion5S) {
    if (!(await pedir({
      titulo: "¿Reabrir esta acción?",
      dice: <>Vuelve a quedar abierta para <b>{a.responsable_nombre ?? "su responsable"}</b>: se quitan el cierre, sus fotos y la calificación.</>,
      confirmar: "Reabrir", peligro: true,
    }))) return;
    const sb = createClient();
    const { data, error } = await sb.rpc("s5_accion_reabrir", { p_id: a.id });
    if (error) { avisar.mal(error.message); return }
    const rutas = (data ?? []) as string[];
    if (rutas.length) await sb.storage.from("cinco-s").remove(rutas);
    avisar5s({ tipo: "accion", id: a.id });
    avisar.bien(`Acción ${a.numero} reabierta.`);
    setCalif(null);
    router.refresh();
  }

  /* ---------------- piezas ---------------- */
  const opcionesUsuarios: OpcionSel[] = useMemo(() => usuarios.map((u) => ({
    valor: u.id, etiqueta: u.nombre + (u.id === yo ? " (tú)" : ""), nota: u.cargo ?? undefined,
  })), [usuarios, yo]);
  const etiquetaH = (h: { s: string | null; zona?: string | null }) => [h.s ? cortoDe(secc, h.s) : null, h.zona].filter(Boolean).join(" · ");

  const plazo = (a: Accion5S) => {
    if (a.cerrada_el) {
      const d = entre(a.compromiso, a.cerrada_el.slice(0, 10));
      return d <= 0 ? <span className="ok">a tiempo</span> : <span className="mal">{dias(d)} tarde</span>;
    }
    const d = entre(hoy, a.compromiso);
    if (d < 0) return <span className="mal">venció hace {dias(-d)}</span>;
    if (d === 0) return <span className="mal">vence hoy</span>;
    return <span>{d === 1 ? "vence mañana" : `faltan ${dias(d)}`}</span>;
  };

  const botones = (a: Accion5S) => (
    <div className="s5a-bts">
      {puedeCerrar(a) && (
        <button type="button" className={"s5-bt" + (a.responsable === yo ? " osc" : "")} onClick={() => setCierre({ a, nota: "", fotos: [] })}>Cerrar</button>
      )}
      {a.cerrada_el && puedeCambiar(a) && (
        <button type="button" className={"s5-bt" + (a.calificacion ? "" : " osc")} onClick={() => setCalif({ a, n: a.calificacion ?? 0, nota: a.calificacion_nota ?? "" })}>
          {a.calificacion ? "Ver cierre" : "Calificar"}
        </button>
      )}
      {puedeCambiar(a) && (
        <button type="button" className="s5-bt ico" aria-label={`Editar la acción ${a.numero}`} title="Editar" onClick={() => editar(a)}>
          <svg viewBox="0 0 24 24" aria-hidden><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></svg>
        </button>
      )}
    </div>
  );

  /** La tabla del plan: numerada, con apertura, fecha de cierre, cierre real, días, estado y calificación. */
  const tablaPlan = (lista: Accion5S[], conInforme: boolean) => (
    <div className="s5a-plan" role="table" aria-label="Plan de acción">
      <div className="s5a-fila cab" role="row">
        <span role="columnheader" className="n">#</span>
        <span role="columnheader">Acción</span>
        <span role="columnheader">Responsable</span>
        <span role="columnheader" className="f">Apertura</span>
        <span role="columnheader" className="f">Cierre</span>
        <span role="columnheader" className="f">Cerrada</span>
        <span role="columnheader" className="d">Días</span>
        <span role="columnheader">Estado</span>
        <span role="columnheader">Calificación</span>
        <span role="columnheader" className="b"><span className="sr">Botones</span></span>
      </div>
      {lista.map((a) => (
        <div key={a.id} className={"s5a-fila est-" + a.estado} role="row">
          <span role="cell" className="n"><b>{a.numero}</b></span>
          <span role="cell" className="que">
            <span className="tipo" title={TIPO_ACCION[a.tipo]?.que}>{TIPO_ACCION[a.tipo]?.c ?? a.tipo}</span>
            <b>{a.que}</b>
            {conInforme && <small className="inf">{sigla(a)} · {a.area} · {corta(a.insp_fecha)}</small>}
            {(a.hallazgo || a.pregunta) && <small>Hallazgo {etiquetaH(a)}: {a.hallazgo ?? a.pregunta}</small>}
            {a.cierre_nota && <small className="hecho"><b>Se hizo:</b> {a.cierre_nota}</small>}
          </span>
          <span role="cell" className="resp" data-l="Responsable">{a.responsable_nombre ?? "—"}{a.responsable === yo && <i> · tú</i>}</span>
          <span role="cell" className="f" data-l="Apertura">{corta(a.apertura)}</span>
          <span role="cell" className="f" data-l="Cierre">{corta(a.compromiso)}</span>
          <span role="cell" className="f" data-l="Cerrada">{a.cerrada_el ? corta(a.cerrada_el) : "—"}</span>
          <span role="cell" className="d" data-l="Días"><b>{a.dias}</b></span>
          <span role="cell" className="est" data-l="Estado">
            <span className={"s5a-est est-" + a.estado}>{ESTADOS_ACCION[a.estado]}</span>
            <small>{plazo(a)}</small>
          </span>
          <span role="cell" className="cal" data-l="Calificación">{a.calificacion ? <Nota n={a.calificacion} /> : <small>{a.cerrada_el ? "Sin calificar" : "—"}</small>}</span>
          <span role="cell" className="b">{botones(a)}</span>
        </div>
      ))}
    </div>
  );

  const resumen = (lista: Accion5S[]) => {
    const cer = lista.filter((a) => a.cerrada_el);
    const t = prom(cer.map((a) => a.dias));
    const c = prom(lista.filter((a) => a.calificacion).map((a) => a.calificacion!));
    const at = cer.length ? Math.round((100 * cer.filter((a) => a.a_tiempo).length) / cer.length) : null;
    return { cer: cer.length, t, c, at, venc: lista.filter((a) => a.estado === "vencida").length };
  };

  /* ================================================================ */
  return (
    <div className="s5 s5a">
      {avisos}{dialogo}
      <header className="s5-cab">
        <div>
          <p className="s5-ojo">EVALUACIONES · 5S Y PTL</p>
          <h1>Acciones</h1>
        </div>
        <div className="s5a-cab-der">
        <BotonAvisos />
        <div className="s5-seg" role="tablist" aria-label="Qué ver">
          {([
            ["informes", "Informes", nuevos ? `${nuevos} nuevo${nuevos === 1 ? "" : "s"}` : informes.length || null],
            ["mias", "Mis acciones", misAbiertas || null],
            ["seguimiento", "Seguimiento", null],
          ] as [Vista, string, string | number | null][]).map(([v, t, n]) => (
            <button key={v} type="button" role="tab" aria-selected={vista === v} className={vista === v ? "on" : ""} onClick={() => setVista(v)}>
              {t}{n != null && <em className={v === "informes" && nuevos ? "nuevo" : ""}>{n}</em>}
            </button>
          ))}
        </div>
        </div>
      </header>

      {/* ============================ INFORMES ============================ */}
      {vista === "informes" && (!actual ? (
        <p className="s5-vacio">
          {manda
            ? <>Todavía no se ha enviado ningún informe. Abre un informe (Historial o al terminar una inspección) y toca <b>Enviar informe</b>.</>
            : <>No te han enviado informes todavía. Cuando te envíen uno, aquí lo ves y le abres sus acciones.</>}
        </p>
      ) : (() => {
        const { insp } = actual;
        const bajo = insp.cumplimiento < insp.meta;
        const r = resumen(actual.acciones);
        const sinAccion = actual.hallazgos.filter((h) => !actual.acciones.some((a) => a.item_id === h.id));
        const lista = [...actual.acciones].sort((a, b) => a.numero - b.numero);
        const puedo = gestiona(insp.id);
        return (<>
          {informes.length > 1 && (
            <div className="s5a-escoge">
              <span>Informe</span>
              <Selector valor={actual.insp.id} onCambiar={setSel} ariaLabel="Escoger informe"
                        opciones={informes.map((x) => ({
                          valor: x.insp.id, codigo: sigla(x.insp),
                          etiqueta: `${x.insp.area} · ${corta(x.insp.fecha)}${x.paraMi && !x.paraMi.visto_en ? " · nuevo" : ""}`,
                          nota: `${pct(x.insp.cumplimiento)} · ${x.acciones.length} ${x.acciones.length === 1 ? "acción" : "acciones"}${x.envios.length ? ` · enviado ${corta(x.ultimo)}` : ""}`,
                        }))} />
            </div>
          )}

          <section className={"s5a-inf" + (bajo ? " bajo" : "")} aria-label="Informe">
            <div className="txt">
              <p className="s5-ojo">INFORME {sigla(insp)}{actual.paraMi ? ` · TE LO ENVIÓ ${(actual.paraMi.de_nombre ?? "").toUpperCase()} · ${cuando(actual.paraMi.enviado_en).toUpperCase()}` : ""}</p>
              <h2>{insp.area}</h2>
              <p className="sub">{fechaLarga(insp.fecha)} · S{semanaIso(insp.fecha)} · Auditor: {insp.auditor_nombre ?? "—"}{insp.responsable ? ` · Responsable: ${insp.responsable}` : ""}</p>
              {actual.paraMi?.nota && <blockquote>{actual.paraMi.nota}</blockquote>}
              {manda && actual.envios.length > 0 && (
                <ul className="para" aria-label="A quién se envió">
                  {actual.envios.map((e) => (
                    <li key={e.id} className={e.visto_en ? "visto" : ""} title={e.visto_en ? `Lo abrió ${cuando(e.visto_en)}` : "Todavía no lo abre"}>
                      <b>{e.para_nombre ?? "—"}</b><span>{e.visto_en ? `visto ${corta(e.visto_en)}` : "sin ver"}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="bts">
                <Link className="s5-bt" href={`/5s/informe/${insp.id}`}>
                  <svg viewBox="0 0 24 24" aria-hidden><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h7" /></svg>Ver informe
                </Link>
                {manda && <Link className="s5-bt" href={`/5s/informe/${insp.id}?enviar=1`}>{actual.envios.length ? "Enviar a más personas" : "Enviar informe"}</Link>}
                {puedo && (
                  <button type="button" className="s5-bt osc" onClick={() => nueva(insp.id)}>
                    <svg viewBox="0 0 24 24" aria-hidden><path d="M12 5v14M5 12h14" /></svg>Nueva acción
                  </button>
                )}
              </div>
            </div>
            <div className="num">
              <small>CUMPLIMIENTO</small>
              <b>{nf1.format(insp.cumplimiento)}<i>%</i></b>
              <div className="barra" aria-hidden><i style={{ width: `${Math.min(100, insp.cumplimiento)}%` }} /><u style={{ left: `${insp.meta}%` }} /></div>
              <span>{bajo ? "Bajo" : "Cumple"} la meta de {pct(insp.meta)} · {insp.no_cumple} {insp.no_cumple === 1 ? "hallazgo" : "hallazgos"}</span>
            </div>
            <dl className="kp">
              <div><dt>Acciones</dt><dd>{actual.acciones.length}</dd></div>
              <div className={r.venc ? "bajo" : ""}><dt>Vencidas</dt><dd>{r.venc}</dd></div>
              <div><dt>Cerradas</dt><dd>{r.cer}<i>{actual.acciones.length ? ` · ${Math.round((100 * r.cer) / actual.acciones.length)} %` : ""}</i></dd></div>
              <div><dt>Tiempo prom.</dt><dd>{r.t == null ? "—" : nf1.format(r.t)}<i>{r.t == null ? "" : " días"}</i></dd></div>
              <div><dt>Calificación</dt><dd>{r.c == null ? "—" : nf1.format(r.c)}<i>{r.c == null ? "" : " / 5"}</i></dd></div>
            </dl>
          </section>

          <section className="s5-card" aria-label="Plan de acción del informe">
            <header>
              <h2>Plan de acción</h2>
              {r.at != null && <span className="s5a-tiempo">{r.at} % cerradas a tiempo</span>}
            </header>
            {lista.length > 0 ? tablaPlan(lista, false) : (
              <div className="s5a-vacio">
                <p>{puedo ? <>Este informe aún no tiene acciones. Ábrelas desde cada hallazgo o con <b>Nueva acción</b>.</> : "Este informe aún no tiene acciones."}</p>
                {puedo && sinAccion.length > 0 && <Hallazgos lista={sinAccion} fotos={fotos} etiqueta={etiquetaH} abrir={(h) => nueva(insp.id, h)} />}
              </div>
            )}
          </section>

          {lista.length > 0 && puedo && sinAccion.length > 0 && (
            <details className="s5a-mas">
              <summary>Hallazgos sin acción <b>{sinAccion.length}</b></summary>
              <Hallazgos lista={sinAccion} fotos={fotos} etiqueta={etiquetaH} abrir={(h) => nueva(insp.id, h)} />
            </details>
          )}
        </>);
      })())}

      {/* ============================ MIS ACCIONES ============================ */}
      {vista === "mias" && (mias.length === 0 ? (
        <p className="s5-vacio">No tienes acciones asignadas. Cuando alguien te asigne una, aquí la ves para cerrarla.</p>
      ) : (() => {
        const r = resumen(mias);
        return (<>
          <section className="s5-kpis" aria-label="Resumen de mis acciones">
            <div className={"s5-kpi" + (r.venc ? " bajo" : "")}><span>Vencidas</span><b>{r.venc}</b><small>pasó la fecha de cierre</small></div>
            <div className="s5-kpi"><span>Abiertas</span><b>{misAbiertas}</b><small>por cerrar</small></div>
            <div className="s5-kpi"><span>Cerradas</span><b>{r.cer}</b><small>{r.at == null ? "—" : `${r.at} % a tiempo`}</small></div>
            <div className="s5-kpi"><span>Mi calificación</span><b>{r.c == null ? "—" : nf1.format(r.c)}{r.c != null && <i className="de"> / 5</i>}</b><small>{r.t == null ? "—" : `cierro en ${nf1.format(r.t)} días en promedio`}</small></div>
          </section>
          <ul className="s5a-mias">
            {mias.map((a) => {
              const foto = a.item_id ? fotos[a.item_id] : undefined;
              return (
                <li key={a.id} className={"est-" + a.estado}>
                  <a className="foto" href={foto} target="_blank" rel="noreferrer" aria-label="Ver la foto del hallazgo"
                     style={foto ? { backgroundImage: `url("${foto}")` } : undefined} onClick={(e) => { if (!foto) e.preventDefault() }}>
                    {!foto && <span>{sigla(a)}</span>}
                  </a>
                  <div className="que">
                    <p className="meta">
                      <span className={"s5a-est est-" + a.estado}>{ESTADOS_ACCION[a.estado]}</span>
                      <span className="tipo">{TIPO_ACCION[a.tipo]?.t}</span>
                      <b>{sigla(a)} · {a.area}</b> · acción {a.numero}
                    </p>
                    <h3>{a.que}</h3>
                    {(a.hallazgo || a.pregunta) && <p className="hz">Hallazgo {etiquetaH(a)}: {a.hallazgo ?? a.pregunta}</p>}
                    <p className="pie">Te la asignó {a.creado_por_nombre ?? "—"} el {corta(a.apertura)} · cierre el <b>{corta(a.compromiso)}</b> · {plazo(a)}</p>
                    {a.cierre_nota && <p className="hecho"><b>Lo que hiciste:</b> {a.cierre_nota}</p>}
                  </div>
                  <div className="lado">
                    {a.calificacion ? <><Nota n={a.calificacion} />{a.calificacion_nota && <small>«{a.calificacion_nota}»</small>}</>
                      : a.cerrada_el ? <small>Esperando calificación</small> : null}
                    {puedeCerrar(a) && <button type="button" className="s5-bt osc" onClick={() => setCierre({ a, nota: "", fotos: [] })}>Cerrar acción</button>}
                    <Link className="s5-link" href={`/5s/informe/${a.inspeccion_id}`}>Ver informe</Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </>);
      })())}

      {/* ============================ SEGUIMIENTO ============================ */}
      {vista === "seguimiento" && <Seguimiento acciones={acciones} hoy={hoy} sigla={sigla} tabla={tablaPlan} />}

      {/* ============================ VENTANAS ============================ */}
      {form && (() => {
        const inf = informes.find((x) => x.insp.id === form.insp);
        const hs = inf?.hallazgos ?? hallazgos.filter((h) => h.inspeccion_id === form.insp);
        const h = hs.find((x) => x.id === form.item);
        const area = inf?.insp.area ?? acciones.find((a) => a.inspeccion_id === form.insp)?.area ?? "";
        return (
          <div className="s5-velo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) setForm(null) }}
               onKeyDown={(e) => { if (e.key === "Escape" && !ocupado) setForm(null) }}>
            <form className="s5-mo" role="dialog" aria-modal="true" aria-label="Acción" onSubmit={(e) => { e.preventDefault(); guardar() }}>
              <CabezaVentana ojo={`${inf ? sigla(inf.insp) : "5S"} · ACCIÓN · ${area}`.toUpperCase()} titulo={form.id ? `Acción ${acciones.find((a) => a.id === form.id)?.numero ?? ""}` : "Nueva acción"} cerrar={() => { if (!ocupado) setForm(null) }} />
              {h && (
                <div className="s5-mo-hal">
                  {fotos[h.id] ? <a href={fotos[h.id]} target="_blank" rel="noreferrer" style={{ backgroundImage: `url("${fotos[h.id]}")` }} aria-label="Ver la foto del hallazgo" /> : <span className="nofoto">Sin foto</span>}
                  <div><span>{etiquetaH(h)}{h.severidad ? ` · severidad ${h.severidad}` : ""}</span><b>{h.observacion ?? h.pregunta}</b><small>{h.pregunta}</small></div>
                </div>
              )}
              <fieldset className="s5-mo-b" style={{ border: 0 }} disabled={ocupado}>
                <div className="s5-campo ancho"><span>Hallazgo del informe</span>
                  <Selector valor={form.item} onCambiar={(v) => setForm({ ...form, item: v })} ariaLabel="Hallazgo"
                            opciones={[{ valor: "", etiqueta: "General del informe (sin un hallazgo puntual)" },
                              ...hs.map((x) => ({ valor: x.id, codigo: etiquetaH(x) || undefined, etiqueta: x.observacion ?? x.pregunta, nota: x.severidad ? `Severidad ${x.severidad}` : undefined }))]} /></div>
                <div className="s5-campo ancho"><span>Tipo de acción</span>
                  <div className="s5a-tipos" role="radiogroup" aria-label="Tipo de acción">
                    {TIPOS_ACCION.map((t) => (
                      <button key={t.v} type="button" role="radio" aria-checked={form.tipo === t.v} className={form.tipo === t.v ? "on" : ""} onClick={() => setForm({ ...form, tipo: t.v })}>
                        <b>{t.c}</b><span>{t.t}</span>
                      </button>
                    ))}
                  </div>
                  <small className="s5a-ayuda">{TIPO_ACCION[form.tipo].que}.</small></div>
                <label className="s5-campo ancho"><span>¿Qué se va a hacer?</span>
                  <textarea value={form.que} maxLength={600} autoFocus={!form.id} placeholder="Retirar las estibas de la calle 7 y demarcar la zona de picking"
                            onChange={(e) => setForm({ ...form, que: e.target.value })} /></label>
                <div className="s5-campo ancho"><span>¿Quién la hace?</span>
                  <Selector valor={form.resp} onCambiar={(v) => setForm({ ...form, resp: v })} opciones={opcionesUsuarios} vacio="Escoger a quién se le asigna…" ariaLabel="Responsable" buscar /></div>
                <label className="s5-campo"><span>Apertura</span>
                  <CampoFecha value={form.apertura} max={hoy} onChange={(e) => setForm({ ...form, apertura: e.target.value })} /></label>
                <label className="s5-campo"><span>Fecha de cierre</span>
                  <CampoFecha value={form.compromiso} min={form.apertura} onChange={(e) => setForm({ ...form, compromiso: e.target.value })} /></label>
                <div className="s5-campo ancho"><span>Atajos para el cierre</span>
                  <div className="s5-seg s5a-atajos" role="group" aria-label="Plazo">
                    {([["Hoy", 0], ["Mañana", 1], ["3 días", 3], ["1 semana", 7], ["2 semanas", 14], ["1 mes", 30]] as [string, number][]).map(([t, n]) => (
                      <button key={t} type="button" className={form.compromiso === mas(hoy, n) ? "on" : ""} onClick={() => setForm({ ...form, compromiso: mas(hoy, n) })}>{t}</button>
                    ))}
                  </div></div>
              </fieldset>
              <footer className="s5-mo-f">
                {form.id && <button type="button" className="s5-bt peligro s5a-izq" disabled={ocupado} onClick={() => borrar(form.id!)}>Eliminar</button>}
                <button type="button" className="s5-bt" disabled={ocupado} onClick={() => setForm(null)}>Cancelar</button>
                <button type="submit" className="s5-bt osc" disabled={ocupado}>{ocupado ? "Guardando…" : form.id ? "Guardar cambios" : "Abrir acción"}</button>
              </footer>
            </form>
          </div>
        );
      })()}

      {cierre && (
        <div className="s5-velo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) soltarCierre() }}
             onKeyDown={(e) => { if (e.key === "Escape" && !ocupado) soltarCierre() }}>
          <form className="s5-mo" role="dialog" aria-modal="true" aria-label="Cerrar acción" onSubmit={(e) => { e.preventDefault(); cerrar() }}>
            <CabezaVentana ojo={`${sigla(cierre.a)} · CERRAR ACCIÓN ${cierre.a.numero} · ${cierre.a.area}`.toUpperCase()} titulo="¿Qué se hizo?" cerrar={() => { if (!ocupado) soltarCierre() }} />
            <Resumen a={cierre.a} foto={cierre.a.item_id ? fotos[cierre.a.item_id] : undefined} etiqueta={etiquetaH} plazo={plazo(cierre.a)} />
            <fieldset className="s5-mo-b" style={{ border: 0 }} disabled={ocupado}>
              <label className="s5-campo ancho"><span>Lo que se hizo</span>
                <textarea value={cierre.nota} maxLength={600} autoFocus placeholder="Se retiraron las estibas y se demarcó la calle con cinta amarilla"
                          onChange={(e) => setCierre({ ...cierre, nota: e.target.value })} /></label>
              <div className="s5-campo ancho"><span>Fotos del cierre (si las hay)</span>
                <div className="s5-despues">
                  {cierre.fotos.map((f) => (
                    <figure key={f.k}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={f.url} alt="Foto del cierre" />
                      <button type="button" aria-label="Quitar esta foto" onClick={() => {
                        URL.revokeObjectURL(f.url);
                        setCierre((c) => c && { ...c, fotos: c.fotos.filter((y) => y.k !== f.k) });
                      }}>×</button>
                    </figure>
                  ))}
                  <button type="button" className="tomar" onClick={() => camara.current?.click()}>
                    <svg viewBox="0 0 24 24" aria-hidden><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                    {cierre.fotos.length ? "Otra foto" : "Tomar foto"}
                  </button>
                </div></div>
            </fieldset>
            <footer className="s5-mo-f">
              <button type="button" className="s5-bt" disabled={ocupado} onClick={soltarCierre}>Cancelar</button>
              <button type="submit" className="s5-bt osc" disabled={ocupado}>{ocupado ? "Cerrando…" : "Cerrar acción"}</button>
            </footer>
          </form>
        </div>
      )}

      {calif && (
        <div className="s5-velo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) setCalif(null) }}
             onKeyDown={(e) => { if (e.key === "Escape" && !ocupado) setCalif(null) }}>
          <form className="s5-mo" role="dialog" aria-modal="true" aria-label="Calificar el cierre" onSubmit={(e) => { e.preventDefault(); calificar() }}>
            <CabezaVentana ojo={`${sigla(calif.a)} · ACCIÓN ${calif.a.numero} · ${calif.a.area}`.toUpperCase()} titulo="¿Cómo fue el cierre?" cerrar={() => { if (!ocupado) setCalif(null) }} />
            <Resumen a={calif.a} foto={calif.a.item_id ? fotos[calif.a.item_id] : undefined} etiqueta={etiquetaH} plazo={plazo(calif.a)} />
            <div className="s5a-cierre">
              <p className="s5-ojo">CERRADA POR {(calif.a.cerrada_por_nombre ?? "—").toUpperCase()} · {calif.a.cerrada_el ? cuando(calif.a.cerrada_el).toUpperCase() : ""} · EN {dias(calif.a.dias).toUpperCase()}</p>
              <p className="nota">{calif.a.cierre_nota}</p>
              {calif.a.cierre_fotos.length > 0 && (
                <div className="fotos">
                  {calif.a.cierre_fotos.map((r) => fotosCierre[r] && (
                    <a key={r} href={fotosCierre[r]} target="_blank" rel="noreferrer" style={{ backgroundImage: `url("${fotosCierre[r]}")` }} aria-label="Ver la foto del cierre" />
                  ))}
                </div>
              )}
            </div>
            <fieldset className="s5-mo-b" style={{ border: 0 }} disabled={ocupado}>
              <div className="s5-campo ancho"><span>Calificación del cierre</span>
                <div className="s5a-calif" role="radiogroup" aria-label="Calificación">
                  {CALIFICACIONES.map((c) => (
                    <button key={c.n} type="button" role="radio" aria-checked={calif.n === c.n} className={(calif.n >= c.n ? "lleno" : "") + (calif.n === c.n ? " on" : "")}
                            onClick={() => setCalif({ ...calif, n: c.n })}>
                      <b>{c.n}</b><span>{c.t}</span>
                    </button>
                  ))}
                </div></div>
              <label className="s5-campo ancho"><span>Comentario (opcional)</span>
                <textarea value={calif.nota} maxLength={300} placeholder="Quedó bien demarcada; falta rotular la zona"
                          onChange={(e) => setCalif({ ...calif, nota: e.target.value })} /></label>
            </fieldset>
            <footer className="s5-mo-f">
              <button type="button" className="s5-bt peligro s5a-izq" disabled={ocupado} onClick={() => reabrir(calif.a)}>Reabrir</button>
              <button type="button" className="s5-bt" disabled={ocupado} onClick={() => setCalif(null)}>Cancelar</button>
              <button type="submit" className="s5-bt osc" disabled={ocupado || !calif.n}>{ocupado ? "Guardando…" : "Guardar calificación"}</button>
            </footer>
          </form>
        </div>
      )}
      <input ref={camara} type="file" accept="image/*" capture="environment" hidden onChange={tomarFoto} />
    </div>
  );
}

/* ================================================================ */

/** La calificación: cinco cuadros, los de la nota en ámbar, y la palabra. */
function Nota({ n }: { n: number }) {
  return (
    <span className="s5a-nota" title={`${n} de 5 · ${CALIFICACIONES[n - 1]?.t}`}>
      <span aria-hidden>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? "on" : ""} />)}</span>
      <b>{n}/5</b><small>{CALIFICACIONES[n - 1]?.t}</small>
    </span>
  );
}

/** Los hallazgos de un informe que todavía no tienen acción, cada uno con su botón para abrirle una. */
function Hallazgos({ lista, fotos, etiqueta, abrir }: {
  lista: Hallazgo[]; fotos: Record<string, string>; etiqueta: (h: Hallazgo) => string; abrir: (h: Hallazgo) => void;
}) {
  return (
    <ul className="s5a-hz">
      {lista.map((h) => (
        <li key={h.id}>
          <span className="foto" style={fotos[h.id] ? { backgroundImage: `url("${fotos[h.id]}")` } : undefined}>{!fotos[h.id] && "Sin foto"}</span>
          <div>
            <small>{etiqueta(h)}{h.severidad ? <i className={"sev-" + h.severidad}>{h.severidad}</i> : null}</small>
            <b>{h.observacion ?? h.pregunta}</b>
          </div>
          <button type="button" className="s5-bt" onClick={() => abrir(h)}>Abrir acción</button>
        </li>
      ))}
    </ul>
  );
}

/** Arriba de las ventanas de cerrar y calificar: qué acción es, de qué hallazgo y para cuándo. */
function Resumen({ a, foto, etiqueta, plazo }: { a: Accion5S; foto?: string; etiqueta: (h: Accion5S) => string; plazo: React.ReactNode }) {
  return (
    <div className="s5-mo-hal">
      {foto ? <a href={foto} target="_blank" rel="noreferrer" style={{ backgroundImage: `url("${foto}")` }} aria-label="Ver la foto del hallazgo" /> : <span className="nofoto">{TIPO_ACCION[a.tipo]?.c}</span>}
      <div>
        <span>{TIPO_ACCION[a.tipo]?.t}{a.hallazgo || a.pregunta ? ` · ${etiqueta(a)}` : ""} · {a.responsable_nombre ?? "—"}</span>
        <b>{a.que}</b>
        <small>Apertura {corta(a.apertura)} · cierre el {corta(a.compromiso)} · {plazo}</small>
      </div>
    </div>
  );
}

/** SEGUIMIENTO: el periodo (90 días de entrada), los indicadores, por responsable, por semana y la lista. */
function Seguimiento({ acciones, hoy, sigla, tabla }: {
  acciones: Accion5S[]; hoy: string; sigla: (a: Accion5S) => string; tabla: (l: Accion5S[], conInforme: boolean) => React.ReactNode;
}) {
  const [periodo, setPeriodo] = useState(90);
  const [quien, setQuien] = useState("");
  const [que, setQue] = useState("");
  const desde = periodo ? mas(hoy, -periodo) : "0000-00-00";
  const siglas = [...new Set(acciones.map(sigla))].sort();
  const base = acciones.filter((a) => (!quien || (a.responsable ?? "") === quien) && (!que || sigla(a) === que));
  /* En el periodo: lo que se abrió o se cerró en él, y lo que sigue abierto (lo abierto no vence por ser viejo). */
  const lista = base.filter((a) => a.apertura >= desde || (a.cerrada_el && a.cerrada_el.slice(0, 10) >= desde) || !a.cerrada_el)
    .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || a.compromiso.localeCompare(b.compromiso));
  const abiertas = lista.filter((a) => !a.cerrada_el);
  const cerradas = lista.filter((a) => a.cerrada_el && a.cerrada_el.slice(0, 10) >= desde);
  const venc = abiertas.filter((a) => a.estado === "vencida").length;
  const aTiempo = cerradas.length ? Math.round((100 * cerradas.filter((a) => a.a_tiempo).length) / cerradas.length) : null;
  const tProm = prom(cerradas.map((a) => a.dias));
  const califs = cerradas.filter((a) => a.calificacion).map((a) => a.calificacion!);
  const cProm = prom(califs);
  const porCalificar = cerradas.filter((a) => !a.calificacion).length;

  /* POR RESPONSABLE */
  const personas = useMemo(() => {
    const m = new Map<string, { id: string; nombre: string; total: number; cer: number; venc: number; dias: number[]; cal: number[] }>();
    for (const a of lista) {
      const k = a.responsable ?? "—";
      const x = m.get(k) ?? { id: k, nombre: a.responsable_nombre ?? "Sin responsable", total: 0, cer: 0, venc: 0, dias: [], cal: [] };
      x.total++;
      if (a.cerrada_el) { x.cer++; x.dias.push(a.dias) }
      if (a.estado === "vencida") x.venc++;
      if (a.calificacion) x.cal.push(a.calificacion);
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => b.venc - a.venc || b.total - a.total || a.nombre.localeCompare(b.nombre));
  }, [lista]);
  const todos = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of acciones) if (a.responsable) m.set(a.responsable, a.responsable_nombre ?? "—");
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [acciones]);

  /* POR SEMANA (o por mes, si el periodo es largo): cuántas se abrieron y cuántas se cerraron. */
  const mensual = periodo === 0 || periodo > 182;
  const cubetas = useMemo(() => {
    const clave = (f: string) => {
      if (mensual) return f.slice(0, 7);
      const d = new Date(f + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      return d.toISOString().slice(0, 10);
    };
    const ks: string[] = [];
    const ini = mensual ? mas(hoy, -334) : desde;
    for (let f = clave(ini); f <= clave(hoy);) {
      ks.push(f);
      f = mensual ? (() => { const [y, m] = f.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}` })() : mas(f, 7);
    }
    const m = new Map(ks.map((k) => [k, { k, ab: 0, ce: 0 }]));
    for (const a of base) {
      const x = m.get(clave(a.apertura)); if (x) x.ab++;
      if (a.cerrada_el) { const y = m.get(clave(a.cerrada_el.slice(0, 10))); if (y) y.ce++ }
    }
    return [...m.values()];
  }, [base, desde, hoy, mensual]);
  const tope = Math.max(1, ...cubetas.flatMap((c) => [c.ab, c.ce]));
  const etiq = (k: string) => mensual
    ? new Date(k + "-15T12:00:00").toLocaleDateString("es-CO", { month: "short" }).replace(/\./g, "")
    : `S${semanaIso(k)}`;

  return (<>
    <div className="s5a-filtros">
      <div className="s5-seg" role="group" aria-label="Periodo">
        {PERIODOS.map(([n, t]) => <button key={n} type="button" className={periodo === n ? "on" : ""} onClick={() => setPeriodo(n)}>{t}</button>)}
      </div>
      <div className="s5-campo"><span>Responsable</span>
        <Selector valor={quien} onCambiar={setQuien} ariaLabel="Responsable"
                  opciones={[{ valor: "", etiqueta: "Todos" }, ...todos.map(([id, n]) => ({ valor: id, etiqueta: n }))]} /></div>
      {siglas.length > 1 && (
        <div className="s5-campo"><span>Evaluación</span>
          <Selector valor={que} onCambiar={setQue} ariaLabel="Evaluación" opciones={[{ valor: "", etiqueta: "Todas" }, ...siglas.map((s) => ({ valor: s, etiqueta: s }))]} /></div>
      )}
    </div>

    {lista.length === 0 ? <p className="s5-vacio">No hay acciones en este periodo{quien || que ? " con ese filtro" : ""}.</p> : (<>
      <section className="s5a-kpis" aria-label="Indicadores">
        <div className={venc ? "bajo" : ""}><span>Abiertas</span><b>{abiertas.length}</b><small>{venc ? `${venc} vencida${venc === 1 ? "" : "s"}` : "ninguna vencida"}</small></div>
        <div><span>Cerradas</span><b>{cerradas.length}</b><small>en {PERIODOS.find((p) => p[0] === periodo)?.[1].toLowerCase()}</small></div>
        <div className={aTiempo != null && aTiempo < 80 ? "bajo" : ""}><span>A tiempo</span><b>{aTiempo == null ? "—" : aTiempo}<i>{aTiempo == null ? "" : " %"}</i></b><small>cerradas antes de su fecha</small></div>
        <div><span>Tiempo prom. de cierre</span><b>{tProm == null ? "—" : nf1.format(tProm)}<i>{tProm == null ? "" : " días"}</i></b><small>de la apertura al cierre</small></div>
        <div><span>Calificación prom.</span><b>{cProm == null ? "—" : nf1.format(cProm)}<i>{cProm == null ? "" : " / 5"}</i></b><small>{cProm == null ? "sin calificar" : CALIFICACIONES[Math.round(cProm) - 1]?.t}</small></div>
        <div className={porCalificar ? "pend" : ""}><span>Por calificar</span><b>{porCalificar}</b><small>cerradas sin nota</small></div>
      </section>

      <div className="s5a-graf">
        <section className="s5-card" aria-label="Por responsable">
          <header><h2>Por responsable</h2><p>Cuántas tiene, qué parte cerró, cuánto se demora y cómo le califican.</p></header>
          <ul className="s5a-personas">
            {personas.map((p) => {
              const pc = p.total ? Math.round((100 * p.cer) / p.total) : 0;
              const t = prom(p.dias), c = prom(p.cal);
              return (
                <li key={p.id}>
                  <b className="nom">{p.nombre}</b>
                  <span className="bar" aria-label={`${pc} % cerradas`}><i style={{ width: `${pc}%` }} /><em>{pc} %</em></span>
                  <span className="cif"><b>{p.cer}</b>/{p.total}{p.venc ? <i className="mal"> · {p.venc} venc.</i> : null}</span>
                  <span className="cif">{t == null ? "—" : `${nf1.format(t)} d`}</span>
                  <span className="cif">{c == null ? "—" : `${nf1.format(c)}/5`}</span>
                </li>
              );
            })}
          </ul>
          <p className="s5a-leyenda"><span>% cerradas</span><span>cerradas / total</span><span>tiempo prom.</span><span>calificación</span></p>
        </section>
        <section className="s5-card" aria-label={mensual ? "Por mes" : "Por semana"}>
          <header><h2>{mensual ? "Por mes" : "Por semana"}</h2><p>Acciones abiertas y cerradas en cada {mensual ? "mes" : "semana"}.</p></header>
          <div className="s5a-cols" style={{ gridTemplateColumns: `repeat(${cubetas.length}, minmax(0, 1fr))` }}>
            {cubetas.map((c) => (
              <div key={c.k} className="col" title={`${etiq(c.k)}: ${c.ab} abiertas · ${c.ce} cerradas`}>
                <div className="par">
                  <span className="ab" style={{ height: `${(100 * c.ab) / tope}%` }}>{c.ab ? <em>{c.ab}</em> : null}</span>
                  <span className="ce" style={{ height: `${(100 * c.ce) / tope}%` }}>{c.ce ? <em>{c.ce}</em> : null}</span>
                </div>
                <small>{etiq(c.k)}</small>
              </div>
            ))}
          </div>
          <p className="s5a-leyenda"><span className="ab">Abiertas</span><span className="ce">Cerradas</span></p>
        </section>
      </div>

      <section className="s5-card" aria-label="Todas las acciones del periodo">
        <header><h2>Acciones</h2><p>Lo que se abrió o se cerró en el periodo, y todo lo que sigue abierto.</p></header>
        {tabla(lista, true)}
      </section>
    </>)}
  </>);
}
