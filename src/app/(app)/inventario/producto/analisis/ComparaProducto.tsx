"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import "./comparar.css";

/**
 * 5 · COMPARAR — «un módulo dentro del análisis de diferencia donde yo elija cuántos inventarios: las diferencias de cada
 * uno en un cuadro, que yo elija si por cantidad o por precio o por lo que yo elija, y que pueda copiar y pegar».
 * Cada columna es un inventario (cíclico o fiscal) armado igual que la pestaña Análisis: CONTEO − SAP por código.
 * «Se repite» = en cuántos de los escogidos el código salió con diferencia: separa el error de un día del problema de fondo.
 */
export type ColCompara = { id: string; nombre: string; fecha: string; sinZexi: boolean; falta: string | null };
export type FilaCompara = { codigo: string; descripcion: string; familia: string; upc: number; litros: number | null; v: Record<string, { sap: number; dif: number }> };
type Precios = Record<string, { precio: number; fuente: "MM60" | "Pasivos" }>;
type Metrica = "u" | "c" | "v" | "p";
type Orden = { k: "rep" | "cod" | "tot" | number; dir: 1 | -1 };

const MET: Record<Metrica, string> = { u: "Unidades", c: "Cajas", v: "Valor $", p: "% sobre SAP" };
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const MAX = 8;

/** «Cíclico 14/12» / «Fiscal 13/12»: corto, para que quepan varias columnas. */
export const corto = (c: { nombre: string; fecha: string }) =>
  `${/^FISCAL/i.test(c.nombre) ? "Fiscal" : "Cíclico"} ${c.fecha.slice(8, 10)}/${c.fecha.slice(5, 7)}`;

