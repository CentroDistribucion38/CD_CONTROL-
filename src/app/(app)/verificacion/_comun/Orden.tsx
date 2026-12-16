"use client";

/**
 * LA ORDEN DE RECIBO IMPRESA:
 *   hoja 1 · encabezado con el logo de Bavaria, EL VEHÍCULO en grande (cada posición con su SKU y sus cajas; la mixta
 *            con todos sus SKU), el RESUMEN DE LO RECIBIDO por SKU, observaciones y la firma del funcionario;
 *   hoja 2 · SOLO SI HUBO NOVEDAD: resumen, lo que hay que bloquear por SKU y la evidencia (fotos);
 *   después · el soporte fotográfico completo de la verificación (6 fotos por hoja).
 * Carta, sin márgenes del navegador; se imprime o se guarda como PDF desde el botón.
 */
import { useMemo } from "react";
import { Tractomula } from "./Tractomula";
import { BarraHojas } from "./BarraHojas";
import { coloresSku, estiloSku, llave, nf, novedadDe, numero, porPosicion, resumenRecibo, type Estiba, type FotoRecibo, type Lado, type Material, type Nivel, type Viaje } from "@/modulos/recibo/comun";

type Suma = { cajas: number; estibas: number; rotura: number; falta: number; revision: number; sucio: number; vence: string | null };
const vacio = (): Suma => ({ cajas: 0, estibas: 0, rotura: 0, falta: 0, revision: 0, sucio: 0, vence: null });
const n0 = (v: number) => (v ? nf.format(v) : "");
const fecha = (iso: string) => new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
const dma = (d: string | null) => (d ? d.split("-").reverse() : ["", "", ""]);

