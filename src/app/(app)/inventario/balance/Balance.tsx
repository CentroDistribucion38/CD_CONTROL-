"use client";

import { Fragment, useState, useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CuadreFabrica, LineaConsolidado, NotaConteo, Proveniente, Reasignacion } from "@/modulos/inventario/balance";
import { DUENOS_ENVASE, esDueno } from "@/modulos/inventario/duenos";
import { Consolidado } from "./Consolidado";
import { Reasignaciones } from "./Reasignaciones";
import { ComparativoBaja } from "./ComparativoBaja";
import { ProyeccionBaja } from "./ProyeccionBaja";
import type { ProyeccionDia } from "@/modulos/inventario/balance";
import { Rango } from "../../sider/seguimiento/Rango";
import { reasignarPorDestino, reclasificar, quitarReclasificacion } from "./actions";

/* ------------------------------------------------------------------ */
/*  TIPOS                                                              */
/* ------------------------------------------------------------------ */
type Bloque = {
  estado: string;
  alcance: string;
  renglones: number;
  con_alerta: number;
  fisico_cajas: number;
  estibas_casco: number;
  cajas_casco: number;
  dif_cajas: number;
  unidades: number | null;
};

type Fila = {
  fecha: string | null;
  estado: string;
  alcance: string;
  codigo: string;
  material: string | null;
  ubicacion: string | null;
  cajas_estiba: number | null;
  un_caja: number | null;
  fisico_cajas: number;
  estibas_casco: number;
  cajas_casco: number;
  ajuste_cajas: number;
  ajuste_nota: string | null;
  calidad: string | null;
  dif_cajas: number;
  unidades: number | null;
  alerta: string | null;
  reclasificacion_id: number | null;
  cuadre_fabrica?: CuadreFabrica | null;
  provenientes?: Proveniente[];
  notas?: NotaConteo[];
  fisico_estibas?: number | null;
  dif_estibas?: number | null;
  /** Solo en «En casco y sin contar»: en qué estado y ubicación SÍ aparece en el conteo. */
  donde?: { estado: string; ubicaciones: string; cajas: number }[];
};

/* ------------------------------------------------------------------ */
/*  CONSTANTES                                                         */
/* ------------------------------------------------------------------ */
/** Las 5 hojas fijas + la de "Otros estados" (dinámica). */
/* El almacén de SAP de cada hoja (como en Pasivos): Fábrica = AG18, Bodega 38 = AG22; Extrasucio solo existe en AG22 (Bodega 38). */
const HOJAS_FIJAS: { estado: string; alcance: string | null; label: string; alm?: string }[] = [
  { estado: "BAJA",        alcance: "SORTING",    label: "Baja · Fábrica",     alm: "AG18" },
  { estado: "BAJA",        alcance: "PRESORTING",  label: "Baja · Bodega 38",   alm: "AG22" },
  { estado: "LAVADO",      alcance: "SORTING",    label: "Lavado · Fábrica",   alm: "AG18" },
  { estado: "LAVADO",      alcance: "PRESORTING",  label: "Lavado · Bodega 38", alm: "AG22" },
  { estado: "EXTRASUCIO",  alcance: "PRESORTING",  label: "Extrasucio · Bodega 38", alm: "AG22" },
];

/** Estados que YA tienen su propia pestaña — los "otros" son el resto. */
const ESTADOS_FIJOS = new Set(["BAJA", "LAVADO", "EXTRASUCIO"]);

/* BAJA, LAVADO, EXTRASUCIO y RETORNO (envase sano), más a quién pertenece el envase (ANDINA, HEINEKEN): ahí se va con el casco de ese dueño. */
const ESTADOS_DESTINO = ["BAJA", "LAVADO", "EXTRASUCIO", "RETORNO", "NUEVO", ...DUENOS_ENVASE] as const;

/** Lo que de «otros estados» DEBERÍA ir a pasivo: OTROS y MAL ESTADO (lo sano —RETORNO, NUEVO, VACÍO…— no es pasivo). */
const PARA_PASIVO = /OTRO|MAL ?ESTADO/i;
/** Fábrica (AG18): NADA de lo contado puede quedar fuera del pasivo → ahí se muestra todo lo que no sea BAJA/LAVADO/EXTRASUCIO.
 *  Bodega 38 (AG22): con el interruptor, solo OTROS y MAL ESTADO (lo sano no es pasivo). */
const fueraDePasivo = (f: { estado: string; alcance: string }, soloPasivo: boolean) =>
  !ESTADOS_FIJOS.has(f.estado) && (f.alcance === "SORTING" || !soloPasivo || PARA_PASIVO.test(f.estado));
const ALMACEN_DE = (alcance: string) => (alcance === "SORTING" ? "Fábrica · AG18" : alcance === "PRESORTING" ? "Bodega 38 · AG22" : alcance);

