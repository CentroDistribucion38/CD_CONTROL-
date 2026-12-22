"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { sellar } from "@/lib/evidencia";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import { usePedirTexto } from "@/components/PedirTexto";
import {
  ETAPAS_5W, MAX_PORQUES, MIN_PORQUES, PASOS, RESULTADO, diaCorto, esSuInterventor, horaCorta, vencida,
  type Accion, type Analisis, type Cambio, type Evidencia, type Falla, type Kpi, type Ocurrencia, type RolOc,
} from "@/modulos/ocurrencias/tipos";
import { anularOcurrencia, borrarAccion, evidencias5w, guardar5w, investigarDespues, relevo, vistoBueno } from "../actions";
import { Estrellas } from "../comunes";
import { FormAccion } from "../FormAccion";

export function Investigacion({ hoy, o, a, acciones, cambios, firmas, falla, area, usuarios, reuniones, misRoles, yo, puede, manda, kpis }: {
  hoy: string; o: Ocurrencia; a: Analisis | null; acciones: Accion[]; cambios: Cambio[]; firmas: Record<string, string>;
  falla: Falla | null; area: string | null; usuarios: { id: string; nombre: string }[]; reuniones: string[];
  misRoles: RolOc[]; yo: { id: string; nombre: string } | null; puede: boolean; manda: boolean;
  kpis: Kpi[];
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, confirmar] = useConfirmar();
  const [pedirTexto, pidiendo] = usePedirTexto();
  const [ocupado, iniciar] = useTransition();

  const tiene = (r: RolOc) => misRoles.includes(r);
  /* EL INTERVENTOR ABI DE ESTA OCURRENCIA: el asignado a su KPI; sin asignar, cualquiera con el rol. */
  const kpi = o.kpi_id ? kpis.find((k) => k.id === o.kpi_id) ?? null : null;
  const nomInterventor = kpi?.interventor_id ? usuarios.find((u) => u.id === kpi.interventor_id)?.nombre ?? "el interventor asignado" : null;
  const esInterv = esSuInterventor(o.kpi_id ?? null, kpis, yo?.id ?? null, misRoles, manda);
  const paso = a?.paso ?? 0;
  const escribe = !!a && puede && paso === 1 && tiene("lider");

  const [etapa, setEtapa] = useState(Math.min(5, Math.max(1, a?.etapa ?? 1)));
  const [problema, setProblema] = useState(a?.problema ?? "");
  const [porques, setPorques] = useState<string[]>(() => {
    const p = [...(a?.porques ?? [])];
    while (p.length < MIN_PORQUES) p.push("");
    return p;
  });
  const [causa, setCausa] = useState(a?.causa_raiz ?? "");
  const [estrellas, setEstrellas] = useState<number | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [editAcc, setEditAcc] = useState<Accion | null>(null);
  const archivo = useRef<HTMLInputElement>(null);

  const preventivas = acciones.filter((x) => x.tipo === "preventiva" && x.estado !== "cancelada");
  const llenos = porques.filter((x) => x.trim()).length;
  const sucio = !!a && (problema !== a.problema || causa !== a.causa_raiz || JSON.stringify(porques.filter((x) => x.trim())) !== JSON.stringify(a.porques.filter((x) => x.trim())));
  const completa = (n: number) =>
    n === 1 ? problema.trim().length > 0
    : n === 2 ? llenos >= MIN_PORQUES
    : n === 3 ? causa.trim().length > 0
    : n === 4 ? (a?.evidencias.length ?? 0) > 0
    : preventivas.length > 0;

  function correr(f: () => Promise<{ error?: string }>, bien?: string, luego?: () => void) {
    iniciar(async () => {
      const r = await f();
      if (r.error) { avisar.mal(r.error); return }
      if (bien) avisar.bien(bien);
      luego?.();
      router.refresh();
    });
  }
  const guardarTexto = (siguiente?: number) => correr(
    () => guardar5w({ id: o.id, problema, porques, causa_raiz: causa, etapa: siguiente ?? etapa }),
    siguiente ? undefined : "Borrador guardado",
    () => { if (siguiente) { setEtapa(siguiente); window.scrollTo({ top: 0, behavior: "smooth" }) } },
  );

  async function enviar() {
    if (llenos < MIN_PORQUES) { avisar.mal(`Faltan porqués: van ${llenos} de al menos ${MIN_PORQUES}.`); setEtapa(2); return }
    if (!causa.trim()) { avisar.mal("Falta la causa raíz."); setEtapa(3); return }
    if (!preventivas.length) { avisar.mal("Falta al menos una acción preventiva."); setEtapa(5); return }
    if (!(await pedir({ titulo: "¿Enviar al Coordinador OL?", dice: <>El 5W queda en revisión. Si hay que corregir algo, te lo devuelven con la nota.</>, confirmar: "Enviar" }))) return;
    iniciar(async () => {
      if (sucio) {
        const g = await guardar5w({ id: o.id, problema, porques, causa_raiz: causa, etapa: 5 });
        if (g.error) { avisar.mal(g.error); return }
      }
      const r = await relevo({ id: o.id, que: "enviar" });
      if (r.error) { avisar.mal(r.error); return }
      avisar.bien("Enviado al Coordinador OL");
      router.refresh();
    });
  }

  async function conNota(que: "devolver" | "reversar") {
    const nota = await pedirTexto({
      titulo: que === "devolver" ? "Devolver al Líder OL" : "Reversar el 5W",
      dice: "Escribe qué hay que corregir. El Líder OL lo ve arriba del 5W.",
      rotulo: "Qué hay que corregir", largo: true, minimo: 5, confirmar: que === "devolver" ? "Devolver" : "Reversar",
    });
    if (!nota) return;
    correr(() => relevo({ id: o.id, que, nota }), que === "devolver" ? "Devuelto al Líder OL" : "Reversado al Líder OL");
  }

  async function subir(e: React.ChangeEvent<HTMLInputElement>) {
    const fs = Array.from(e.target.files ?? []); e.target.value = "";
    if (!fs.length || !a) return;
    setSubiendo(true);
    try {
      const sb = createClient();
      const nuevas: Evidencia[] = [];
      for (const f of fs.slice(0, 10)) {
        const esPdf = f.type === "application/pdf";
        const blob = esPdf ? f : (await sellar(f, { titulo: o.codigo, ubi: null, direccion: "", etiqueta: "5W" })).blob;
        const ruta = `${o.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${esPdf ? "pdf" : "jpg"}`;
        const { error } = await sb.storage.from("ocurrencias").upload(ruta, blob, { contentType: esPdf ? "application/pdf" : "image/jpeg" });
        if (error) throw new Error(error.message);
        nuevas.push({ ruta, nombre: f.name.slice(0, 120), tipo: esPdf ? "pdf" : "foto", bytes: blob.size, en: new Date().toISOString() });
      }
      const r = await evidencias5w(o.id, [...a.evidencias, ...nuevas]);
      if (r.error) throw new Error(r.error);
      avisar.bien(nuevas.length === 1 ? "Evidencia cargada" : `${nuevas.length} evidencias cargadas`);
      router.refresh();
    } catch (err) {
      avisar.mal(err instanceof Error ? err.message : "No se pudo cargar la evidencia.");
    } finally { setSubiendo(false) }
  }
  async function quitarEv(ruta: string) {
    if (!a || !(await pedir({ titulo: "¿Quitar esta evidencia?", confirmar: "Quitar", peligro: true }))) return;
    correr(async () => {
      const r = await evidencias5w(o.id, a.evidencias.filter((x) => x.ruta !== ruta));
      if (!r.error) await createClient().storage.from("ocurrencias").remove([ruta]);
      return r;
    }, "Evidencia quitada");
  }

  const cabeza = (
    <section className="cabeza">
      <div>
        <p className="ojo">OCURRENCIA {o.codigo} · {diaCorto(o.fecha)}{o.turno ? ` · ${/^turno\b/i.test(o.turno) ? o.turno.toUpperCase() : `TURNO ${o.turno}`}` : ""}</p>
        <h1>{falla?.fallo ?? o.falla_nueva ?? "Ocurrencia"}</h1>
        <p className="sub">{[area, o.proceso, o.equipo].filter(Boolean).join(" · ")}{falla?.causa ? ` · causa: ${falla.causa}` : ""}</p>
      </div>
      <div className="oc-acc">
        <span className={"oc-tag " + (o.etapa === "cerrada" ? "bien" : o.etapa === "anulada" ? "gris" : "amb")}>
          {o.etapa === "cerrada" ? "Cerrada" : o.etapa === "anulada" ? "Anulada" : o.etapa === "abierta" ? "Visto bueno ABI" : "En investigación"}
        </span>
        <Link href="/ocurrencias" className="oc-bt plano">Volver</Link>
      </div>
    </section>
  );

  const resumen = (
    <section className="oc-panel">
      <dl className="oc-dl">
        <div className="ancho"><dt>Qué pasó</dt><dd>{o.descripcion}</dd></div>
        <div><dt>Plan de reacción</dt><dd>{o.resultado ? <span className={"oc-tag " + (o.resultado === "funciono" ? "bien" : o.resultado === "ajustar" ? "amb" : "mal")}>{RESULTADO[o.resultado]}</span> : "—"}</dd></div>
        <div><dt>KPI</dt><dd>{kpi ? `${kpi.codigo} · ${kpi.nombre}` : "—"}<br /><small style={{ fontWeight: 400 }}>Interventor ABI: {nomInterventor ?? "cualquiera con el rol"}</small></dd></div>
        <div><dt>Registró</dt><dd>{o.creado_nombre ?? "—"}<br /><small style={{ fontWeight: 400 }}>{diaCorto(o.creado_en)} {horaCorta(o.creado_en)}</small></dd></div>
        {o.cerrado_en && <div><dt>Cerrada</dt><dd>{diaCorto(o.cerrado_en)} {horaCorta(o.cerrado_en)}</dd></div>}
        {o.anulado_motivo && <div className="ancho"><dt>Anulada</dt><dd>{o.anulado_motivo}</dd></div>}
      </dl>
      {o.plan_aplicado && o.plan_aplicado.length > 0 && (
        <details className="oc-mas-info" style={{ marginTop: 12 }}>
          <summary>Plan de reacción aplicado{o.plan_version ? ` · versión ${o.plan_version}` : ""}</summary>
          <div><ol className="oc-plan">{o.plan_aplicado.map((x, i) => <li key={i}>{x}</li>)}</ol></div>
        </details>
      )}
      {cambios.map((c) => (
        <p key={c.id} className={"oc-aviso" + (c.estado === "aprobado" ? " bien" : "")} style={{ marginTop: 10 }}>
          {c.tipo === "nueva" ? "Propuesta de falla nueva" : "Propuesta de ajuste al plan"}:{" "}
          <b>{c.estado === "pendiente" ? "por aprobar" : c.estado === "aprobado" ? `aprobada por ${c.revisado_nombre ?? "—"}` : `no aprobada por ${c.revisado_nombre ?? "—"}`}</b>
          {c.nota_revision ? ` · ${c.nota_revision}` : ""}
        </p>
      ))}
    </section>
  );

  /* SIN 5W: la ocurrencia se finalizó con el plan de reacción. */
  if (!a) {
    return (
      <div className="fe oc">
        {avisos}{confirmar}{pidiendo}
        {cabeza}
        {resumen}
        {o.etapa === "abierta" && (
          <p className="oc-aviso">El plan de reacción funcionó. Espera el <b>visto bueno del Interventor ABI</b>{nomInterventor ? <> (<b>{nomInterventor}</b>)</> : ""}: lo cierra, o la manda a investigar si hay que mejorar el plan.</p>
        )}
        {o.etapa === "abierta" && puede && esInterv && (
          <div className="oc-barra">
            <small>Te toca el visto bueno</small>
            <div className="der">
              <button type="button" className="oc-bt mal" disabled={ocupado} onClick={async () => {
                const m = await pedirTexto({ titulo: `Mandar ${o.codigo} a investigar`, dice: "Se abre el 5W y queda en manos de quien registró la ocurrencia.", rotulo: "Qué hay que mejorar", minimo: 5, confirmar: "Mandar a investigar" });
                if (m) correr(() => vistoBueno({ id: o.id, que: "investigar", nota: m }), "Quedó abierta para investigar");
              }}>Mandar a investigar</button>
              <button type="button" className="oc-bt pri" disabled={ocupado} onClick={async () => {
                if (await pedir({ titulo: `¿Cerrar ${o.codigo}?`, dice: "El plan de reacción funcionó: la ocurrencia queda cerrada con tu visto bueno.", confirmar: "Dar visto bueno y cerrar" }))
                  correr(() => vistoBueno({ id: o.id, que: "cerrar" }), "Ocurrencia cerrada");
              }}>Dar visto bueno y cerrar</button>
            </div>
          </div>
        )}
        {o.etapa === "cerrada" && (
          <p className="oc-aviso">Se cerró sin investigar. {puede && "Si la falla se repite o quieres llegar a la causa raíz, ábrele el 5W."}</p>
        )}
        {puede && o.etapa === "cerrada" && (
          <div className="oc-barra">
            <small>Ocurrencia sin 5W</small>
            <div className="der">
              <button type="button" className="oc-bt mal" disabled={ocupado} onClick={async () => {
                const m = await pedirTexto({ titulo: `Anular ${o.codigo}`, dice: "La ocurrencia queda anulada con su motivo; no cuenta en las tendencias.", rotulo: "Motivo", minimo: 4, confirmar: "Anular", peligro: true });
                if (m) correr(() => anularOcurrencia(o.id, m), "Ocurrencia anulada");
              }}>Anular</button>
              <button type="button" className="oc-bt pri" disabled={ocupado} onClick={() => correr(() => investigarDespues(o.id), "Se abrió el 5W")}>Investigar con 5W</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const estacion = PASOS.find((x) => x.n === paso);
  const leToca = estacion?.rol ? `Le toca al ${estacion.quien}${paso === 3 && nomInterventor ? ` (${nomInterventor})` : ""}` : "";
  const devuelto = paso === 1 && a.revision;

  return (
    <div className="fe oc">
      {avisos}{confirmar}{pidiendo}
      {cabeza}

      {/* EL RELEVO: quién lo tiene ahora. */}
      <section className="oc-relevo" aria-label="Relevo del 5W">
        {PASOS.map((x) => {
          const ult = [...a.relevos].reverse().find((r) => r.a === x.n + 1 || (x.n === 4 && r.a === 5));
          return (
            <div key={x.n} className={paso === 5 || x.n < paso ? "hecho" : x.n === paso ? "aqui" : ""}>
              <span>{x.n === 5 ? "Fin" : `Paso ${x.n}`}</span>
              <b>{x.quien}</b>
              <small>{x.n < paso && ult?.nombre ? `${ult.nombre} · ${diaCorto(ult.en)}` : x.que}</small>
            </div>
          );
        })}
      </section>

      {devuelto && <p className="oc-aviso" role="status"><b>Volvió con esta nota:</b> {a.revision}</p>}
      {a.calificacion != null && (
        <p className="oc-aviso bien" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Estrellas n={a.calificacion} tam="ver" /> Calificado {a.calificacion}/5 por {a.calificado_nombre ?? "el Interventor ABI"}
        </p>
      )}

      {/* LAS ETAPAS DEL 5W. */}
      <nav className="oc-pasos" style={{ ["--n" as string]: 5 }} aria-label="Etapas del 5W">
        {ETAPAS_5W.map((e) => (
          <button key={e.n} type="button" className={e.n === etapa ? "aqui" : completa(e.n) ? "hecho" : ""} onClick={() => setEtapa(e.n)}
                  aria-current={e.n === etapa ? "step" : undefined}>
            <span className="n">{completa(e.n) && e.n !== etapa ? "✓" : e.n}</span>
            <span className="t"><b>{e.nombre}</b><small>{completa(e.n) ? "Etapa finalizada" : e.n === etapa ? "Etapa iniciada" : "No iniciada"}</small></span>
          </button>
        ))}
      </nav>

      {etapa === 1 && (
        <>
          {resumen}
          <section className="oc-panel">
            <header><h2>Apertura</h2><small>Qué pasó, dónde y cuándo, con datos.</small></header>
            {escribe
              ? <label className="oc-campo"><span className="sr">Apertura</span>
                  <textarea value={problema} onChange={(e) => setProblema(e.target.value)} maxLength={1500} style={{ minHeight: 120 }} />
                  <small className="cuenta">{problema.length}/1500</small></label>
              : <p className="oc-solo">{a.problema || "—"}</p>}
          </section>
        </>
      )}

      {etapa === 2 && (
        <section className="oc-panel">
          <header><h2>Análisis · 5 porqués</h2><small>Con {MIN_PORQUES} suele bastar; si no se llega a la causa, agrega hasta {MAX_PORQUES}.</small></header>
          <ol className="oc-porques">
            {porques.map((p, i) => (
              <li key={i}>
                <span className="n"><small>POR</small>{i + 1}</span>
                <div>
                  <p className="pre">{i === 0 ? `¿Por qué pasó? ${problema ? "— " + problema.slice(0, 140) + (problema.length > 140 ? "…" : "") : ""}` : `¿Por qué ${(porques[i - 1] || "…").replace(/[.\s]+$/, "").slice(0, 140)}?`}</p>
                  {escribe
                    ? <textarea value={p} aria-label={`Porqué ${i + 1}`} disabled={i > 0 && !porques[i - 1].trim()}
                                onChange={(e) => setPorques((x) => x.map((y, k) => (k === i ? e.target.value : y)))} maxLength={800} />
                    : <p className="oc-solo">{p || "—"}</p>}
                </div>
                {escribe && i >= MIN_PORQUES && i === porques.length - 1
                  ? <button type="button" className="oc-bt chico plano" onClick={() => setPorques((x) => x.slice(0, -1))} aria-label="Quitar este porqué">Quitar</button>
                  : <span />}
              </li>
            ))}
          </ol>
          {escribe && porques.length < MAX_PORQUES && (
            <p style={{ margin: "14px 0 0" }}>
              <button type="button" className="oc-mas" disabled={!porques[porques.length - 1].trim()} onClick={() => setPorques((x) => [...x, ""])}>
                + Agregar porqué {porques.length + 1}
              </button>
            </p>
          )}
        </section>
      )}

      {etapa === 3 && (
        <section className="oc-panel">
          <header><h2>Causa raíz</h2><small>A dónde llevan los porqués. Es lo que atacan las acciones preventivas.</small></header>
          {escribe ? (
            <>
              <label className="oc-campo"><span className="sr">Causa raíz</span>
                <textarea value={causa} onChange={(e) => setCausa(e.target.value)} maxLength={1500} style={{ minHeight: 110 }} />
                <small className="cuenta">{causa.length}/1500</small></label>
              {llenos > 0 && !causa.trim() && (
                <button type="button" className="oc-link" onClick={() => setCausa(porques.filter((x) => x.trim()).slice(-1)[0] ?? "")}>Usar el último porqué como causa raíz</button>
              )}
            </>
          ) : <p className="oc-solo">{a.causa_raiz || "—"}</p>}
        </section>
      )}

      {etapa === 4 && (
        <section className="oc-panel">
          <header><h2>Evidencias</h2><small>Fotos o PDF que soportan el análisis (opcional, pero ayuda en la revisión).</small></header>
          <div className="oc-fotos">
            {a.evidencias.map((ev) => (
              <div key={ev.ruta} className="oc-foto">
                {ev.tipo === "pdf" ? <span className="pdf">PDF<br /><small style={{ fontWeight: 400, color: "var(--fe-gris)" }}>{ev.nombre}</small></span>
                  : firmas[ev.ruta] ? <img src={firmas[ev.ruta]} alt={ev.nombre} /> : <span className="pdf">Foto</span>}
                {firmas[ev.ruta] && <a href={firmas[ev.ruta]} target="_blank" rel="noreferrer" aria-label={`Abrir ${ev.nombre}`} />}
                {(escribe || (paso === 4 && tiene("lider") && puede)) && <button type="button" aria-label="Quitar" onClick={() => quitarEv(ev.ruta)}>×</button>}
              </div>
            ))}
            {(escribe || (paso === 4 && tiene("lider") && puede)) && (
              <button type="button" className="oc-subir" onClick={() => archivo.current?.click()} disabled={subiendo}>
                {subiendo ? "Cargando…" : <>+ Foto o PDF<small style={{ fontWeight: 400, color: "var(--fe-gris)" }}>cámara o archivo</small></>}
              </button>
            )}
          </div>
          {!a.evidencias.length && !escribe && <p className="oc-nota">Sin evidencias.</p>}
          <input ref={archivo} type="file" accept="image/*,application/pdf" multiple hidden onChange={subir} />
        </section>
      )}

      {etapa === 5 && (
        <section className="oc-panel">
          <header><h2>Acciones preventivas</h2><small>Defina acciones preventivas para evitar la recurrencia del problema.</small></header>
          {preventivas.length > 0 && (
            <div className="oc-tabla-caja" style={{ marginBottom: 16 }}>
              <table className="oc-tabla">
                <thead><tr><th>Acción</th><th>Responsable</th><th className="ocultar-cel">Reunión</th><th>Plazo</th><th>Estado</th><th /></tr></thead>
                <tbody>
                  {preventivas.map((x) => (
                    <tr key={x.id}>
                      <td>{x.accion}</td><td>{x.responsable}</td><td className="ocultar-cel">{x.reunion ?? "—"}</td>
                      <td style={{ color: vencida(x, hoy) ? "var(--oc-mal)" : undefined, whiteSpace: "nowrap" }}>{diaCorto(x.fecha_limite)}</td>
                      <td><span className={"oc-tag " + (x.estado === "hecha" ? "bien" : vencida(x, hoy) ? "mal" : "gris")}>{x.estado === "hecha" ? "Hecha" : vencida(x, hoy) ? "Vencida" : "Abierta"}</span></td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {escribe && <>
                          <button type="button" className="oc-link" onClick={() => setEditAcc(x)}>Editar</button>{" · "}
                          <button type="button" className="oc-link" onClick={async () => {
                            if (await pedir({ titulo: "¿Quitar esta acción?", dice: x.accion, confirmar: "Quitar", peligro: true })) correr(() => borrarAccion(x.id), "Acción quitada");
                          }}>Quitar</button>
                        </>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {escribe
            ? <FormAccion ocurrenciaId={o.id} usuarios={usuarios} reuniones={reuniones} hoy={hoy} alGuardar={(m) => { avisar.bien(m); router.refresh() }} />
            : !preventivas.length && <p className="oc-nota">Sin acciones preventivas todavía.</p>}
          {!escribe && preventivas.length > 0 && <p className="oc-nota">Su avance se sigue en <Link className="oc-link" href="/ocurrencias/acciones">Acciones</Link>.</p>}
        </section>
      )}

      {a.relevos.length > 0 && (
        <details className="oc-mas-info">
          <summary>Historial del 5W ({a.relevos.length})</summary>
          <div>
            <ol className="oc-hist">
              {[...a.relevos].reverse().map((r, i) => (
                <li key={i}><time>{diaCorto(r.en)} {horaCorta(r.en)}</time>
                  <div><b>{r.nombre ?? "—"}</b> · {r.que}{r.nota && <p>{r.nota}</p>}</div></li>
              ))}
            </ol>
          </div>
        </details>
      )}

      {/* LA BARRA DE ABAJO: lo que le toca a quien mira, según la estación. */}
      {o.etapa !== "anulada" && (
        <div className="oc-barra">
          <small>{paso === 5 ? "5W cerrado" : leToca}{sucio ? " · tienes cambios sin guardar" : ""}</small>
          <div className="der">
            {escribe && (
              <>
                <button type="button" className="oc-bt" disabled={ocupado || !sucio} onClick={() => guardarTexto()}>Guardar borrador</button>
                {etapa < 5
                  ? <button type="button" className="oc-bt pri" disabled={ocupado} onClick={() => (sucio ? guardarTexto(etapa + 1) : setEtapa(etapa + 1))}>Guardar y continuar</button>
                  : <button type="button" className="oc-bt pri" disabled={ocupado} onClick={enviar}>Enviar al Coordinador OL</button>}
              </>
            )}
            {puede && paso === 2 && tiene("coordinador") && (
              <>
                <button type="button" className="oc-bt mal" disabled={ocupado} onClick={() => conNota("devolver")}>Devolver al Líder</button>
                <button type="button" className="oc-bt pri" disabled={ocupado} onClick={() => correr(() => relevo({ id: o.id, que: "aprobar" }), "Pasó al Interventor ABI")}>Aprobar y pasar a ABI</button>
              </>
            )}
            {puede && paso === 3 && esInterv && (
              <>
                <Estrellas n={estrellas} alCambiar={setEstrellas} />
                <button type="button" className="oc-bt mal" disabled={ocupado} onClick={() => conNota("reversar")}>Reversar</button>
                <button type="button" className="oc-bt pri" disabled={ocupado || !estrellas} onClick={() => correr(() => relevo({ id: o.id, que: "validar", calificacion: estrellas ?? 0 }), "5W validado")}>Validar y calificar</button>
              </>
            )}
            {puede && paso === 4 && tiene("lider") && (
              <button type="button" className="oc-bt pri" disabled={ocupado} onClick={async () => {
                if (await pedir({ titulo: `¿Cerrar ${o.codigo}?`, dice: <>El 5W queda cerrado. Las acciones siguen en <b>Acciones</b> hasta que se cumplan.</>, confirmar: "Cerrar ocurrencia" }))
                  correr(() => relevo({ id: o.id, que: "cerrar" }), "Ocurrencia cerrada");
              }}>Cerrar ocurrencia</button>
            )}
            {manda && paso < 5 && (
              <button type="button" className="oc-bt plano chico" disabled={ocupado} onClick={async () => {
                const m = await pedirTexto({ titulo: `Anular ${o.codigo}`, dice: "La ocurrencia queda anulada con su motivo; no cuenta en las tendencias.", rotulo: "Motivo", minimo: 4, confirmar: "Anular", peligro: true });
                if (m) correr(() => anularOcurrencia(o.id, m), "Ocurrencia anulada");
              }}>Anular</button>
            )}
          </div>
        </div>
      )}

      {editAcc && (
        <div className="cf-velo" role="dialog" aria-modal="true" aria-label="Editar acción" onClick={(e) => { if (e.target === e.currentTarget) setEditAcc(null) }}>
          <div className="cf-caja oc-ventana">
            <h2>Editar acción</h2>
            <FormAccion ocurrenciaId={o.id} inicial={editAcc} usuarios={usuarios} reuniones={reuniones} hoy={hoy}
                        alCancelar={() => setEditAcc(null)} alGuardar={(m) => { avisar.bien(m); setEditAcc(null); router.refresh() }} />
          </div>
        </div>
      )}
    </div>
  );
}