export function ComparaProducto({ lista, sel, cols, filas, precios }: {
  lista: { id: string; nombre: string; fecha: string }[]; sel: string[]; cols: ColCompara[]; filas: FilaCompara[]; precios: Precios;
}) {
  const router = useRouter();
  const [pend, ir] = useTransition();
  const [verTodos, setVerTodos] = useState(false);
  const [met, setMet] = useState<Metrica>("u");
  const [famSel, setFamSel] = useState<string | null>(null);
  const [soloRep, setSoloRep] = useState(false);
  const [soloDif, setSoloDif] = useState(true);
  const [orden, setOrden] = useState<Orden>({ k: "rep", dir: -1 });
  const [msg, setMsg] = useState<{ t: string; mal?: boolean } | null>(null);

  function alternar(id: string) {
    const s = new Set(sel);
    if (s.has(id)) { if (s.size === 1) return; s.delete(id) }
    else { if (s.size >= MAX) { setMsg({ t: `Se comparan hasta ${MAX} inventarios a la vez. Quita uno para poner otro.`, mal: true }); return } s.add(id) }
    setMsg(null);
    const ids = lista.filter((x) => s.has(x.id)).map((x) => x.id);   /* siempre del más reciente al más viejo */
    ir(() => router.push(`/inventario/producto/analisis?paso=comparar&sel=${ids.join(",")}`, { scroll: false }));
  }

  /* Valor de una celda en la medida escogida. null = ese código no estaba en ese inventario; undefined = no se puede (sin precio / sin SAP). */
  const celda = (f: FilaCompara, id: string): number | null | undefined => {
    const e = f.v[id];
    if (!e) return null;
    const d = e.dif, porUnidad = f.litros ? d / f.litros : d;   /* barriles: la fila va en litros */
    if (met === "u") return d;
    if (met === "c") return f.litros ? porUnidad : d / (f.upc || 1);
    if (met === "v") { if (d === 0) return 0; const p = precios[f.codigo]; return p ? porUnidad * p.precio : undefined }
    if (d === 0) return 0;
    return e.sap ? (d / e.sap) * 100 : undefined;
  };

  const familias = useMemo(() => [...new Map(filas.map((f) => [f.familia, true])).keys()].sort((a, b) => a.localeCompare(b, "es")), [filas]);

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

  /* Totales por columna: lo que tiene valor (en $, los códigos sin precio no suman y se cuentan aparte). */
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

  /* COPIAR: tabla separada por tabulaciones, con coma decimal (se pega en Excel en español, Teams o WhatsApp). */
  async function copiar() {
    const num = (v: number | null | undefined) => typeof v !== "number" ? (v === null ? "" : "") : met === "p" || met === "c" ? (Math.round(v * 10) / 10).toString().replace(".", ",") : String(Math.round(v));
    const cab = ["Familia", "Código", "Descripción", ...cols.map((c) => `${corto(c)} (${MET[met]})`), met === "p" ? "Total %" : "Total", "Se repite"].join("\t");
    const cuerpo = vistas.map((x) => [x.f.familia, x.f.codigo, x.f.descripcion, ...x.vs.map(num), num(x.tot), `${x.rep}/${cols.length}`].join("\t"));
    const pie = met === "p" ? [] : [["", "", "Total", ...totCol.map(num), num(totGeneral), ""].join("\t")];
    const texto = [cab, ...cuerpo, ...pie].join("\n");
    let ok = false;
    try { await navigator.clipboard.writeText(texto); ok = true } catch {
      const t = document.createElement("textarea"); t.value = texto; t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select(); try { ok = document.execCommand("copy") } catch { ok = false } t.remove();
    }
    setMsg(ok ? { t: `Copiado: ${vistas.length} códigos × ${cols.length} inventarios, en ${MET[met].toLowerCase()}. Pégalo en Excel, Teams o WhatsApp.` }
      : { t: "El navegador no dejó copiar. Vuelve a intentar.", mal: true });
  }

  const chips = verTodos ? lista : lista.slice(0, 12);
  const selSet = new Set(sel);

  return (
    <>
      <section className="ad-caja ad-cmp-elegir">
        <div className="ad-cmp-fila">
          <span className="ad-cmp-et">Inventarios a comparar <em>{sel.length} de {MAX}</em></span>
          <div className="ad-fams ad-cmp-invs" role="group" aria-label="Inventarios a comparar">
            {chips.map((x) => (
              <button key={x.id} type="button" className={selSet.has(x.id) ? "on" : ""} aria-pressed={selSet.has(x.id)} disabled={pend} onClick={() => alternar(x.id)} title={x.nombre}>
                {corto(x)}
              </button>
            ))}
            {lista.length > 12 && <button type="button" className="ad-cmp-mas" onClick={() => setVerTodos((v) => !v)}>{verTodos ? "Ver menos" : `Ver los ${lista.length}`}</button>}
          </div>
        </div>
        <div className="ad-cmp-fila">
          <span className="ad-cmp-et">Ver en</span>
          <div className="ad-cmp-seg" role="group" aria-label="Medida">
            {(Object.keys(MET) as Metrica[]).map((k) => (
              <button key={k} type="button" className={met === k ? "on" : ""} aria-pressed={met === k} onClick={() => setMet(k)}>{MET[k]}</button>
            ))}
          </div>
        </div>
        {pend && <p className="ad-cmp-armando" role="status">Armando la comparación…</p>}
      </section>

      {cols.some((c) => c.sinZexi || c.falta) && (
        <p className="ad-msg mal">
          {cols.filter((c) => c.sinZexi || c.falta).map((c) => `${corto(c)}: ${c.falta ?? "no tiene la ZEXI cargada (sale todo el conteo como diferencia)"}`).join(" · ")}
        </p>
      )}
      {msg && <p className={"ad-msg" + (msg.mal ? " mal" : " bien")} role="status">{msg.t}</p>}

      <div className="ad-k ad-k4">
        <div><span>INVENTARIOS</span><b>{cols.length}</b><small>{cols.map(corto).join(" · ")}</small></div>
        <div><span>CÓDIGOS CON DIFERENCIA</span><b>{vistas.filter((x) => x.rep > 0).length}</b><small>en al menos uno de los escogidos</small></div>
        <div className="skus"><span>SE REPITEN</span><b>{repiten}</b><small>con diferencia en 2 o más inventarios</small></div>
        <div className={"dif" + ((totGeneral ?? 0) < 0 ? " neg" : "")}><span>TOTAL · {MET[met].toUpperCase()}</span><b>{totGeneral == null ? "—" : fmt(totGeneral)}</b><small>{met === "p" ? "en % se ve por inventario, abajo" : sinValor ? `${sinValor} códigos sin precio no suman` : "suma de los inventarios escogidos"}</small></div>
      </div>

      <section className="ad-caja ad-hoja">
        <div className="ad-hoja-cab">
          <h2>Comparar · {MET[met].toLowerCase()}</h2>
          <label className="ad-chk"><input type="checkbox" checked={soloDif} onChange={(e) => setSoloDif(e.target.checked)} /> Solo con diferencia</label>
          <label className="ad-chk"><input type="checkbox" checked={soloRep} onChange={(e) => setSoloRep(e.target.checked)} /> Solo los que se repiten</label>
          <button type="button" className="ad-bt" onClick={() => void copiar()} disabled={!vistas.length}>Copiar tabla</button>
        </div>
        {familias.length > 1 && (
          <div className="ad-fams" role="group" aria-label="Familia">
            <span>Familia</span>
            <button type="button" className={!famSel ? "on" : ""} aria-pressed={!famSel} onClick={() => setFamSel(null)}>Todas</button>
            {familias.map((f) => <button key={f} type="button" className={famSel === f ? "on" : ""} aria-pressed={famSel === f} onClick={() => setFamSel(famSel === f ? null : f)}>{f}</button>)}
          </div>
        )}
        {!vistas.length ? <p className="ad-vacio">Ningún código con diferencia en los inventarios escogidos{soloRep ? " que se repita" : ""}.</p> : (
          <div className="ad-tabla-caja">
            <table className="ad-t ad-piv ad-cmp">
              <thead>
                <tr>
                  <th>Familia</th>
                  <th><button type="button" onClick={() => ordenar("cod")}>Código{flecha("cod")}</button></th>
                  <th>Descripción</th>
                  {cols.map((c, i) => <th key={c.id} className="n" title={c.nombre}><button type="button" onClick={() => ordenar(i)}>{corto(c)}{flecha(i)}</button></th>)}
                  <th className="n tot"><button type="button" onClick={() => ordenar("tot")}>{met === "p" ? "Total %" : "Total"}{flecha("tot")}</button></th>
                  <th className="n"><button type="button" onClick={() => ordenar("rep")}>Se repite{flecha("rep")}</button></th>
                </tr>
              </thead>
              <tbody>
                {vistas.map((x) => (
                  <tr key={x.f.codigo}>
                    <td className="ad-cmp-fam">{x.f.familia}</td>
                    <td className="mono">{x.f.codigo}</td>
                    <td>{x.f.descripcion}</td>
                    {x.vs.map((v, i) => <td key={cols[i].id} className={"n" + cls(v)} title={v === null ? "No estaba en este inventario" : undefined}>{fmt(v)}</td>)}
                    <td className={"n b tot" + cls(x.tot)}>{fmt(x.tot)}</td>
                    <td className="n"><span className="ad-cmp-rep" aria-label={`${x.rep} de ${cols.length}`}>{cols.map((c, i) => <i key={c.id} className={i < x.rep ? "si" : ""} />)}</span> {x.rep}/{cols.length}</td>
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
    </>
  );
}
