"use client";

/**
 * LA ORDEN DE RECIBO IMPRESA. Es el formato de papel (FORMATO ORDEN RECIBO T1) ya lleno:
 *   hoja 1 · encabezado con el logo de Bavaria, las tablas por familia con TODOS los materiales del área de trabajo
 *            (lo recibido lleno, lo demás en blanco, como el papel), el sider con sus 36 estibas, observaciones y la firma
 *            del funcionario (sin la del conductor);
 *   hoja 2 · lo que hay que bloquear: SKU, FV, cantidad y novedad.
 * Carta, sin márgenes del navegador; se imprime o se guarda como PDF desde el botón.
 */
import { useMemo } from "react";
import { llave, nf, novedadDe, numero, type Estiba, type FotoRecibo, type Lado, type Material, type Nivel, type Viaje } from "@/modulos/recibo/comun";

type Suma = { cajas: number; estibas: number; rotura: number; falta: number; revision: number; sucio: number; vence: string | null };
const vacio = (): Suma => ({ cajas: 0, estibas: 0, rotura: 0, falta: 0, revision: 0, sucio: 0, vence: null });
const n0 = (v: number) => (v ? nf.format(v) : "");
const fecha = (iso: string) => new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
const dma = (d: string | null) => (d ? d.split("-").reverse() : ["", "", ""]);