export function Orden({ viaje, estibas, materiales, origen, destino, verificador, fotos, tipoNombre = "" }: {
  viaje: Viaje; estibas: Estiba[]; materiales: Material[]; origen: string; destino: string; verificador: string; fotos: FotoRecibo[]; tipoNombre?: string;
}) {
  /* Lo recibido sumado por material (y aparte lo que llegó como canasta con envase: el boom). */
  const suma = useMemo(() => {
    const m = new Map<string, Suma>();
    for (const e of estibas) {
      const k = `${e.codigo}|${e.boom ? "b" : "m"}`;
      const s = m.get(k) ?? vacio();
      s.cajas += e.cajas; s.estibas++; s.rotura += e.rotura; s.falta += e.falta; s.revision += e.revision; s.sucio += e.sucio;
      if (e.vence && (!s.vence || e.vence < s.vence)) s.vence = e.vence;
      m.set(k, s);
    }
    return m;
  }, [estibas]);
  const resumen = useMemo(() => resumenRecibo(estibas, materiales), [estibas, materiales]);
  /* EL VEHÍCULO EN GRANDE: un dibujo por lado (arriba y abajo), cada posición con su número, sus SKU y sus cajas. */
  const n = viaje.columnas;
  const porLugar = porPosicion(estibas);
  const mixtas = [...porLugar.values()].filter((ps) => ps.length > 1).length;
  /* El mismo color por SKU que en la pantalla del verificador: mismo código = mismo color. */
  const colorDe = coloresSku(porLugar, n);
  const visto = (e: Estiba) => (e.boom ? materiales.find((m) => m.codigo === e.codigo)?.boom ?? e.codigo : e.codigo);
  const lado = (l: Lado) => {
    const cols = Array.from({ length: n }, (_, i) => i + 1);
    const orden = l === "conductor" ? cols : [...cols].reverse();
    const celda = (nivel: Nivel, c: number) => {
      const ps = porLugar.get(llave(l, nivel, c));
      const nov = ps?.reduce((a, x) => a + novedadDe(x), 0) ?? 0;
      return (
        <div key={nivel + c} className={"or-c" + (ps ? (nov ? " mal" : " ok") + " llena" : "") + ((ps?.length ?? 0) > 1 ? " mix" : "")}
             style={ps ? estiloSku(ps.map(colorDe), nov > 0) : undefined}>
          <i>{numero(l, nivel, c, n)}</i>
          {ps?.slice(0, 3).map((e) => <p key={e.parte ?? 1}><b>{visto(e)}</b><span>{nf.format(e.cajas)}</span></p>)}
          {ps && ps.length > 3 && <p className="mas">+{ps.length - 3} SKU</p>}
          {nov > 0 && <em>{nf.format(nov)} nov.</em>}
        </div>
      );
    };
    return (
      <div className="or-lado">
        <div className="or-lado-t"><b>{l === "conductor" ? "LADO CONDUCTOR" : "LADO AYUDANTE"}</b>
          <span>arriba {numero(l, "arriba", 1, n)}–{numero(l, "arriba", n, n)} · abajo {numero(l, "abajo", 1, n)}–{numero(l, "abajo", n, n)}</span></div>
        <Tractomula ayudante={l === "ayudante"}>
          <div className="or-rem" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {orden.map((c) => celda("arriba", c))}{orden.map((c) => celda("abajo", c))}
          </div>
        </Tractomula>
      </div>
    );
  };

  const bloquear = [...suma.entries()].filter(([, s]) => s.rotura + s.falta + s.revision + s.sucio > 0).map(([k, s]) => {
    const [cod, b] = k.split("|");
    const m = materiales.find((x) => x.codigo === cod);
    const tipos = [["Rotura", s.rotura], ["Faltante", s.falta], ["Revisión", s.revision], ["Sucio", s.sucio]].filter(([, v]) => v).map(([t, v]) => `${t} ${nf.format(v as number)}`).join(" · ");
    const desc = (b === "b" ? "BOM " : "") + (m?.descripcion ?? estibas.find((e) => e.codigo === cod)?.descripcion ?? "");
    return { sku: b === "b" ? m?.boom ?? cod : cod, desc, fv: s.vence ? dma(s.vence).join("/") : "", s, cant: s.rotura + s.falta + s.revision + s.sucio, nov: tipos };
  });
  const tot = bloquear.reduce((a, x) => ({ rotura: a.rotura + x.s.rotura, falta: a.falta + x.s.falta, revision: a.revision + x.s.revision, sucio: a.sucio + x.s.sucio, cant: a.cant + x.cant }),
    { rotura: 0, falta: 0, revision: 0, sucio: 0, cant: 0 });
  /* La evidencia de la novedad: las fotos marcadas «Novedad»; si no hay, las de la carga; si tampoco, las primeras. */
  const evidencia = (() => {
    const nov = fotos.filter((f) => f.etiqueta === "Novedad");
    if (nov.length) return nov.slice(0, 6);
    const carga = fotos.filter((f) => f.etiqueta === "Carga");
    return (carga.length ? carga : fotos).slice(0, 3);
  })();
  const hora = (iso: string | null) => (iso ? new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) : "");
  const Datos = () => (
    <div className="or-datos">
      {[["CD ORIGEN", origen], ["FECHA", fecha(viaje.cerrado_en ?? viaje.llego_en)], ["PLACA", viaje.placa], ["No. DOCUMENTO", viaje.documento], ["CD DESTINO", destino]].map(([t, v]) => (
        <div key={t}><b>{t}</b><span>{v}</span></div>
      ))}
    </div>
  );

  const Cabeza = () => (
    <div className="or-cabeza">
      <div className="or-cod">CD38 · RECIBO</div>
      <div className="or-tit">ORDEN DE RECIBO</div>
      <div className="or-logo"><img src="/marca/logo-bavaria.png" alt="Bavaria" /></div>
    </div>
  );

  return (
    <div className="or">
      <BarraHojas volver={`/verificacion/recibo/${viaje.id}`} titulo={`Orden de recibo · ${viaje.placa} · ${viaje.documento}`}
        archivo={`Orden de recibo ${viaje.placa} ${viaje.documento}`.replace(/[^\w .-]+/g, "")} />

      <section className="or-hoja or-h1">
        <Cabeza />
        <Datos />
        <div className="or-sec"><h2>VEHÍCULO{tipoNombre ? ` · ${tipoNombre}` : ""}</h2>
          <span><b>{porLugar.size}</b> de {4 * n} estibas verificadas{mixtas ? ` · ${mixtas} mixta${mixtas === 1 ? "" : "s"}` : ""} · cada posición: SKU y cajas</span></div>
        <div className="or-camion">
          {lado("conductor")}
          {lado("ayudante")}
          <div className="or-ley"><span><i className="ok" style={{ background: "linear-gradient(135deg, #DCEBFF 50%, #DDF5E4 50%)", borderColor: "#3B7DD8" }} />Verificada (un color por SKU)</span><span><i className="mal" />Con novedad</span><span><i className="mix" />Mixta (varios SKU)</span><span><i />Vacía</span></div>
        </div>

        {resumen.length > 0 && (<>
          <div className="or-sec"><h2>RESUMEN DE LO RECIBIDO</h2><span>Por SKU · cada boom en su caja y sus envases · estibas del vehículo</span></div>
          <table className="or-bt">
            <thead><tr><th style={{ width: "14%" }}>SKU</th><th>DESCRIPCIÓN</th><th style={{ width: "16%" }}>CANTIDAD</th><th style={{ width: "6%" }}>UM</th><th style={{ width: "10%" }}>ESTIBAS</th><th style={{ width: "20%" }}>VIENE DE</th></tr></thead>
            <tbody>
              {resumen.map((l) => (
                <tr key={l.codigo}>
                  <td className="n">{l.codigo}</td><td className="l">{l.descripcion}</td><td className="r"><b>{new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(l.cantidad)}</b></td><td>UN</td>
                  <td className="r">{l.estibas || ""}</td><td className="l">{l.de.join(" · ") || "contado"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>)}
        <div className="or-obs"><b>Observaciones:</b> {viaje.observacion ?? ""}</div>
        <div className="or-firmas">
          <div><span>{verificador}</span><b>FUNCIONARIO O.L. / AUXILIAR DEPÓSITO</b></div>
        </div>
      </section>

      {/* HOJA 2 · SOLO SI HUBO NOVEDAD: el resumen, lo que hay que bloquear por SKU y la evidencia (las fotos). */}
      {bloquear.length > 0 && (
        <section className="or-hoja or-h2">
          <Cabeza />
          <Datos />
          <div className="or-sec"><h2>BLOQUEO DE PRODUCTO</h2><span>Lo que se encontró con novedad al recibir</span></div>
          <div className="or-res">
            <div><b>ROTURA</b><span>{nf.format(tot.rotura)}</span></div>
            <div><b>FALTA</b><span>{nf.format(tot.falta)}</span></div>
            <div><b>REVISIÓN</b><span>{nf.format(tot.revision)}</span></div>
            <div><b>SUCIO</b><span>{nf.format(tot.sucio)}</span></div>
            <div className="t"><b>TOTAL A BLOQUEAR</b><span>{nf.format(tot.cant)} u</span></div>
          </div>
          <table className="or-bt">
            <thead><tr><th style={{ width: "12%" }}>SKU</th><th style={{ width: "31%" }}>DESCRIPCIÓN</th><th style={{ width: "13%" }}>FV</th><th>ROTURA</th><th>FALTA</th><th>REVISIÓN</th><th>SUCIO</th><th style={{ width: "12%" }}>A BLOQUEAR</th></tr></thead>
            <tbody>
              {bloquear.map((x) => (
                <tr key={x.sku}>
                  <td className="n">{x.sku}</td><td className="l">{x.desc}</td><td>{x.fv || "—"}</td>
                  <td className="r">{n0(x.s.rotura)}</td><td className="r">{n0(x.s.falta)}</td><td className="r">{n0(x.s.revision)}</td><td className="r">{n0(x.s.sucio)}</td>
                  <td className="n">{nf.format(x.cant)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {evidencia.length > 0 && (<>
            <div className="or-sec"><h2>EVIDENCIA DE LA NOVEDAD</h2><span>{evidencia.some((f) => f.etiqueta === "Novedad") ? "fotos marcadas «Novedad»" : "fotos de la verificación"}</span></div>
            <div className="or-ev">{evidencia.map((f) => (
              <figure key={f.id}>{f.url && <img src={f.url} alt={f.etiqueta} />}<figcaption>{f.etiqueta.toUpperCase()}{f.tomada_en ? ` · ${hora(f.tomada_en)}` : ""}</figcaption></figure>
            ))}</div>
          </>)}
          <div className="or-sec"><h2>OBSERVACIONES</h2><span /></div>
          <div className="or-obs2">{viaje.observacion ?? ""}</div>
          <div className="or-firmas">
            <div><span>{verificador}</span><b>FUNCIONARIO O.L. / AUXILIAR DEPÓSITO</b></div>
          </div>
        </section>
      )}

      {/* EL SOPORTE FOTOGRÁFICO: seis fotos por hoja, cada una con lo que muestra. */}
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
