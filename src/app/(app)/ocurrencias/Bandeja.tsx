"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Selector } from "@/components/Selector";
import {
  RESULTADO, areasDe, deLaCadena, diaCorto, leToca, pct, vencida,
  type Accion, type Analisis, type Area, type Cadena, type Cambio, type Falla, type Kpi, type Ocurrencia, type RolOc,
} from "@/modulos/ocurrencias/tipos";
import { MiniRelevo } from "./comunes";

type Disp = { id: string; fecha: string; indicador: string; area: string | null; valor: number; meta: string | null };
type Filtro = "todas" | "resolver" | "metoca" | "investigacion" | "cerradas" | "anuladas";

const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function Bandeja(props: {
  hoy: string; hecha: string | null;
  ocurrencias: Ocurrencia[]; analisis: Analisis[]; acciones: Accion[]; cambios: Cambio[];
  areas: Area[]; procesos: string[]; fallas: Falla[]; misRoles: RolOc[]; yo: string | null; disparadores: Disp[]; kpis: Kpi[]; cadenas: Cadena[];
  puede: boolean; verPlanes: boolean;
}) {
  const { hoy, ocurrencias, analisis, acciones, cambios, areas, procesos, fallas, misRoles, yo, disparadores, puede, kpis, cadenas } = props;
  const router = useRouter();
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [area, setArea] = useState("");
  const [q, setQ] = useState("");

  const an = useMemo(() => new Map(analisis.map((a) => [a.ocurrencia_id, a])), [analisis]);
  const falla = useMemo(() => new Map(fallas.map((f) => [f.id, f])), [fallas]);
  const nomArea = useMemo(() => new Map(areas.map((a) => [a.id, a.nombre])), [areas]);
  const accDe = useMemo(() => {
    const m = new Map<string, Accion[]>();
    for (const a of acciones) (m.get(a.ocurrencia_id) ?? m.set(a.ocurrencia_id, []).get(a.ocurrencia_id)!).push(a);
    return m;
  }, [acciones]);

  /* LO QUE ME TOCA: el 5W que está en mi estación del relevo, y el visto bueno de lo que funcionó. Manda la cadena de
     relevos del área de la ocurrencia; sin cadena, el interventor del KPI o cualquiera con el rol, como antes. */
  const meToca = (o: Ocurrencia) => {
    if (o.etapa === "abierta") return leToca("interventor", o, cadenas, kpis, yo, misRoles);
    const a = an.get(o.id);
    if (!a || o.etapa !== "investigacion") return false;
    if (a.paso === 1 || a.paso === 4) {
      if (deLaCadena("lider", o.proceso, cadenas)) return leToca("lider", o, cadenas, kpis, yo, misRoles);
      return misRoles.includes("lider") && (!a.lider_id || a.lider_id === yo || misRoles.length === 4);
    }
    if (a.paso === 2) return leToca("coordinador", o, cadenas, kpis, yo, misRoles);
    if (a.paso === 3) return leToca("interventor", o, cadenas, kpis, yo, misRoles);
    return false;
  };

  const vivas = ocurrencias.filter((o) => o.etapa !== "anulada");
  const enInv = vivas.filter((o) => o.etapa === "investigacion");
  const mias = vivas.filter(meToca);
  const conPlan = vivas.filter((o) => o.falla_id && o.resultado && o.resultado !== "nueva");
  const sirvio = conPlan.filter((o) => o.resultado === "funciono" || o.resultado === "ajustar").length;
  const vencidas = acciones.filter((a) => vencida(a, hoy)).length;
  const mes = hoy.slice(0, 7);
  const cerradasMes = vivas.filter((o) => o.etapa === "cerrada" && (o.cerrado_en ?? "").slice(0, 7) === mes).length;
  const porAprobar = cambios.filter((c) => c.estado === "pendiente").length;

  const lista = useMemo(() => {
    const b = sinTilde(q.trim());
    if (filtro === "resolver") return [];
    return ocurrencias.filter((o) => {
      if (filtro === "anuladas" ? o.etapa !== "anulada" : o.etapa === "anulada") return false;
      if (filtro === "metoca" && !meToca(o)) return false;
      if (filtro === "investigacion" && o.etapa !== "investigacion") return false;
      if (filtro === "cerradas" && o.etapa !== "cerrada") return false;
      if (area && (o.proceso ?? "") !== area) return false;
      if (b) {
        const f = o.falla_id ? falla.get(o.falla_id) : null;
        const t = sinTilde([o.codigo, o.descripcion, o.proceso, o.falla_nueva, f?.fallo, f?.causa].filter(Boolean).join(" "));
        if (!t.includes(b)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ocurrencias, filtro, area, q, falla, an, misRoles, yo]);

  /* LO QUE LLEGA DE GESTIÓN: disparadores que todavía no se resuelven (antes del 5W va la falla conocida). */
  const porResolver = puede && (filtro === "todas" || filtro === "resolver")
    ? disparadores.filter((d) => !q.trim() || sinTilde(`${d.indicador} ${d.area ?? ""}`).includes(sinTilde(q.trim())))
    : [];
  const chips: { k: Filtro; n: string; c: number }[] = [
    { k: "todas", n: "Todas", c: vivas.length + (puede ? disparadores.length : 0) },
    ...(puede ? [{ k: "resolver" as Filtro, n: "Por resolver", c: disparadores.length }] : []),
    { k: "metoca", n: "Me toca", c: mias.length },
    { k: "investigacion", n: "En 5W", c: enInv.length },
    { k: "cerradas", n: "Cerradas", c: vivas.filter((o) => o.etapa === "cerrada").length },
    { k: "anuladas", n: "Anuladas", c: ocurrencias.length - vivas.length },
  ];

  return (
    <div className="fe oc">
      <section className="cabeza">
        <div>
          <p className="ojo">OCURRENCIAS · FALLAS CONOCIDAS Y 5W</p>
          <h1>Ocurrencias</h1>
          <p className="sub">Cada falla con su plan de reacción: si funcionó, el Interventor ABI de su KPI da el visto bueno y se cierra; si hay que mejorar el plan o no funcionó, se investiga con el 5W.</p>
        </div>
        {puede && (
          <div className="oc-acc">
            <Link href="/ocurrencias/nueva" className="oc-bt pri">
              <svg viewBox="0 0 24 24" aria-hidden><path d="M12 5v14M5 12h14" /></svg>Nueva ocurrencia
            </Link>
          </div>
        )}
      </section>

      {props.hecha && <p className="oc-aviso bien" role="status">Se guardó la ocurrencia <b>{props.hecha}</b>.</p>}

      <div className="oc-kpis">
        {puede && (
          <button type="button" className={"oc-kpi" + (disparadores.length ? " mal" : "") + (filtro === "resolver" ? " on" : "")} onClick={() => setFiltro("resolver")}>
            <span>Por resolver</span><b>{disparadores.length}</b><small>disparadores de Gestión</small>
          </button>
        )}
        <button type="button" className={"oc-kpi" + (filtro === "metoca" ? " on" : "")} onClick={() => setFiltro("metoca")}>
          <span>Te toca</span><b>{mias.length}</b><small>5W o visto bueno en tu estación</small>
        </button>
        <button type="button" className={"oc-kpi" + (filtro === "investigacion" ? " on" : "")} onClick={() => setFiltro("investigacion")}>
          <span>En 5W</span><b>{enInv.length}</b><small>investigaciones abiertas</small>
        </button>
        <div className="oc-kpi bien"><span>El plan sirvió</span><b>{pct(conPlan.length ? (100 * sirvio) / conPlan.length : null)}</b><small>{sirvio} de {conPlan.length} con falla conocida</small></div>
        <Link href="/ocurrencias/acciones" className={"oc-kpi" + (vencidas ? " mal" : "")}><span>Acciones vencidas</span><b>{vencidas}</b><small>abiertas con el plazo pasado</small></Link>
        <div className="oc-kpi"><span>Cerradas este mes</span><b>{cerradasMes}</b><small>con o sin 5W</small></div>
      </div>

      <div className="oc-filtros">
        {chips.map((c) => (
          <button key={c.k} type="button" className={"oc-chip" + (filtro === c.k ? " on" : "")} onClick={() => setFiltro(c.k)}>
            {c.n} <i>{c.c}</i>
          </button>
        ))}
        {/* LAS ÁREAS SON LAS DE GESTIÓN (T1, Líneas, Traspaso…), no los indicadores (30 dic 2026: «aquí aparecen los indicadores y deben
            ser las áreas»). Se filtra por el área donde pasó la ocurrencia. */}
        <Selector valor={area} onCambiar={setArea} vacio="Todas las áreas" ariaLabel="Área"
                  opciones={[{ valor: "", etiqueta: "Todas las áreas" }, ...areasDe(procesos, ocurrencias).map((a) => ({ valor: a, etiqueta: a }))]} />
        <input className="oc-buscar" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar código, falla o qué pasó" aria-label="Buscar" />
      </div>

      {lista.length === 0 && porResolver.length === 0 ? (
        <p className="oc-vacio">
          {ocurrencias.length === 0
            ? <>Todavía no hay ocurrencias. {puede && <>Toca <b>Nueva ocurrencia</b> para registrar la primera.</>}</>
            : "Nada con esos filtros."}
        </p>
      ) : (
        <div className="oc-tabla-caja">
          <table className="oc-tabla">
            <thead>
              <tr>
                <th>Ocurrencia</th><th>Falla</th><th className="ocultar-cel">Área</th><th>Plan de reacción</th>
                <th>5W · relevo</th><th className="ocultar-cel">Acciones</th><th aria-label="Abrir" />
              </tr>
            </thead>
            <tbody>
              {porResolver.map((d) => (
                <tr key={"d" + d.id} className="fila" onClick={() => router.push(`/ocurrencias/nueva?disparador=${d.id}`)}>
                  <td><span className="cod">Disparador</span><span className="sub">{diaCorto(d.fecha)}</span></td>
                  <td><span className="fallo">{d.indicador}</span><span className="sub">{d.valor}{d.meta ? ` · meta ${d.meta}` : ""}</span></td>
                  <td className="ocultar-cel">{d.area ?? "—"}<span className="sub">Gestión</span></td>
                  <td><span className="oc-tag mal">Por resolver</span></td>
                  <td><Link className="oc-bt chico pri" href={`/ocurrencias/nueva?disparador=${d.id}`} onClick={(e) => e.stopPropagation()}>Resolver</Link></td>
                  <td className="ocultar-cel num">—</td>
                  <td className="ir" aria-hidden>›</td>
                </tr>
              ))}
              {lista.map((o) => {
                const f = o.falla_id ? falla.get(o.falla_id) : null;
                const acc = accDe.get(o.id) ?? [];
                const vivasA = acc.filter((a) => a.estado !== "cancelada");
                const hechas = vivasA.filter((a) => a.estado === "hecha").length;
                const venc = vivasA.filter((a) => vencida(a, hoy)).length;
                return (
                  <tr key={o.id} className="fila" onClick={() => router.push(`/ocurrencias/${o.id}`)}>
                    <td><Link href={`/ocurrencias/${o.id}`} className="cod" onClick={(e) => e.stopPropagation()}>{o.codigo}</Link>
                      <span className="sub">{diaCorto(o.fecha)}{o.turno ? ` · ${/^turno\b/i.test(o.turno) ? o.turno.toLowerCase() : `turno ${o.turno}`}` : ""}</span></td>
                    <td><span className="fallo">{f ? f.fallo : o.falla_nueva ?? "—"}</span>
                      <span className="sub">{f ? f.causa : o.falla_nueva ? "Falla nueva" : ""}</span></td>
                    <td className="ocultar-cel">{o.proceso ?? "—"}<span className="sub">{nomArea.get(o.area_id ?? "") ?? ""}</span></td>
                    <td>{o.resultado
                      ? <span className={"oc-tag " + (o.resultado === "funciono" ? "bien" : o.resultado === "ajustar" ? "amb" : "mal")}>{RESULTADO[o.resultado]}</span>
                      : "—"}</td>
                    <td><MiniRelevo o={o} a={an.get(o.id) ?? null} /></td>
                    <td className="ocultar-cel num">{vivasA.length ? <>{hechas}/{vivasA.length}{venc ? <span className="sub" style={{ color: "var(--oc-mal)" }}>{venc} vencida{venc > 1 ? "s" : ""}</span> : null}</> : "—"}</td>
                    <td className="ir" aria-hidden>›</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* LO SECUNDARIO, AL FINAL Y CERRADO. */}
      {props.verPlanes && porAprobar > 0 && (
        <details className="oc-mas-info">
          <summary>Cambios a planes de reacción por aprobar ({porAprobar})</summary>
          <div><p className="oc-nota">Están en <Link href="/ocurrencias/planes?ver=aprobar" className="oc-link">Planes de reacción › Por aprobar</Link>.</p></div>
        </details>
      )}
    </div>
  );
}
