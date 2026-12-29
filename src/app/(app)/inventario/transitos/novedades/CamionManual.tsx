"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Selector, type OpcionSel } from "@/components/Selector";
import type { CausalNov, CentroTr, MaterialRecibo, MaterialTr, TipoNov } from "@/modulos/transitos/datos";
import type { NovManual } from "@/modulos/transitos/novedades";

/**
 * NOVEDADES · AGREGAR A MANO UN CAMIÓN QUE NO SALE EN TRÁNSITOS.
 *
 * «Aquí hay un VH que no va a aparecer en tránsito debido a que lo facturaron para otro destino y ya envié correo,
 *  pero quiero con un ícono poder agregar eso en Novedades para que cuando envíe el correo explique por qué tengo el
 *  material físico y por qué no se ha ingresado.»
 *
 * Un camión: sus datos (entrega, factura, de dónde viene, cuándo entró, tipo, causal y la explicación) y sus materiales
 * (lo facturado y lo que en realidad llegó). La descripción sale sola del maestro; el CD sale solo del almacén de
 * origen; la fecha y la hora de entrada vienen puestas con la de ahora. Se guarda en tr_nov_manual y sale en la tabla,
 * el Excel y el correo de Novedades hasta que alguien lo quite. Con `inicial` abre para corregir o quitar ese camión.
 */
/** `boom`: el boom de donde salió el renglón al desarmarlo (solo para mostrarlo; no se guarda). */
type Linea = { material: string; descripcion: string; cantidad: string; real: string; boom?: string };
const VACIA: Linea = { material: "", descripcion: "", cantidad: "", real: "" };
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 });

