"use client";

/**
 * EL FORMATO DE VERIFICACIÓN DE DESPACHO IMPRESO (el de Archivo control verificador, hoja VERIFICACION), ya lleno:
 *   · Verificación en muelle y 360° del vehículo: por SKU, estibas, factor de estiba, cajas cubicadas, FV y verificador;
 *   · el camión dibujado por lado, con el total de estibas de madera y de PT / ERR;
 *   · Verificación con factura: No. factura, # cajas, destino, CNT, SKU, firma y observación del facturador;
 *   · después, el soporte fotográfico (6 por hoja).
 */
import { useMemo } from "react";
import { llave, nf, numero, type Estiba, type FotoRecibo, type Lado, type Nivel, type Viaje } from "@/modulos/recibo/comun";

const fecha = (iso: string) => new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
const fv = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");

export function OrdenDespacho({ viaje, estibas, factores, origen, destino, verificador, facturador, fotos }: {
  viaje: Viaje; estibas: Estiba[]; factores: Record<string, number | null>; origen: string; destino: string;
  verificador: string; facturador: string; fotos: FotoRecibo[];
}) {
  const filas = useMemo(() => {
    /* El formato nuevo trae las líneas tal cual las llenó el verificador. */
    if (viaje.lineas?.length) return viaje.lineas.map((l) => ({ sku: l.sku, desc: l.descripcion, estibas: Number(l.estibas) || 0, cajas: Number(l.cajas) || 0, vence: l.vence, factor: l.factor }));
    const m = new Map<string, { sku: string; desc: string; estibas: number; cajas: number; vence: string | null; factor: number | null }>();
    for (const e of estibas) {
      const s = m.get(e.codigo) ?? { sku: e.codigo, desc: e.descripcion ?? "", estibas: 0, cajas: 0, vence: null as string | null, factor: factores[e.codigo] ?? null };
      s.estibas++; s.cajas += e.cajas;
      if (e.vence && (!s.vence || e.vence < s.vence)) s.vence = e.vence;
      m.set(e.codigo, s);
    }
    return [...m.values()].sort((a, b) => b.cajas - a.cajas);
  }, [estibas, viaje.lineas, factores]);
  const tot = filas.reduce((a, f) => ({ e: a.e + f.estibas, c: a.c + f.cajas }), { e: 0, c: 0 });
  const vacias = Math.max(0, 8 - filas.length);
  const ch = viaje.factura_chequeo;
  const caja = (v: boolean | undefined) => (viaje.estado !== "facturado" ? "☐" : v ? "☑" : "☒");

  const n = viaje.columnas;
  const porLugar = new Map(estibas.map((e) => [llave(e.lado, e.nivel, e.columna), e]));
  const lado = (l: Lado) => {
    const cols = Array.from({ length: n }, (_, i) => i + 1);
    const orden = l === "conductor" ? cols : [...cols].reverse();
    const celda = (nivel: Nivel, c: number) => {
      const e = porLugar.get(llave(l, nivel, c));
      return (
        <div key={nivel + c} className={"or-c" + (e ? " ok" : "")}>
          <i>{numero(l, nivel, c, n)}</i>
          {e && <><b>{e.codigo}</b><span>{nf.format(e.cajas)} cj</span></>}
        </div>
      );
    };
    return (
      <div className={"or-sv" + (l === "ayudante" ? " inv" : "")}>
        <div className="or-cab" />
        <div className="or-rem" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
          {orden.map((c) => celda("arriba", c))}{orden.map((c) => celda("abajo", c))}
        </div>
        <div className="or-tipo">{l === "conductor" ? "Lado conductor" : "Lado ayudante"}</div>
      </div>
    );
  };

  const Cabeza = () => (
    <div className="or-cabeza">
      <div className="or-cod">CD38 · DESPACHO</div>
      <div className="or-tit">FORMATO DE VERIFICACIÓN</div>
      <div className="or-logo"><img src="/marca/logo-bavaria.png" alt="Bavaria" /></div>
    </div>
  );

  return (
    <div className="or">
      <div className="or-barra">
        <a href={`/verificacion/despacho/${viaje.id}`}>← Volver</a>
        <span>Verificación de despacho · {viaje.placa} · {viaje.documento}</span>
        <button type="button" onClick={() => window.print()}>Imprimir / Guardar PDF</button>
      </div>

      <section className="or-hoja">
        <Cabeza />
        <div className="or-datos">
          {[["CD ORIGEN", origen], ["FECHA", fecha(viaje.cerrado_en ?? viaje.llego_en)], ["PLACA", viaje.placa], ["No. FACTURA", viaje.factura ?? viaje.documento ?? ""], ["CD DESTINO", destino]].map(([t, v]) => (
            <div key={t}><b>{t}</b><span>{v}</span></div>
          ))}
        </div>

        <div className="or-sec"><h2>VERIFICACIÓN EN MUELLE Y 360° VEHÍCULO</h2><span>{verificador}</span></div>
        <table className="or-bt">
          <thead><tr><th style={{ width: "11%" }}>SKU</th><th>DESCRIPCIÓN</th><th style={{ width: "9%" }}>ESTIBAS</th><th style={{ width: "11%" }}>FACTOR ESTIBA</th><th style={{ width: "12%" }}>CAJAS CUBICADAS</th><th style={{ width: "13%" }}>FECHA VENC.</th></tr></thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.sku}><td className="n">{f.sku}</td><td className="l">{f.desc}</td><td>{f.estibas}</td><td>{f.factor ?? ""}</td><td className="n">{nf.format(f.cajas)}</td><td>{fv(f.vence)}</td></tr>
            ))}
            {Array.from({ length: vacias }, (_, i) => <tr key={"v" + i}><td /><td /><td /><td /><td /><td /></tr>)}
            <tr><td colSpan={2} className="l"><b>TOTAL</b></td><td className="n">{tot.e}</td><td /><td className="n">{nf.format(tot.c)}</td><td /></tr>
          </tbody>
        </table>

        {estibas.length > 0 && (
          <div className="or-camion">
            {lado("ayudante")}
            {lado("conductor")}
          </div>
        )}
        <div className="or-res or-res3">
          <div><b>ESTIBAS DE MADERA</b><span>{viaje.estibas_madera ?? ""}</span></div>
          <div><b>ESTIBAS DE PT / ERR</b><span>{viaje.estibas_pt ?? ""}</span></div>
          <div className="t"><b>ESTIBAS VERIFICADAS</b><span>{tot.e}</span></div>
        </div>

        <div className="or-sec"><h2>VERIFICACIÓN CON FACTURA</h2><span>{viaje.facturado_en ? fecha(viaje.facturado_en) : "pendiente"}</span></div>
        <table className="or-bt">
          <thead><tr><th style={{ width: "22%" }}>No. FACTURA</th><th># CAJAS</th><th>DESTINO</th><th>CNT</th><th>SKU</th></tr></thead>
          <tbody><tr>
            <td className="n">{viaje.factura ?? ""}</td>
            <td className="chq">{caja(ch?.cajas)}</td><td className="chq">{caja(ch?.destino)}</td><td className="chq">{caja(ch?.cnt)}</td><td className="chq">{caja(ch?.sku)}</td>
          </tr></tbody>
        </table>
        <div className="or-obs"><b>Observación facturador:</b> {viaje.factura_obs ?? ""}</div>
        <div className="or-obs"><b>Observación verificador:</b> {viaje.observacion ?? ""}</div>
        <div className="or-firmas or-firmas2">
          <div><span>{verificador}</span><b>FIRMA VERIFICADOR</b></div>
          <div><span>{facturador}</span><b>FIRMA FACTURADOR</b></div>
        </div>
      </section>

      {Array.from({ length: Math.ceil(fotos.length / 6) }, (_, h) => (
        <section key={"f" + h} className="or-hoja">
          <Cabeza />
          <div className="or-fotos-t">SOPORTE FOTOGRÁFICO · {viaje.placa} · {viaje.documento}{fotos.length > 6 ? ` · ${h + 1}/${Math.ceil(fotos.length / 6)}` : ""}</div>
          <div className="or-fotos">
            {fotos.slice(h * 6, h * 6 + 6).map((f) => (
              <figure key={f.id}>{f.url && <img src={f.url} alt={f.etiqueta} />}<figcaption>{f.etiqueta}</figcaption></figure>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
