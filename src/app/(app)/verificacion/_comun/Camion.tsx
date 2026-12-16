"use client";

/**
 * EL CAMIÓN (SIDER) EN EL CELULAR — igual al dibujo del formato de papel.
 *
 * Dos lados vistos de costado (conductor y ayudante); en cada uno, la fila de ARRIBA y la de ABAJO, y N estibas a lo
 * largo (9 en el sider de 36). Se toca una estiba y sale la hoja para llenarla: material (código o boom del área de
 * trabajo), cajas y novedad. Con «Marcar varias» se tocan varias y se llenan de una sola vez con lo mismo.
 * El tamaño del camión lo define su tipo de vehículo (S3 = 36, SP = 40…): aquí no se agranda ni se achica.
 *
 * El material SE ESCOGE, no se inventa: lo que no está en el área de trabajo se dice en rojo y solo entra si el
 * verificador lo confirma («usarlo igual»), marcado como fuera del maestro.
 */
import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import {
  FAMILIAS, LLEVA_VENCE, llave, nf, novedadDe, numero, plano, porPosicion, resumenRecibo, verPlaca,
  RUTAS, type Estiba, type FotoRecibo, type Item, type Lado, type Material, type Nivel, type TipoVerif, type Viaje,
} from "@/modulos/recibo/comun";
import { borrarEstibas, cerrarRecibo, guardarEstibas, type FormEstiba } from "./actions";
import { Fotos } from "./Fotos";
import { Tractomula } from "./Tractomula";

type Escogido = { codigo: string; boom: boolean; descripcion: string; familia: FormEstiba["familia"]; fuera: boolean };
type Novs = { rotura: number; falta: number; revision: number; sucio: number };
const NOVS: { k: keyof Novs; t: string }[] = [
  { k: "rotura", t: "ROTURA" }, { k: "falta", t: "FALTA" }, { k: "revision", t: "REVISIÓN" }, { k: "sucio", t: "SUCIO" },
];
/* La familia como se lee: las del área de trabajo tienen nombre propio; las del producto (Lata, Pet…) van tal cual. */
const famNombre = (f: string | null | undefined) => FAMILIAS.find((x) => x.k === f)?.nombre ?? f ?? "";
/** El código que se ve: el BOOM si llegó como canasta con envase. */
const codigoVisto = (items: Item[], codigo: string, boom: boolean) => (boom ? items.find((m) => m.codigo === codigo)?.boom ?? codigo : codigo);
/* UN COLOR POR SKU en el camión: el mismo código, el mismo color; códigos distintos, colores distintos (en el orden en que van apareciendo).
   Tonos claros de fondo con su borde y su letra oscura, para que el número se lea. */
const COLORES_SKU: { f: string; b: string; t: string }[] = [
  { f: "#DCEBFF", b: "#3B7DD8", t: "#0B3A7A" }, { f: "#DDF5E4", b: "#2E9E5B", t: "#0C4F2A" }, { f: "#FFE6CC", b: "#E07B12", t: "#6E3500" },
  { f: "#EEDDFF", b: "#8A4FD6", t: "#43167F" }, { f: "#D6F4F4", b: "#1A9C9C", t: "#064E4E" }, { f: "#FFDDEB", b: "#D24C87", t: "#6E0E3B" },
  { f: "#F2EFC8", b: "#9A8A12", t: "#4A4100" }, { f: "#E3E6EA", b: "#5C6773", t: "#232A31" }, { f: "#FFE1DA", b: "#C95A3B", t: "#5E200E" },
  { f: "#DDE5FF", b: "#4A5FC9", t: "#18256E" }, { f: "#E2F6CF", b: "#5E9E1F", t: "#294B05" }, { f: "#F9DDF6", b: "#B043A6", t: "#561250" },
];

