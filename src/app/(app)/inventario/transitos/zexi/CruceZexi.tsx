"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import { useAvisos } from "@/components/Aviso";
import type { CargaTr, CruceZexi as Fila } from "@/modulos/transitos/datos";

/**
 * TRÁNSITOS · CRUCE ZEXI CONTRA ZLTIC.
 *
 * Por material: lo que SAP tiene en el almacén de tránsito (ZEXI) frente a lo que suman los renglones de la ZLTIC.
 * Si cuadra, el tránsito está completo; si no, la diferencia dice cuánto sobra (ZEXI tiene más) o falta (la ZLTIC trae
 * más de lo que hay en stock). Lo que está en una sola de las dos es lo primero que hay que revisar.
 */

type Estado = "revisar" | Fila["estado"] | "todos";
const nf0 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const nfS = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0, signDisplay: "exceptZero" });
const cuando = (ts: string) => new Date(ts).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
const sinTilde = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const NOMBRE: Record<Estado, string> = { revisar: "Por revisar", DIFERENCIA: "Diferencia", "SOLO ZEXI": "Solo ZEXI", "SOLO ZLTIC": "Solo ZLTIC", CUADRA: "Cuadra", todos: "Todos" };

export function CruceZexi({ filas, error, hoy, zexi, zltic }: { filas: Fila[]; error: string | null; hoy: string; zexi: CargaTr | null; zltic: CargaTr | null }) {
  const [avisar, avisos] = useAvisos();
  useEffect(() => { if (error) avisar.mal(error) }, [error, avisar]);
  const [estado, setEstado] = useState<Estado>("revisar");
  const [q, setQ] = useState("");

  const cuenta = useMemo(() => {
    const c: Record<Estado, number> = { revisar: 0, DIFERENCIA: 0, "SOLO ZEXI": 0, "SOLO ZLTIC": 0, CUADRA: 0, todos: filas.length };
    for (const f of filas) { c[f.estado]++; if (f.estado !== "CUADRA") c.revisar++ }
    return c;
  }, [filas]);
  const visibles = useMemo(() => {
    const t = sinTilde(q.trim());
    return filas
      .filter((f) => estado === "todos" || (estado === "revisar" ? f.estado !== "CUADRA" : f.estado === estado))
      .filter((f) => !t || sinTilde(`${f.material} ${f.descripcion ?? ""} ${f.grupo ?? ""} ${f.familia ?? ""}`).includes(t))
      .sort((a, b) => Math.abs(b.diferencia) - Math.abs(a.diferencia) || a.material.localeCompare(b.material));
  }, [filas, estado, q]);
  const tot = useMemo(() => visibles.reduce((a, f) => ({ zexi: a.zexi + f.zexi, tr: a.tr + f.transitos, dif: a.dif + f.diferencia }), { zexi: 0, tr: 0, dif: 0 }), [visibles]);
  const pct = filas.length ? Math.round((cuenta.CUADRA / filas.length) * 100) : 0;

  function exportar() {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(visibles.map((f) => ({
      MATERIAL: f.material, DESCRIPCION: f.descripcion, GRUPO: f.grupo, FAMILIA: f.familia, CENTRO: f.centro, ALMACEN: f.almacen,
      LIBRE: f.libre, "CONTROL CAL.": f.control_cal, BLOQUEADO: f.bloqueado, "ZEXI TOTAL": f.zexi,
      "ZLTIC (TRÁNSITOS)": f.transitos, RENGLONES: f.renglones, FACTURAS: f.facturas, DIFERENCIA: f.diferencia, ESTADO: f.estado, UMB: f.umb,
    }))), "CRUCE ZEXI");
    XLSX.writeFile(libro, `cruce-zexi-${hoy}.xlsx`);
  }

  if (!filas.length) {
    return (
      <>
        {avisos}
        <section className="cabeza"><div>
          <p className="ojo">INVENTARIO · TRÁNSITOS · CRUCE ZEXI</p>
          <h1>Cruce ZEXI</h1>
          <p className="sub">No hay nada que cruzar todavía: carga la ZEXI y la ZLTIC en <Link href="/inventario/transitos/cargar">Cargar</Link>.</p>
        </div></section>
      </>
    );
  }

  return (
    <>
      {avisos}
      <section className="cabeza">
        <div>
          <p className="ojo">INVENTARIO · TRÁNSITOS · CRUCE ZEXI</p>
          <h1>Cruce ZEXI</h1>
          <p className="sub">
            Stock del almacén de tránsito (ZEXI) contra lo que suman los renglones de la ZLTIC, por material.
            {zexi ? ` ZEXI del ${cuando(zexi.creado_en)}` : " Falta cargar la ZEXI"}{zltic ? ` · ZLTIC del ${cuando(zltic.creado_en)}` : " · falta la ZLTIC"}
          </p>
        </div>
        <div className={"kpi" + (cuenta.revisar ? " alarma" : "")}>
          <div className="corte" />
          <div className="rot">MATERIALES QUE CUADRAN</div>
          <div className="num">{pct} %</div>
          <div className="pie">{nf0.format(cuenta.CUADRA)} de {nf0.format(filas.length)} · {nf0.format(cuenta.revisar)} por revisar</div>
        </div>
      </section>

      <div className="fe-barra">
        <div className="fe-pes" role="tablist" style={{ flexWrap: "wrap" }}>
          {(["revisar", "DIFERENCIA", "SOLO ZEXI", "SOLO ZLTIC", "CUADRA", "todos"] as Estado[]).map((e) => (
            <button key={e} type="button" role="tab" aria-selected={estado === e} className={estado === e ? "on" : ""} onClick={() => setEstado(e)}>
              {NOMBRE[e]} <em>{nf0.format(cuenta[e])}</em>
            </button>
          ))}
        </div>
        <label className="fe-busca">
          <span className="sr">Buscar</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Material, descripción, grupo, familia…" />
        </label>
        <button type="button" className="btn plano" onClick={exportar}>Exportar Excel</button>
      </div>

      <div className="tr-caja">
        <div className="tr-tabla">
          <table style={{ minWidth: 980 }}>
            <thead>
              <tr>
                <th>Material</th><th>Grupo · familia</th>
                <th className="n">Libre</th><th className="n">Control cal.</th><th className="n">Bloqueado</th><th className="n">ZEXI</th>
                <th className="n">ZLTIC</th><th className="n">Diferencia</th><th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {visibles.length === 0 && <tr><td className="nada" colSpan={9}>{estado === "revisar" ? "Todo cuadra." : "Nada con esos filtros."}</td></tr>}
              {visibles.map((f) => (
                <tr key={f.material}>
                  <td><b>{f.material}</b><span className="desc">{f.descripcion}</span></td>
                  <td>{f.grupo ?? "—"}<small>{f.familia ?? ""}</small></td>
                  <td className="n">{nf0.format(f.libre)}</td>
                  <td className="n">{nf0.format(f.control_cal)}</td>
                  <td className="n">{nf0.format(f.bloqueado)}</td>
                  <td className="n"><b>{nf0.format(f.zexi)}</b> <small>{f.umb}</small></td>
                  <td className="n"><b>{nf0.format(f.transitos)}</b><small>{nf0.format(f.renglones)} {f.renglones === 1 ? "renglón" : "renglones"} · {nf0.format(f.facturas)} fact.</small></td>
                  <td className={"n tr-dif " + (f.diferencia > 0 ? "pos" : f.diferencia < 0 ? "neg" : "cero")}>{f.diferencia === 0 ? "0" : nfS.format(f.diferencia)}</td>
                  <td><span className={"tr-etq " + (f.estado === "CUADRA" ? "bien" : f.estado === "DIFERENCIA" ? "mal" : "ojo")}>{f.estado}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="tr-pie-tabla">
          <span><b>{nf0.format(visibles.length)}</b> materiales · ZEXI <b>{nf0.format(tot.zexi)}</b> · ZLTIC <b>{nf0.format(tot.tr)}</b> · diferencia <b>{nfS.format(tot.dif) || "0"}</b></span>
          <p className="tr-ayuda">Diferencia = ZEXI − ZLTIC. Positiva: SAP tiene stock en tránsito que la ZLTIC no explica. Negativa: la ZLTIC trae más de lo que hay.</p>
        </div>
      </div>
    </>
  );
}