/** «1.234,5», «1234.5», «1.234» → número; vacío → null; otra cosa → NaN. */
function leerNumero(t: string): number | null {
  const s = t.trim().replace(/\s/g, "");
  if (!s) return null;
  if (s.includes(",")) return Number(s.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
  return Number(s);
}
/** La hora de Colombia ahora, como HH:MM. */
const horaAhora = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" });

/** «LLEGÓ OTRO MATERIAL»: la entrega SÍ viene en tránsitos, pero llegaron otros SKU (u otras cantidades de otros). Lo
 *  facturado se queda en su renglón (con su cantidad real: 0 si no llegó) y aquí se agregan los materiales que llegaron
 *  en su lugar, con facturado 0 y lo que llegó. La cabecera (factura, origen, entrada, tipo, causal) sale de la entrega. */
export type OtroMaterial = {
  entrega: string; factura: string | null; alm_origen: string | null; cd: string | null; f_entrada: string | null; h_entrada: string | null;
  tipo_id: string | null; causal_id: string | null;
  /** Los renglones facturados de esa entrega: los que todavía no tienen lo real se pueden poner en 0 de una vez. */
  facturados: { entrega: string; pos: string; material: string; descripcion: string | null; cantidad: number; cantidad_real: number | null }[];
};

/** «SI QUIERO COLOCAR EL BOOM, EJEMPLO 550283 1080 CAJAS, QUE ME CALCULE DE UNA LA CAJA, LA ESTIBA Y LA BOTELLA, Y YO DECIDO
 *  QUÉ ELIMINO.» Un boom (canasta con envase) en cajas se desarma con el maestro de Verificación: la caja del boom (las
 *  mismas cajas), el envase (cajas × envases por caja) y las estibas (cajas ÷ cajas por estiba, hacia arriba). */
const ESTIBA = /estiba/i;
export function desarmarBoom(boom: string, cajas: number, recibo: MaterialRecibo[]) {
  const env = recibo.find((m) => m.boom === boom);
  if (!env) return null;
  const caja = env.boom_caja ? recibo.find((m) => m.codigo === env.boom_caja) : undefined;
  const estiba = recibo.find((m) => m.familia === "cajas" && ESTIBA.test(m.descripcion));
  const partes: { material: string; descripcion: string; cantidad: number; nota: string }[] = [];
  /* Si el boom es de una caja sola (sin envase), es solo esa caja. */
  if (env.familia === "envase") {
    if (caja) partes.push({ material: caja.codigo, descripcion: caja.descripcion, cantidad: cajas, nota: `${nf.format(cajas)} cajas` });
    if (env.boom_unidades) partes.push({ material: env.codigo, descripcion: env.descripcion, cantidad: cajas * env.boom_unidades, nota: `${nf.format(cajas)} × ${nf.format(env.boom_unidades)}` });
  } else partes.push({ material: env.codigo, descripcion: env.descripcion, cantidad: cajas, nota: `${nf.format(cajas)}` });
  if (estiba && env.cajas_estiba) {
    const n = Math.ceil(cajas / env.cajas_estiba);
    partes.push({ material: estiba.codigo, descripcion: estiba.descripcion, cantidad: n,
      nota: `${nf.format(cajas)} ÷ ${nf.format(env.cajas_estiba)}${cajas % env.cajas_estiba ? " (hacia arriba)" : ""}` });
  }
  return { env, partes };
}

export function CamionManual({ tipos, causales, centros, materiales, recibo = null, hoy, inicial, otro, cerrar, avisar }: {
  tipos: TipoNov[]; causales: CausalNov[]; centros: CentroTr[]; materiales: MaterialTr[]; hoy: string;
  /** El maestro de Verificación con los booms. null = no se pudo leer (el boom no sale). */
  recibo?: MaterialRecibo[] | null;
  /** Los renglones del camión que se va a corregir (todos del mismo grupo). Sin esto, es uno nuevo. */
  inicial?: NovManual[];
  /** Si viene: es «Llegó otro material» de esa entrega (no un camión que no sale en tránsitos). */
  otro?: OtroMaterial;
  cerrar: (cambio: boolean) => void;
  avisar: { bien: (t: string) => void; mal: (t: string) => void };
}) {
  const p = inicial?.[0];
  const activos = useMemo(() => tipos.filter((t) => t.activo !== false), [tipos]);
  /* El tipo de siempre para esto: «Pendiente ingreso SAP» (si existe); si no, el primero que sale en Novedades. */
  const tipoBase = useMemo(() => (activos.find((t) => /pendiente/i.test(t.nombre)) ?? activos.find((t) => t.en_novedades) ?? activos[0])?.id ?? "", [activos]);

  const [entrega, setEntrega] = useState(p?.entrega ?? otro?.entrega ?? "");
  const [factura, setFactura] = useState(p?.factura ?? otro?.factura ?? "");
  const [alm, setAlm] = useState(p?.alm_origen ?? otro?.alm_origen ?? "");
  const [fecha, setFecha] = useState(p?.f_entrada ?? otro?.f_entrada ?? hoy);
  const [hora, setHora] = useState(p?.h_entrada?.slice(0, 5) ?? otro?.h_entrada?.slice(0, 5) ?? horaAhora());
  const [tipoId, setTipoId] = useState(p ? p.tipo_id ?? "" : otro ? otro.tipo_id ?? "" : tipoBase);
  const [causalId, setCausalId] = useState(p?.causal_id ?? otro?.causal_id ?? "");
  const [obs, setObs] = useState(p?.observacion ?? (otro ? `Llegó en lugar de lo facturado en la entrega ${otro.entrega}` : ""));
  /* Lo facturado de la entrega que todavía no tiene lo real: por defecto se pone en 0 (no llegó). Se puede desmarcar. */
  const sinReal = useMemo(() => (otro?.facturados ?? []).filter((f) => f.cantidad_real == null), [otro]);
  const [ceroFacturado, setCeroFacturado] = useState(!p && sinReal.length > 0);
  const [lineas, setLineas] = useState<Linea[]>(() => inicial?.length
    ? inicial.map((m) => ({ material: m.material, descripcion: m.descripcion ?? "", cantidad: nf.format(m.cantidad), real: m.cantidad_real == null ? "" : nf.format(m.cantidad_real) }))
    : [{ ...VACIA }, { ...VACIA }]);
  const [guardando, setGuardando] = useState(false);
  const [quitando, setQuitando] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  const cd = centros.find((c) => c.centro === alm)?.cd ?? p?.cd ?? "";
  const descDe = useMemo(() => new Map(materiales.map((m) => [m.material, m.descripcion ?? ""])), [materiales]);
  const opAlm: OpcionSel[] = useMemo(() => centros.map((c) => ({ valor: c.centro, codigo: c.centro, etiqueta: c.cd })), [centros]);
  const opTipo: OpcionSel[] = useMemo(() => activos.map((t) => ({ valor: t.id, etiqueta: t.nombre })), [activos]);
  const opCausal: OpcionSel[] = useMemo(() => [{ valor: "", etiqueta: "Sin causal" },
    ...causales.filter((c) => c.tipo_id === tipoId && c.activo !== false).map((c) => ({ valor: c.id, etiqueta: c.nombre }))], [causales, tipoId]);
  const opMat: OpcionSel[] = useMemo(() => materiales.map((m) => ({ valor: m.material, codigo: m.material, etiqueta: m.descripcion ?? "" })), [materiales]);

  useEffect(() => {
    caja.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !guardando) cerrar(false) };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [guardando, cerrar]);

  const poner = (i: number, cambio: Partial<Linea>) => setLineas((ls) => ls.map((l, j) => j === i ? { ...l, ...cambio } : l));

  /* EL BOOM: se escoge, se ponen las cajas y se agregan sus renglones (caja, envase, estibas); cada uno se puede quitar. */
  const opBoom: OpcionSel[] = useMemo(() => (recibo ?? []).filter((m) => m.boom && (m.familia === "envase" ? m.boom_caja && m.boom_unidades : true))
    .map((m) => ({ valor: m.boom!, codigo: m.boom!, etiqueta: `BOM ${m.descripcion}`,
      nota: m.familia === "envase" ? `x${nf.format(m.boom_unidades ?? 0)}${m.cajas_estiba ? ` · ${nf.format(m.cajas_estiba)}/estiba` : ""}` : undefined })), [recibo]);
  const [boom, setBoom] = useState("");
  const [cajasBoom, setCajasBoom] = useState("");
  const vistaBoom = useMemo(() => {
    const n = leerNumero(cajasBoom);
    return boom && recibo && n != null && Number.isFinite(n) && n > 0 ? desarmarBoom(boom, n, recibo) : null;
  }, [boom, cajasBoom, recibo]);
  function agregarBoom() {
    if (!vistaBoom) { avisar.mal("Escoge el boom y escribe cuántas cajas llegaron."); return }
    const nuevas: Linea[] = vistaBoom.partes.map((p) => ({ material: p.material, descripcion: descDe.get(p.material) || p.descripcion,
      cantidad: "", real: nf.format(p.cantidad), boom }));
    /* Si ya hay un renglón del mismo material, se suma ahí; si no, va nuevo (los renglones vacíos se reemplazan). */
    setLineas((ls) => {
      const out = ls.filter((l) => l.material.trim() || l.cantidad.trim() || l.real.trim());
      for (const n of nuevas) {
        const i = out.findIndex((l) => l.material === n.material);
        if (i >= 0) out[i] = { ...out[i], real: nf.format((leerNumero(out[i].real) ?? 0) + (leerNumero(n.real) ?? 0)), boom: out[i].boom ?? n.boom };
        else out.push(n);
      }
      return out.length ? out : [{ ...VACIA }];
    });
    setBoom(""); setCajasBoom("");
  }
  const llenas = lineas.filter((l) => l.material.trim() || l.cantidad.trim() || l.real.trim());
  /* En «otro material» no hay facturado (es 0) y lo que llegó es lo que manda: tiene que estar. */
  const malas = otro
    ? llenas.filter((l) => !l.material.trim() || leerNumero(l.real) == null || !(Number(leerNumero(l.real)) > 0))
    : llenas.filter((l) => !l.material.trim() || !(Number(leerNumero(l.cantidad)) >= 0) || leerNumero(l.cantidad) == null
      || (l.real.trim() !== "" && !(Number(leerNumero(l.real)) >= 0)));
  const falta = !entrega.trim() && !factura.trim() ? "Pon la entrega o la factura."
    : !llenas.length ? (otro ? "Agrega al menos un material con la cantidad que llegó." : "Agrega al menos un material con su cantidad.")
    : malas.length ? (otro ? "Revisa los materiales marcados: falta el código o la cantidad que llegó." : "Revisa los materiales marcados: falta el código o la cantidad no es un número.")
    : !obs.trim() ? "Escribe la explicación: por qué está el material físico y por qué no se ha ingresado."
    : null;

  async function guardar() {
    if (falta) { avisar.mal(falta); return }
    setGuardando(true);
    const sb = createClient();
    const grupo = p?.grupo ?? crypto.randomUUID();
    const filas = llenas.map((l) => ({
      grupo, entrega: entrega.trim() || null, factura: factura.trim() || null, alm_origen: alm || null, cd: cd || null,
      material: l.material.trim(), descripcion: l.descripcion.trim() || descDe.get(l.material.trim()) || null,
      cantidad: otro ? 0 : leerNumero(l.cantidad) ?? 0, cantidad_real: leerNumero(l.real),
      f_entrada: fecha || null, h_entrada: hora || null, tipo_id: tipoId || null, causal_id: causalId || null,
      observacion: obs.trim(), actualizado_en: p ? new Date().toISOString() : null,
    }));
    /* Al corregir: se reemplazan los renglones del camión (los materiales pudieron cambiar). */
    if (p) {
      const { error } = await sb.from("tr_nov_manual").delete().eq("grupo", grupo);
      if (error) { setGuardando(false); avisar.mal(`No se guardó: ${error.message}`); return }
    }
    const { error } = await sb.from("tr_nov_manual").insert(filas);
    setGuardando(false);
    if (error) {
      avisar.mal(/tr_nov_manual|schema cache|does not exist/i.test(error.message) ? "Falta correr en Supabase el SQL TR-novedades-a-mano.sql." : `No se guardó: ${error.message}`);
      return;
    }
    /* Lo facturado que no llegó: su cantidad real en 0, con la misma función que la casilla de la tabla. */
    let ceros = 0;
    if (otro && ceroFacturado) for (const f of sinReal) {
      const r = await sb.rpc("tr_poner_real", { p_entrega: f.entrega, p_pos: f.pos, p_cantidad: 0 });
      if (!r.error) ceros++;
    }
    avisar.bien(otro
      ? `${p ? "Corregido" : "Agregado"}: ${filas.length} material${filas.length === 1 ? "" : "es"} que llegaron en la entrega ${otro.entrega}${ceros ? ` · lo facturado (${ceros}) quedó en 0` : ""}`
      : p ? "Camión corregido" : `Camión agregado a Novedades: ${filas.length} material${filas.length === 1 ? "" : "es"}`);
    cerrar(true);
  }

  async function quitar() {
    if (!p) return;
    setGuardando(true);
    const { error } = await createClient().from("tr_nov_manual").delete().eq("grupo", p.grupo);
    setGuardando(false);
    if (error) { avisar.mal(`No se quitó: ${error.message}`); return }
    avisar.bien(otro ? "Quitado de Novedades" : "Camión quitado de Novedades");
    cerrar(true);
  }

  return (
    <div className="cf-velo" role="dialog" aria-modal="true" aria-labelledby="nv-cm-titulo" onClick={(e) => { if (e.target === e.currentTarget && !guardando) cerrar(false) }}>
      <div className={"cf-caja tr-toolbox nv-cm" + (otro ? " otro" : "")} ref={caja} tabIndex={-1}>
        <p className="tr-tb-ojo">NOVEDADES · {otro ? "LLEGÓ OTRO MATERIAL" : p ? "CORREGIR CAMIÓN A MANO" : "AGREGAR A MANO"}</p>
        <h2 id="nv-cm-titulo">{otro ? `Entrega ${otro.entrega}: lo que llegó en lugar de lo facturado` : p ? "Camión agregado a mano" : "Camión que no sale en tránsitos"}</h2>
        {otro ? (
          <>
            <p className="nv-cm-ayuda">
              Pon los materiales que llegaron y cuánto llegó de cada uno. Salen debajo de la entrega con facturado 0 y su diferencia, en la tabla, el Excel y el correo.
              {(factura || alm || fecha) && <> <b>Factura {factura || "—"} · {alm || "—"}{cd ? ` ${cd}` : ""} · entró {fecha ? `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}` : "—"}{hora ? ` ${hora}` : ""}</b></>}
            </p>
            {sinReal.length > 0 && (
              <label className="nv-cm-cero">
                <input type="checkbox" checked={ceroFacturado} onChange={(e) => setCeroFacturado(e.target.checked)} disabled={guardando} />
                <span>Lo facturado no llegó: poner <b>0</b> en la cantidad real de {sinReal.map((f) => f.material).join(", ")}</span>
              </label>
            )}
          </>
        ) : <p className="nv-cm-ayuda">Para un camión que llegó y no aparece en la ZLTIC (por ejemplo, lo facturaron para otro destino). Sale en la tabla, en el Excel y en el correo con la explicación.</p>}

        {!otro && <div className="nv-cm-grilla">
          <label className="tr-tb-campo"><span>NoENTREGA</span>
            <input className="tr-campo" value={entrega} onChange={(e) => setEntrega(e.target.value)} inputMode="numeric" placeholder="Ej. 2882741449" /></label>
          <label className="tr-tb-campo"><span>Factura</span>
            <input className="tr-campo" value={factura} onChange={(e) => setFactura(e.target.value)} inputMode="numeric" placeholder="Ej. 5370125837" /></label>
          <div className="tr-tb-campo"><span>Alm. origen</span>
            <Selector valor={alm} onCambiar={setAlm} opciones={opAlm} vacio="Escoger…" ariaLabel="Almacén de origen" buscar /></div>
          <div className="tr-tb-campo"><span>CD</span>
            <output className="tr-campo nv-cm-solo">{cd || "— sale del almacén"}</output></div>
          <label className="tr-tb-campo"><span>Fecha entrada</span>
            <input className="tr-campo" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
          <label className="tr-tb-campo"><span>Hora</span>
            <input className="tr-campo" type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></label>
          <div className="tr-tb-campo"><span>Tipo</span>
            <Selector valor={tipoId} onCambiar={(v) => { setTipoId(v); setCausalId("") }} opciones={opTipo} ariaLabel="Tipo de novedad" /></div>
          <div className="tr-tb-campo"><span>Causal</span>
            <Selector valor={causalId} onCambiar={setCausalId} opciones={opCausal} vacio="Sin causal" ariaLabel="Causal" /></div>
        </div>}

        <label className="tr-tb-campo nv-cm-obs"><span>Explicación (sale en el correo)</span>
          <textarea className="tr-campo" rows={2} value={obs} onChange={(e) => setObs(e.target.value)}
                    placeholder="Ej. VH facturado para Galapa; el material está físico en CD38 y no se ha ingresado. Ya se envió correo." /></label>

        {recibo && opBoom.length > 0 && (
          <div className="nv-cm-boom">
            <div className="tr-tb-campo nv-cm-boom-sel"><span>Llegó como boom (canasta con envase)</span>
              <Selector valor={boom} onCambiar={setBoom} opciones={opBoom} vacio="Escoger el boom…" ariaLabel="Boom" buscar /></div>
            <label className="tr-tb-campo nv-cm-boom-cant"><span>Cajas</span>
              <input className="tr-campo" inputMode="decimal" value={cajasBoom} onChange={(e) => setCajasBoom(e.target.value)} placeholder="Ej. 1.080"
                     onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); agregarBoom() } }} /></label>
            <button type="button" className="cf-btn nv-cm-boom-bt" onClick={agregarBoom} disabled={!vistaBoom}>Agregar</button>
            {vistaBoom && (
              <p className="nv-cm-boom-vista">
                {vistaBoom.partes.map((p, i) => <span key={p.material}>{i > 0 && " · "}<b>{p.material}</b> {p.descripcion}: <b>{nf.format(p.cantidad)}</b> <small>({p.nota})</small></span>)}
              </p>
            )}
          </div>
        )}

        <div className="nv-cm-tabla">
          <table>
            <thead><tr><th>Material</th><th>Descripción</th>{!otro && <th className="n">Facturado</th>}<th className="n">Llegó</th><th aria-label="Quitar" /></tr></thead>
            <tbody>
              {lineas.map((l, i) => {
                const mala = malas.includes(l);
                return (
                  <tr key={i} className={mala ? "mal" : ""}>
                    <td className="mat">
                      <Selector valor={l.material} onCambiar={(v) => poner(i, { material: v, descripcion: descDe.get(v) ?? "" })} opciones={opMat}
                                vacio="Escoger…" ariaLabel={`Material del renglón ${i + 1}`} buscar />
                    </td>
                    <td className="desc"><input value={l.descripcion} onChange={(e) => poner(i, { descripcion: e.target.value })} placeholder="Sale del maestro" aria-label={`Descripción del renglón ${i + 1}`} />
                      {l.boom && <small className="nv-cm-de-boom">del boom {l.boom}</small>}</td>
                    {!otro && <td className="n"><input inputMode="decimal" value={l.cantidad} onChange={(e) => poner(i, { cantidad: e.target.value })} placeholder="0" aria-label={`Cantidad facturada del renglón ${i + 1}`} /></td>}
                    <td className="n"><input inputMode="decimal" value={l.real} onChange={(e) => poner(i, { real: e.target.value })} placeholder="—" aria-label={`Cantidad que llegó del renglón ${i + 1}`} /></td>
                    <td><button type="button" className="tr-ag-x" aria-label={`Quitar renglón ${i + 1}`}
                                onClick={() => setLineas((ls) => ls.length > 1 ? ls.filter((_, j) => j !== i) : [{ ...VACIA }])}>×</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="nv-cm-pie">
            <button type="button" className="tr-mini" onClick={() => setLineas((ls) => [...ls, { ...VACIA }])}>＋ Material</button>
            <span>{llenas.length} material{llenas.length === 1 ? "" : "es"}</span>
          </div>
        </div>

        {falta && llenas.length > 0 && <p className="tr-cc-mal">{falta}</p>}

        <div className="cf-botones">
          {p && (quitando
            ? <button type="button" className="cf-btn mal" onClick={quitar} disabled={guardando}>{otro ? "Sí, quitar" : "Sí, quitar el camión"}</button>
            : <button type="button" className="cf-btn plano nv-cm-quitar" onClick={() => setQuitando(true)} disabled={guardando}>Quitar de Novedades</button>)}
          <button type="button" className="cf-btn plano" onClick={() => cerrar(false)} disabled={guardando}>Cancelar</button>
          <button type="button" className="cf-btn" onClick={guardar} disabled={guardando}>{guardando ? "Guardando…" : p ? "Guardar cambios" : "Agregar a Novedades"}</button>
        </div>
      </div>
    </div>
  );
}
