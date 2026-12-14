"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { copiarPng, descargarPng, fotografiar } from "@/modulos/roturas/captura";
import "./comparar.css";

/**
 * COMPARAR — «un botón que abra un toolbox, elijo los fiscales o cíclicos que se han hecho, les doy check, genero la
 * tabla comparativa, y la puedo copiar, pegar como foto o bajar en Excel».
 * Cada columna es un inventario (o un día guardado, en Balance) con su diferencia CONTEO − SAP por código.
 * «Se repite» = en cuántos de los escogidos salió con diferencia: separa el error de un día del problema de fondo.
 * Lo usan Producto (inventarios cíclicos y fiscales) y Balance (días guardados).
 */
export type OpcionCompara = { id: string; etiqueta: string; nombre: string; tipo: string; grupo: string; detalle?: string };
export type ColCompara = { id: string; etiqueta: string; nombre: string; aviso: string | null };
export type FilaCompara = { codigo: string; descripcion: string; familia: string; upc: number; litros: number | null; v: Record<string, { sap: number; dif: number }> };
type Precios = Record<string, { precio: number; fuente: "MM60" | "Pasivos" }>;
type Metrica = "u" | "c" | "v" | "p";
type Orden = { k: "rep" | "cod" | "tot" | number; dir: 1 | -1 };