export function Orden({ viaje, estibas, materiales, origen, destino, verificador, fotos }: {
  viaje: Viaje; estibas: Estiba[]; materiales: Material[]; origen: string; destino: string; verificador: string; fotos: FotoRecibo[];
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
  const act = materiales.filter((x) => x.activo || suma.has(`${x.codigo}|m`) || suma.has(`${x.codigo}|b`));
  /* Lo que llegó y NO está en el área de trabajo también sale (al final de su tabla), para que no se pierda. */
  const fuera = estibas.filter((e) => e.fuera_maestro).reduce((acc, e) => { if (!acc.includes(e.codigo)) acc.push(e.codigo); return acc }, [] as string[]);

  const fila = (cod: string, desc: string, s: Suma | undefined, prod: boolean) => (
    <tr key={cod + desc} className={s ? "si" : ""}>
      <td className="cod">{cod}</td><td className="mat">{desc}</td>
      <td /><td>{s ? n0(s.cajas) : ""}</td><td>{s ? n0(s.estibas) : ""}</td>
      {prod ? <>{dma(s?.vence ?? null).map((x, i) => <td key={i}>{x}</td>)}</>
        : <><td className="nov">{s ? n0(s.rotura) : ""}</td><td className="nov">{s ? n0(s.falta) : ""}</td><td className="nov">{s ? n0(s.revision) : ""}</td><td className="nov">{s ? n0(s.sucio) : ""}</td></>}
    </tr>
  );
  const tabla = (titulo: string, lista: { cod: string; desc: string; s?: Suma }[], prod = false) => (
    <table className="or-t">
      <colgroup><col style={{ width: "15%" }} /><col style={{ width: "37%" }} />{Array.from({ length: prod ? 6 : 7 }, (_, i) => <col key={i} />)}</colgroup>
      <thead>
        <tr><th colSpan={2}>{titulo}</th><th colSpan={3}>TOTAL</th>{prod ? <th colSpan={3}>Fecha de vencimiento</th> : <><th>ROTU</th><th>FALT.</th><th>REV.</th><th>SUCIO</th></>}</tr>
        <tr className="sub"><th>CÓDIGO</th><th>MATERIAL</th><th>Unids.</th><th>Cajas</th><th>Pallets</th>{prod ? <><th>DD</th><th>MM</th><th>AÑO</th></> : <th colSpan={4}>Unidades</th>}</tr>
      </thead>
      <tbody>{lista.map((x) => fila(x.cod, x.desc, x.s, prod))}</tbody>
    </table>
  );
  const de = (fam: Material["familia"]) => act.filter((x) => x.familia === fam).map((x) => ({ cod: x.codigo, desc: x.descripcion, s: suma.get(`${x.codigo}|m`) }));
  const canasta = act.filter((x) => x.boom).map((x) => ({ cod: x.boom!, desc: `BOM ${x.descripcion}`, s: suma.get(`${x.codigo}|b`) }));
  const extra = fuera.map((c) => ({ cod: c, desc: "Fuera del área de trabajo", s: suma.get(`${c}|m`) }));

  /* El sider como en el papel: un dibujo por lado, arriba y abajo. */
  const n = viaje.columnas;
  const porLugar = new Map(estibas.map((e) => [llave(e.lado, e.nivel, e.columna), e]));
  const lado = (l: Lado) => {
    const cols = Array.from({ length: n }, (_, i) => i + 1);
    const orden = l === "conductor" ? cols : [...cols].reverse();
    const celda = (nivel: Nivel, c: number) => {
      const e = porLugar.get(llave(l, nivel, c));
      return (
        <div key={nivel + c} className={"or-c" + (e ? (novedadDe(e) ? " mal" : " ok") : "")}>
          <i>{numero(l, nivel, c, n)}</i>
          {e && <><b>{e.boom ? materiales.find((m) => m.codigo === e.codigo)?.boom ?? e.codigo : e.codigo}</b><span>{nf.format(e.cajas)} cj{novedadDe(e) ? ` · ${nf.format(novedadDe(e))}!` : ""}</span></>}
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

  const bloquear = [...suma.entries()].filter(([, s]) => s.rotura + s.falta + s.revision + s.sucio > 0).map(([k, s]) => {
    const [cod, b] = k.split("|");
    const m = materiales.find((x) => x.codigo === cod);
    const tipos = [["Rotura", s.rotura], ["Faltante", s.falta], ["Revisión", s.revision], ["Sucio", s.sucio]].filter(([, v]) => v).map(([t, v]) => `${t} ${nf.format(v as number)}`).join(" · ");
    return { sku: b === "b" ? m?.boom ?? cod : cod, fv: s.vence ? dma(s.vence).join("/") : "", cant: s.rotura + s.falta + s.revision + s.sucio, nov: tipos };
  });

  const Cabeza = () => (
    <div className="or-cabeza">
      <div className="or-cod">CD38 · RECIBO</div>
      <div className="or-tit">ORDEN DE RECIBO</div>
      <div className="or-logo"><img src="/marca/logo-bavaria.png" alt="Bavaria" /></div>
    </div>
  );

  return (
    <div className="or">
      <div className="or-barra">
        <a href={`/recibo/${viaje.id}`}>← Volver</a>
        <span>Orden de recibo · {viaje.placa} · {viaje.documento}</span>
        <button type="button" onClick={() => window.print()}>Imprimir / Guardar PDF</button>
      </div>

      <section className="or-hoja">
        <Cabeza />
        <div className="or-datos">
          {[["CD ORIGEN", origen], ["FECHA", fecha(viaje.cerrado_en ?? viaje.llego_en)], ["PLACA", viaje.placa], ["No. DOCUMENTO", viaje.documento], ["CD DESTINO", destino]].map(([t, v]) => (
            <div key={t}><b>{t}</b><span>{v}</span></div>
          ))}
        </div>
        <div className="or-cols">
          <div>
            {tabla("ENVASE VACÍO", de("envase"))}
            {tabla("CAJAS VACÍAS", [...de("cajas"), ...extra])}
            {tabla("CANASTA CON ENVASE", canasta)}
            {tabla("PRODUCTO PET", de("pet"), true)}
          </div>
          <div>
            {tabla("PRODUCTO RETORNABLE", de("retornable"), true)}
            {tabla("PRODUCTO TW - LATA", de("lata"), true)}
          </div>
        </div>
        <div className="or-camion">
          {lado("ayudante")}
          {lado("conductor")}
          <div className="or-cuenta"><b>{estibas.length}</b> de {4 * n} estibas</div>
        </div>
        <div className="or-obs"><b>Observaciones:</b> {viaje.observacion ?? ""}</div>
        <div className="or-firmas">
          <div><span>{verificador}</span><b>FUNCIONARIO O.L. / AUXILIAR DEPÓSITO</b></div>
        </div>
      </section>

      <section className="or-hoja">
        <Cabeza />
        <table className="or-bloq">
          <thead><tr><th>SKU</th><th>FV</th><th>CANTIDAD A BLOQUEAR</th><th>NOVEDAD</th></tr></thead>
          <tbody>
            {bloquear.map((x) => <tr key={x.sku}><td>{x.sku}</td><td>{x.fv}</td><td>{nf.format(x.cant)}</td><td>{x.nov}</td></tr>)}
            {Array.from({ length: Math.max(0, 6 - bloquear.length) }, (_, i) => <tr key={"v" + i}><td /><td /><td /><td /></tr>)}
          </tbody>
        </table>
      </section>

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
