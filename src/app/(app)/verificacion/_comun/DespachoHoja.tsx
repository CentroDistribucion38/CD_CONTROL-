"use client";

/**
 * DESPACHO · EL FORMATO DE VERIFICACIÓN, como el de papel («Archivo control verificador», hoja VERIFICACION):
 * una línea por SKU con estibas, factor de estiba, cajas cubicadas (estibas × factor) y fecha de vencimiento;
 * abajo las estibas de madera y de PT / ERR, el soporte 360° del vehículo y la observación. Se guarda solo.
 * La parte «Verificación con factura» la llena el facturador en Despacho › Facturación.
 */
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import { RUTAS, nf, plano, verPlaca, type FotoRecibo, type LineaDespacho, type Origen, type Producto, type Viaje } from "@/modulos/recibo/comun";
import { cerrarDespacho, guardarDespacho } from "./actions";
import { BuscaCentro } from "./BuscaCentro";
import { Fotos } from "./Fotos";

type L = LineaDespacho & { k: number; cajasAMano?: boolean };
let k = 1;
const vacia = (): L => ({ k: k++, sku: "", descripcion: "", estibas: 0, factor: null, cajas: 0, vence: null });

/** El SKU se busca por código o por nombre en el maestro de producto (más de mil): se muestran los 8 primeros. */
function BuscaSku({ valor, productos, alEscoger, deshabilitado }: {
  valor: string; productos: Producto[]; alEscoger: (p: Producto | null, texto: string) => void; deshabilitado: boolean;
}) {
  const id = useId();
  const [texto, setTexto] = useState(valor);
  const [abierto, setAbierto] = useState(false);
  useEffect(() => setTexto(valor), [valor]);
  const lista = useMemo(() => {
    const t = plano(texto.trim());
    if (!t) return [];
    return productos.filter((p) => p.activo && (p.codigo.startsWith(texto.trim()) || plano(p.descripcion).includes(t))).slice(0, 8);
  }, [texto, productos]);
  return (
    <div className="dp-sku">
      <input value={texto} disabled={deshabilitado} placeholder="Código o nombre" aria-label="SKU" className="mono" autoComplete="off"
        aria-controls={id} aria-expanded={abierto && lista.length > 0}
        onFocus={() => setAbierto(true)} onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onChange={(e) => {
          setTexto(e.target.value); setAbierto(true);
          const exacto = productos.find((p) => p.codigo === e.target.value.trim());
          if (exacto) alEscoger(exacto, exacto.codigo);
        }} />
      {abierto && lista.length > 0 && (
        <ul id={id} role="listbox">
          {lista.map((p) => (
            <li key={p.codigo} role="option" aria-selected={p.codigo === valor}
              onMouseDown={(e) => { e.preventDefault(); setTexto(p.codigo); setAbierto(false); alEscoger(p, p.codigo) }}>
              <b className="mono">{p.codigo}</b><span>{p.descripcion}</span><em>{p.factor ?? "—"} cj/est</em>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DespachoHoja({ viaje, productos, origenes, verificador, puedeEditar, fotos, faltaFotos }: {
  viaje: Viaje; productos: Producto[]; origenes: Origen[]; verificador: string; puedeEditar: boolean; fotos: FotoRecibo[]; faltaFotos: boolean;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const [pend, start] = useTransition();
  const abierto = viaje.estado === "por_verificar" || viaje.estado === "verificando";
  const edita = puedeEditar && abierto;

  const [lineas, setLineas] = useState<L[]>(() => {
    const ya = (viaje.lineas ?? []).map((l) => ({ ...l, k: k++, cajasAMano: l.factor != null && Number(l.cajas) !== Number(l.estibas) * Number(l.factor) }));
    return ya.length ? ya : edita ? [vacia()] : [];
  });
  const totEst = lineas.reduce((a, l) => a + (Number(l.estibas) || 0), 0);
  const totCaj = lineas.reduce((a, l) => a + (Number(l.cajas) || 0), 0);
  const [madera, setMadera] = useState<number | null>(viaje.estibas_madera ?? null);
  const [pt, setPt] = useState<number>(viaje.estibas_pt ?? 0);
  const maderaV = madera ?? totEst;     // por defecto, una de madera por cada estiba cargada
  const [destino, setDestino] = useState(viaje.destino ?? "");
  const [obs, setObs] = useState(viaje.observacion ?? "");
  const [estado, setEstado] = useState<"" | "guardando" | "guardado" | "error">("");

  /* SE GUARDA SOLO, un momento después de dejar de escribir: el verificador en el muelle no tiene que acordarse. */
  const primera = useRef(true);
  useEffect(() => {
    if (!edita) return;
    if (primera.current) { primera.current = false; return }
    setEstado("guardando");
    const t = setTimeout(async () => {
      const r = await guardarDespacho(viaje.id, { lineas: lineas.map(({ k: _k, cajasAMano: _c, ...l }) => l), madera: maderaV, pt, destino });
      setEstado(r.error ? "error" : "guardado");
      if (r.error) avisar.mal(r.error);
    }, 900);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineas, maderaV, pt, destino]);

  const poner = (kk: number, c: Partial<L>) => setLineas((ls) => ls.map((l) => {
    if (l.k !== kk) return l;
    const n = { ...l, ...c };
    if (!n.cajasAMano && n.factor != null) n.cajas = (Number(n.estibas) || 0) * Number(n.factor);
    return n;
  }));
  const repetidos = useMemo(() => {
    const vistos = new Map<string, number>();
    lineas.forEach((l) => l.sku && vistos.set(l.sku, (vistos.get(l.sku) ?? 0) + 1));
    return new Set([...vistos].filter(([, n]) => n > 1).map(([s]) => s));
  }, [lineas]);

  const cerrar = async () => {
    const ok = await pedir({
      titulo: `¿Cerrar ${verPlaca(viaje.placa)} y pasarlo a facturación?`,
      dice: `${lineas.filter((l) => l.sku).length} SKU · ${nf.format(totEst)} estibas · ${nf.format(totCaj)} cajas cubicadas. Después solo la torre o un administrador lo puede volver a abrir.`,
      confirmar: "Cerrar y pasar a facturación",
    });
    if (!ok) return;
    start(async () => {
      const r = await cerrarDespacho(viaje.id, { lineas: lineas.map(({ k: _k, cajasAMano: _c, ...l }) => l), madera: maderaV, pt, obs });
      if (r.error) { avisar.mal(r.error); return }
      avisar.bien(`${verPlaca(viaje.placa)} cerrado: ya le aparece a facturación.`);
      router.push(RUTAS.despacho.base);
    });
  };

  const cd = (c: string | null) => { const o = origenes.find((x) => x.codigo === c); return o ? `${o.codigo} · ${o.nombre}` : c ?? "—" };
  const fecha = new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric" }).format(new Date(viaje.iniciado_en ?? viaje.llego_en));

  return (
    <div className="dp">
      {avisos}{dialogo}
      <section className="cabeza">
        <div>
          <p className="ojo">DESPACHO · FORMATO DE VERIFICACIÓN</p>
          <h1>{verPlaca(viaje.placa)}</h1>
          <p className="sub">{edita ? "Una línea por SKU: escribe las estibas y las cajas cubicadas salen solas del factor. Se guarda solo." : viaje.estado === "facturado" ? `Validado con la factura ${viaje.factura ?? ""}.` : viaje.estado === "cerrado" ? "Verificación cerrada: está en facturación." : "Camión anulado."}</p>
        </div>
      </section>

      <div className="dp-datos">
        <div><b>Fecha</b><span>{fecha}</span></div>
        <div><b>Origen</b><span>{cd(viaje.origen)}</span></div>
        <div className="dest"><b>Destino</b>{edita ? <BuscaCentro valor={destino} centros={origenes} etiqueta="Destino" onCambio={setDestino} /> : <span>{cd(viaje.destino)}</span>}</div>
        <div><b>Verificador</b><span>{verificador || "—"}</span></div>
      </div>

      <section className="dp-bloque" aria-label="Verificación en muelle y 360° vehículo">
        <h2>Verificación en muelle y 360° vehículo</h2>
        <div className="dp-tabla" role="table">
          <div className="dp-fila dp-th" role="row">
            <span>SKU</span><span>Estibas</span><span>Factor estiba</span><span>Cajas cubicadas</span><span>Fecha vencimiento</span><span />
          </div>
          {lineas.map((l, i) => (
            <div key={l.k} className={"dp-fila" + (repetidos.has(l.sku) ? " rep" : "")} role="row">
              <div className="c-sku">
                <BuscaSku valor={l.sku} productos={productos} deshabilitado={!edita}
                  alEscoger={(p, t) => poner(l.k, p ? { sku: p.codigo, descripcion: p.descripcion, factor: p.factor, cajasAMano: false } : { sku: t })} />
                <small>{l.descripcion || (l.sku ? "No está en el maestro de producto" : `Línea ${i + 1}`)}{repetidos.has(l.sku) ? " · repetido" : ""}</small>
              </div>
              <label className="c-n"><span className="m">Estibas</span>
                <input type="number" inputMode="numeric" min={0} value={l.estibas || ""} disabled={!edita} placeholder="0"
                  onChange={(e) => poner(l.k, { estibas: Math.max(0, Number(e.target.value) || 0) })} /></label>
              <div className="c-f"><span className="m">Factor</span><b>{l.factor ?? "—"}</b></div>
              <label className="c-n"><span className="m">Cajas cubicadas</span>
                <input type="number" inputMode="numeric" min={0} value={l.cajas || ""} disabled={!edita} placeholder="0" className={l.cajasAMano ? "amano" : ""}
                  title={l.cajasAMano ? "Corregida a mano (no es estibas × factor)" : "Estibas × factor"}
                  onChange={(e) => poner(l.k, { cajas: Math.max(0, Number(e.target.value) || 0), cajasAMano: true })} /></label>
              <label className="c-fv"><span className="m">Vence</span>
                <input type="date" value={l.vence ?? ""} disabled={!edita} onChange={(e) => poner(l.k, { vence: e.target.value || null })} /></label>
              <div className="c-x">{edita && <button type="button" aria-label={`Quitar la línea ${i + 1}`} onClick={() => setLineas((ls) => ls.length > 1 ? ls.filter((x) => x.k !== l.k) : [vacia()])}>×</button>}</div>
            </div>
          ))}
          <div className="dp-fila dp-tot" role="row">
            <span>Total</span><span>{nf.format(totEst)}</span><span /><span>{nf.format(totCaj)}</span><span /><span />
          </div>
        </div>
        {edita && <button type="button" className="rc-btn plano dp-mas" onClick={() => setLineas((ls) => [...ls, vacia()])}>+ Agregar SKU</button>}
      </section>

      <section className="dp-bloque dp-est" aria-label="Estibas">
        <h2>Estibas del vehículo</h2>
        {[["Estibas de madera", maderaV, (n: number) => setMadera(n)], ["Estibas de PT / ERR", pt, (n: number) => setPt(n)]].map(([t, v, f]) => (
          <div key={t as string} className="dp-paso">
            <span>{t as string}</span>
            <div>
              <button type="button" disabled={!edita || (v as number) <= 0} onClick={() => (f as (n: number) => void)((v as number) - 1)} aria-label={`Una menos: ${t}`}>−</button>
              <input type="number" inputMode="numeric" min={0} value={v as number} disabled={!edita} onChange={(e) => (f as (n: number) => void)(Math.max(0, Number(e.target.value) || 0))} aria-label={t as string} />
              <button type="button" disabled={!edita} onClick={() => (f as (n: number) => void)((v as number) + 1)} aria-label={`Una más: ${t}`}>+</button>
            </div>
          </div>
        ))}
      </section>

      <Fotos viaje={viaje} fotos={fotos} faltaFotos={faltaFotos} edita={edita} abierto={abierto} titulo="Soporte 360° del vehículo" />

      {edita && (
        <label className="dp-bloque dp-obs"><h2>Observación</h2>
          <textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value.slice(0, 500))} placeholder="Opcional: algo que deba saber facturación" /></label>
      )}

      <div className="rc-barra">
        <div><span className="n">{nf.format(totCaj)}</span><small>cajas · {nf.format(totEst)} estibas · {fotos.length} foto{fotos.length === 1 ? "" : "s"}{edita && estado ? ` · ${estado === "guardando" ? "guardando…" : estado === "guardado" ? "guardado" : "no se guardó"}` : ""}</small></div>
        <div className="der">
          {edita
            ? <button type="button" className="rc-btn" disabled={pend || !totEst || !fotos.length} title={!fotos.length ? "Falta el soporte 360° del vehículo" : undefined} onClick={cerrar}>{pend ? "Cerrando…" : "Cerrar y pasar a facturación"}</button>
            : <>{viaje.estado !== "anulado" && <a href={`${RUTAS.despacho.base}/${viaje.id}/imprimir`} className="rc-btn" target="_blank" rel="noopener">Imprimir</a>}<Link href={RUTAS.despacho.base} className="rc-btn plano">Volver</Link></>}
        </div>
      </div>
    </div>
  );
}
