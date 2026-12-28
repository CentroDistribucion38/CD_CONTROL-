"use client";

/**
 * 5S · INSPECCIONAR — la auditoría de un área, punto por punto, con el marcador en vivo.
 *
 * Lo que cambia frente al de INOVA (y por qué):
 *   · CADA PUNTO SE RESPONDE. Allá todo arrancaba en N/A, y un punto que nadie miró contaba como «no aplica»: el
 *     porcentaje salía bueno sin haber revisado. Aquí arranca vacío y no se guarda hasta que esté todo.
 *   · EL PUNTO ES DE UNA S. El marcador da el % de cada S: «la 3S (Limpiar) está en 60 %» dice qué hacer;
 *     «82 %» a secas no.
 *   · NO CUMPLE PIDE QUÉ SE ENCONTRÓ (y su severidad). Un hallazgo sin descripción no se puede cerrar.
 *   · LA FOTO SE TOMA CON LA CÁMARA y queda sellada con fecha y hora; sube al almacenamiento, no a la base. Va AL
 *     FINAL, por módulo (Módulo 01, 02…; sin módulos, una del recorrido) y es opcional: no una por punto.
 *   · EL AUDITOR sale como quien entró y el responsable sale del área; tocando cualquiera de los dos se abre la
 *     lista para escoger otra persona (la de responsables de 5S).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import { sellar, type Foto } from "@/lib/evidencia";
import { FirmaPad } from "@/components/FirmaPad";
import "./fotos-fin.css";
import "./modulo-a-modulo.css";
import {
  FORMATO_5S, SEVERIDADES, checklistDe, cumplimiento, pct, semanaIso, hoyCo,
  type Area5S, type Formato5S, type Punto5S, type Zona5S, type Responsable5S, type UsuarioApp, type Resultado, type Severidad,
} from "@/modulos/cinco-s/cinco-s";

import { type OpcionSel } from "@/components/Selector";
/* `detalle`: en un «No cumple», si se abrió «+ detalle» (severidad, zona y nota). Sin abrirlo queda en Media y basta. */
type Resp = { resultado: Resultado | null; severidad: Severidad; observacion: string; conNota: boolean; detalle: boolean; zona: string; fotos: (Foto & { k: number })[]; mods: string[] };
const VACIA: Resp = { resultado: null, severidad: "media", observacion: "", conNota: false, detalle: false, zona: "", fotos: [], mods: [] };
const SEV_N: Record<Severidad, number> = { baja: 0, media: 1, alta: 2 };
const RECORDAR = "s5-area";
const RECORDAR_F = "s5-formato";
/* La calle como la escribe el maestro de ubicaciones: sin tildes y en mayúsculas («BAHÍA» = «BAHIA»). */
const normCalle = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
/* Una auditoría del cronograma que falta por hacer (de v_s5_cronograma). */
type Prog = { id: string; area_id: string; area: string; auditor_id: string | null; auditor: string | null; desde: string; hasta: string; estado: string; formato_id: string | null };
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const diaCorto = (f: string) => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1]}`;
const rangoProg = (p: Prog) => (p.desde === p.hasta ? diaCorto(p.desde)
  : p.desde.slice(0, 7) === p.hasta.slice(0, 7) ? `${Number(p.desde.slice(8, 10))}–${diaCorto(p.hasta)}` : `${diaCorto(p.desde)} – ${diaCorto(p.hasta)}`);

export function Inspeccionar({ areas, responsables, usuarios = [], puntos, zonas = [], formatos = [FORMATO_5S], metaGeneral, auditor, auditorCargo = null, puedeEditar }: {
  areas: Area5S[]; responsables: Responsable5S[]; usuarios?: UsuarioApp[]; puntos: Punto5S[]; zonas?: Zona5S[]; formatos?: Formato5S[]; metaGeneral: number; auditor: string; auditorCargo?: string | null; puedeEditar: boolean;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const activas = areas.filter((a) => a.activa);
  const [areaId, setAreaId] = useState<string>("");
  /* QUÉ SE EVALÚA: 5S, PTL… (se escoge arriba; cada formato trae su checklist y sus secciones). */
  const formatosAct = formatos.filter((f) => f.activo);
  const [formatoId, setFormatoId] = useState<string>(formatosAct[0]?.id ?? "");
  const [fecha, setFecha] = useState(hoyCo());
  const [nota, setNota] = useState("");
  const [resp, setResp] = useState<Record<string, Resp>>({});
  const [guardando, setGuardando] = useState(false);
  const [hecha, setHecha] = useState<{ id: string; area: string; pct: number; meta: number } | null>(null);
  const [verFaltas, setVerFaltas] = useState(false);
  /* LA FIRMA DEL AUDITOR: al tocar Guardar (con todo respondido) se abre el recuadro y se firma en la pantalla. */
  const [pideFirma, setPideFirma] = useState(false);
  const camara = useRef<HTMLInputElement>(null);
  const fotoPara = useRef<string | null>(null);
  /* LAS FOTOS DEL FINAL, por módulo («» = del recorrido, cuando la calle no tiene módulos). */
  const [fotosMod, setFotosMod] = useState<Record<string, (Foto & { k: number })[]>>({});
  const soltarFotos = () => {
    for (const x of Object.values(resp)) for (const f of x.fotos) URL.revokeObjectURL(f.url);
    setFotosMod((m) => { for (const l of Object.values(m)) for (const f of l) URL.revokeObjectURL(f.url); return {} });
  };
  const contador = useRef(1);

  /* EL ÁREA DE LA ÚLTIMA VEZ: quien audita casi siempre vuelve a la misma. */
  useEffect(() => {
    let a = "";
    try { a = localStorage.getItem(RECORDAR) ?? "" } catch { /* sin almacenamiento */ }
    setAreaId(activas.some((x) => x.id === a) ? a : activas[0]?.id ?? "");
    let fm = "";
    try { fm = localStorage.getItem(RECORDAR_F) ?? "" } catch { /* sin almacenamiento */ }
    if (formatosAct.some((x) => x.id === fm)) setFormatoId(fm);
    /* Desde el Cronograma («Inspeccionar» de una programada) llega ?prog=<id>: se abre esa. */
    try { progPedida.current = new URLSearchParams(window.location.search).get("prog") } catch { /* nada */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const area = activas.find((a) => a.id === areaId) ?? null;
  const formato = formatosAct.find((f) => f.id === formatoId) ?? formatosAct[0] ?? FORMATO_5S;
  const meta = area?.meta ?? formato.meta ?? metaGeneral;
  /* EL RESPONSABLE: se ve el del área; si se toca, se escoge otro de la lista (queda en esta inspección). */
  /* LAS PERSONAS que se pueden escoger como responsable o auditor: los responsables de 5S y los usuarios activos de
     CONTROL (sin repetir a quien ya está en las dos listas). Valor «r:<id>» o «u:<id>» según de dónde sale. */
  const personas = useMemo<OpcionSel[]>(() => {
    const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const ya = new Set(responsables.filter((r) => r.activo).map((r) => norm(r.nombre)));
    return [
      ...responsables.filter((r) => r.activo || r.id === area?.responsable_id)
        .map((r) => ({ valor: `r:${r.id}`, etiqueta: r.nombre, nota: [r.cargo, r.id === area?.responsable_id ? "responsable del área" : ""].filter(Boolean).join(" · ") || "Responsable de 5S" })),
      ...usuarios.filter((u) => u.nombre && !ya.has(norm(u.nombre)))
        .map((u) => ({ valor: `u:${u.id}`, etiqueta: u.nombre, nota: u.cargo || "Usuario de CONTROL" })),
    ];
  }, [responsables, usuarios, area?.responsable_id]);
  /* EL CARGO que se recuerda de cada persona (lo que sale escrito debajo del nombre; se puede cambiar). */
  const cargoDe = useMemo(() => {
    const m = new Map<string, string>();
    responsables.forEach((r) => { if (r.cargo) m.set(`r:${r.id}`, r.cargo) });
    usuarios.forEach((u) => { if (u.cargo) m.set(`u:${u.id}`, u.cargo) });
    if (auditorCargo) m.set("", auditorCargo);
    return m;
  }, [responsables, usuarios, auditorCargo]);
  const [respCargo, setRespCargo] = useState<string | null>(null); // null = no se ha tocado: va el recordado
  const [audCargo, setAudCargo] = useState<string | null>(null);
  const respDelArea = area?.responsable_id ? `r:${area.responsable_id}` : "";
  const [respSel, setRespSel] = useState("");
  const respVal = respSel || respDelArea;
  const respPersona = personas.find((o) => o.valor === respVal) ?? null;
  const cambiado = respSel !== "" && respSel !== respDelArea;
  /* El auditor: quien entró, salvo que se escoja otra persona de la lista. */
  const [audSel, setAudSel] = useState("");
  const audPersona = personas.find((o) => o.valor === audSel) ?? null;
  const deLista = (v: string, k: "r" | "u") => (v.startsWith(`${k}:`) ? v.slice(2) : null);
  const lista = useMemo(() => (area ? checklistDe(puntos, area.id, formato) : []), [puntos, area, formato]);
  const r = (id: string) => resp[id] ?? VACIA;
  const zonasArea = zonas.filter((z) => z.activa && z.area_id === area?.id);

  /* SOLO LO PROGRAMADO: la inspección sale del cronograma. Se escoge una de las que faltan (de hoy y vencidas;
     las próximas, cerradas aparte) y de ahí salen solos el área, el auditor y el responsable; la fecha es hoy.
     Al guardar queda amarrada a esa programada, que pasa a «Hecha». */
  const [progs, setProgs] = useState<Prog[] | null>(null);
  const [progError, setProgError] = useState<string | null>(null);
  const [progId, setProgId] = useState("");
  const progPedida = useRef<string | null>(null);
  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data, error } = await createClient().from("v_s5_cronograma")
        .select("id, area_id, area, auditor_id, auditor, desde, hasta, estado, formato_id")
        .in("estado", ["en_curso", "vencida", "programada"]).order("desde").order("creado");
      if (!vivo) return;
      if (error) { setProgError(error.message); setProgs([]) } else setProgs((data ?? []) as Prog[]);
    })();
    return () => { vivo = false };
  }, []);
  const ORDEN_EST: Record<string, number> = { en_curso: 0, vencida: 1, programada: 2 };
  const progsF = useMemo(() => (progs ?? [])
    .filter((p) => p.formato_id === formato.id && activas.some((a) => a.id === p.area_id))
    .sort((a, b) => (ORDEN_EST[a.estado] ?? 3) - (ORDEN_EST[b.estado] ?? 3) || (a.estado === "vencida" ? b.desde.localeCompare(a.desde) : a.desde.localeCompare(b.desde))),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [progs, formato.id, areas]);
  const progAhora = progsF.filter((p) => p.estado !== "programada");
  const progProx = progsF.filter((p) => p.estado === "programada");
  const prog = progsF.find((p) => p.id === progId) ?? null;
  function tomarProg(p: Prog) {
    setProgId(p.id); setAreaId(p.area_id); setAudSel(p.auditor_id ? `r:${p.auditor_id}` : "");
    setRespSel(""); setRespCargo(null); setAudCargo(null); setFecha(hoyCo());
  }
  /* La de hoy se escoge sola (el usuario solo confirma); si no hay de hoy ni vencidas, se espera a que escoja. */
  useEffect(() => {
    if (progs === null) return;
    if (progPedida.current) {
      const p = progs.find((x) => x.id === progPedida.current);
      progPedida.current = null;
      if (p) { if (p.formato_id && p.formato_id !== formatoId) setFormatoId(p.formato_id); tomarProg(p); return }
    }
    if (prog) return;
    if (progAhora[0]) tomarProg(progAhora[0]); else setProgId("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progs, formato.id]);
  async function elegirProg(p: Prog) {
    if (p.id === progId) return;
    if (tieneAlgo && !hecha && p.area_id !== areaId && !(await pedir({
      titulo: "¿Cambiar de inspección?",
      dice: <>Lo que llevas respondido de <b>{area?.nombre}</b> (y sus fotos) se pierde: cada área tiene su propio checklist.</>,
      confirmar: "Cambiar", peligro: true,
    }))) return;
    if (p.area_id !== areaId) {
      soltarFotos();
      setResp({}); setNota(""); setVerFaltas(false);
    }
    setHecha(null);
    tomarProg(p);
  }

  /* LA CALLE A EVALUAR: las zonas del área son sus calles (BODEGA 38: A, B, C…). Cada semana se barajan al azar
     —siempre igual para esa semana, área y formato, para que todos vean el mismo orden— y se propone la primera
     que nadie ha evaluado todavía esa semana. Al guardar, la inspección anota su calle; así no se repite y en la
     semana se cubren todas. Tocando otra calle pendiente se cambia (p. ej. si la calle está ocupada). */
  const lunesSem = (() => { const d = new Date(fecha + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10) })();
  const domingoSem = (() => { const d = new Date(lunesSem + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 6); return d.toISOString().slice(0, 10) })();
  const [callesHechas, setCallesHechas] = useState<{ calle: string; fecha: string }[] | null>(null);
  const [calleElegida, setCalleElegida] = useState<string | null>(null);
  useEffect(() => {
    setCalleElegida(null);
    if (!area || zonasArea.length === 0) { setCallesHechas(null); return }
    let vivo = true;
    (async () => {
      let q = createClient().from("s5_calles_evaluadas").select("calle, fecha").eq("area_id", area.id).gte("fecha", lunesSem).lte("fecha", domingoSem);
      if (formato.id) q = q.eq("formato_id", formato.id);
      const { data, error } = await q;
      if (vivo) setCallesHechas(error ? null : (data ?? []) as { calle: string; fecha: string }[]);
    })();
    return () => { vivo = false };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area?.id, formato.id, lunesSem, zonasArea.length]);
  const ordenSemana = useMemo(() => {
    const semilla = `${area?.id ?? ""}|${formato.id ?? ""}|${lunesSem}`;
    let h = 2166136261;
    for (let i = 0; i < semilla.length; i++) { h ^= semilla.charCodeAt(i); h = Math.imul(h, 16777619) }
    const azar = () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
    const xs = [...zonasArea].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));
    for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]] }
    return xs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area?.id, formato.id, lunesSem, zonasArea.map((z) => z.id).join()]);
  const hechasSet = new Set((callesHechas ?? []).map((c) => c.calle));
  const pendientesSem = ordenSemana.filter((z) => !hechasSet.has(z.nombre));
  /* Si ya se cubrieron todas, vuelve a empezar por la de menos veces esta semana (en el mismo orden al azar). */
  const vecesDe = (n: string) => (callesHechas ?? []).filter((c) => c.calle === n).length;
  const propuesta = pendientesSem[0] ?? [...ordenSemana].sort((a, b) => vecesDe(a.nombre) - vecesDe(b.nombre))[0] ?? null;
  const calle = ordenSemana.find((z) => z.nombre === calleElegida) ?? propuesta;

  /* LOS MÓDULOS DE LA CALLE (del maestro de ubicaciones de la bodega: A → 01…36, H, PASILLO, TÚNEL). Se tocan varios
     y se marcan juntos «Cumplen» o «No cumplen»; así se recorre la calle rápido. Lo que no se marca no se evaluó. */
  const [modulosPorCalle, setModulosPorCalle] = useState<Map<string, string[]> | null>(null);
  /* MÓDULO POR MÓDULO: se evalúa el checklist en un módulo (arranca todo en Cumple; se tocan solo los que fallan),
     «Listo» lo deja con su ✓ y pasa al siguiente en orden. Se puede saltar a cualquiera tocándolo. `resp` es siempre
     el del módulo abierto; los demás quedan guardados en `porMod`. */
  const [porMod, setPorMod] = useState<Record<string, Record<string, Resp>>>({});
  const [modAct, setModAct] = useState<string | null>(null);
  const [modHechos, setModHechos] = useState<string[]>([]);
  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data } = await createClient().from("ubicaciones").select("calle, modulo").eq("activa", true).limit(5000);
      if (!vivo) return;
      const m = new Map<string, Set<string>>();
      for (const u of (data ?? []) as { calle: string | null; modulo: string | null }[]) {
        const c = normCalle(u.calle ?? ""), mo = (u.modulo ?? "").replace(/_/g, " ").trim().toUpperCase();
        if (!c || !mo) continue;
        (m.get(c) ?? m.set(c, new Set()).get(c)!).add(mo);
      }
      const orden = (a: string, b: string) => {
        const na = /^\d+$/.test(a), nb = /^\d+$/.test(b);
        return na && nb ? Number(a) - Number(b) : na ? -1 : nb ? 1 : a.localeCompare(b, "es", { numeric: true });
      };
      setModulosPorCalle(new Map([...m].map(([c, x]) => [c, [...x].sort(orden)])));
    })();
    return () => { vivo = false };
  }, []);
  const modulos = calle && modulosPorCalle ? modulosPorCalle.get(normCalle(calle.nombre)) ?? [] : [];
  const modoMod = !!calle && modulos.length > 0 && lista.length > 0;
  const enCumple = () => Object.fromEntries(lista.map((p) => [p.id, { ...VACIA, resultado: "cumple" as Resultado }]));
  /* Al cambiar de calle, área o formato, o cuando llegan los módulos: se arranca por el primero, todo en Cumple. */
  useEffect(() => {
    setPorMod({}); setModHechos([]);
    if (modoMod) { setModAct(modulos[0]); setResp(enCumple()) } else setModAct(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modoMod, calle?.nombre, areaId, formato.id, modulos.join("|"), lista.map((p) => p.id).join("|")]);
  /* Las respuestas de cada módulo, con el abierto al día. */
  const respDe = (m: string) => (m === modAct ? resp : porMod[m] ?? {});
  const hechosOrd = modulos.filter((m) => modHechos.includes(m));
  const pctResp = (rs: Record<string, Resp>, pts = lista) => cumplimiento(pts.map((p) => ({ peso: p.peso, resultado: rs[p.id]?.resultado ?? null })));
  const malEn = (m: string) => lista.some((p) => respDe(m)[p.id]?.resultado === "no_cumple");
  /* Un módulo NO CUMPLE si algún ítem quedó «No cumple» en él. */
  const modMalSet = new Set(modulos.filter((m) => (modHechos.includes(m) || m === modAct) && malEn(m)));
  const modMal = hechosOrd.filter((m) => modMalSet.has(m));
  const promedio = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null };
  function abrirModulo(m: string) {
    if (m === modAct) return;
    const g = modAct ? { ...porMod, [modAct]: resp } : porMod;
    setPorMod(g); setModAct(m); setResp(g[m] ?? enCumple()); setVerFaltas(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function listoModulo() {
    if (!modAct) return;
    const sin = lista.filter((p) => !resp[p.id]?.resultado);
    if (sin.length) { setVerFaltas(true); irA(sin[0].id); return }
    const hechos = modHechos.includes(modAct) ? modHechos : [...modHechos, modAct];
    setModHechos(hechos);
    const i = modulos.indexOf(modAct);
    const sig = [...modulos.slice(i + 1), ...modulos.slice(0, i)].find((m) => !hechos.includes(m));
    const g = { ...porMod, [modAct]: resp };
    setPorMod(g);
    if (sig) { setModAct(sig); setResp(g[sig] ?? enCumple()); window.scrollTo({ top: 0, behavior: "smooth" }) }
    avisar.bien(sig ? `Módulo ${modAct} listo · sigue el ${sig}` : `Módulo ${modAct} listo · ya están todos: firma y guarda`);
  }

  const respondidos = lista.filter((p) => r(p.id).resultado).length;
  const tieneAlgo = (modoMod ? modHechos.length > 0 || lista.some((p) => r(p.id).resultado !== "cumple") : respondidos > 0) || Object.values(fotosMod).some((l) => l.length);
  const items = lista.map((p) => ({ peso: p.peso, resultado: r(p.id).resultado }));
  /* EL PUNTAJE: módulo por módulo, el promedio de los módulos listos (se mueve con cada uno); sin módulos, el de siempre.
     Antes de terminar el primero, se ve el del módulo abierto. */
  const pctAct = cumplimiento(items);
  const pctCalle = modoMod ? promedio(hechosOrd.map((m) => pctResp(respDe(m)))) : null;
  const total = modoMod ? pctCalle ?? pctAct : pctAct;
  const baseS = modoMod && hechosOrd.length ? hechosOrd : null;
  const porS = formato.secciones.map((s) => {
    const de = lista.filter((p) => p.s === s.clave);
    return { ...s, puntos: de.length, hechos: de.filter((p) => r(p.id).resultado).length,
      pct: baseS ? promedio(baseS.map((m) => pctResp(respDe(m), de))) : cumplimiento(de.map((p) => ({ peso: p.peso, resultado: r(p.id).resultado }))) };
  });
  const cuenta = (v: Resultado) => lista.filter((p) => r(p.id).resultado === v).length;

  /* LO QUE FALTA PARA GUARDAR, dicho punto por punto: cada uno lleva a su fila. */
  const faltas = lista.flatMap((p) => {
    const x = r(p.id);
    if (!x.resultado) return [{ id: p.id, que: "sin responder" }];
    return [] as { id: string; que: string }[];
  });
  const sinResponder = faltas.filter((f) => f.que === "sin responder").length;
  const otras = faltas.length - sinResponder;
  const todoNA = lista.length > 0 && respondidos === lista.length && total === null;
  const listo = modoMod
    ? !!area && !!fecha && hechosOrd.length > 0 && pctCalle != null
    : !!area && lista.length > 0 && faltas.length === 0 && !todoNA && !!fecha;
  const todosHechos = modoMod && hechosOrd.length === modulos.length;

  /* QUE NO SE PIERDA UNA AUDITORÍA A MEDIAS por un toque en «atrás». */
  useEffect(() => {
    if (!tieneAlgo || hecha) return;
    const f = (e: BeforeUnloadEvent) => { e.preventDefault() };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [tieneAlgo, hecha]);

  function poner(id: string, c: Partial<Resp>) {
    setResp((m) => ({ ...m, [id]: { ...(m[id] ?? VACIA), ...c } }));
  }
  async function cambiarArea(id: string) {
    if (tieneAlgo && !hecha && !(await pedir({
      titulo: "¿Cambiar de área?",
      dice: <>Lo que llevas respondido de <b>{area?.nombre}</b> (y sus fotos) se pierde: cada área tiene su propio checklist.</>,
      confirmar: "Cambiar de área", peligro: true,
    }))) return;
    soltarFotos();
    setAreaId(id); setResp({}); setNota(""); setHecha(null); setVerFaltas(false); setRespSel(""); setRespCargo(null);
    try { localStorage.setItem(RECORDAR, id) } catch { /* sin almacenamiento */ }
  }
  async function cambiarFormato(id: string) {
    if (id === formatoId) return;
    const nuevo = formatosAct.find((f) => f.id === id);
    if (tieneAlgo && !hecha && !(await pedir({
      titulo: `¿Pasar a ${nuevo?.nombre ?? "otro formato"}?`,
      dice: <>Lo que llevas respondido de <b>{formato.nombre}</b> (y sus fotos) se pierde: cada formato tiene su propio checklist.</>,
      confirmar: "Cambiar de formato", peligro: true,
    }))) return;
    soltarFotos();
    setFormatoId(id); setResp({}); setNota(""); setHecha(null); setVerFaltas(false); setProgId("");
    try { localStorage.setItem(RECORDAR_F, id) } catch { /* sin almacenamiento */ }
  }
  function irA(id: string) {
    const el = document.getElementById("p-" + id);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }
  /* La foto es del MÓDULO (o del recorrido, «»): se toma al final, cuando ya se revisó. */
  function pedirFoto(modulo: string) { fotoPara.current = modulo; camara.current?.click() }
  async function tomarFoto(e: React.ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0]; e.target.value = "";
    const mod = fotoPara.current;
    if (!archivo || mod == null || !area) return;
    try {
      const f = await sellar(archivo, { titulo: area.nombre.toUpperCase(), ubi: null, direccion: [calle?.nombre ? `CALLE ${calle.nombre}` : "", mod ? `MÓDULO ${mod}` : ""].filter(Boolean).join(" · "), etiqueta: formato.clave.toUpperCase() });
      setFotosMod((m) => ({ ...m, [mod]: [...(m[mod] ?? []), { ...f, k: contador.current++ }] }));
    } catch (err) {
      avisar.mal(err instanceof Error ? err.message : "No se pudo procesar esa foto.");
    }
  }
  function quitarFoto(mod: string, k: number) {
    setFotosMod((m) => {
      const l = m[mod] ?? []; const f = l.find((y) => y.k === k); if (f) URL.revokeObjectURL(f.url);
      return { ...m, [mod]: l.filter((y) => y.k !== k) };
    });
  }
  /* A qué se le toma foto: los módulos que se revisaron (y los que ya tengan foto); sin módulos, el recorrido. */
  const gruposFoto = (() => {
    const g = modoMod ? [...hechosOrd, ...(modAct && !hechosOrd.includes(modAct) ? [modAct] : [])] : [];
    for (const [k, l] of Object.entries(fotosMod)) if (k && l.length && !g.includes(k)) g.push(k);
    return g.length ? g.sort((a, b) => modulos.indexOf(a) - modulos.indexOf(b)) : [""];
  })();
  const nFotos = Object.values(fotosMod).reduce((a, l) => a + l.length, 0);

  /* EL BLOQUE DE LAS FOTOS, al final del checklist: una fila por módulo, con su botón. Opcional. */
  function bloqueFotos() {
    return (
      <section className="s5-fotos-fin" aria-label="Fotos por módulo">
        <header>
          <span>{gruposFoto[0] === "" ? "Fotos del recorrido" : "Fotos por módulo"} · opcional</span>
          <b>{nFotos ? `${nFotos} ${nFotos === 1 ? "foto" : "fotos"}` : "Sin fotos"}</b>
        </header>
        <small>{gruposFoto[0] === "" ? "Una o varias del recorrido, al terminar." : "Al terminar, la foto de cada módulo que revisaste (los no cumple primero)."}</small>
        <ul>
          {gruposFoto.map((m) => {
            const l = fotosMod[m] ?? [];
            return (
              <li key={m || "recorrido"} className={modMalSet.has(m) ? "mal" : ""}>
                <span className="s5-ff-nom">{m ? <>Módulo <b>{m}</b></> : <b>Recorrido</b>}{modMalSet.has(m) && <em>no cumple</em>}</span>
                <div className="s5-fotos">
                  {l.map((f) => (
                    <figure key={f.k}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={f.url} alt={m ? `Foto del módulo ${m}` : "Foto del recorrido"} />
                      <button type="button" aria-label="Quitar foto" onClick={() => quitarFoto(m, f.k)}>×</button>
                    </figure>
                  ))}
                  <button type="button" className="s5-foto-bt" onClick={() => pedirFoto(m)} disabled={guardando}>
                    <svg viewBox="0 0 24 24" aria-hidden><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                    {l.length ? "Otra" : "Foto"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  /* EL BLOQUE DE LO PROGRAMADO: cada botón es una auditoría del cronograma (área, auditor, cuándo). */
  function bloqueProg() {
    const sigla = formato.nombre.split("·")[0].trim();
    const boton = (p: Prog) => (
      <button key={p.id} type="button" role="radio" aria-checked={p.id === progId} disabled={guardando}
              className={(p.id === progId ? "on " : "") + p.estado} onClick={() => elegirProg(p)}>
        <b>{p.area}</b>
        <small>{p.auditor ?? "Sin auditor"} · {rangoProg(p)}{p.estado === "vencida" ? " · Vencida" : p.estado === "en_curso" ? " · Hoy" : ""}</small>
      </button>
    );
    return (
      <section className="s5-prog" aria-label="Inspección programada">
        <span>Inspección programada · {sigla}</span>
        {progs === null ? <p className="s5-prog-vacio">Cargando lo programado…</p>
          : progError ? <p className="s5-prog-vacio">No se pudo leer el cronograma: {progError}</p>
          : progsF.length === 0 ? (
            <p className="s5-prog-vacio">No hay inspecciones de <b>{sigla}</b> pendientes en el cronograma. <Link href="/5s/cronograma">Programar en Cronograma →</Link></p>
          ) : (
            <>
              {progAhora.length > 0
                ? <div className="s5-prog-opc" role="radiogroup" aria-label="Escoger la inspección programada">{progAhora.map(boton)}</div>
                : <p className="s5-prog-vacio">Hoy no hay ninguna pendiente. Escoge una de las próximas.</p>}
              {progProx.length > 0 && (
                <details className="s5-prog-prox" open={progAhora.length === 0 || progProx.some((p) => p.id === progId)}>
                  <summary>Próximas · {progProx.length}</summary>
                  <div className="s5-prog-opc" role="radiogroup" aria-label="Escoger una próxima">{progProx.map(boton)}</div>
                </details>
              )}
            </>
          )}
      </section>
    );
  }

  /* EL BLOQUE DE LA CALLE: va justo después de escoger 5S o PTL y antes de todo lo demás, en el orden del proceso
     (qué se evalúa → qué calle → la inspección). Solo se escogen calles que NO se han evaluado esta semana; las
     evaluadas quedan en una sola línea con su ✓, sin botones, para que no se vea enredado. */
  function bloqueModulos() {
    if (!calle || modulos.length === 0 || !modoMod) return null;
    return (
      <section className="s5-mod" id="s5-modulos" aria-label={`Módulos de la calle ${calle.nombre}`}>
        <header>
          <span>Calle {calle.nombre} · evaluando el módulo {modAct}</span>
          <b className={pctCalle == null ? "" : pctCalle < meta ? "bajo" : "ok"}>{pctCalle == null ? "—" : pct(pctCalle)}</b>
        </header>
        <small>{hechosOrd.length} de {modulos.length} módulos listos{modMal.length ? ` · ${modMal.length} no cumplen (${modMal.join(", ")})` : ""} · el % es el promedio de los listos · toca otro módulo para saltar a él</small>
        <div className="s5-mod-grid" role="group" aria-label="Módulos de la calle">
          {modulos.map((m) => {
            const hecho = modHechos.includes(m), mal = modMalSet.has(m), act = m === modAct;
            return (
              <button key={m} type="button" aria-pressed={act} aria-current={act ? "step" : undefined} disabled={guardando}
                      className={(hecho ? (mal ? "sel mal" : "sel ok") : "") + (act ? " act" : "")} onClick={() => abrirModulo(m)}
                      title={hecho ? `Módulo ${m}: ${pct(pctResp(respDe(m)))}` : act ? "Evaluando" : "Sin evaluar"}>
                {m}{hecho && (mal ? <i aria-label="no cumple">✗</i> : <i aria-label="cumple">✓</i>)}
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  function bloqueCalle() {
    if (!calle || !callesHechas) return null;
    const hechas = ordenSemana.filter((z) => hechasSet.has(z.nombre));
    const opciones = pendientesSem.length ? pendientesSem : ordenSemana;
    return (
      <section className="s5-calle" aria-label="Calle a evaluar">
        <span>Calle a evaluar{area ? " · " + area.nombre : ""}</span>
        <b>{calle.nombre}</b>
        <small>Semana S{semanaIso(fecha)} · {hechas.length} de {ordenSemana.length} evaluadas{pendientesSem.length === 0 ? " · ya se cubrieron todas" : ""}</small>
        {opciones.length > 1 && (
          <div className="s5-calle-opc" role="radiogroup" aria-label="Escoger otra calle que falte esta semana">
            {opciones.map((z) => (
              <button key={z.id} type="button" role="radio" aria-checked={z.id === calle.id} className={z.id === calle.id ? "on" : ""}
                      onClick={() => setCalleElegida(z.nombre)}>{z.nombre}</button>
            ))}
          </div>
        )}
        {hechas.length > 0 && pendientesSem.length > 0 && (
          <p className="s5-calle-hechas" aria-label="Calles ya evaluadas esta semana">
            {hechas.map((z) => <span key={z.id}><i aria-hidden>✓</i>{z.nombre}</span>)}
          </p>
        )}
      </section>
    );
  }

  /* El nombre del auditor que firma: el de la programada (o quien entró a la app). */
  function opcAudNombre() {
    return prog?.auditor ?? personas.find((o) => o.valor === audSel)?.etiqueta ?? (auditor || "Auditor");
  }

  function pedirGuardar() {
    if (!area || !prog) return;
    if (modoMod && hechosOrd.length === 0) {
      avisar.mal(`Termina al menos un módulo: «Listo módulo ${modAct ?? ""}».`);
      return;
    }
    if (!listo) { setVerFaltas(true); if (faltas[0]) irA(faltas[0].id); return }
    setPideFirma(true);
  }

  /* CADA PUNTO PARA LA BASE. Módulo por módulo: «No cumple» si falló en algún módulo listo (con cuáles, la severidad
     más alta y las notas de cada uno); «Cumple» si cumplió en alguno; si no, N/A. Un «No cumple» sin nota lleva la
     pregunta como lo encontrado. */
  function puntoDe(p: Punto5S) {
    if (!modoMod) {
      const x = r(p.id);
      return {
        punto_id: p.id, resultado: x.resultado,
        severidad: x.resultado === "no_cumple" ? x.severidad : null,
        zona_id: x.resultado === "no_cumple" && x.zona ? x.zona : null,
        observacion: (x.resultado === "no_cumple" ? x.observacion.trim() || p.pregunta : x.conNota ? x.observacion.trim() : "") || null,
        fotos: [],
      };
    }
    const rs = hechosOrd.map((m) => ({ m, x: respDe(m)[p.id] ?? VACIA }));
    const malos = rs.filter((y) => y.x.resultado === "no_cumple");
    const res: Resultado = malos.length ? "no_cumple" : rs.some((y) => y.x.resultado === "cumple") ? "cumple" : "na";
    const notas = rs.filter((y) => y.x.observacion.trim() && (y.x.resultado === "no_cumple" || y.x.conNota)).map((y) => `${y.m}: ${y.x.observacion.trim()}`);
    const sev = malos.reduce<Severidad>((a, y) => (SEV_N[y.x.severidad] > SEV_N[a] ? y.x.severidad : a), "baja");
    return {
      punto_id: p.id, resultado: res,
      severidad: res === "no_cumple" ? sev : null,
      zona_id: res === "no_cumple" ? malos.find((y) => y.x.zona)?.x.zona || calle?.id || null : null,
      observacion: (res === "no_cumple" ? [`Módulo${malos.length === 1 ? "" : "s"} ${malos.map((y) => y.m).join(", ")}`, ...notas].join(" · ") : notas.join(" · ")) || null,
      fotos: [],
    };
  }

  async function guardar(firma: Blob) {
    if (!area || !prog || !listo) return;
    setGuardando(true);
    const sb = createClient();
    const id = crypto.randomUUID();
    const subidas: string[] = [];
    /* LA FIRMA va con la inspección (su carpeta), y el informe la pone en su sitio. */
    {
      const ruta = `${id}/firma-auditor.png`;
      const { error } = await sb.storage.from("cinco-s").upload(ruta, firma, { contentType: "image/png" });
      if (error) { setGuardando(false); avisar.mal(`No subió la firma: ${error.message}. No se guardó nada; vuelve a intentar.`); return }
      subidas.push(ruta);
    }
    /* PRIMERO LAS FOTOS DEL FINAL (con la ruta de la inspección), DESPUÉS LA INSPECCIÓN. */
    const fotosModulos: { modulo: string | null; ruta: string; bytes: number }[] = [];
    for (const [g, m] of gruposFoto.entries()) {
      for (const [i, f] of (fotosMod[m] ?? []).entries()) {
        const ruta = `${id}/mod-${g + 1}-${i + 1}.jpg`;
        const { error } = await sb.storage.from("cinco-s").upload(ruta, f.blob, { contentType: "image/jpeg" });
        if (error) {
          if (subidas.length) await sb.storage.from("cinco-s").remove(subidas);
          setGuardando(false);
          avisar.mal(`No subió una foto (${m ? `módulo ${m}` : "recorrido"}): ${error.message}. No se guardó nada; vuelve a intentar.`);
          return;
        }
        subidas.push(ruta);
        fotosModulos.push({ modulo: m || null, ruta, bytes: f.blob.size });
      }
    }
    const { error } = await sb.rpc("s5_guardar", {
      p: {
        id, fecha, area_id: area.id, formato_id: formato.id || null, responsable_id: deLista(respVal, "r"), responsable_usuario: deLista(respVal, "u"),
        auditor_id: deLista(audSel, "r"), auditor_usuario: deLista(audSel, "u"),
        /* El cargo solo se manda si se escribió: así se recuerda para esa persona (vacío = se borra). */
        ...(respCargo !== null ? { responsable_cargo: respCargo.trim() } : {}),
        ...(audCargo !== null ? { auditor_cargo: audCargo.trim() } : {}),
        nota: nota.trim() || null,
        fotos_modulos: fotosModulos,
        puntos: lista.map(puntoDe),
        /* Módulo por módulo: lo de cada uno, para que la base saque el % como promedio de los módulos. */
        modulos: modoMod ? hechosOrd.map((m) => ({ modulo: m, resultados: Object.fromEntries(lista.map((p) => [p.id, respDe(m)[p.id]?.resultado ?? "cumple"])) })) : [],
      },
    });
    setGuardando(false);
    setPideFirma(false);
    if (error) {
      if (subidas.length) await sb.storage.from("cinco-s").remove(subidas);
      avisar.mal(/s5_guardar|schema cache/i.test(error.message)
        ? "Falta correr 2026-11-cinco-s.sql en Supabase."
        : /exige foto/i.test(error.message) ? `${error.message} Falta correr en Supabase 5S-fotos-al-final.sql.` : error.message);
      return;
    }
    /* LA PROGRAMADA QUE SE CUMPLIÓ: la inspección queda amarrada a ella (así cuenta aunque estuviera vencida). */
    const { error: ep } = await sb.rpc("s5_vincular_programada", { p_insp: id, p_prog: prog.id });
    if (ep) avisar.mal(/s5_vincular_programada|schema cache/i.test(ep.message)
      ? "La inspección quedó guardada. Falta correr 5S-inspeccion-desde-programada.sql para amarrarla a la programada."
      : `La inspección quedó guardada, pero no se marcó la programada: ${ep.message}`);
    /* La calle que se evaluó: queda anotada para que esta semana no se vuelva a proponer. */
    if (calle && callesHechas) {
      const { error: ec } = await sb.from("s5_calles_evaluadas").insert({
        inspeccion_id: id, area_id: area.id, formato_id: formato.id || null, zona_id: calle.id, calle: calle.nombre, fecha,
      });
      if (ec) avisar.mal(`La inspección quedó guardada, pero no se anotó la calle ${calle.nombre}: ${ec.message}`);
    }
    /* LOS MÓDULOS que se recorrieron, con su resultado (salen en el informe). */
    if (calle && modoMod && hechosOrd.length) {
      const fila = (m: string, conPct: boolean) => ({
        inspeccion_id: id, area_id: area.id, formato_id: formato.id || null, calle: calle.nombre, modulo: m, cumple: !malEn(m), fecha,
        ...(conPct ? { cumplimiento: pctResp(respDe(m)) } : {}),
      });
      let { error: em } = await sb.from("s5_modulos_evaluados").insert(hechosOrd.map((m) => fila(m, true)));
      /* Sin el SQL nuevo no existe la columna del % del módulo: se guardan igual, sin ese %. */
      if (em && /cumplimiento/i.test(em.message)) ({ error: em } = await sb.from("s5_modulos_evaluados").insert(hechosOrd.map((m) => fila(m, false))));
      if (em) avisar.mal(/s5_modulos_evaluados|schema cache/i.test(em.message)
        ? "La inspección quedó guardada. Falta correr 5S-modulos-por-calle.sql para guardar los módulos."
        : `La inspección quedó guardada, pero no los módulos: ${em.message}`);
    }
    soltarFotos();
    setHecha({ id, area: `${formato.nombre} · ${area.nombre}`, pct: total ?? 0, meta });
    setResp({}); setNota(""); setVerFaltas(false);
    /* EL RESULTADO DE LA INSPECCIÓN ES SU INFORME: se abre y el PDF se descarga solo. */
    router.push(`/5s/informe/${id}?pdf=1`);
  }

  if (activas.length === 0) {
    return (
      <div className="s5">
        <Cabeza formato={formato.nombre} />
        <p className="s5-vacio">
          Todavía no hay áreas para auditar. Créalas en <b>5S › Maestro</b> (Bodega 38, Fábrica, patio, oficinas…) con su
          responsable; el checklist general ya viene cargado con tres puntos por S.
        </p>
      </div>
    );
  }

  const estado = total == null ? "" : total >= meta ? "sobre" : "bajo";

  return (
    <div className="s5">
      {avisos}{dialogo}
      <Cabeza formato={formato.nombre} />

      {/* QUÉ SE EVALÚA: un toque. Solo sale si hay más de un formato. */}
      {formatosAct.length > 1 && (
        <div className="s5-formatos" role="radiogroup" aria-label="Qué se evalúa">
          {formatosAct.map((f) => (
            <button key={f.id || f.clave} type="button" role="radio" aria-checked={f.id === formato.id}
                    className={f.id === formato.id ? "on" : ""} disabled={guardando} onClick={() => cambiarFormato(f.id)}>
              <b>{f.nombre}</b>
              {f.descripcion && <small>{f.descripcion}</small>}
            </button>
          ))}
        </div>
      )}

      {bloqueProg()}

      {prog && bloqueCalle()}
      {prog && bloqueModulos()}

      {hecha && (
        <div className={"s5-hecha " + (hecha.pct >= hecha.meta ? "sobre" : "bajo")} role="status">
          <b>{pct(hecha.pct)}</b>
          <div>
            <strong>Inspección de {hecha.area} guardada</strong>
            <span>{hecha.pct >= hecha.meta ? "Cumple la meta" : "Quedó bajo la meta"} de {pct(hecha.meta)}.</span>
          </div>
          <Link href={`/5s/informe/${hecha.id}?pdf=1`} className="s5-bt osc">Informe PDF</Link>
          <button type="button" className="s5-x" aria-label="Cerrar" onClick={() => setHecha(null)}>×</button>
        </div>
      )}

      {prog && (
      <div className="s5-trabajo">
        {/* EL CHECKLIST, por S. */}
        <div className="s5-lista">
          {lista.length === 0 && (
            <p className="s5-vacio">Esta área no tiene puntos de <b>{formato.nombre}</b>. Agrégalos en <b>5S › Maestro › Checklist</b>.</p>
          )}
          {porS.filter((s) => s.puntos > 0).map((s) => (
            <section key={s.clave} className="s5-bloque" aria-labelledby={"s-" + s.clave}>
              <header>
                <span className={"s5-n" + (s.corto.length > 2 ? " largo" : "")}>{s.corto}</span>
                <div>
                  <h2 id={"s-" + s.clave}>{s.nombre} {s.jp && <i>{s.jp}</i>}</h2>
                  <small>{s.que}</small>
                </div>
                <div className="s5-bloque-pct">
                  <b>{pct(s.pct)}</b>
                  <small>{s.hechos}/{s.puntos}</small>
                </div>
              </header>
              <ol>
                {lista.filter((p) => p.s === s.clave).map((p) => {
                  const x = r(p.id);
                  const n = lista.indexOf(p) + 1;
                  const malResp = verFaltas && !x.resultado;
                  const compacta = x.resultado === "cumple" && !x.conNota;
                  return (
                    <li key={p.id} id={"p-" + p.id} className={"s5-p " + (x.resultado ?? "") + (malResp ? " falta" : "")}>
                      <div className="s5-p-cab">
                        <span className="s5-p-n">{n}</span>
                        <div className="s5-p-q">
                          <p>{p.pregunta}</p>
                          <div className="s5-p-tags">
                            {p.peso !== 1 && <span>peso {p.peso}</span>}
                            {p.area_id && <span>de {area?.nombre}</span>}
                            {/* CUMPLE NO NECESITA MÁS: la nota queda a un toque. Las fotos van al final, por módulo. */}
                            {compacta && <button type="button" className="s5-link" onClick={() => poner(p.id, { conNota: true })}>+ nota</button>}
                            {x.resultado === "no_cumple" && !x.detalle && <button type="button" className="s5-link" onClick={() => poner(p.id, { detalle: true })}>+ detalle</button>}
                          </div>
                        </div>
                        <div className="s5-res" role="radiogroup" aria-label={"Resultado: " + p.pregunta}>
                          {([["cumple", "Cumple"], ["no_cumple", "No cumple"], ["na", "N/A"]] as const).map(([v, t]) => (
                            <button key={v} type="button" role="radio" aria-checked={x.resultado === v}
                                    className={v + (x.resultado === v ? " on" : "")} disabled={guardando}
                                    onClick={() => poner(p.id, { resultado: x.resultado === v ? (modoMod ? v : null) : v,
                                      /* Un «No cumple» queda de una vez en la calle que se está evaluando (se puede cambiar). */
                                      ...(v === "no_cumple" && !x.zona && calle ? { zona: calle.id } : {}) })}>{t}</button>
                          ))}
                        </div>
                      </div>

                      {/* «NO CUMPLE» NO PIDE MÁS: queda en Media. Con «+ detalle» se abre severidad, zona y nota. */}
                      {x.resultado === "no_cumple" && x.detalle && (
                        <div className="s5-hallazgo">
                          <div className="s5-sev" role="radiogroup" aria-label="Severidad">
                            <span>Severidad</span>
                            {SEVERIDADES.map((v) => (
                              <button key={v.v} type="button" role="radio" aria-checked={x.severidad === v.v}
                                      className={v.v + (x.severidad === v.v ? " on" : "")}
                                      onClick={() => poner(p.id, { severidad: v.v })}>{v.t}</button>
                            ))}
                          </div>
                          {/* EN QUÉ ZONA: «no cumple en Bodega 38» no dice adónde ir; «en la calle 3» sí. */}
                          {zonasArea.length > 0 && (
                            <select className="s5-zona" value={x.zona} aria-label="Zona" onChange={(e) => poner(p.id, { zona: e.target.value })}>
                              <option value="">Zona…</option>
                              {zonasArea.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
                            </select>
                          )}
                          <textarea value={x.observacion} rows={2} maxLength={600}
                                    placeholder="Qué se encontró (opcional). Dónde, qué y cuánto."
                                    onChange={(e) => poner(p.id, { observacion: e.target.value })} />
                        </div>
                      )}
                      {x.resultado === "cumple" && x.conNota && (
                        <textarea className="s5-obs-ok" value={x.observacion} rows={1} maxLength={600} autoFocus
                                  placeholder="Nota (opcional): algo que vale la pena dejar dicho aunque cumpla."
                                  onChange={(e) => poner(p.id, { observacion: e.target.value })} />
                      )}

                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          {lista.length > 0 && bloqueFotos()}
          {lista.length > 0 && (
            <label className="s5-campo nota">
              <span>Nota general (opcional)</span>
              <textarea value={nota} rows={2} maxLength={1000} onChange={(e) => setNota(e.target.value)}
                        placeholder="Lo que vale la pena decir de la visita y no es de un punto." />
            </label>
          )}
        </div>

        {/* EL MARCADOR: lo que va dando, contra la meta del área. */}
        <aside className={"s5-marcador " + estado} aria-label="Marcador de la inspección">
          <div className="s5-m-top">
            <span>{modoMod ? (hechosOrd.length ? `Calle ${calle?.nombre} · ${hechosOrd.length} ${hechosOrd.length === 1 ? "módulo" : "módulos"}` : `Módulo ${modAct}`) : "Cumplimiento"}</span>
            <b>{pct(total)}</b>
            <small>{total == null ? "Responde para ver el puntaje" : estado === "sobre" ? `Sobre la meta de ${pct(meta)}` : `Bajo la meta de ${pct(meta)}`}{modoMod && hechosOrd.length > 0 ? ` · módulo ${modAct}: ${pct(pctAct)}` : ""}</small>
            <div className="s5-m-barra" aria-hidden><i style={{ width: `${total ?? 0}%` }} /><em style={{ left: `${meta}%` }} /></div>
          </div>
          <ul className="s5-m-s">
            {porS.filter((s) => s.puntos > 0).map((s) => (
              <li key={s.clave}>
                <span>{s.corto}{s.corto.toLowerCase() !== s.nombre.toLowerCase() && <> <em>{s.nombre}</em></>}</span>
                <div aria-hidden><i style={{ width: `${s.pct ?? 0}%` }} className={s.pct != null && s.pct < meta ? "bajo" : ""} /></div>
                <b title={`${s.hechos} de ${s.puntos} respondidas`}>{s.pct == null ? `${s.hechos}/${s.puntos}` : `${Math.round(s.pct)} %`}</b>
              </li>
            ))}
          </ul>
          <dl className="s5-m-cuenta">
            <div><dt>Cumple</dt><dd>{cuenta("cumple")}</dd></div>
            <div className="nc"><dt>No cumple</dt><dd>{cuenta("no_cumple")}</dd></div>
            <div><dt>N/A</dt><dd>{cuenta("na")}</dd></div>
            <div><dt>Faltan</dt><dd>{lista.length - respondidos}</dd></div>
          </dl>
          {verFaltas && faltas.length > 0 && (
            <div className="s5-m-faltas">
              <p>{sinResponder > 0 && `${sinResponder} sin responder`}{sinResponder > 0 && otras > 0 && " · "}{otras > 0 && `${otras} por completar`}</p>
              <button type="button" onClick={() => irA(faltas[0].id)}>Ir al primero →</button>
            </div>
          )}
          {todoNA && <div className="s5-m-faltas"><p>Todo quedó en N/A: no hay nada que calificar.</p></div>}
          {puedeEditar ? (
            modoMod && !todosHechos ? (
              /* MÓDULO POR MÓDULO: «Listo» deja el módulo con su ✓ y abre el siguiente; al terminar todos, Firmar. */
              <div className="s5-mod-fin">
                <button type="button" className="s5-bt osc s5-guardar" onClick={listoModulo} disabled={guardando}>
                  Listo módulo {modAct} →
                </button>
                {hechosOrd.length > 0 && (
                  <button type="button" className="s5-bt plano" onClick={pedirGuardar} disabled={guardando}>
                    Terminar con {hechosOrd.length} {hechosOrd.length === 1 ? "módulo" : "módulos"}
                  </button>
                )}
              </div>
            ) : (
              <button type="button" className="s5-bt osc s5-guardar" onClick={pedirGuardar} disabled={guardando || !area || lista.length === 0}>
                {guardando ? "Guardando…" : listo ? (modoMod ? `Finalizar · firmar (${hechosOrd.length} módulos)` : "Firmar y guardar") : `Guardar · ${respondidos}/${lista.length}`}
              </button>
            )
          ) : (
            <p className="s5-m-nota">Tu rol puede ver esta pantalla pero no guardar inspecciones.</p>
          )}
        </aside>
      </div>
      )}

      <FirmaPad abierto={pideFirma} rol="Auditor" ocupado={guardando}
                nombre={opcAudNombre()} cargo={cargoDe.get(audSel) ?? null}
                onCancelar={() => setPideFirma(false)} onFirmar={(b) => guardar(b)} />

      <input ref={camara} type="file" accept="image/*" capture="environment" hidden onChange={tomarFoto} />
    </div>
  );
}

function Cabeza({ formato }: { formato: string }) {
  return (
    <header className="s5-cab">
      <div>
        <p className="s5-ojo">{formato.toUpperCase()}</p>
        <h1>Inspeccionar</h1>
      </div>
    </header>
  );
}