/* ------------------------------------------------------------------ */
/*  FORMATO                                                            */
/* ------------------------------------------------------------------ */
function n(v: number | null | undefined, dec = 0): string {
  if (v == null) return "—";
  return v.toLocaleString("es-CO", {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

/* ------------------------------------------------------------------ */
/*  COMPONENTE                                                         */
/* ------------------------------------------------------------------ */
const DIAS_SEM = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** «vie 10 oct 2026» */
const diaLargo = (f: string) => {
  const d = new Date(f + "T12:00:00Z");
  return `${DIAS_SEM[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

export function Balance({
  bloques,
  detalle,
  error,
  fecha,
  dias,
  fechaCasco,
  diasCasco,
  consolidado,
  reasignaciones,
  roturaLinea = [],
  proyeccion = null,
  proyeccionActiva = false,
}: {
  bloques: Bloque[];
  detalle: Fila[];
  error: string | null;
  /** El día del consolidado que se está mirando, y los días que tienen conteo enviado. */
  fecha: string | null;
  dias: string[];
  /** El día del casco que se cruza (se escoge aparte del conteo), y los días que tiene el casco. */
  fechaCasco: string | null;
  diasCasco: string[];
  /** La hoja «Consolidado»: todo lo contado el día, para filtrar y reasignar estados. */
  consolidado: LineaConsolidado[];
  /** La hoja «Reasignaciones»: el registro de los cambios de estado del día. */
  reasignaciones: Reasignacion[];
  /** La rotura de línea que se subió al pasivo de ese día (causal ROTURA DE LINEA), para el Excel de lo pendiente por darle de baja. */
  roturaLinea?: { codigo: string; descripcion: string; unidades: number; almacen: string; unidades_por_caja: number | null; cajas_por_estiba: number | null }[];
  /** LA PROYECCIÓN DE BAJA vigente ese día y cómo se repartió (null si no hay). `proyeccionActiva`: el botón sale (hoy solo en pruebas). */
  proyeccion?: ProyeccionDia | null;
  proyeccionActiva?: boolean;
}) {
  const router = useRouter();
  const [cambiando, startCambio] = useTransition();
  const [hojaIdx, setHojaIdx] = useState(0);
  const [reclas, setReclas] = useState<Fila | null>(null);
  /** El material con la cuenta del cuadre de fábrica abierta. */
  const [verCuenta, setVerCuenta] = useState<string | null>(null);
  const [verNotas, setVerNotas] = useState<string | null>(null);
  const [nuevoEstado, setNuevoEstado] = useState("");
  const [motivo, setMotivo] = useState("");
  /* Las ubicaciones (renglones del conteo) de ese material que se van a mover: por defecto todas, y se desmarcan las que se quedan. */
  const [marcadasReclas, setMarcadasReclas] = useState<Set<string>>(new Set());
  const [errorReclas, setErrorReclas] = useState<string | null>(null);
  /* Lo último que se movió, para que se vea que sí pasó. */
  const [avisoMov, setAvisoMov] = useState<string | null>(null);
  /* A qué estado va CADA ubicación: así se pasan varias de una sola vez, cada una a su estado. */
  const [destinoLinea, setDestinoLinea] = useState<Record<string, string>>({});
  /* Cuántas cajas pasa CADA ubicación (texto de la casilla): vacío o todas = la ubicación entera. */
  const [cajasPasar, setCajasPasar] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  /* «Otros estados»: por defecto SOLO lo que debe ir a pasivo (OTROS y MAL ESTADO), para saber qué falta reasignar. */
  const [soloPasivo, setSoloPasivo] = useState(true);
  /* EXPORTAR LO PENDIENTE POR DARLE DE BAJA (las dos hojas de Baja, en la plantilla de «Conteos»). */
  const [armandoBaja, setArmandoBaja] = useState(false);
  const [malBaja, setMalBaja] = useState<string | null>(null);
  /* EL COMPARATIVO POR DÍAS de lo pendiente por darle de baja (el icono al lado del exportar). */
  const [verComparativo, setVerComparativo] = useState(false);
  const [verProyeccion, setVerProyeccion] = useState(false);
  const superanProy = proyeccion?.resumen.filter((r) => r.supera).length ?? 0;
  async function exportarPendienteBaja() {
    if (!fecha) return;
    setArmandoBaja(true); setMalBaja(null);
    try {
      const { armarLibroBajaPendiente } = await import("@/modulos/inventario/libro-baja-pendiente");
      const buf = await armarLibroBajaPendiente({ fecha, filas: detalle, roturaLinea });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `pendiente-baja-${fecha}.xlsx`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch { setMalBaja("No se pudo armar el Excel. Vuelve a intentar.") }
    finally { setArmandoBaja(false) }
  }

  /* Detectar si hay filas con estados "otros" (RETORNO, NUEVO, OTROS,
     LLENO, VACÍO, etc.) para mostrar la pestaña extra. */
  const hayOtros = useMemo(
    () => detalle.some((f) => !ESTADOS_FIJOS.has(f.estado)),
    [detalle],
  );

  /* La lista completa de hojas: las 5 fijas + "Otros estados" si hay. */
  const HOJAS = useMemo(() => {
    const h = [...HOJAS_FIJAS];
    if (hayOtros) h.push({ estado: "__OTROS__", alcance: null, label: "Otros estados" });
    return h;
  }, [hayOtros]);

  const hoja = HOJAS[hojaIdx] ?? HOJAS[0];
  const esOtros = hoja.estado === "__OTROS__";

  /* Filas de la hoja activa. */
  const filas = useMemo(
    () => {
      if (esOtros) {
        return detalle.filter((f) => fueraDePasivo(f, soloPasivo))
          .sort((a, b) => (a.alcance === b.alcance ? 0 : a.alcance === "SORTING" ? -1 : 1) || a.codigo.localeCompare(b.codigo, "es", { numeric: true }) || a.estado.localeCompare(b.estado));
      }
      return detalle.filter(
        (f) =>
          f.estado === hoja.estado &&
          (hoja.alcance === null || f.alcance === hoja.alcance),
      );
    },
    [detalle, hoja, esOtros, soloPasivo],
  );

  /* «SI EL FÍSICO ESTÁ EN 0, QUE NO LO MUESTRE»: arriba solo lo contado; lo que está en el casco y no
     se contó va en una tabla aparte, abajo, como alerta para actualizar el casco. */
  const principales = useMemo(() => filas.filter((f) => f.fisico_cajas !== 0), [filas]);
  const sinFisico = useMemo(() => filas.filter((f) => f.fisico_cajas === 0), [filas]);
  const suma = (rs: Fila[], k: "fisico_cajas" | "estibas_casco" | "cajas_casco" | "ajuste_cajas" | "dif_cajas") =>
    rs.reduce((t, f) => t + (f[k] ?? 0), 0);
  const bloque = principales.length ? {
    fisico_cajas: suma(principales, "fisico_cajas"), estibas_casco: suma(principales, "estibas_casco"),
    cajas_casco: suma(principales, "cajas_casco"), dif_cajas: suma(principales, "dif_cajas"),
    con_alerta: principales.filter((f) => f.alerta).length,
  } : undefined;

  /* Las ubicaciones del material abierto en el modal: sus renglones del consolidado del día, en su estado y zona. */
  const lineasReclas = useMemo(() => {
    if (!reclas) return [] as LineaConsolidado[];
    const zona = reclas.alcance === "SORTING" ? "Fábrica" : reclas.alcance === "PRESORTING" ? "Bodega 38" : null;
    return consolidado.filter((l) => l.codigo === reclas.codigo && l.estado.trim().toUpperCase() === reclas.estado.trim().toUpperCase() && (!zona || l.zona === zona));
  }, [reclas, consolidado]);
  const marcadasModal = lineasReclas.filter((l) => marcadasReclas.has(l.clave));
  /** Las cajas que pasan de esa ubicación: lo que se escribió (entre 1 y las que tiene) o todas. */
  const cajasDe = (l: LineaConsolidado) => {
    const t = cajasPasar[l.clave]; if (t == null || t === "") return l.cajas;
    const x = Math.floor(Number(t)); return Number.isFinite(x) && x >= 1 ? Math.min(x, l.cajas) : l.cajas;
  };
  const alternarReclas = (clave: string) => setMarcadasReclas((m) => { const x = new Set(m); if (x.has(clave)) x.delete(clave); else x.add(clave); return x });

  /* ---- handlers reclasificación ---- */
  function abrirReclas(f: Fila) {
    setReclas(f);
    setErrorReclas(null);
    {
      const zona = f.alcance === "SORTING" ? "Fábrica" : f.alcance === "PRESORTING" ? "Bodega 38" : null;
      const ls = consolidado.filter((l) => l.codigo === f.codigo && l.estado.trim().toUpperCase() === f.estado.trim().toUpperCase() && (!zona || l.zona === zona));
      const ini = ESTADOS_DESTINO.find((e) => e !== f.estado) ?? ESTADOS_DESTINO[0];
      setMarcadasReclas(new Set(ls.map((l) => l.clave)));
      setDestinoLinea(Object.fromEntries(ls.map((l) => [l.clave, ini])));
      setCajasPasar({});
    }
    setNuevoEstado(
      ESTADOS_DESTINO.find((e) => e !== f.estado) ?? ESTADOS_DESTINO[0],
    );
    setMotivo("");
  }

  function enviarReclas() {
    if (!reclas) return;
    setErrorReclas(null);
    /* Con las ubicaciones a la vista: se mueven SOLO las marcadas (por renglón del conteo). */
    if (lineasReclas.length > 0) {
      if (!marcadasModal.length) { setErrorReclas("Marca al menos una ubicación."); return }
      /* Las marcadas se agrupan por el estado al que va cada una y se pasan todas de una vez. */
      const grupos = new Map<string, { ids: string[]; partes: Record<string, number> }>();
      for (const l of marcadasModal) {
        const d = destinoLinea[l.clave] ?? nuevoEstado;
        const g = grupos.get(d) ?? { ids: [], partes: {} };
        g.ids.push(...l.ids);
        if (cajasDe(l) < l.cajas && l.ids.length === 1) g.partes[l.ids[0]] = cajasDe(l);
        grupos.set(d, g);
      }
      const resumen = [...grupos.entries()].map(([d, g]) => `${g.ids.length} → ${d}`).join(" · ");
      startTransition(async () => {
        try {
          const fd = new FormData();
          fd.set("fecha", reclas.fecha ?? fecha ?? "");
          fd.set("motivo", motivo);
          fd.set("grupos", JSON.stringify([...grupos.entries()].map(([estado_nuevo, g]) => ({ estado_nuevo, ids: g.ids, partes: g.partes }))));
          const r = await reasignarPorDestino(fd);
          if ("error" in r && r.error) { setErrorReclas(r.error); return }
          setAvisoMov(`${reclas.codigo} ${reclas.material ?? ""}: pasaron ${resumen} (renglones del conteo).`);
          setReclas(null);
          router.refresh();
        } catch (e) {
          console.error(e);
          setErrorReclas(e instanceof Error ? e.message : "No se pudo mover. Intenta otra vez.");
        }
      });
      return;
    }
    startTransition(async () => {
      const fd = new FormData();
      fd.set("codigo", reclas.codigo);
      fd.set("fecha", reclas.fecha ?? "");
      fd.set("estado_original", reclas.estado);
      fd.set("estado_nuevo", nuevoEstado);
      fd.set("motivo", motivo);
      await reclasificar(fd);
      setReclas(null);
    });
  }

  function quitarReclas(f: Fila) {
    if (!f.reclasificacion_id) return;
    startTransition(async () => {
      const fd = new FormData();
      fd.set("codigo", f.codigo);
      fd.set("fecha", f.fecha ?? fecha ?? "");
      await quitarReclasificacion(fd);
    });
  }

  const tieneData = detalle.length > 0 || bloques.length > 0 || consolidado.length > 0;

  return (
    <>
      {/* ---- CABECERA ---- */}
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · BALANCE</p>
          <h1>Balance de materiales</h1>
          <p className="sub">
            El conteo del día que escojas (el mismo consolidado de la BD) contra el casco del día
            que escojas. Si un almacén no se guardó ese día, se toma su último guardado antes. Casco de
            vidrio: Bodega 38 cruza BAJA (Inventario) y EXTRASUCIO; Fábrica cruza BAJA (Inventario) y LAVADO (Lavado con baja).
          </p>
        </div>
        {/* «PUEDO TOMAR EL CONSOLIDADO DEL VIERNES O DE CUALQUIER DÍA QUE QUIERA.» */}
        {/* «YO ELIJO CUÁL CONTEO Y CUÁL CASCO TOMAR, DE FECHAS.» */}
        <div className="bal-dias">
          {/* CALENDARIO, COMO EN TRASPASOS: solo se pueden tocar los días que tienen conteo (o casco). */}
          <div className="sd bal-cal">
            <Rango rotulo="Conteo del día" desde={fecha ?? ""} hasta={fecha ?? ""}
                   dias={dias.map((d) => ({ fecha: d, hl_zlde: 0, viajes: 1 }))}
                   alElegir={(d) => startCambio(() => router.push(`/inventario/balance?fecha=${d}${fechaCasco ? `&casco=${fechaCasco}` : ""}`))} />
          </div>
          <div className="sd bal-cal">
            <Rango rotulo="Casco del día" desde={fechaCasco ?? ""} hasta={fechaCasco ?? ""}
                   dias={diasCasco.map((d) => ({ fecha: d, hl_zlde: 0, viajes: 1 }))}
                   alElegir={(d) => startCambio(() => router.push(`/inventario/balance?${fecha ? `fecha=${fecha}&` : ""}casco=${d}`))} />
          </div>
          {cambiando && <em>Trayendo…</em>}
        </div>
      </section>

      {avisoMov && (
        <p className="bal-aviso-mov" role="status">{avisoMov}<button type="button" onClick={() => setAvisoMov(null)} aria-label="Cerrar aviso">×</button></p>
      )}

      {error && (
        <p className="aviso-error" style={{ padding: "1rem", color: "var(--fe-mal)" }}>
          Error: {error}
        </p>
      )}

      {!tieneData && !error && (
        <p style={{ padding: "2rem 1rem", opacity: 0.5 }}>
          No hay datos de balance. Verifica que hayas corrido el conteo y el
          casco.
        </p>
      )}

      {tieneData && (
        <>
          {/* ---- PESTAÑAS ---- */}
          <nav className="bal-tabs" role="tablist" aria-label="Estados del casco">
            {HOJAS.map((h, i) => {
              const k = `${h.estado}|${h.alcance ?? "ALL"}`;
              const esOtrosTab = h.estado === "__OTROS__";
              /* Para la pestaña "otros" calculamos el badge a mano. */
              const b = esOtrosTab
                ? (() => {
                    const fs = detalle.filter((f) => fueraDePasivo(f, soloPasivo));
                    return fs.length ? { renglones: fs.length, con_alerta: fs.filter((f) => f.alerta).length } : null;
                  })()
                : (() => {
                    /* EXTRASUCIO: alcance null → no filtrar por alcance. */
                    const match = bloques.find(
                      (bl) =>
                        bl.estado === h.estado &&
                        (h.alcance === null || bl.alcance === h.alcance),
                    );
                    return match ? { renglones: match.renglones, con_alerta: match.con_alerta } : null;
                  })();
              return (
                <button
                  key={k}
                  role="tab"
                  aria-selected={i === hojaIdx}
                  className={`bal-tab ${i === hojaIdx ? "activa" : ""}`}
                  onClick={(e) => { setHojaIdx(i); e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" }) }}
                >
                  <span className="bal-tab-label">{h.label}</span>
                  {h.alm && <span className={"bal-tab-alm" + (h.alm === "AG18" ? " a18" : h.alm === "AG22" ? " a22" : "")} title="Almacén en SAP">{h.alm}</span>}
                  {/* «QUE QUEDE ASÍ»: cuántos materiales en gris y, si hay, cuántos con alerta en rojo. */}
                  {b && <span className="bal-tab-n" title="materiales">{b.renglones}</span>}
                  {b && b.con_alerta > 0 && <span className="bal-tab-al" title="con alerta">{b.con_alerta}</span>}
                </button>
              );
            })}
            {/* AL FINAL, DESPUÉS DE «OTROS ESTADOS»: el consolidado, donde se reasignan los estados. */}
            <button role="tab" aria-selected={hojaIdx < 0} className={`bal-tab ${hojaIdx < 0 ? "activa" : ""}`} onClick={(e) => { setHojaIdx(-1); e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" }) }}>
              <span className="bal-tab-label">Consolidado</span>
              <span className="bal-tab-n" title="materiales">{consolidado.length}</span>
            </button>
            {/* Y DESPUÉS DEL CONSOLIDADO: el registro de lo que se reasignó. */}
            <button role="tab" aria-selected={hojaIdx === -2} className={`bal-tab ${hojaIdx === -2 ? "activa" : ""}`} onClick={(e) => { setHojaIdx(-2); e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" }) }}>
              <span className="bal-tab-label">Reasignaciones</span>
              <span className="bal-tab-n" title="cambios de estado">{reasignaciones.length}</span>
            </button>
          </nav>

          {hojaIdx === -2 ? <Reasignaciones lineas={reasignaciones} /> : hojaIdx < 0 ? <Consolidado lineas={consolidado} fecha={fecha} /> : (<>
          {/* ---- «OTROS ESTADOS»: qué se quedó por fuera del pasivo, por almacén ---- */}
          {esOtros && (
            <div className="bal-otros-barra">
              <label className="bal-otros-sw">
                <input type="checkbox" checked={soloPasivo} onChange={(e) => setSoloPasivo(e.target.checked)} />
                <b>Solo lo que debe ir a pasivo</b>
                <small>Fábrica: se muestra TODO lo que no sea baja/lavado/extrasucio · Bodega 38: solo OTROS y MAL ESTADO (RETORNO, NUEVO, VACÍO… son sanos){soloPasivo ? "" : " — apagado: se ve todo"}</small>
              </label>
              {(["SORTING", "PRESORTING"] as const).map((al) => {
                const rs = principales.filter((f) => f.alcance === al);
                const cj = rs.reduce((t, f) => t + f.fisico_cajas, 0);
                const un = rs.reduce((t, f) => t + (f.un_caja ? f.fisico_cajas * f.un_caja : 0), 0);
                return (
                  <span key={al} className={"bal-otros-chip" + (rs.length ? " hay" : "")}>
                    <b>{ALMACEN_DE(al)}</b> {rs.length ? <>{rs.length} {rs.length === 1 ? "renglón" : "renglones"} · {n(cj)} cajas · {n(un)} u por reasignar</> : "nada por reasignar — todo está en pasivo"}
                  </span>
                );
              })}
            </div>
          )}

          {/* ---- RESUMEN DEL BLOQUE ---- */}
          {bloque && (
            <div className="bal-resumen-bloque">
              <span>
                <b>{n(bloque.fisico_cajas)}</b> cajas físicas
              </span>
              <span>
                <b>{n(bloque.estibas_casco)}</b> estibas casco
              </span>
              <span>
                <b>{n(bloque.cajas_casco)}</b> cajas casco
              </span>
              <span className={bloque.dif_cajas ? "bal-dif" : ""}>
                dif <b>{n(bloque.dif_cajas)}</b> cajas
              </span>
              {bloque.con_alerta > 0 && (
                <span className="bal-alertas">
                  {bloque.con_alerta} alertas
                </span>
              )}
              {sinFisico.length > 0 && (
                <span className="bal-alertas">
                  {sinFisico.length} en casco sin contar (abajo)
                </span>
              )}
              {/* LA PROYECCIÓN DE BAJA (30 dic 2026: «aquí»): se carga desde una fecha y se descuenta del pendiente por baja.
                  Va primero y junto a los otros dos (31 dic: «acomoda que se ve feo»): en el orden del proceso, primero lo que se
                  proyecta y luego lo que se exporta. */}
              {proyeccionActiva && hoja.estado === "BAJA" && fecha && (
                <button type="button" className="bal-exp-baja bal-proy-baja" onClick={() => setVerProyeccion(true)}
                        title={proyeccion ? `Proyección vigente desde ${proyeccion.desde}: se descuenta del pendiente por baja (primero AG22, luego AG18)` : "Cargar la proyección de baja desde una fecha"}>
                  Proyección de baja{superanProy > 0 && <i aria-label={`${superanProy} materiales con el pendiente por encima de la proyección`}>{superanProy}</i>}
                </button>
              )}
              {hoja.estado === "BAJA" && fecha && (
                <button type="button" className="bal-exp-baja" disabled={armandoBaja} onClick={exportarPendienteBaja}
                        title="Un Excel con lo pendiente por darle de baja en Fábrica (SORTING) y Bodega 38 (PRESORTING) más la rotura de línea del pasivo del día, con las columnas de la hoja Conteos del CONSOLIDADO_BAJA">
                  {armandoBaja ? "Armando el Excel…" : "Exportar pendiente de baja"}
                </button>
              )}
              {hoja.estado === "BAJA" && fecha && (
                <button type="button" className="bal-cmp-baja" onClick={() => setVerComparativo(true)}
                        title="Comparativo por días: cuántas unidades pendientes de baja hay cada día (SORTING, PRESORTING y rotura de línea, por SKU), cuánto subió o bajó; para copiar y compartir"
                        aria-label="Comparativo por días del pendiente de baja">
                  <svg viewBox="0 0 24 24" aria-hidden><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
                </button>
              )}
              {verProyeccion && fecha && <ProyeccionBaja fecha={fecha} proyeccion={proyeccion} cerrar={() => setVerProyeccion(false)} />}
              {verComparativo && fecha && <ComparativoBaja fecha={fecha} fechaCasco={fechaCasco} dias={dias} cerrar={() => setVerComparativo(false)} />}
              {malBaja && <span className="bal-alertas" role="alert">{malBaja}</span>}
            </div>
          )}

          {/* ---- TABLA ---- */}
          {principales.length > 0 && (
            <div className="bal-tabla-wrap">
              <table className="bal-tabla bal-hoja">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Material</th>
                    {esOtros && <th>Estado</th>}
                    <th className="r" title="Cajas por estiba (maestro)">Factor estiba</th>
                    <th className="r" title="Unidades por caja (maestro)">Factor caja</th>
                    <th className="r">Físico (cajas)</th>
                    <th className="r">Estibas casco</th>
                    <th className="r">Cajas casco</th>
                    <th className="r">Ajuste</th>
                    <th className="r">Dif cajas</th>
                    <th className="r" title="Dif cajas × factor caja">Dif unidades</th>
                    <th>Alerta</th>
                    <th className="bal-col-acc"></th>
                  </tr>
                </thead>
                <tbody>
                  {principales.map((f, i) => {
                    const cf = f.cuadre_fabrica;
                    /* ANDINA / HEINEKEN: la fila trae los códigos reales que se reasignaron ahí (el ojito). */
                    const dueno = esDueno(f.codigo);
                    const pv = dueno && f.provenientes?.length ? f.provenientes : null;
                    const llave = `${f.estado}|${f.alcance}|${f.codigo}`;
                    const abierta = !!(cf || pv) && verCuenta === llave;
                    const notas = f.notas?.length ? f.notas : null;
                    const notasAbiertas = !!notas && verNotas === llave;
                    const nuevoAlm = esOtros && (i === 0 || principales[i - 1].alcance !== f.alcance);
                    const delAlm = nuevoAlm ? principales.filter((x) => x.alcance === f.alcance) : [];
                    return (
                    <Fragment key={i}>
                    {nuevoAlm && (
                      <tr className="g"><td colSpan={13}>
                        {ALMACEN_DE(f.alcance)} · {delAlm.length} {delAlm.length === 1 ? "material" : "materiales"} · {n(delAlm.reduce((t, x) => t + x.fisico_cajas, 0))} cajas
                      </td></tr>
                    )}
                    <tr className={(f.alerta ? "con-alerta" : "") + (abierta ? " bal-abierta" : "")}>
                      <td className="mono">
                        {cf || pv ? (
                          <button type="button" className="bal-cod-bt" aria-expanded={abierta} title={pv ? "Ver qué códigos se reasignaron aquí" : "Ver de dónde salen las estibas casco"}
                                  onClick={() => setVerCuenta(abierta ? null : llave)}>{f.codigo}</button>
                        ) : f.codigo}
                      </td>
                      <td>{f.material ?? "—"}
                        {notas && (
                          <button type="button" className="bal-ojo bal-ojo-nota" aria-expanded={notasAbiertas}
                                  aria-label={`Ver las notas del conteo de ${f.codigo}`}
                                  onClick={() => setVerNotas(notasAbiertas ? null : llave)}>
                            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                              <path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                              <circle cx="12" cy="12" r="3.2" fill="currentColor" />
                            </svg>
                            <span className="bal-tip bal-tip-der" role="tooltip">
                              <b>Notas del conteo ({notas.length})</b>
                              {notas.slice(0, 3).map((x, j) => <span key={j}>«{x.nota}»</span>)}
                              {notas.length > 3 && <small>y {notas.length - 3} más…</small>}
                              <small>Toca para ver dónde las escribieron.</small>
                            </span>
                          </button>
                        )}
                      </td>
                      {esOtros && <td><b className={f.alcance === "SORTING" || PARA_PASIVO.test(f.estado) ? "bal-est-otro" : ""}>{f.estado}</b></td>}
                      <td className={`r ${f.cajas_estiba || dueno ? "" : "bal-falta"}`}>{f.cajas_estiba ? n(f.cajas_estiba) : dueno ? "—" : "falta"}</td>
                      <td className={`r ${f.un_caja || dueno ? "" : "bal-falta"}`}>{f.un_caja ? n(f.un_caja) : dueno ? "—" : "falta"}</td>
                      <td className="r">{n(f.fisico_cajas)}</td>
                      <td className="r">
                        {cf ? (
                          <span className="bal-est-cf">
                            {n(f.estibas_casco, 2)}
                            {/* EL OJITO: dice en una línea que aquí se agregó la diferencia; tocarlo abre la cuenta. */}
                            <button type="button" className="bal-ojo" aria-expanded={abierta}
                                    aria-label={`Ver la cuenta de las estibas casco de ${f.codigo}`}
                                    onClick={() => setVerCuenta(abierta ? null : llave)}>
                              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                                <path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                                <circle cx="12" cy="12" r="3.2" fill="currentColor" />
                              </svg>
                              <span className="bal-tip" role="tooltip">
                                <b>Casco: inventario + lavado con baja</b>
                                {n(cf.inventario, 2)} + {n(cf.lavado, 2)} = <b>{n(cf.estibas, 2)}</b>
                                <small>Pendiente por baja: {n(cf.conteo_estibas, 2)} contado − {n(cf.casco, 2)} = <b>{n(cf.diferencia, 2)}</b> est. Toca para ver la cuenta.</small>
                              </span>
                            </button>
                          </span>
                        ) : pv ? (
                          <span className="bal-est-cf">
                            {n(f.estibas_casco, 2)}
                            {/* EL OJITO de ANDINA / HEINEKEN: tocarlo abre los códigos que se reasignaron aquí. */}
                            <button type="button" className="bal-ojo" aria-expanded={abierta}
                                    aria-label={`Ver los códigos reasignados a ${f.codigo}`}
                                    onClick={() => setVerCuenta(abierta ? null : llave)}>
                              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                                <path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                                <circle cx="12" cy="12" r="3.2" fill="currentColor" />
                              </svg>
                              <span className="bal-tip" role="tooltip">
                                <b>Reasignado a {f.codigo}</b>
                                {pv.length} {pv.length === 1 ? "código" : "códigos"} · {n(f.fisico_estibas, 2)} estibas
                                <small>Toca para ver cuáles son.</small>
                              </span>
                            </button>
                          </span>
                        ) : n(f.estibas_casco, dueno ? 2 : 0)}
                      </td>
                      <td className="r">{n(f.cajas_casco)}</td>
                      <td className="r">
                        {f.ajuste_cajas ? n(f.ajuste_cajas) : ""}
                        {f.ajuste_nota && (
                          <span className="bal-nota" title={f.ajuste_nota}>
                            {" "}
                            *
                          </span>
                        )}
                      </td>
                      <td className={`r ${(dueno ? f.dif_estibas : f.dif_cajas) ? "bal-dif" : ""}`}>
                        {dueno ? <>{n(f.dif_estibas, 2)} <small>est.</small></> : n(f.dif_cajas)}
                      </td>
                      <td className="r">{n(f.unidades)}</td>
                      <td className="bal-alerta-cel">{f.alerta ?? ""}</td>
                      <td className="bal-col-acc">
                        {dueno ? null : f.reclasificacion_id ? (
                          <button
                            className="bal-btn-reclas revert"
                            title="Quitar reclasificación"
                            onClick={() => quitarReclas(f)}
                            disabled={pending}
                          >
                            ↩
                          </button>
                        ) : (
                          <button
                            className="bal-btn-reclas"
                            title="Cambiar estado"
                            onClick={() => abrirReclas(f)}
                            disabled={pending}
                          >
                            ⇄
                          </button>
                        )}
                      </td>
                    </tr>
                    {notasAbiertas && notas && (
                      <tr className="bal-cf-fila">
                        <td colSpan={13}>
                          <div className="bal-cf">
                            <p className="bal-cf-tit"><b>{f.codigo}</b> {f.material ?? ""} · notas escritas en el conteo <span>(lo que quien contó anotó en el comentario del renglón)</span></p>
                            <div className="bal-tabla-wrap">
                              <table className="bal-tabla">
                                <thead><tr><th>Ubicación</th><th className="r">Cajas</th><th>Nota</th><th>Recorrido</th></tr></thead>
                                <tbody>
                                  {notas.map((x, j) => (
                                    <tr key={j}><td>{x.ubicacion}</td><td className="r">{n(x.cajas)}</td><td><b>{x.nota}</b></td><td>{x.recorrido ?? "—"}</td></tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    {abierta && pv && (
                      <tr className="bal-cf-fila">
                        <td colSpan={12}>
                          <div className="bal-cf">
                            <p className="bal-cf-tit"><b>{f.codigo}</b> · códigos reasignados aquí <span>(cada uno se pasa a estibas con SU factor de estiba; la diferencia es contra las estibas casco de {f.codigo})</span></p>
                            <div className="bal-tabla-wrap">
                              <table className="bal-tabla">
                                <thead><tr><th>Código</th><th>Material</th><th>Ubicación</th><th className="r">Cajas</th><th className="r">Cajas por estiba</th><th className="r">Estibas</th><th className="r">Unidades</th></tr></thead>
                                <tbody>
                                  {pv.map((x) => (
                                    <tr key={`${x.codigo}|${x.ubicacion}`}>
                                      <td className="mono">{x.codigo}</td><td>{x.material ?? "—"}</td><td>{x.ubicacion}{x.renglones > 1 ? ` · ${x.renglones} renglones` : ""}</td>
                                      <td className="r">{n(x.cajas)}</td>
                                      <td className={`r ${x.cajas_estiba ? "" : "bal-falta"}`}>{x.cajas_estiba ? n(x.cajas_estiba) : "falta"}</td>
                                      <td className="r">{x.estibas == null ? "—" : n(x.estibas, 2)}</td>
                                      <td className="r">{x.unidades == null ? "—" : n(x.unidades)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                                <tfoot><tr><td colSpan={3}><b>Total</b></td><td className="r"><b>{n(f.fisico_cajas)}</b></td><td></td><td className="r"><b>{n(f.fisico_estibas, 2)}</b></td><td className="r"><b>{n(pv.reduce((t, x) => t + (x.unidades ?? 0), 0))}</b></td></tr></tfoot>
                              </table>
                            </div>
                            <p className="bal-cf-tit"><span>Estibas casco de {f.codigo}: <b>{n(f.estibas_casco, 2)}</b> · diferencia <b>{n(f.dif_estibas, 2)}</b> estibas. Esto también va a la base de Pasivos (causal {f.codigo}).</span></p>
                          </div>
                        </td>
                      </tr>
                    )}
                    {abierta && cf && (
                      <tr className="bal-cf-fila">
                        <td colSpan={12}>
                          <div className="bal-cf">
                            <p className="bal-cf-tit"><b>{f.codigo}</b> {f.material ?? ""} · estibas casco y pendiente por baja <span>(el Casco no se cambia: la cuenta se hace aquí; su Lavado con baja ya no se cuenta en Lavado · Fábrica)</span></p>
                            <ol>
                              <li><span>Estibas casco · Baja Fábrica</span>
                                <b>{n(cf.inventario, 2)} + {n(cf.lavado, 2)} = {n(cf.casco, 2)}</b>
                                <small>Inventario casco de vidrio + Lavado con baja · × {n(cf.factor)} = {n(f.cajas_casco)} cajas</small></li>
                              <li><span>Conteo · BAJA en Fábrica</span>
                                <b>{n(cf.conteo_estibas, 2)} est.</b>
                                <small>{n(cf.conteo_cajas)} cajas ÷ {n(cf.factor)} por estiba</small></li>
                              <li><span>La cuenta</span>
                                <b>{n(cf.conteo_estibas, 2)} − {n(cf.casco, 2)}</b>
                                <small>lo contado en BAJA menos las estibas casco</small></li>
                              <li className="res"><span>{cf.diferencia >= 0 ? "Pendiente por baja" : "Sobra en casco"}</span>
                                <b>{n(Math.abs(cf.diferencia), 2)} est.</b>
                                <small>× {n(cf.factor)} = {n(Math.abs(cf.diferencia) * cf.factor)} cajas (la Dif cajas)</small></li>
                            </ol>
                          </div>
                        </td>
                      </tr>
                    )}
                    </Fragment>
                    );
                  })}
                </tbody>
                {principales.length > 1 && (
                  <tfoot>
                    <tr>
                      <td colSpan={esOtros ? 5 : 4}>
                        <b>Total</b>
                      </td>
                      <td className="r">
                        <b>
                          {n(principales.reduce((s, f) => s + f.fisico_cajas, 0))}
                        </b>
                      </td>
                      <td className="r">
                        <b>
                          {n(principales.reduce((s, f) => s + f.estibas_casco, 0))}
                        </b>
                      </td>
                      <td className="r">
                        <b>
                          {n(principales.reduce((s, f) => s + f.cajas_casco, 0))}
                        </b>
                      </td>
                      <td className="r">
                        <b>
                          {n(principales.reduce((s, f) => s + f.ajuste_cajas, 0))}
                        </b>
                      </td>
                      <td className="r">
                        <b>
                          {n(principales.reduce((s, f) => s + f.dif_cajas, 0))}
                        </b>
                      </td>
                      <td className="r">
                        <b>
                          {n(
                            principales.reduce(
                              (s, f) => s + (f.unidades ?? 0),
                              0,
                            ),
                          )}
                        </b>
                      </td>
                      <td></td>
                      <td></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}


          {/* ---- EN CASCO Y SIN CONTAR: alerta para actualizar el casco ---- */}
          {sinFisico.length > 0 && (
            <section className="bal-pendientes">
              <h3>
                En casco y sin contar <span>{sinFisico.length}</span>
              </h3>
              <p>
                El casco del {fechaCasco ? diaLargo(fechaCasco) : "día"} tiene estas estibas, pero en el conteo del{" "}
                {fecha ? diaLargo(fecha) : "día"} no aparecen. Actualiza el casco (o revisa el conteo).
              </p>
              <div className="bal-tabla-wrap">
                <table className="bal-tabla bal-hoja">
                  <thead>
                    <tr>
                      <th>Código</th>
                      <th>Material</th>
                      <th className="r">Estibas casco</th>
                      <th className="r">Cajas casco</th>
                      <th className="r">Unidades</th>
                      <th>Dónde está en el conteo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sinFisico.map((f, i) => (
                      <tr key={i} className="con-alerta">
                        <td className="mono">{f.codigo}</td>
                        <td>{f.material ?? "—"}</td>
                        <td className="r">{n(f.estibas_casco)}</td>
                        <td className="r">{n(f.cajas_casco)}</td>
                        <td className="r">{n(f.un_caja ? f.cajas_casco * f.un_caja : null)}</td>
                        <td>
                          {f.donde?.length
                            ? f.donde.map((d) => (
                                <div key={d.estado}><b>{d.estado}</b>{d.ubicaciones ? `: ${d.ubicaciones}` : ""} <small>({n(d.cajas)} cajas)</small></div>
                              ))
                            : <span className="mut">No aparece en el conteo en ningún estado</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {sinFisico.length > 1 && (
                    <tfoot>
                      <tr>
                        <td colSpan={2}><b>Total</b></td>
                        <td className="r"><b>{n(suma(sinFisico, "estibas_casco"))}</b></td>
                        <td className="r"><b>{n(suma(sinFisico, "cajas_casco"))}</b></td>
                        <td className="r"><b>{n(sinFisico.reduce((t, f) => t + (f.un_caja ? f.cajas_casco * f.un_caja : 0), 0))}</b></td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </section>
          )}

          {filas.length === 0 && (
            <p className="bal-sin-filas">
              {esOtros
                ? (soloPasivo ? "Nada por reasignar: todo lo contado en Fábrica está en BAJA, LAVADO o EXTRASUCIO, y en Bodega 38 no hay renglones en OTROS ni MAL ESTADO." : "No hay envases con otros estados para reclasificar.")
                : <>No hay renglones de <b>{hoja.estado}</b> en{" "}
                    <b>{hoja.alcance === "SORTING" ? "Fábrica (AG18)" : hoja.alcance === "PRESORTING" ? "Bodega 38 (AG22)" : "todas las ubicaciones"}</b>.</>}
            </p>
          )}
          </>)}
        </>
      )}

      {/* ---- MODAL RECLASIFICACIÓN: todo recto, claro, cada ubicación con su propio estado ---- */}
      {reclas && (() => {
        const totalCajas = lineasReclas.reduce((t, l) => t + l.cajas, 0);
        const marcCajas = marcadasModal.reduce((t, l) => t + cajasDe(l), 0);
        const maxCajas = Math.max(1, ...lineasReclas.map((l) => l.cajas));
        const hay = lineasReclas.length > 0;
        const pct = totalCajas ? (marcCajas / totalCajas) * 100 : 0;
        const destinos = ESTADOS_DESTINO.filter((e) => e !== reclas.estado);
        const destDe = (l: LineaConsolidado) => destinoLinea[l.clave] ?? nuevoEstado;
        /* A dónde va lo marcado: un solo estado, o «VARIOS» si cada ubicación va a uno distinto. */
        const porDestino = new Map<string, number>();
        for (const l of marcadasModal) porDestino.set(destDe(l), (porDestino.get(destDe(l)) ?? 0) + cajasDe(l));
        const resumenDestino = hay ? (porDestino.size === 0 ? nuevoEstado : porDestino.size === 1 ? [...porDestino.keys()][0] : "VARIOS") : nuevoEstado;
        const botonMover = pending ? "Guardando…" : hay && marcadasModal.length < lineasReclas.length ? `Mover ${marcadasModal.length} de ${lineasReclas.length}` : hay && lineasReclas.length > 1 ? `Mover las ${lineasReclas.length}` : "Mover";
        const poner = (e: string) => { setNuevoEstado(e); setDestinoLinea(Object.fromEntries(lineasReclas.map((l) => [l.clave, e]))) };
        return (
          <div className="bal-modal-fondo" onClick={() => setReclas(null)}>
            <div className="bal-modal bal-mx" role="dialog" aria-modal="true" aria-label="Cambiar estado del envase" onClick={(e) => e.stopPropagation()}>
              <header className="bal-mx-cab">
                <span>CAMBIAR ESTADO DEL ENVASE</span>
                <button type="button" onClick={() => setReclas(null)} aria-label="Cerrar">×</button>
              </header>

              <div className="bal-mx-cuerpo">
                <div className="bal-mx-mat">
                  <b className="cod">{reclas.codigo}</b>
                  <span className="nom">{reclas.material ?? "—"}</span>
                  <span className="zona">{reclas.alcance === "SORTING" ? "Fábrica · AG18" : reclas.alcance === "PRESORTING" ? "Bodega 38 · AG22" : ""}</span>
                </div>

                <div className="bal-mx-flujo" aria-label="De un estado a otro">
                  <span className="de"><small>ESTÁ EN</small><b>{reclas.estado}</b></span>
                  <span className="flecha" aria-hidden>→</span>
                  <span className="a"><small>PASA A</small><b>{resumenDestino}</b></span>
                </div>

                <p className="bal-mx-t">1 · ¿A QUÉ ESTADO? <small>(para todas; abajo puedes cambiar una por una)</small></p>
                <div className="bal-mx-destinos" role="radiogroup" aria-label="Estado nuevo para todas las ubicaciones">
                  {destinos.map((e) => (
                    <button key={e} type="button" role="radio" aria-checked={resumenDestino === e} className={resumenDestino === e ? "on" : ""} onClick={() => poner(e)}>{e}</button>
                  ))}
                </div>

                {hay && (
                  <>
                    <div className="bal-mx-t con-acc">
                      <span>2 · ¿QUÉ UBICACIONES PASAN Y A QUÉ ESTADO?</span>
                      <span className="acc">
                        <button type="button" onClick={() => setMarcadasReclas(new Set(lineasReclas.map((l) => l.clave)))}>Todas</button>
                        <button type="button" onClick={() => setMarcadasReclas(new Set())}>Ninguna</button>
                        <button type="button" onClick={() => setMarcadasReclas(new Set(lineasReclas.filter((l) => !marcadasReclas.has(l.clave)).map((l) => l.clave)))}>Invertir</button>
                      </span>
                    </div>
                    <ul className="bal-mx-ubic">
                      {lineasReclas.map((l) => {
                        const on = marcadasReclas.has(l.clave);
                        return (
                          <li key={l.clave} className={on ? "on" : ""}>
                            <div className="fila">
                              <input type="checkbox" checked={on} onChange={() => alternarReclas(l.clave)} aria-label={`Pasar ${l.ubicacion}`} />
                              <span className="u">{l.ubicacion}</span>
                              <i className="barra" aria-hidden><em style={{ width: (l.cajas / maxCajas) * 100 + "%" }} /></i>
                              <span className="c">{n(l.cajas)}<small> cajas</small></span>
                              {l.estibas != null && <span className="e">{n(l.estibas, 1)}<small> est.</small></span>}
                              <label className="p">
                                <small>CAJAS A PASAR</small>
                                <input type="number" inputMode="numeric" min={1} max={l.cajas} step={1} disabled={!on}
                                  value={cajasPasar[l.clave] ?? String(l.cajas)}
                                  onChange={(e) => setCajasPasar((m) => ({ ...m, [l.clave]: e.target.value }))}
                                  onFocus={(e) => e.currentTarget.select()}
                                  aria-label={`Cajas a pasar de ${l.ubicacion} (tiene ${l.cajas})`} />
                                {on && cajasDe(l) < l.cajas && <small className="rest">se quedan {n(l.cajas - cajasDe(l))}</small>}
                              </label>
                              <label className="a">
                                <small>PASA A</small>
                                <select value={destDe(l)} disabled={!on} onChange={(e) => setDestinoLinea((m) => ({ ...m, [l.clave]: e.target.value }))} aria-label={`Estado nuevo de ${l.ubicacion}`}>
                                  {destinos.map((e) => <option key={e} value={e}>{e}</option>)}
                                </select>
                              </label>
                            </div>
                            {l.nota && <span className="nota">{l.nota}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}

                <label className="bal-mx-motivo">
                  <span>{hay ? "3" : "2"} · MOTIVO (opcional)</span>
                  <input type="text" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: estaba marcado como baja pero es lavado" />
                </label>

                {errorReclas && <p className="bal-modal-error" role="alert">{errorReclas}</p>}
              </div>

              <footer className="bal-mx-pie">
                <p className="res">
                  {hay
                    ? <><b>{[...porDestino.entries()].map(([d, c]) => `${n(c)} → ${d}`).join("  ·  ") || "Nada marcado"}</b><span>de {n(totalCajas)} cajas · {marcadasModal.length} de {lineasReclas.length} ubicaciones</span><i className="barra" aria-hidden><em style={{ width: pct + "%" }} /></i></>
                    : <>Se mueve todo el material de <b>{reclas.estado}</b>.</>}
                </p>
                <div className="bal-modal-acciones">
                  <button className="bal-btn cancelar" onClick={() => setReclas(null)}>Cancelar</button>
                  <button className="bal-btn confirmar" onClick={enviarReclas} disabled={pending || (hay && marcadasModal.length === 0)}>{botonMover}</button>
                </div>
              </footer>
            </div>
          </div>
        );
      })()}
    </>
  );
}