const MET: Record<Metrica, string> = { u: "Unidades", c: "Cajas", v: "Valor $", p: "% sobre SAP" };
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const MAX = 8;
const FOTO_MAX = 45;
const ahora = () => new Date().toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function ComparaDiferencias({ opciones, sel, cols: colsIn, filas, precios, ruta, ojo, unidadesQue = "inventarios" }: {
  opciones: OpcionCompara[]; sel: string[]; cols: ColCompara[]; filas: FilaCompara[]; precios: Precios;
  /** A dónde se va al generar (se le suma `sel=…`). */ ruta: string;
  /** El renglón de arriba del Excel y de la foto, p. ej. «INVENTARIO · PRODUCTO · COMPARAR». */ ojo: string;
  /** «inventarios» o «días». */ unidadesQue?: string;
}) {
  const router = useRouter();
  const [pend, ir] = useTransition();
  const [abierta, setAbierta] = useState(false);
  const [met, setMet] = useState<Metrica>("u");
  const [famSel, setFamSel] = useState<string | null>(null);
  const [soloRep, setSoloRep] = useState(false);
  const [soloDif, setSoloDif] = useState(true);
  const [orden, setOrden] = useState<Orden>({ k: "rep", dir: -1 });
  const [msg, setMsg] = useState<{ t: string; mal?: boolean } | null>(null);
  const [haciendo, setHaciendo] = useState<null | "foto" | "excel">(null);
  const [fotoViva, setFotoViva] = useState(false);
  const fotoRef = useRef<HTMLDivElement>(null);

  /* EL ORDEN DE LAS COLUMNAS lo escoge cada quien: el más reciente primero (como llegan) o de último, o moviendo cada
     columna con ‹ ›. «Reciente de último» se recuerda en este navegador. Tabla, foto, copia y Excel salen en ese orden. */
  const [ids, setIds] = useState<string[]>(() => colsIn.map((c) => c.id));
  const llave = colsIn.map((c) => c.id).join("|");
  useEffect(() => {
    let alFinal = false;
    try { alFinal = localStorage.getItem("cmp_reciente_final") === "1" } catch { /* sin almacenamiento */ }
    const base = colsIn.map((c) => c.id);
    setIds(alFinal ? [...base].reverse() : base);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [llave]);
  const cols = useMemo(() => {
    const m = new Map(colsIn.map((c) => [c.id, c]));
    const xs = ids.map((id) => m.get(id)).filter((c): c is ColCompara => !!c);
    return xs.length === colsIn.length ? xs : colsIn;
  }, [ids, colsIn]);
  const base = colsIn.map((c) => c.id).join("|");
  const modoCols = ids.join("|") === base ? "reciente" : [...ids].reverse().join("|") === base ? "antiguo" : "propio";
  const ponerModo = (m: "reciente" | "antiguo") => {
    const b = colsIn.map((c) => c.id);
    setIds(m === "antiguo" ? [...b].reverse() : b);
    try { if (m === "antiguo") localStorage.setItem("cmp_reciente_final", "1"); else localStorage.removeItem("cmp_reciente_final") } catch { /* nada */ }
    setOrden((o) => (typeof o.k === "number" ? { k: "rep", dir: -1 } : o));
  };
  /* ARRASTRAR: se agarra el encabezado de una columna con el mouse y se suelta encima de otra; queda en ese puesto. */
  const [arrastre, setArrastre] = useState<number | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const soltar = (destino: number) => {
    const de = arrastre;
    setArrastre(null); setSobre(null);
    if (de == null || de === destino) return;
    setIds((xs) => { const n = [...xs]; const [c] = n.splice(de, 1); n.splice(destino, 0, c); return n });
    setOrden((o) => (typeof o.k === "number" ? { k: "rep", dir: -1 } : o));
  };
  const mover = (i: number, d: -1 | 1) => {
    setIds((xs) => { const j = i + d; if (j < 0 || j >= xs.length) return xs; const n = [...xs]; [n[i], n[j]] = [n[j], n[i]]; return n });
    setOrden((o) => (typeof o.k === "number" ? { k: "rep", dir: -1 } : o));
  };

  function generar(ids: string[]) {
    setAbierta(false); setMsg(null);
    const lista = opciones.filter((x) => ids.includes(x.id)).map((x) => x.id);   /* siempre del más reciente al más viejo */
    ir(() => router.push(`${ruta}${ruta.includes("?") ? "&" : "?"}sel=${lista.join(",")}`, { scroll: false }));
  }

  /* Valor de una celda en la medida escogida. null = no estaba en ese inventario; undefined = no se puede (sin precio / sin SAP). */
  const celda = (f: FilaCompara, id: string): number | null | undefined => {
    const e = f.v[id];
    if (!e) return null;
    const d = e.dif, porUnidad = f.litros ? d / f.litros : d;   /* barriles: la fila va en litros, el precio es por barril */
    if (met === "u") return d;
    if (met === "c") return f.litros ? porUnidad : d / (f.upc || 1);
    if (met === "v") { if (d === 0) return 0; const p = precios[f.codigo]; return p ? porUnidad * p.precio : undefined }
    if (d === 0) return 0;
    return e.sap ? (d / e.sap) * 100 : undefined;
  };

  const familias = useMemo(() => [...new Set(filas.map((f) => f.familia))].sort((a, b) => a.localeCompare(b, "es")), [filas]);

  const vistas = useMemo(() => {
    const xs = filas.filter((f) => !famSel || f.familia === famSel).map((f) => {
      const vs = cols.map((c) => celda(f, c.id));
      const rep = cols.filter((c) => (f.v[c.id]?.dif ?? 0) !== 0).length;
      let tot: number | undefined;
      if (met === "p") {
        const s = cols.reduce((t, c) => ({ sap: t.sap + (f.v[c.id]?.sap ?? 0), dif: t.dif + (f.v[c.id]?.dif ?? 0) }), { sap: 0, dif: 0 });
        tot = s.dif === 0 ? 0 : s.sap ? (s.dif / s.sap) * 100 : undefined;
      } else tot = vs.some((v) => v === undefined) ? undefined : vs.reduce<number>((t, v) => t + (v ?? 0), 0);
      return { f, vs, rep, tot };
    }).filter((x) => (!soloDif || x.rep > 0) && (!soloRep || x.rep >= 2));
    const val = (v: number | null | undefined) => (typeof v === "number" ? v : 0);
    return xs.sort((a, b) => {
      const g = orden.k === "rep" ? (a.rep - b.rep) || (Math.abs(val(a.tot)) - Math.abs(val(b.tot)))
        : orden.k === "cod" ? a.f.codigo.localeCompare(b.f.codigo, "es", { numeric: true })
        : orden.k === "tot" ? val(a.tot) - val(b.tot)
        : val(a.vs[orden.k]) - val(b.vs[orden.k]);
      return g * orden.dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filas, cols, famSel, soloDif, soloRep, orden, met, precios]);

  const totCol = cols.map((c, i) => {
    if (met === "p") {
      const s = vistas.reduce((t, x) => ({ sap: t.sap + (x.f.v[c.id]?.sap ?? 0), dif: t.dif + (x.f.v[c.id]?.dif ?? 0) }), { sap: 0, dif: 0 });
      return s.sap ? (s.dif / s.sap) * 100 : 0;
    }
    return vistas.reduce((t, x) => t + (typeof x.vs[i] === "number" ? (x.vs[i] as number) : 0), 0);
  });
  const sinValor = met === "v" ? vistas.filter((x) => x.vs.some((v) => v === undefined)).length : 0;
  const totGeneral = met === "p" ? null : totCol.reduce((t, v) => t + v, 0);
  const repiten = vistas.filter((x) => x.rep >= 2).length;
  /* El tono de cada celda: más fuerte cuanto más grande la diferencia frente a la mayor de su columna. */
  const maxCol = cols.map((_, i) => Math.max(1e-9, ...vistas.map((x) => (typeof x.vs[i] === "number" ? Math.abs(x.vs[i] as number) : 0))));
  const tono = (v: number | null | undefined, i: number) => {
    if (typeof v !== "number" || Math.abs(v) < 0.05) return undefined;
    const a = Math.min(1, Math.sqrt(Math.abs(v) / maxCol[i]));
    return { background: v < 0 ? `rgba(228, 0, 43, ${(0.05 + a * 0.16).toFixed(3)})` : `rgba(11, 78, 162, ${(0.04 + a * 0.13).toFixed(3)})` };
  };

  const fmt = (v: number | null | undefined) => {
    if (v === null) return "·";
    if (v === undefined) return met === "v" ? "sin precio" : "sin SAP";
    if (Math.abs(v) < 0.05) return "0";
    const s = v > 0 ? "+" : "−", a = Math.abs(v);
    return met === "v" ? `${s}$${nf.format(Math.round(a))}` : met === "p" ? `${s}${nf1.format(a)}%` : met === "c" ? `${s}${nf1.format(a).replace(/,0$/, "")}` : `${s}${nf.format(Math.round(a))}`;
  };
  const cls = (v: number | null | undefined) => (typeof v !== "number" || Math.abs(v) < 0.05 ? " cero" : v < 0 ? " neg" : " pos");
  const ordenar = (k: Orden["k"]) => setOrden((o) => ({ k, dir: o.k === k ? (o.dir === 1 ? -1 : 1) : k === "cod" ? 1 : -1 }));
  const flecha = (k: Orden["k"]) => (orden.k === k ? (orden.dir === -1 ? " ↓" : " ↑") : "");
  const titulo = `Comparar ${unidadesQue} · ${MET[met].toLowerCase()}${famSel ? ` · ${famSel}` : ""}`;

  /* COPIAR: tabla separada por tabulaciones, con coma decimal (se pega en Excel en español, Teams o WhatsApp). */
  async function copiar() {
    const num = (v: number | null | undefined) => typeof v !== "number" ? "" : met === "p" || met === "c" ? (Math.round(v * 10) / 10).toString().replace(".", ",") : String(Math.round(v));
    const cab = ["Familia", "Código", "Descripción", ...cols.map((c) => c.etiqueta), met === "p" ? "Total %" : "Total", "Se repite"].join("\t");
    const cuerpo = vistas.map((x) => [x.f.familia, x.f.codigo, x.f.descripcion, ...x.vs.map(num), num(x.tot), `${x.rep}/${cols.length}`].join("\t"));
    const pie = met === "p" ? [] : [["", "", "Total", ...totCol.map(num), num(totGeneral), ""].join("\t")];
    const texto = [`${titulo}`, [cab, ...cuerpo, ...pie].join("\n")].join("\n");
    let ok = false;
    try { await navigator.clipboard.writeText(texto); ok = true } catch {
      const t = document.createElement("textarea"); t.value = texto; t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select(); try { ok = document.execCommand("copy") } catch { ok = false } t.remove();
    }
    setMsg(ok ? { t: `Tabla copiada: ${vistas.length} códigos × ${cols.length} ${unidadesQue}, en ${MET[met].toLowerCase()}. Pégala en Excel, Teams o WhatsApp.` }
      : { t: "El navegador no dejó copiar. Vuelve a intentar.", mal: true });
  }

  /* FOTO: la tarjeta de abajo (fuera de la pantalla) se fotografía y se copia como imagen; si el navegador no deja, se baja el PNG. */
  async function foto() {
    setHaciendo("foto"); setMsg(null); setFotoViva(true);
  }
  useEffect(() => {
    if (!fotoViva || !fotoRef.current) return;
    const el = fotoRef.current;
    const nombre = `comparar-${unidadesQue}-${new Date().toISOString().slice(0, 10)}.png`;
    (async () => {
      try {
        const blob = fotografiar(el);
        let copio = false;
        try { copio = await copiarPng(blob) } catch { copio = false }
        if (!copio) descargarPng(await blob, nombre);
        setMsg({ t: copio ? "Foto copiada: pégala en WhatsApp, Teams o un correo." : "El navegador no deja copiar imágenes aquí: la foto se bajó como PNG." });
      } catch { setMsg({ t: "No se pudo armar la foto. Vuelve a intentar.", mal: true }) }
      finally { setFotoViva(false); setHaciendo(null) }
    })();
  }, [fotoViva, unidadesQue]);

  async function excel() {
    setHaciendo("excel"); setMsg(null);
    try {
      const { armarLibroComparar } = await import("@/modulos/inventario/libro-ajustes");
      const buf = await armarLibroComparar({
        ojo, titulo, metrica: met, columnas: cols.map((c) => ({ etiqueta: c.etiqueta, nombre: c.nombre })),
        filas: vistas.map((x) => ({ familia: x.f.familia, codigo: x.f.codigo, descripcion: x.f.descripcion, valores: x.vs.map((v) => (typeof v === "number" ? v : null)), total: typeof x.tot === "number" ? x.tot : null, rep: x.rep })),
        totales: totCol, totalGeneral: totGeneral, repiten, sinValor,
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `comparar-${unidadesQue}-${new Date().toISOString().slice(0, 10)}.xlsx`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch { setMsg({ t: "No se pudo armar el Excel. Vuelve a intentar.", mal: true }) }
    finally { setHaciendo(null) }
  }

  return (
    <>
      <section className="ad-caja ad-cmp-elegir">
        <button type="button" className="ad-cmp-abrir" onClick={() => setAbierta(true)} disabled={pend}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16M4 12h10M4 19h6" /><path d="m15 17 2.5 2.5L22 15" /></svg>
          <span><b>{pend ? "Armando la comparación…" : `Escoger ${unidadesQue}`}</b><small>{sel.length} de {MAX} · toca para cambiar</small></span>
        </button>
        <div className="ad-cmp-escogidos" aria-label={`${unidadesQue} escogidos`}>
          {cols.map((c) => <span key={c.id} title={c.nombre} className={c.aviso ? "mal" : ""}>{c.etiqueta}</span>)}
        </div>
        <div className="ad-cmp-ver">
          <span className="ad-cmp-et">Ver en</span>
          <div className="ad-cmp-seg" role="group" aria-label="Medida">
            {(Object.keys(MET) as Metrica[]).map((k) => (
              <button key={k} type="button" className={met === k ? "on" : ""} aria-pressed={met === k} onClick={() => setMet(k)}>{MET[k]}</button>
            ))}
          </div>
        </div>
        {cols.length > 1 && (
          <div className="ad-cmp-ver">
            <span className="ad-cmp-et">Columnas</span>
            <div className="ad-cmp-seg" role="group" aria-label="Orden de las columnas">
              <button type="button" className={modoCols === "reciente" ? "on" : ""} aria-pressed={modoCols === "reciente"} onClick={() => ponerModo("reciente")}>Reciente primero</button>
              <button type="button" className={modoCols === "antiguo" ? "on" : ""} aria-pressed={modoCols === "antiguo"} onClick={() => ponerModo("antiguo")}>Reciente de último</button>
            </div>
          </div>
        )}
      </section>

      {abierta && <Toolbox opciones={opciones} sel={sel} unidadesQue={unidadesQue} cerrar={() => setAbierta(false)} generar={generar} />}

      {cols.some((c) => c.aviso) && <p className="ad-msg mal">{cols.filter((c) => c.aviso).map((c) => `${c.etiqueta}: ${c.aviso}`).join(" · ")}</p>}
      {msg && <p className={"ad-msg" + (msg.mal ? " mal" : " bien")} role="status">{msg.t}</p>}

      <div className="ad-k ad-k4">
        <div><span>{unidadesQue.toUpperCase()}</span><b>{cols.length}</b><small>{cols.map((c) => c.etiqueta).join(" · ")}</small></div>
        <div><span>CÓDIGOS CON DIFERENCIA</span><b>{vistas.filter((x) => x.rep > 0).length}</b><small>en al menos uno de los escogidos</small></div>
        <div className="skus"><span>SE REPITEN</span><b>{repiten}</b><small>con diferencia en 2 o más</small></div>
        <div className={"dif" + ((totGeneral ?? 0) < 0 ? " neg" : "")}><span>TOTAL · {MET[met].toUpperCase()}</span><b>{totGeneral == null ? "—" : fmt(totGeneral)}</b><small>{met === "p" ? "en % se ve en cada columna" : sinValor ? `${sinValor} códigos sin precio no suman` : `suma de los ${unidadesQue} escogidos`}</small></div>
      </div>

      <section className="ad-caja ad-hoja">
        <div className="ad-hoja-cab">
          <h2>{titulo}</h2>
          <label className="ad-chk"><input type="checkbox" checked={soloDif} onChange={(e) => setSoloDif(e.target.checked)} /> Solo con diferencia</label>
          <label className="ad-chk"><input type="checkbox" checked={soloRep} onChange={(e) => setSoloRep(e.target.checked)} /> Solo los que se repiten</label>
        </div>
        <div className="ad-cmp-acc">
          {familias.length > 1 && (
            <div className="ad-fams" role="group" aria-label="Familia">
              <span>Familia</span>
              <button type="button" className={!famSel ? "on" : ""} aria-pressed={!famSel} onClick={() => setFamSel(null)}>Todas</button>
              {familias.map((f) => <button key={f} type="button" className={famSel === f ? "on" : ""} aria-pressed={famSel === f} onClick={() => setFamSel(famSel === f ? null : f)}>{f}</button>)}
            </div>
          )}
          <div className="ad-cmp-salidas">
            <button type="button" className="ad-bt alt" onClick={() => void copiar()} disabled={!vistas.length}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" /><path d="M16 8V4H4v12h4" /></svg>Copiar tabla
            </button>
            <button type="button" className="ad-bt alt" onClick={() => void foto()} disabled={!vistas.length || !!haciendo}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3z" /><circle cx="12" cy="13" r="4" /></svg>{haciendo === "foto" ? "Armando la foto…" : "Copiar como foto"}
            </button>
            <button type="button" className="ad-bt" onClick={() => void excel()} disabled={!vistas.length || !!haciendo}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 20h16" /></svg>{haciendo === "excel" ? "Armando el Excel…" : "Descargar Excel"}
            </button>
          </div>
        </div>
        {!vistas.length ? <p className="ad-vacio">Ningún código con diferencia en los {unidadesQue} escogidos{soloRep ? " que se repita" : ""}.</p> : (
          <div className="ad-tabla-caja">
            <table className="ad-t ad-piv ad-cmp">
              <thead>
                <tr>
                  <th>Familia</th>
                  <th><button type="button" onClick={() => ordenar("cod")}>Código{flecha("cod")}</button></th>
                  <th>Descripción</th>
                  {cols.map((c, i) => (
                    <th key={c.id} title={`${c.nombre} · arrástrala para moverla`}
                      className={"n ad-cmp-col" + (arrastre === i ? " arrastrando" : "") + (sobre === i && arrastre !== null && arrastre !== i ? (arrastre < i ? " soltar-der" : " soltar-izq") : "")}
                      draggable onDragStart={(e) => { setArrastre(i); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", c.id) } catch { /* nada */ } }}
                      onDragOver={(e) => { if (arrastre === null) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (sobre !== i) setSobre(i) }}
                      onDragLeave={() => { if (sobre === i) setSobre(null) }}
                      onDrop={(e) => { e.preventDefault(); soltar(i) }}
                      onDragEnd={() => { setArrastre(null); setSobre(null) }}>
                      <span className="ad-cmp-mover">
                        <button type="button" className="mv" disabled={i === 0} onClick={() => mover(i, -1)} aria-label={`Mover ${c.etiqueta} a la izquierda`}>‹</button>
                        <button type="button" onClick={() => ordenar(i)}>{c.etiqueta}{flecha(i)}</button>
                        <button type="button" className="mv" disabled={i === cols.length - 1} onClick={() => mover(i, 1)} aria-label={`Mover ${c.etiqueta} a la derecha`}>›</button>
                      </span>
                    </th>
                  ))}
                  <th className="n tot"><button type="button" onClick={() => ordenar("tot")}>{met === "p" ? "Total %" : "Total"}{flecha("tot")}</button></th>
                  <th className="n"><button type="button" onClick={() => ordenar("rep")}>Se repite{flecha("rep")}</button></th>
                </tr>
              </thead>
              <tbody>
                {vistas.map((x) => (
                  <tr key={x.f.codigo}>
                    <td className="ad-cmp-fam">{x.f.familia}</td>
                    <td className="mono b">{x.f.codigo}</td>
                    <td>{x.f.descripcion}</td>
                    {x.vs.map((v, i) => <td key={cols[i].id} className={"n" + cls(v)} style={tono(v, i)} title={v === null ? "No estaba en este" : undefined}>{fmt(v)}</td>)}
                    <td className={"n b tot" + cls(x.tot)}>{fmt(x.tot)}</td>
                    <td className="n"><Barras rep={x.rep} de={cols.length} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Total {famSel ?? "general"}{sinValor ? <small> · {sinValor} sin precio no suman</small> : null}</td>
                  {totCol.map((v, i) => <td key={cols[i].id} className={"n" + cls(v)}>{fmt(v)}</td>)}
                  <td className={"n tot" + cls(totGeneral)}>{totGeneral == null ? "" : fmt(totGeneral)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* LA FOTO: fuera de la pantalla; se arma solo al pedirla. Banda negra con la B, raya ámbar, cifras y la tabla. */}
      {fotoViva && (
        <div className="ad-cmp-foto-lienzo" aria-hidden="true">
          <div ref={fotoRef} className="ad-cmp-foto">
            <div className="fb">
              <div>
                <p>{ojo}</p>
                <h3>{titulo}</h3>
                <small>{cols.map((c) => c.etiqueta).join(" · ")} · generado el {ahora()}</small>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/marca/logo-b.png" alt="" width={54} height={54} />
            </div>
            <div className="fr" />
            <div className="fk">
              <div><span>{unidadesQue}</span><b>{cols.length}</b></div>
              <div><span>Códigos con diferencia</span><b>{vistas.filter((x) => x.rep > 0).length}</b></div>
              <div><span>Se repiten</span><b>{repiten}</b></div>
              <div className={(totGeneral ?? 0) < 0 ? "neg" : ""}><span>Total · {MET[met].toLowerCase()}</span><b>{totGeneral == null ? "—" : fmt(totGeneral)}</b></div>
            </div>
            <table>
              <thead><tr><th>Código</th><th>Descripción</th>{cols.map((c) => <th key={c.id} className="n">{c.etiqueta}</th>)}<th className="n tot">{met === "p" ? "Total %" : "Total"}</th><th className="n">Se repite</th></tr></thead>
              <tbody>
                {vistas.slice(0, FOTO_MAX).map((x) => (
                  <tr key={x.f.codigo}>
                    <td className="b">{x.f.codigo}</td><td>{x.f.descripcion}</td>
                    {x.vs.map((v, i) => <td key={cols[i].id} className={"n" + cls(v)} style={tono(v, i)}>{fmt(v)}</td>)}
                    <td className={"n b tot" + cls(x.tot)}>{fmt(x.tot)}</td>
                    <td className="n">{x.rep}/{cols.length}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={2}>Total {famSel ?? "general"}</td>{totCol.map((v, i) => <td key={cols[i].id} className="n">{fmt(v)}</td>)}<td className="n tot">{totGeneral == null ? "" : fmt(totGeneral)}</td><td /></tr></tfoot>
            </table>
            <p className="fp">{vistas.length > FOTO_MAX ? `Se ven los ${FOTO_MAX} primeros de ${vistas.length} códigos (el resto, en el Excel). ` : ""}Diferencia = CONTEO − SAP · CONTROL · CD38</p>
          </div>
        </div>
      )}
    </>
  );
}

function Barras({ rep, de }: { rep: number; de: number }) {
  return (
    <span className="ad-cmp-rep-c">
      <span className="ad-cmp-rep" aria-hidden="true">{Array.from({ length: de }, (_, i) => <i key={i} className={i < rep ? "si" : ""} />)}</span>
      <em>{rep}/{de}</em>
    </span>
  );
}

/** EL TOOLBOX: la ventana propia (no la del navegador) para escoger con check los inventarios y generar la tabla. */
function Toolbox({ opciones, sel, unidadesQue, cerrar, generar }: {
  opciones: OpcionCompara[]; sel: string[]; unidadesQue: string; cerrar: () => void; generar: (ids: string[]) => void;
}) {
  const [marcados, setMarcados] = useState<Set<string>>(new Set(sel));
  const [buscar, setBuscar] = useState("");
  const tipos = [...new Set(opciones.map((o) => o.tipo))];
  const [tipo, setTipo] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [cerrar]);
  const b = buscar.trim().toLowerCase();
  const lista = opciones.filter((o) => (!tipo || o.tipo === tipo) && (!b || `${o.nombre} ${o.etiqueta}`.toLowerCase().includes(b)));
  const grupos = [...lista.reduce((m, o) => m.set(o.grupo, [...(m.get(o.grupo) ?? []), o]), new Map<string, OpcionCompara[]>())];
  const alternar = (id: string) => setMarcados((m) => {
    const s = new Set(m);
    if (s.has(id)) s.delete(id);
    else { if (s.size >= MAX) { setAviso(`Hasta ${MAX} a la vez: quita uno para poner otro.`); return m } s.add(id) }
    setAviso(null);
    return s;
  });
  return (
    <div className="ad-modal" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="ad-modal-caja ad-cmp-tb" role="dialog" aria-modal="true" aria-labelledby="ad-cmp-tb-t">
        <p className="ad-modal-ojo">COMPARAR</p>
        <h3 id="ad-cmp-tb-t">Escoger {unidadesQue}</h3>
        <p className="ad-modal-sub">Marca los que quieras comparar (hasta {MAX}) y toca <b>Generar comparación</b>.</p>
        <div className="ad-cmp-tb-filtro">
          <input type="search" value={buscar} placeholder="Buscar: diciembre, fiscal, 13/12…" aria-label="Buscar" onChange={(e) => setBuscar(e.target.value)} />
          {tipos.length > 1 && (
            <div className="ad-cmp-seg" role="group" aria-label="Tipo">
              <button type="button" className={!tipo ? "on" : ""} onClick={() => setTipo(null)}>Todos</button>
              {tipos.map((t) => <button key={t} type="button" className={tipo === t ? "on" : ""} onClick={() => setTipo(tipo === t ? null : t)}>{t}s</button>)}
            </div>
          )}
        </div>
        <div className="ad-cmp-tb-rapido">
          <button type="button" onClick={() => setMarcados(new Set(opciones.slice(0, 4).map((o) => o.id)))}>Los 4 más recientes</button>
          <button type="button" onClick={() => setMarcados(new Set(opciones.filter((o) => /fiscal/i.test(o.tipo)).slice(0, MAX).map((o) => o.id)))} hidden={!opciones.some((o) => /fiscal/i.test(o.tipo))}>Solo fiscales</button>
          <button type="button" onClick={() => setMarcados(new Set())}>Quitar todos</button>
          <span>{marcados.size} de {MAX} marcados</span>
        </div>
        <div className="ad-cmp-tb-lista">
          {grupos.map(([g, xs]) => (
            <div key={g}>
              <p className="ad-cmp-tb-mes">{g}</p>
              {xs.map((o) => {
                const on = marcados.has(o.id);
                return (
                  <label key={o.id} className={"ad-cmp-tb-op" + (on ? " on" : "")}>
                    <input type="checkbox" checked={on} onChange={() => alternar(o.id)} />
                    <i className={/fiscal/i.test(o.tipo) ? "f" : ""}>{o.tipo}</i>
                    <span><b>{o.etiqueta}</b><small>{o.nombre}{o.detalle ? ` · ${o.detalle}` : ""}</small></span>
                  </label>
                );
              })}
            </div>
          ))}
          {!grupos.length && <p className="ad-vacio">Nada coincide con la búsqueda.</p>}
        </div>
        {aviso && <p className="ad-msg mal">{aviso}</p>}
        <div className="ad-modal-acc">
          <button type="button" className="ad-bt alt" onClick={cerrar}>Cancelar</button>
          <button type="button" className="ad-bt" disabled={!marcados.size} onClick={() => generar([...marcados])}>Generar comparación ({marcados.size})</button>
        </div>
      </div>
    </div>
  );
}