export function Camion({ tipo, viaje, estibasIniciales, items: materiales, origenNombre, destinoNombre, tipoNombre, puedeEditar, fotos, faltaFotos, maestro = [] }: {
  tipo: TipoVerif; viaje: Viaje; estibasIniciales: Estiba[]; items: Item[]; origenNombre: string; destinoNombre: string; tipoNombre: string; puedeEditar: boolean;
  fotos: FotoRecibo[]; faltaFotos: boolean;
  /** Recibo: el área de trabajo completa, para abrir cada boom en su caja y sus envases en el resumen. */
  maestro?: Material[];
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const [pend, start] = useTransition();
  const [n, setN] = useState(viaje.columnas);
  /* Cada posición con sus partes: una estiba normal trae un SKU; una MIXTA trae varios. */
  const [estibas, setEstibas] = useState(() => porPosicion(estibasIniciales));
  const todas = useMemo(() => [...estibas.values()].flat(), [estibas]);
  const resumen = useMemo(() => (tipo === "recibo" ? resumenRecibo(todas, maestro) : []), [tipo, todas, maestro]);
  useEffect(() => { setEstibas(porPosicion(estibasIniciales)) }, [estibasIniciales]);
  useEffect(() => { setN(viaje.columnas) }, [viaje.columnas]);
  const [modo, setModo] = useState<"una" | "varias">("una");
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [hoja, setHoja] = useState<string[] | null>(null);
  const [cierre, setCierre] = useState(false);
  const [anterior, setAnterior] = useState<(Escogido & { cajas: number }) | null>(null);
  const abierto = viaje.estado === "por_verificar" || viaje.estado === "verificando";

  const edita = puedeEditar && abierto;

  /* Todos los lugares en el orden del papel (1 … 4N): para «sigue la próxima». */
  const lugares = useMemo(() => {
    const l: { k: string; num: number }[] = [];
    for (const lado of ["conductor", "ayudante"] as Lado[])
      for (const nivel of ["arriba", "abajo"] as Nivel[])
        for (let c = 1; c <= n; c++) l.push({ k: llave(lado, nivel, c), num: numero(lado, nivel, c, n) });
    return l.sort((a, b) => a.num - b.num);
  }, [n]);
  const numDe = useMemo(() => new Map(lugares.map((x) => [x.k, x.num])), [lugares]);
  const total = 4 * n;
  const hechas = [...estibas.keys()].filter((k) => numDe.has(k)).length;
  const conNovedad = [...estibas.values()].filter((ps) => ps.some((e) => novedadDe(e) > 0)).length;

  const tocar = (k: string) => {
    if (modo === "varias" && edita) {
      setMarcadas((m) => { const x = new Set(m); if (x.has(k)) x.delete(k); else x.add(k); return x });
      return;
    }
    setHoja([k]);
  };

  /* Lo que más se ha usado en este camión sale primero como atajo. */
  const recientes = useMemo(() => {
    const c = new Map<string, { e: Escogido; n: number }>();
    for (const e of todas) {
      const k = `${e.codigo}|${e.boom}`;
      const x = c.get(k) ?? { e: { codigo: e.codigo, boom: e.boom, descripcion: e.descripcion ?? "", familia: e.familia as FormEstiba["familia"], fuera: e.fuera_maestro }, n: 0 };
      x.n++; c.set(k, x);
    }
    return [...c.values()].sort((a, b) => b.n - a.n).slice(0, 4).map((x) => x.e);
  }, [todas]);

  const guardar = (ks: string[], partes: FormEstiba[], seguir: boolean) => start(async () => {
    const r = await guardarEstibas(viaje.id, ks, partes);
    if (r.error) { avisar.mal(r.error); return }
    setEstibas((m) => {
      const x = new Map(m);
      for (const k of ks) {
        const [lado, nivel, c] = k.split("-");
        x.set(k, partes.map((f, i) => ({ id: `${k}-${i + 1}`, viaje_id: viaje.id, lado: lado as Lado, nivel: nivel as Nivel, columna: Number(c), parte: i + 1,
          codigo: f.codigo, boom: f.boom, descripcion: f.descripcion, familia: f.boom ? "canasta" : f.familia, fuera_maestro: f.fuera_maestro,
          cajas: f.cajas, rotura: f.rotura, falta: f.falta, revision: f.revision, sucio: f.sucio, vence: f.vence })));
      }
      return x;
    });
    const f = partes[0];
    setAnterior({ codigo: f.codigo, boom: f.boom, descripcion: f.descripcion, familia: f.familia, fuera: f.fuera_maestro, cajas: f.cajas });
    setMarcadas(new Set());
    if (seguir && ks.length === 1) {
      const desde = numDe.get(ks[0]) ?? 0;
      const sig = lugares.find((x) => x.num > desde && !estibas.has(x.k) && !ks.includes(x.k));
      setHoja(sig ? [sig.k] : null);
      if (!sig) avisar.bien(`Estiba ${desde} guardada. No quedan estibas vacías.`);
    } else {
      setHoja(null);
      avisar.bien(ks.length === 1 ? `Estiba ${numDe.get(ks[0])} guardada.` : `${ks.length} estibas guardadas.`);
    }
    router.refresh();
  });

  const borrar = (ks: string[]) => start(async () => {
    const r = await borrarEstibas(viaje.id, ks);
    if (r.error) { avisar.mal(r.error); return }
    setEstibas((m) => { const x = new Map(m); ks.forEach((k) => x.delete(k)); return x });
    setHoja(null); setMarcadas(new Set());
    avisar.bien(ks.length === 1 ? "Estiba vaciada." : `${ks.length} estibas vaciadas.`); router.refresh();
  });

  /* El color de cada SKU del camión, en el orden de las estibas (1, 2, 3…): así no cambia mientras se va llenando. */
  const colorSku = useMemo(() => {
    const m = new Map<string, number>();
    const ks = [...estibas.keys()].sort((a, b) => {
      const [la, na, ca] = a.split("-"), [lb, nb, cb] = b.split("-");
      return numero(la as Lado, na as Nivel, Number(ca), n) - numero(lb as Lado, nb as Nivel, Number(cb), n);
    });
    for (const k of ks) for (const e of estibas.get(k) ?? []) { const c = `${e.codigo}|${e.boom}`; if (!m.has(c)) m.set(c, m.size) }
    return m;
  }, [estibas, n]);
  const colorDe = (e: Estiba) => COLORES_SKU[(colorSku.get(`${e.codigo}|${e.boom}`) ?? 0) % COLORES_SKU.length];

  const lado = (l: Lado) => {
    const cols = Array.from({ length: n }, (_, i) => i + 1);
    const orden = l === "conductor" ? cols : [...cols].reverse();   // la columna 1 siempre junto a la cabina
    const celda = (nivel: Nivel, c: number) => {
      const k = llave(l, nivel, c), ps = estibas.get(k);
      const mal = !!ps?.some((e) => novedadDe(e) > 0), mixta = (ps?.length ?? 0) > 1;
      const cls = marcadas.has(k) ? "sel" : ps ? (mal ? "mal" : "ok") : "";
      const num = numero(l, nivel, c, n);
      /* LLENA: el código del SKU en el centro, grande, con sus cajas debajo, y el color de ese SKU (mixta: los colores partidos). */
      const cs = ps?.map(colorDe) ?? [];
      const estilo = ps && !marcadas.has(k) ? {
        background: cs.length > 1 ? `linear-gradient(135deg, ${cs.map((x, i) => `${x.f} ${(i * 100) / cs.length}% ${((i + 1) * 100) / cs.length}%`).join(", ")})` : cs[0].f,
        ...(mal ? {} : { borderColor: cs[0].b }), color: cs[0].t,
      } : undefined;
      return (
        <button key={k} type="button" className={"rc-c " + cls + (mixta ? " mix" : "") + (ps ? " llena" : "")} onClick={() => tocar(k)} style={estilo}
          title={ps ? ps.map((e) => `${codigoVisto(materiales, e.codigo, e.boom)} · ${e.descripcion ?? ""} · ${nf.format(e.cajas)} cajas`).join("\n") : undefined}
          aria-label={`Estiba ${num}, ${nivel}${ps ? `: ${ps.map((e) => `${e.codigo} ${nf.format(e.cajas)} cajas`).join(" y ")}${mixta ? ", mixta" : ""}${mal ? ", con novedad" : ""}` : ", sin verificar"}`}>
          {ps ? (
            <>
              <small className="rc-c-n">{num}</small>
              {ps.slice(0, 2).map((e, i) => (
                <span key={i} className="rc-c-sku"><b>{codigoVisto(materiales, e.codigo, e.boom)}</b><em>{nf.format(e.cajas)}</em></span>
              ))}
              {ps.length > 2 && <small className="rc-c-mas">+{ps.length - 2}</small>}
            </>
          ) : num}
        </button>
      );
    };
    return (
      <section className="rc-lado" aria-label={`Lado ${l}`}>
        <h3>Lado {l}<small>arriba {numero(l, "arriba", 1, n)}–{numero(l, "arriba", n, n)} · abajo {numero(l, "abajo", 1, n)}–{numero(l, "abajo", n, n)}</small></h3>
        <Tractomula ayudante={l === "ayudante"}>
          <div className="rc-rem" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {orden.map((c) => celda("arriba", c))}
            {orden.map((c) => celda("abajo", c))}
          </div>
        </Tractomula>
      </section>
    );
  };

  return (
    <>
      {avisos}{dialogo}
      <section className="cabeza">
        <div>
          <p className="ojo"><Link href={RUTAS[tipo].base}>{tipo === "recibo" ? "RECIBO" : "DESPACHO"}</Link> · {tipoNombre.toUpperCase()}</p>
          <h1 className="mono">{verPlaca(viaje.placa)}</h1>
          <p className="sub">{abierto ? (modo === "varias" ? "Toca las estibas que traen lo mismo y dale «Llenar»." : (tipo === "recibo" ? "Toca la estiba y llénala. Lo punteado falta; lo rojo tiene novedad." : "Toca la estiba y escoge el SKU: las cajas salen del factor de estiba. Lo punteado falta.")) : viaje.estado === "cerrado" ? (tipo === "recibo" ? "Recibo cerrado: solo lectura." : "Verificación cerrada: pasa a facturación.") : viaje.estado === "facturado" ? `Validado con la factura ${viaje.factura ?? ""}.` : "Camión anulado."}</p>
        </div>
      </section>
      <div className="rc-viaje">
        <div><b>{tipo === "recibo" ? "Origen" : "Destino"}</b><span>{tipo === "recibo" ? origenNombre : destinoNombre || "—"}</span></div>
        <div><b>Documento</b><span className="mono">{viaje.documento}</span></div>
        <div><b>Vehículo</b><span>{tipoNombre}</span></div>
        <div><b>Estibas</b><span>{hechas} / {total}</span></div>
      </div>

      {edita && (
        <div className="rc-modo" role="group" aria-label="Cómo llenar">
          <button type="button" aria-pressed={modo === "una"} onClick={() => { setModo("una"); setMarcadas(new Set()) }}>Una estiba</button>
          <button type="button" aria-pressed={modo === "varias"} onClick={() => setModo("varias")}>Marcar varias{marcadas.size ? ` (${marcadas.size})` : ""}</button>
        </div>
      )}

      {lado("conductor")}
      {lado("ayudante")}

      <div className="rc-ley" aria-hidden>
        <span><i style={{ background: "linear-gradient(135deg, #DCEBFF 50%, #DDF5E4 50%)", border: "1px solid #3B7DD8" }} />Verificada (un color por SKU)</span>
        {tipo === "recibo" && <span><i style={{ background: "#fdf0f1", border: "1px solid #C8102E" }} />Novedad</span>}
        <span><i style={{ border: "1px dashed #999" }} />Falta</span>
        <span><i className="mixi" />Mixta (varios SKU)</span>
        {edita && <span><i style={{ background: "#F5B800" }} />Marcadas</span>}
      </div>

      <Fotos viaje={viaje} fotos={fotos} faltaFotos={faltaFotos} edita={edita} abierto={abierto} />
      {tipo === "recibo" && resumen.length > 0 && (
        <section className="rc-resumen" aria-label="Resumen de lo recibido por SKU">
          <h3>Resumen de lo recibido <small>todo lo que llegó, por SKU: cada boom abierto en su caja y sus envases, y las estibas del vehículo</small></h3>
          <div className="rc-scroll">
            <table className="rc-t">
              <thead><tr><th>SKU</th><th>Descripción</th><th className="n">Cantidad (UN)</th><th className="n">Estibas</th><th>Viene de</th></tr></thead>
              <tbody>
                {resumen.map((l) => (
                  <tr key={l.codigo}>
                    <td className="mono"><b>{l.codigo}</b></td><td>{l.descripcion}</td>
                    <td className="n"><b>{nf.format(l.cantidad)}</b></td><td className="n">{l.estibas || "—"}</td>
                    <td className="rc-tenue">{l.de.join(" · ") || "contado"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="rc-barra">
        {modo === "varias" && marcadas.size > 0 ? (<>
          <div><span className="n">{marcadas.size}</span><small>estibas marcadas</small></div>
          <div className="der">
            <button type="button" className="rc-btn plano" onClick={() => setMarcadas(new Set())}>Quitar</button>
            {/* Si entre las marcadas hay estibas ya llenas, se pueden vaciar todas de una (con confirmación propia). */}
            {edita && (() => {
              const llenas = [...marcadas].filter((k) => estibas.has(k)).sort((a, b) => (numDe.get(a) ?? 0) - (numDe.get(b) ?? 0));
              if (!llenas.length) return null;
              const nums = llenas.map((k) => numDe.get(k)).join(", ");
              return (
                <button type="button" className="rc-btn mal rc-vaciar" disabled={pend} title={`Vaciar ${llenas.length === 1 ? "la estiba" : "las estibas"} ${nums}`}
                  onClick={async () => {
                    if (await pedir({ titulo: llenas.length === 1 ? `¿Vaciar la estiba ${nums}?` : `¿Vaciar ${llenas.length} estibas?`, dice: `Se borra lo verificado en ${llenas.length === 1 ? "la estiba" : "las estibas"} ${nums}.`, confirmar: "Vaciar", peligro: true })) borrar(llenas);
                  }}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M6 4V2h4v2M4 4l1 10h6l1-10M7 7v5M9 7v5" /></svg>
                  Vaciar{llenas.length > 1 ? ` ${llenas.length}` : ""}
                </button>
              );
            })()}
            <button type="button" className="rc-btn" onClick={() => setHoja([...marcadas].sort((a, b) => (numDe.get(a) ?? 0) - (numDe.get(b) ?? 0)))}>Llenar las {marcadas.size} →</button>
          </div>
        </>) : (<>
          <div><span className="n">{hechas}/{total}</span><small>estibas{conNovedad ? ` · ${conNovedad} con novedad` : ""} · {fotos.length} foto{fotos.length === 1 ? "" : "s"}</small></div>
          <div className="der">
            {edita ? <button type="button" className="rc-btn" disabled={!hechas} onClick={() => setCierre(true)}>Revisar y cerrar</button>
              : <>{hechas > 0 && <a href={`${RUTAS[tipo].base}/${viaje.id}/imprimir`} className="rc-btn" target="_blank" rel="noopener">Imprimir</a>}<Link href={RUTAS[tipo].base} className="rc-btn plano">Volver</Link></>}
          </div>
        </>)}
      </div>

      {hoja && (
        <Hoja key={hoja.join(",")} tipo={tipo} lugares={hoja} numDe={numDe} estibas={estibas} materiales={materiales} recientes={recientes}
          anterior={anterior} edita={edita} pend={pend}
          guardar={(partes, seguir) => guardar(hoja, partes, seguir)}
          borrar={async () => {
            if (await pedir({ titulo: hoja.length === 1 ? `¿Vaciar la estiba ${numDe.get(hoja[0])}?` : `¿Vaciar ${hoja.length} estibas?`, dice: "Se borra lo verificado en esas estibas.", confirmar: "Vaciar", peligro: true })) borrar(hoja.filter((k) => estibas.has(k)));
          }}
          cerrar={() => setHoja(null)} />
      )}
      {cierre && <Cierre tipo={tipo} viaje={viaje} materiales={materiales} nFotos={fotos.length} estibas={todas.filter((e) => numDe.has(llave(e.lado, e.nivel, e.columna)))} posiciones={hechas} total={total} pend={pend}
        cerrar={() => setCierre(false)}
        confirmar={(obs, et) => start(async () => {
          const r = await cerrarRecibo(viaje.id, obs, et);
          if (r.error) { avisar.mal(r.error); return }
          avisar.bien(`${tipo === "recibo" ? "Recibo" : "Despacho"} de ${verPlaca(viaje.placa)} cerrado.`);
          router.push(RUTAS[tipo].base); router.refresh();
        })} />}
    </>
  );
}

/* =====================================================================================================
   LA HOJA: lo que trae una o varias estibas. ESTIBA MIXTA: con «+ Otro SKU» la misma posición lleva varios
   SKU, cada uno con sus cajas (salen del factor de estiba de ese SKU y se pueden cambiar) y su novedad.
   ===================================================================================================== */
type Linea = { id: number; esc: Escogido | null; cajas: string; novs: Novs; abiertas: Set<keyof Novs>; vence: string };
const SIN_NOV: Novs = { rotura: 0, falta: 0, revision: 0, sucio: 0 };

function Hoja({ tipo, lugares, numDe, estibas, materiales, recientes, anterior, edita, pend, guardar, borrar, cerrar }: {
  tipo: TipoVerif; lugares: string[]; numDe: Map<string, number>; estibas: Map<string, Estiba[]>; materiales: Item[]; recientes: Escogido[];
  anterior: (Escogido & { cajas: number }) | null; edita: boolean; pend: boolean;
  guardar: (partes: FormEstiba[], seguir: boolean) => void; borrar: () => void; cerrar: () => void;
}) {
  const ya = estibas.get(lugares[0]) ?? [];
  /* EL BOOM ES LA CANASTA CON ENVASE DE UN CÓDIGO: se guarda el código del envase marcado como boom, y en todas partes
     se ve la relación «550137 → 3500162». */
  const desdeMaterial = (m: Item, boom: boolean): Escogido => ({ codigo: m.codigo, boom, descripcion: (boom ? "BOM " : "") + m.descripcion, familia: m.familia as FormEstiba["familia"], fuera: false });
  const despacho = tipo === "despacho";
  /* Las cajas de una estiba completa de ese SKU (el factor del maestro). */
  const factor = (e: Escogido | null) => (e ? materiales.find((x) => x.codigo === e.codigo)?.cajas_estiba ?? null : null);
  /* Una estiba nueva SIEMPRE arranca llena: con el factor del Maestro. Si el SKU no tiene factor, con lo que más se repite
     de ese SKU en este camión (una estiba de 43 es la excepción, no la regla); nunca con la última que se corrigió. */
  const llena = (e: Escogido | null): number | null => {
    const fx = factor(e);
    if (fx != null || !e) return fx;
    const n = new Map<number, number>();
    for (const ps of estibas.values()) for (const x of ps) if (x.codigo === e.codigo && x.boom === e.boom && x.cajas > 0) n.set(x.cajas, (n.get(x.cajas) ?? 0) + 1);
    let mejor: number | null = null, veces = 0;
    for (const [c, k] of n) if (k > veces || (k === veces && mejor != null && c > mejor)) { mejor = c; veces = k }
    return mejor;
  };
  const [lineas, setLineas] = useState<Linea[]>(() => {
    if (ya.length) return ya.map((e, i) => ({
      id: i, esc: { codigo: e.codigo, boom: e.boom, descripcion: e.descripcion ?? "", familia: (e.boom ? "canasta" : e.familia) as FormEstiba["familia"], fuera: e.fuera_maestro },
      cajas: String(e.cajas), novs: { rotura: e.rotura, falta: e.falta, revision: e.revision, sucio: e.sucio },
      abiertas: new Set(NOVS.filter((x) => e[x.k] > 0).map((x) => x.k)), vence: e.vence ?? "",
    }));
    const esc = anterior ? { codigo: anterior.codigo, boom: anterior.boom, descripcion: anterior.descripcion, familia: anterior.familia, fuera: anterior.fuera } : null;
    return [{ id: 0, esc, cajas: String(llena(esc) ?? anterior?.cajas ?? 0), novs: { ...SIN_NOV }, abiertas: new Set(), vence: "" }];
  });
  const [buscaEn, setBuscaEn] = useState<number | null>(null);   // la línea cuyo material se está buscando
  const [busca, setBusca] = useState("");
  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [cerrar]);
  const cambiar = (id: number, c: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, ...c } : l)));

  /* Lo que se escribe busca por código, por boom o por nombre; el boom es la canasta con envase. */
  const q = plano(busca);
  const sug = useMemo(() => {
    if (!q) return [] as Escogido[];
    const out: Escogido[] = [];
    for (const m of materiales) {
      if (m.boom && m.boom.startsWith(q)) out.push(desdeMaterial(m, true));
      if (m.codigo.startsWith(q) || plano(m.descripcion).includes(q)) out.push(desdeMaterial(m, false));
      if (out.length >= 8) break;
    }
    return out;
  }, [q, materiales]); // eslint-disable-line react-hooks/exhaustive-deps
  /* Solo se dice «no está» cuando el número ya no coincide con nada (mientras se escribe «5501…» aún hay opciones). */
  const exacto = /^\d{3,12}$/.test(q) && !sug.length;

  /* Al escoger el SKU, las cajas salen de SU factor de estiba (se pueden cambiar después). */
  const escoger = (id: number, e: Escogido) => {
    const l = lineas.find((x) => x.id === id);
    const fx = llena(e);
    cambiar(id, { esc: e, cajas: fx != null ? String(fx) : l?.cajas || "0" });
    setBusca(""); setBuscaEn(null);
  };
  const otroSku = () => {
    const id = Math.max(...lineas.map((l) => l.id)) + 1;
    setLineas((ls) => [...ls, { id, esc: null, cajas: "0", novs: { ...SIN_NOV }, abiertas: new Set(), vence: "" }]);
    setBusca(""); setBuscaEn(id);
  };
  const quitar = (id: number) => { setLineas((ls) => ls.filter((l) => l.id !== id)); if (buscaEn === id) { setBuscaEn(null); setBusca("") } };

  const cajasN = (l: Linea) => Number(String(l.cajas).replace(",", "."));
  const repetido = (() => { const v = new Set<string>(); for (const l of lineas) { if (!l.esc) continue; const k = `${l.esc.codigo}|${l.esc.boom}`; if (v.has(k)) return l.esc.codigo; v.add(k) } return null })();
  const falta = lineas.some((l) => !l.esc) ? "Escoge el material de cada SKU." : lineas.some((l) => !Number.isFinite(cajasN(l)) || cajasN(l) < 0) ? "Revisa las cajas."
    : repetido ? `El ${repetido} está dos veces: déjalo en una sola línea.` : null;
  const mixta = lineas.length > 1;
  const titulo = lugares.length === 1 ? `Estiba ${numDe.get(lugares[0])}` : `${lugares.length} estibas`;
  const k0 = lugares[0].split("-");
  const sub = (lugares.length === 1 ? `${k0[1]} · lado ${k0[0]}` : lugares.map((k) => numDe.get(k)).join(", ")) + (mixta ? ` · mixta, ${lineas.length} SKU` : "");
  const hay = lugares.some((k) => estibas.has(k));
  const partes = (): FormEstiba[] => lineas.map((l) => ({
    codigo: l.esc!.codigo, boom: l.esc!.boom, descripcion: l.esc!.descripcion, familia: l.esc!.boom ? "canasta" : l.esc!.familia, fuera_maestro: l.esc!.fuera,
    cajas: cajasN(l), ...(despacho ? SIN_NOV : l.novs), vence: (despacho || LLEVA_VENCE(l.esc!.familia)) && l.vence ? l.vence : null,
  }));

  const linea = (l: Linea, i: number) => {
    const fam = l.esc?.boom ? "canasta" : l.esc?.familia;
    const buscando = !l.esc || buscaEn === l.id;
    const fx = factor(l.esc);
    return (
      <div key={l.id} className={mixta ? "rc-sku" : "rc-sku1"}>
        {mixta && <div className="rc-sku-cab"><b>SKU {i + 1}</b>{edita && <button type="button" onClick={() => quitar(l.id)} aria-label={`Quitar el SKU ${i + 1}`}>Quitar</button>}</div>}
        <div>
          <span className="lbl">Material</span>
          {!buscando && l.esc ? (
            <div className="escogido"><b>{codigoVisto(materiales, l.esc.codigo, l.esc.boom)}</b>
              <span>{l.esc.descripcion}{l.esc.boom && <em className="rel">boom de <b>{l.esc.codigo}</b></em>}</span>
              <small>{l.esc.fuera ? "FUERA DEL MAESTRO" : famNombre(fam)}</small>
              {edita && <button type="button" onClick={() => { setBuscaEn(l.id); setBusca("") }} aria-label="Cambiar material">×</button>}</div>
          ) : (<>
            <input className="busca" value={buscaEn === l.id ? busca : ""} onFocus={() => setBuscaEn(l.id)} onChange={(e) => { setBuscaEn(l.id); setBusca(e.target.value) }}
              placeholder="Código, boom o nombre…" autoFocus={edita} inputMode="search" disabled={!edita} aria-label="Buscar material" />
            {buscaEn === l.id && sug.length > 0 && <div className="sug">{sug.map((s) => (
              <button key={s.codigo + s.boom} type="button" onClick={() => escoger(l.id, s)}>
                <b>{codigoVisto(materiales, s.codigo, s.boom)}</b>
                <span>{s.descripcion}{s.boom ? <em className="rel">boom → {s.codigo}</em> : materiales.find((m) => m.codigo === s.codigo)?.boom ? <em className="rel">boom {materiales.find((m) => m.codigo === s.codigo)?.boom}</em> : null}</span>
                <small>{famNombre(s.boom ? "canasta" : s.familia)}</small>
              </button>))}</div>}
            {buscaEn === l.id && exacto && (
              <div className="fuera"><b>{q} no está en {despacho ? "el maestro de producto" : "el área de trabajo"}.</b> Revisa el código; si de verdad {despacho ? "va" : "llegó"}, pide que lo agreguen al Maestro.
                <br /><button type="button" onClick={() => escoger(l.id, { codigo: q, boom: false, descripcion: despacho ? "Fuera del maestro de producto" : "Fuera del área de trabajo", familia: null, fuera: true })}>Usarlo igual (queda marcado)</button></div>
            )}
            {edita && !busca && recientes.length > 0 && (
              <div className="chips">{recientes.filter((r) => !lineas.some((x) => x.esc && x.esc.codigo === r.codigo && x.esc.boom === r.boom)).map((r) => (
                <button key={r.codigo + r.boom} type="button" onClick={() => escoger(l.id, r)}><b>{codigoVisto(materiales, r.codigo, r.boom)}</b>{r.descripcion.slice(0, 22)}</button>
              ))}</div>
            )}
            {l.esc && <button type="button" className="rc-lnk" onClick={() => { setBuscaEn(null); setBusca("") }}>dejar {codigoVisto(materiales, l.esc.codigo, l.esc.boom)}</button>}
          </>)}
        </div>

        <div>
          <span className="lbl">Cajas {lugares.length > 1 ? "por estiba" : "en la estiba"}{fx != null && <em className="rc-fx">factor {nf.format(fx)}{cajasN(l) !== fx && edita ? <> · <button type="button" className="rc-lnk" onClick={() => cambiar(l.id, { cajas: String(fx) })}>poner {nf.format(fx)}</button></> : null}</em>}</span>
          <div className="step">
            <button type="button" disabled={!edita} onClick={() => cambiar(l.id, { cajas: String(Math.max(0, (Number(l.cajas) || 0) - 1)) })} aria-label="Una caja menos">−</button>
            <input inputMode="decimal" value={l.cajas} disabled={!edita} onFocus={(e) => e.currentTarget.select()} onChange={(e) => cambiar(l.id, { cajas: e.target.value.replace(/[^\d.,]/g, "") })} aria-label="Cajas" />
            <button type="button" disabled={!edita} onClick={() => cambiar(l.id, { cajas: String((Number(l.cajas) || 0) + 1) })} aria-label="Una caja más">+</button>
          </div>
        </div>

        {l.esc && (despacho || LLEVA_VENCE(l.esc.familia)) && (
          <label><span className="lbl">Fecha de vencimiento</span><input type="date" value={l.vence} disabled={!edita} onChange={(e) => cambiar(l.id, { vence: e.target.value })} /></label>
        )}

        {!despacho && (<><div>
          <span className="lbl">¿Novedad? (en unidades)</span>
          <div className="novs">{NOVS.map((x) => (
            <button key={x.k} type="button" disabled={!edita} aria-pressed={l.abiertas.has(x.k)}
              onClick={() => { const y = new Set(l.abiertas); if (y.has(x.k)) { y.delete(x.k); cambiar(l.id, { abiertas: y, novs: { ...l.novs, [x.k]: 0 } }) } else { y.add(x.k); cambiar(l.id, { abiertas: y }) } }}>{x.t}</button>
          ))}</div>
        </div>
        {NOVS.filter((x) => l.abiertas.has(x.k)).map((x) => (
          <div key={x.k} className="nov">{x.t.charAt(0) + x.t.slice(1).toLowerCase()} · unidades
            <div className="mini">
              <button type="button" disabled={!edita} onClick={() => cambiar(l.id, { novs: { ...l.novs, [x.k]: Math.max(0, l.novs[x.k] - 1) } })} aria-label="Menos">−</button>
              <input inputMode="numeric" value={l.novs[x.k] || ""} placeholder="0" disabled={!edita} onChange={(e) => cambiar(l.id, { novs: { ...l.novs, [x.k]: Number(e.target.value.replace(/\D/g, "")) || 0 } })} aria-label={`${x.t} unidades`} />
              <button type="button" disabled={!edita} onClick={() => cambiar(l.id, { novs: { ...l.novs, [x.k]: l.novs[x.k] + 1 } })} aria-label="Más">+</button>
            </div>
          </div>
        ))}</>)}
      </div>
    );
  };

  return (
    <div className="rc-velo" role="dialog" aria-modal="true" aria-labelledby="rc-h-t" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="rc-hoja">
        <div className="asa" aria-hidden />
        <h2 id="rc-h-t">{titulo} <small>{sub}</small></h2>

        {lineas.map(linea)}
        {edita && lineas.length < 9 && lineas.every((l) => l.esc) && (
          <button type="button" className="rc-otro" onClick={otroSku}>+ Otro SKU en esta estiba <small>estiba mixta</small></button>
        )}

        {edita ? (
          <div className={"acc" + (hay ? " tres" : "")}>
            {hay && <button type="button" className="rc-btn mal" disabled={pend} onClick={borrar}>Vaciar</button>}
            <button type="button" className="rc-btn plano" onClick={cerrar}>Cancelar</button>
            {lugares.length === 1
              ? <button type="button" className="rc-btn" disabled={pend || !!falta} title={falta ?? undefined} onClick={() => guardar(partes(), true)}>{pend ? "Guardando…" : "Guardar · sigue →"}</button>
              : <button type="button" className="rc-btn" disabled={pend || !!falta} title={falta ?? undefined} onClick={() => guardar(partes(), false)}>{pend ? "Guardando…" : `Guardar las ${lugares.length}`}</button>}
          </div>
        ) : <button type="button" className="rc-btn plano" onClick={cerrar}>Cerrar</button>}
        {edita && falta && lineas.every((l) => l.esc) && <p className="fuera">{falta}</p>}
      </div>
    </div>
  );
}

/* =====================================================================================================
   EL CIERRE: resumen por material y novedades, observación y cerrar
   ===================================================================================================== */
function Cierre({ tipo, viaje, materiales, nFotos, estibas, posiciones, total, pend, cerrar, confirmar }: {
  tipo: TipoVerif; viaje: Viaje; materiales: Item[]; nFotos: number; estibas: Estiba[]; posiciones: number; total: number; pend: boolean; cerrar: () => void;
  confirmar: (obs: string, estibasTipo?: { madera: number; pt: number }) => void;
}) {
  const despacho = tipo === "despacho";
  /* DESPACHO: como los TOTAL del formato, cuántas estibas son de madera y cuántas de PT/ERR (por defecto, todas de madera). */
  const [madera, setMadera] = useState(viaje.estibas_madera ?? posiciones);
  const [pt, setPt] = useState(viaje.estibas_pt ?? 0);
  const [obs, setObs] = useState(viaje.observacion ?? "");
  const grupos = useMemo(() => {
    const g = new Map<string, { codigo: string; rel: string; vence: string | null; desc: string; fam: string; est: number; cajas: number; nov: Novs; fuera: boolean }>();
    for (const e of estibas) {
      const k = `${e.codigo}|${e.boom}`;
      const x = g.get(k) ?? { codigo: codigoVisto(materiales, e.codigo, e.boom), rel: e.boom ? e.codigo : "", vence: e.vence, desc: e.descripcion ?? "", fam: e.boom ? "canasta" : e.familia ?? "", est: 0, cajas: 0, nov: { rotura: 0, falta: 0, revision: 0, sucio: 0 }, fuera: e.fuera_maestro };
      x.est++; x.cajas += e.cajas;
      if (e.vence && (!x.vence || e.vence < x.vence)) x.vence = e.vence;
      for (const t of NOVS) x.nov[t.k] += e[t.k];
      g.set(k, x);
    }
    return [...g.values()].sort((a, b) => b.est - a.est);
  }, [estibas, materiales]);
  const novTxt = (v: Novs) => NOVS.filter((x) => v[x.k]).map((x) => `${x.t.toLowerCase()} ${nf.format(v[x.k])}`).join(" · ");
  const faltan = total - posiciones;
  return (
    <div className="rc-velo" role="dialog" aria-modal="true" aria-labelledby="rc-c-t" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="rc-hoja">
        <div className="asa" aria-hidden />
        <h2 id="rc-c-t">Revisar y cerrar <small>{verPlaca(viaje.placa)} · {posiciones} de {total} estibas</small></h2>
        <div className="res">
          {grupos.map((g) => {
            const nov = novTxt(g.nov);
            return (
              <div key={g.codigo + g.fam} className={nov || g.fuera ? "mal" : ""}>
                <span><span className="mono">{g.codigo}</span> {g.desc}{g.rel && <em className="rel">boom de {g.rel}</em>}</span><b>{nf.format(g.cajas)}</b>
                <small>{famNombre(g.fam)} · {g.est} estiba{g.est === 1 ? "" : "s"}
                  {despacho && (() => { const f = materiales.find((m) => m.codigo === g.codigo)?.cajas_estiba; return f ? ` · factor ${nf.format(f)}` : "" })()}
                  {g.vence ? ` · vence ${g.vence.split("-").reverse().join("/")}` : ""}{nov ? ` · ${nov}` : ""}{g.fuera ? " · fuera del maestro" : ""}</small>
              </div>
            );
          })}
        </div>
        {despacho && (
          <div className="tipos-est">
            <span className="lbl">Estibas por tipo</span>
            {([["De madera", madera, setMadera], ["De PT / ERR", pt, setPt]] as const).map(([t, v, set]) => (
              <div key={t} className="nov">{t}
                <div className="mini">
                  <button type="button" onClick={() => set(Math.max(0, v - 1))} aria-label="Menos">−</button>
                  <input inputMode="numeric" value={v} onChange={(e) => set(Number(e.target.value.replace(/\D/g, "")) || 0)} aria-label={`Estibas ${t}`} />
                  <button type="button" onClick={() => set(v + 1)} aria-label="Más">+</button>
                </div>
              </div>
            ))}
          </div>
        )}
        {nFotos === 0 && <p className="fuera"><b>Falta el soporte fotográfico.</b> Toma al menos una foto del vehículo (placa, carga) antes de cerrar.</p>}
        {faltan > 0 && <p className="fuera">Quedan <b>{faltan}</b> posiciones sin verificar. Si el camión no venía lleno, ciérralo igual.</p>}
        <label><span className="lbl">Observaciones</span><textarea value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Opcional" /></label>
        <div className="acc">
          <button type="button" className="rc-btn plano" onClick={cerrar}>Seguir verificando</button>
          <button type="button" className="rc-btn" disabled={pend || nFotos === 0} title={nFotos === 0 ? "Falta el soporte fotográfico" : undefined} onClick={() => confirmar(obs, despacho ? { madera, pt } : undefined)}>{pend ? "Cerrando…" : despacho ? "Cerrar y pasar a facturación" : "Cerrar recibo"}</button>
        </div>
      </div>
    </div>
  );
}
