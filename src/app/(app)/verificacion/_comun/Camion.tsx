"use client";

/**
 * EL CAMIÓN (SIDER) EN EL CELULAR — igual al dibujo del formato de papel.
 *
 * Dos lados vistos de costado (conductor y ayudante); en cada uno, la fila de ARRIBA y la de ABAJO, y N estibas a lo
 * largo (9 en el sider de 36). Se toca una estiba y sale la hoja para llenarla: material (código o boom del área de
 * trabajo), cajas y novedad. Con «Marcar varias» se tocan varias y se llenan de una sola vez con lo mismo.
 * Si el vehículo es más largo, «+» le agrega una columna (4 estibas: arriba y abajo en los dos lados).
 *
 * El material SE ESCOGE, no se inventa: lo que no está en el área de trabajo se dice en rojo y solo entra si el
 * verificador lo confirma («usarlo igual»), marcado como fuera del maestro.
 */
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import { createClient } from "@/lib/supabase/client";
import { sellar } from "@/lib/evidencia";
import {
  ETIQUETAS_FOTO, FAMILIAS, LLEVA_VENCE, llave, nf, novedadDe, numero, plano, resumenRecibo, verPlaca,
  RUTAS, type Estiba, type FotoRecibo, type Item, type Lado, type Material, type Nivel, type TipoVerif, type Viaje,
} from "@/modulos/recibo/comun";
import { borrarEstibas, borrarFoto, cambiarColumnas, cerrarRecibo, guardarEstibas, registrarFoto, type FormEstiba } from "./actions";

type Escogido = { codigo: string; boom: boolean; descripcion: string; familia: FormEstiba["familia"]; fuera: boolean };
type Novs = { rotura: number; falta: number; revision: number; sucio: number };
const NOVS: { k: keyof Novs; t: string }[] = [
  { k: "rotura", t: "ROTURA" }, { k: "falta", t: "FALTA" }, { k: "revision", t: "REVISIÓN" }, { k: "sucio", t: "SUCIO" },
];
/* La familia como se lee: las del área de trabajo tienen nombre propio; las del producto (Lata, Pet…) van tal cual. */
const famNombre = (f: string | null | undefined) => FAMILIAS.find((x) => x.k === f)?.nombre ?? f ?? "";
/** El código que se ve: el BOOM si llegó como canasta con envase. */
const codigoVisto = (items: Item[], codigo: string, boom: boolean) => (boom ? items.find((m) => m.codigo === codigo)?.boom ?? codigo : codigo);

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
  const [estibas, setEstibas] = useState(() => new Map(estibasIniciales.map((e) => [llave(e.lado, e.nivel, e.columna), e])));
  const resumen = useMemo(() => (tipo === "recibo" ? resumenRecibo([...estibas.values()], maestro) : []), [tipo, estibas, maestro]);
  useEffect(() => { setEstibas(new Map(estibasIniciales.map((e) => [llave(e.lado, e.nivel, e.columna), e]))) }, [estibasIniciales]);
  useEffect(() => { setN(viaje.columnas) }, [viaje.columnas]);
  const [modo, setModo] = useState<"una" | "varias">("una");
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [hoja, setHoja] = useState<string[] | null>(null);
  const [cierre, setCierre] = useState(false);
  const [anterior, setAnterior] = useState<(Escogido & { cajas: number }) | null>(null);
  const abierto = viaje.estado === "por_verificar" || viaje.estado === "verificando";

  /* SOPORTE FOTOGRÁFICO DEL VEHÍCULO: la foto se sella en el celular (placa, qué muestra, hora) y se sube de una. */
  const camara = useRef<HTMLInputElement>(null);
  const [etiqueta, setEtiqueta] = useState<string>(() => (fotos.some((f) => f.etiqueta === "Placa") ? "Vehículo" : "Placa"));
  const [subiendo, setSubiendo] = useState(0);
  const [verFoto, setVerFoto] = useState<string | null>(null);
  const tomarFotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivos = [...(e.target.files ?? [])]; e.target.value = "";
    if (!archivos.length) return;
    const sb = createClient();
    for (const a of archivos) {
      setSubiendo((n) => n + 1);
      try {
        const f = await sellar(a, { titulo: verPlaca(viaje.placa), ubi: null, direccion: "", etiqueta: etiqueta.toUpperCase() });
        const ruta = `${viaje.id}/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("recibo").upload(ruta, f.blob, { contentType: "image/jpeg" });
        URL.revokeObjectURL(f.url);
        if (error) { avisar.mal(/bucket|not found/i.test(error.message) ? "Falta correr en Supabase el SQL de fotos de Recibo." : `No subió la foto: ${error.message}`); continue }
        const r = await registrarFoto(viaje.id, ruta, etiqueta, f.blob.size, f.tomada);
        if (r.error) { avisar.mal(r.error); continue }
        avisar.bien(`Foto de ${etiqueta.toLowerCase()} guardada.`);
        if (etiqueta === "Placa") setEtiqueta("Vehículo");
      } catch (err) {
        avisar.mal(err instanceof Error ? err.message : "No se pudo procesar esa foto.");
      } finally { setSubiendo((n) => n - 1) }
    }
    router.refresh();
  };
  const quitarFoto = async (f: FotoRecibo) => {
    if (!(await pedir({ titulo: "¿Borrar esta foto?", dice: `Foto de ${f.etiqueta.toLowerCase()} del soporte.`, confirmar: "Borrar", peligro: true }))) return;
    start(async () => {
      const r = await borrarFoto(f.id);
      if (r.error) { avisar.mal(r.error); return }
      avisar.bien("Foto borrada."); router.refresh();
    });
  };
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
  const conNovedad = [...estibas.values()].filter((e) => novedadDe(e) > 0).length;

  const tocar = (k: string) => {
    if (modo === "varias" && edita) {
      setMarcadas((m) => { const x = new Set(m); if (x.has(k)) x.delete(k); else x.add(k); return x });
      return;
    }
    setHoja([k]);
  };

  const columnas = (delta: 1 | -1) => start(async () => {
    const r = await cambiarColumnas(viaje.id, delta);
    if (r.error) { avisar.mal(r.error); return }
    setN(r.columnas!); setMarcadas(new Set()); router.refresh();
  });

  /* Lo que más se ha usado en este camión sale primero como atajo. */
  const recientes = useMemo(() => {
    const c = new Map<string, { e: Escogido; n: number }>();
    for (const e of estibas.values()) {
      const k = `${e.codigo}|${e.boom}`;
      const x = c.get(k) ?? { e: { codigo: e.codigo, boom: e.boom, descripcion: e.descripcion ?? "", familia: e.familia as FormEstiba["familia"], fuera: e.fuera_maestro }, n: 0 };
      x.n++; c.set(k, x);
    }
    return [...c.values()].sort((a, b) => b.n - a.n).slice(0, 4).map((x) => x.e);
  }, [estibas]);

  const guardar = (ks: string[], f: FormEstiba, seguir: boolean) => start(async () => {
    const r = await guardarEstibas(viaje.id, ks, f);
    if (r.error) { avisar.mal(r.error); return }
    setEstibas((m) => {
      const x = new Map(m);
      for (const k of ks) {
        const [lado, nivel, c] = k.split("-");
        x.set(k, { id: x.get(k)?.id ?? k, viaje_id: viaje.id, lado: lado as Lado, nivel: nivel as Nivel, columna: Number(c),
          codigo: f.codigo, boom: f.boom, descripcion: f.descripcion, familia: f.boom ? "canasta" : f.familia, fuera_maestro: f.fuera_maestro,
          cajas: f.cajas, rotura: f.rotura, falta: f.falta, revision: f.revision, sucio: f.sucio, vence: f.vence });
      }
      return x;
    });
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
    setHoja(null); avisar.bien("Estiba vaciada."); router.refresh();
  });

  const lado = (l: Lado) => {
    const cols = Array.from({ length: n }, (_, i) => i + 1);
    const orden = l === "conductor" ? cols : [...cols].reverse();   // la columna 1 siempre junto a la cabina
    const celda = (nivel: Nivel, c: number) => {
      const k = llave(l, nivel, c), e = estibas.get(k);
      const cls = marcadas.has(k) ? "sel" : e ? (novedadDe(e) > 0 ? "mal" : "ok") : "";
      const num = numero(l, nivel, c, n);
      return (
        <button key={k} type="button" className={"rc-c " + cls} onClick={() => tocar(k)}
          aria-label={`Estiba ${num}, ${nivel}${e ? `: ${e.codigo}, ${nf.format(e.cajas)} cajas${novedadDe(e) ? ", con novedad" : ""}` : ", sin verificar"}`}>{num}</button>
      );
    };
    return (
      <section className="rc-lado" aria-label={`Lado ${l}`}>
        <h3>Lado {l}<small>arriba {numero(l, "arriba", 1, n)}–{numero(l, "arriba", n, n)} · abajo {numero(l, "abajo", 1, n)}–{numero(l, "abajo", n, n)}</small></h3>
        <div className={"rc-sv" + (l === "ayudante" ? " inv" : "")}>
          <div className="rc-cab" aria-hidden />
          <div className="rc-rem" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {orden.map((c) => celda("arriba", c))}
            {orden.map((c) => celda("abajo", c))}
          </div>
        </div>
        <div className="rc-ruedas" aria-hidden><i /><i /><i /><i /></div>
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
        <span><i style={{ border: "1px solid #c9b05a" }} />Verificada</span>
        {tipo === "recibo" && <span><i style={{ background: "#fdf0f1", border: "1px solid #C8102E" }} />Novedad</span>}
        <span><i style={{ border: "1px dashed #999" }} />Falta</span>
        {edita && <span><i style={{ background: "#F5B800" }} />Marcadas</span>}
      </div>

      <section className="rc-fotos" aria-label="Soporte fotográfico del vehículo">
        <h3>Soporte fotográfico <small>{fotos.length ? `${fotos.length} foto${fotos.length === 1 ? "" : "s"}` : abierto ? "obligatorio para cerrar" : "sin fotos"}</small></h3>
        {faltaFotos && <p className="rc-vacio">Falta correr en Supabase el SQL de fotos de Recibo para poder tomarlas.</p>}
        {fotos.length > 0 && (
          <div className="rc-fotos-g">
            {fotos.map((f) => (
              <figure key={f.id}>
                <button type="button" className="ver" onClick={() => setVerFoto(f.url)} aria-label={`Ver foto de ${f.etiqueta}`}>
                  {f.url ? <img src={f.url} alt={`Foto de ${f.etiqueta}`} loading="lazy" /> : <span>sin enlace</span>}
                </button>
                <figcaption>{f.etiqueta}{edita && <button type="button" onClick={() => quitarFoto(f)} aria-label="Borrar foto">×</button>}</figcaption>
              </figure>
            ))}
          </div>
        )}
        {edita && !faltaFotos && (<>
          <div className="rc-etq" role="group" aria-label="Qué muestra la foto">
            {ETIQUETAS_FOTO.map((t) => <button key={t} type="button" aria-pressed={etiqueta === t} onClick={() => setEtiqueta(t)}>{t}</button>)}
          </div>
          <button type="button" className="rc-btn rc-foto-bt" disabled={subiendo > 0} onClick={() => camara.current?.click()}>
            {subiendo ? `Subiendo ${subiendo}…` : `Tomar foto · ${etiqueta.toLowerCase()}`}
          </button>
          <input ref={camara} type="file" accept="image/*" capture="environment" multiple hidden onChange={tomarFotos} />
        </>)}
      </section>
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
      {verFoto && (
        <div className="rc-velo rc-visor" role="dialog" aria-modal="true" aria-label="Foto" onClick={() => setVerFoto(null)}>
          <img src={verFoto} alt="Foto del soporte" />
        </div>
      )}

      {edita && (
        <div className="rc-largo">
          <span>Estibas a lo largo: <b>{n}</b> · {total} en total</span>
          <div>
            <button type="button" disabled={pend || n <= 1} onClick={() => columnas(-1)} aria-label="Quitar una columna">−</button>
            <button type="button" disabled={pend || n >= 30} onClick={() => columnas(1)} aria-label="Agregar una columna (vehículo más largo)">+</button>
          </div>
        </div>
      )}

      <div className="rc-barra">
        {modo === "varias" && marcadas.size > 0 ? (<>
          <div><span className="n">{marcadas.size}</span><small>estibas marcadas</small></div>
          <div className="der">
            <button type="button" className="rc-btn plano" onClick={() => setMarcadas(new Set())}>Quitar</button>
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
          guardar={(f, seguir) => guardar(hoja, f, seguir)}
          borrar={async () => {
            if (await pedir({ titulo: hoja.length === 1 ? `¿Vaciar la estiba ${numDe.get(hoja[0])}?` : `¿Vaciar ${hoja.length} estibas?`, dice: "Se borra lo verificado en esas estibas.", confirmar: "Vaciar", peligro: true })) borrar(hoja.filter((k) => estibas.has(k)));
          }}
          cerrar={() => setHoja(null)} />
      )}
      {cierre && <Cierre tipo={tipo} viaje={viaje} materiales={materiales} nFotos={fotos.length} estibas={[...estibas.values()].filter((e) => numDe.has(llave(e.lado, e.nivel, e.columna)))} total={total} pend={pend}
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
   LA HOJA: material, cajas y novedad de una o varias estibas
   ===================================================================================================== */
function Hoja({ tipo, lugares, numDe, estibas, materiales, recientes, anterior, edita, pend, guardar, borrar, cerrar }: {
  tipo: TipoVerif; lugares: string[]; numDe: Map<string, number>; estibas: Map<string, Estiba>; materiales: Item[]; recientes: Escogido[];
  anterior: (Escogido & { cajas: number }) | null; edita: boolean; pend: boolean;
  guardar: (f: FormEstiba, seguir: boolean) => void; borrar: () => void; cerrar: () => void;
}) {
  const ya = estibas.get(lugares[0]);
  /* EL BOOM ES LA CANASTA CON ENVASE DE UN CÓDIGO: se guarda el código del envase marcado como boom, y en todas partes
     se ve la relación «550137 → 3500162». */
  const desdeMaterial = (m: Item, boom: boolean): Escogido => ({ codigo: m.codigo, boom, descripcion: (boom ? "BOM " : "") + m.descripcion, familia: m.familia as FormEstiba["familia"], fuera: false });
  const despacho = tipo === "despacho";
  const [esc, setEsc] = useState<Escogido | null>(() => ya
    ? { codigo: ya.codigo, boom: ya.boom, descripcion: ya.descripcion ?? "", familia: (ya.boom ? "canasta" : ya.familia) as FormEstiba["familia"], fuera: ya.fuera_maestro }
    : anterior ? { codigo: anterior.codigo, boom: anterior.boom, descripcion: anterior.descripcion, familia: anterior.familia, fuera: anterior.fuera } : null);
  const cajasDe = (e: Escogido | null) => {
    const m = e ? materiales.find((x) => x.codigo === e.codigo) : undefined;
    return m?.cajas_estiba ?? anterior?.cajas ?? 0;
  };
  const [cajas, setCajas] = useState(String(ya ? ya.cajas : anterior?.cajas ?? cajasDe(esc)));
  const [novs, setNovs] = useState<Novs>(() => ({ rotura: ya?.rotura ?? 0, falta: ya?.falta ?? 0, revision: ya?.revision ?? 0, sucio: ya?.sucio ?? 0 }));
  const [abiertas, setAbiertas] = useState<Set<keyof Novs>>(() => new Set(NOVS.filter((x) => (ya?.[x.k] ?? 0) > 0).map((x) => x.k)));
  const [vence, setVence] = useState(ya?.vence ?? "");
  const [busca, setBusca] = useState("");
  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar() };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [cerrar]);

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

  const escoger = (e: Escogido) => {
    setEsc(e); setBusca("");
    if (!ya) setCajas(String(cajasDe(e) || cajas));
  };
  const nCajas = Number(String(cajas).replace(",", "."));
  const fam = esc?.boom ? "canasta" : esc?.familia;
  const falta = !esc ? "Escoge el material." : !Number.isFinite(nCajas) || nCajas < 0 ? "Revisa las cajas." : null;
  const titulo = lugares.length === 1 ? `Estiba ${numDe.get(lugares[0])}` : `${lugares.length} estibas`;
  const k0 = lugares[0].split("-");
  const sub = lugares.length === 1 ? `${k0[1]} · lado ${k0[0]}` : lugares.map((k) => numDe.get(k)).join(", ");
  const hay = lugares.some((k) => estibas.has(k));
  const form = (): FormEstiba => ({
    codigo: esc!.codigo, boom: esc!.boom, descripcion: esc!.descripcion, familia: esc!.boom ? "canasta" : esc!.familia, fuera_maestro: esc!.fuera,
    cajas: nCajas, ...(despacho ? { rotura: 0, falta: 0, revision: 0, sucio: 0 } : novs), vence: (despacho || LLEVA_VENCE(esc!.familia)) && vence ? vence : null,
  });

  return (
    <div className="rc-velo" role="dialog" aria-modal="true" aria-labelledby="rc-h-t" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="rc-hoja">
        <div className="asa" aria-hidden />
        <h2 id="rc-h-t">{titulo} <small>{sub}</small></h2>

        <div>
          <span className="lbl">Material</span>
          {esc && !busca ? (
            <div className="escogido"><b>{codigoVisto(materiales, esc.codigo, esc.boom)}</b>
              <span>{esc.descripcion}{esc.boom && <em className="rel">boom de <b>{esc.codigo}</b></em>}</span>
              <small>{esc.fuera ? "FUERA DEL MAESTRO" : famNombre(fam)}</small>
              {edita && <button type="button" onClick={() => setEsc(null)} aria-label="Cambiar material">×</button>}</div>
          ) : (<>
            <input className="busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Código, boom o nombre…" autoFocus={edita}
              inputMode="search" disabled={!edita} aria-label="Buscar material" />
            {sug.length > 0 && <div className="sug">{sug.map((s) => (
              <button key={s.codigo + s.boom} type="button" onClick={() => escoger(s)}>
                <b>{codigoVisto(materiales, s.codigo, s.boom)}</b>
                <span>{s.descripcion}{s.boom ? <em className="rel">boom → {s.codigo}</em> : materiales.find((m) => m.codigo === s.codigo)?.boom ? <em className="rel">boom {materiales.find((m) => m.codigo === s.codigo)?.boom}</em> : null}</span>
                <small>{famNombre(s.boom ? "canasta" : s.familia)}</small>
              </button>))}</div>}
            {exacto && (
              <div className="fuera"><b>{q} no está en {despacho ? "el maestro de producto" : "el área de trabajo"}.</b> Revisa el código; si de verdad {despacho ? "va" : "llegó"}, pide que lo agreguen al Maestro.
                <br /><button type="button" onClick={() => escoger({ codigo: q, boom: false, descripcion: despacho ? "Fuera del maestro de producto" : "Fuera del área de trabajo", familia: null, fuera: true })}>Usarlo igual (queda marcado)</button></div>
            )}
          </>)}
        </div>
        {edita && !busca && recientes.length > 0 && (
          <div className="chips">{recientes.filter((r) => !esc || r.codigo !== esc.codigo || r.boom !== esc.boom).map((r) => (
            <button key={r.codigo + r.boom} type="button" onClick={() => escoger(r)}><b>{codigoVisto(materiales, r.codigo, r.boom)}</b>{r.descripcion.slice(0, 22)}</button>
          ))}</div>
        )}

        <div>
          <span className="lbl">Cajas {lugares.length > 1 ? "por estiba" : "en la estiba"}</span>
          <div className="step">
            <button type="button" disabled={!edita} onClick={() => setCajas(String(Math.max(0, (Number(cajas) || 0) - 1)))} aria-label="Una caja menos">−</button>
            <input inputMode="decimal" value={cajas} disabled={!edita} onChange={(e) => setCajas(e.target.value.replace(/[^\d.,]/g, ""))} aria-label="Cajas" />
            <button type="button" disabled={!edita} onClick={() => setCajas(String((Number(cajas) || 0) + 1))} aria-label="Una caja más">+</button>
          </div>
        </div>

        {esc && (despacho || LLEVA_VENCE(esc.familia)) && (
          <label><span className="lbl">Fecha de vencimiento</span><input type="date" value={vence} disabled={!edita} onChange={(e) => setVence(e.target.value)} /></label>
        )}

        {!despacho && (<><div>
          <span className="lbl">¿Novedad? (en unidades)</span>
          <div className="novs">{NOVS.map((x) => (
            <button key={x.k} type="button" disabled={!edita} aria-pressed={abiertas.has(x.k)}
              onClick={() => setAbiertas((s) => { const y = new Set(s); if (y.has(x.k)) { y.delete(x.k); setNovs((v) => ({ ...v, [x.k]: 0 })) } else y.add(x.k); return y })}>{x.t}</button>
          ))}</div>
        </div>
        {NOVS.filter((x) => abiertas.has(x.k)).map((x) => (
          <div key={x.k} className="nov">{x.t.charAt(0) + x.t.slice(1).toLowerCase()} · unidades
            <div className="mini">
              <button type="button" disabled={!edita} onClick={() => setNovs((v) => ({ ...v, [x.k]: Math.max(0, v[x.k] - 1) }))} aria-label="Menos">−</button>
              <input inputMode="numeric" value={novs[x.k] || ""} placeholder="0" disabled={!edita} onChange={(e) => setNovs((v) => ({ ...v, [x.k]: Number(e.target.value.replace(/\D/g, "")) || 0 }))} aria-label={`${x.t} unidades`} />
              <button type="button" disabled={!edita} onClick={() => setNovs((v) => ({ ...v, [x.k]: v[x.k] + 1 }))} aria-label="Más">+</button>
            </div>
          </div>
        ))}</>)}

        {edita ? (
          <div className={"acc" + (hay ? " tres" : "")}>
            {hay && <button type="button" className="rc-btn mal" disabled={pend} onClick={borrar}>Vaciar</button>}
            <button type="button" className="rc-btn plano" onClick={cerrar}>Cancelar</button>
            {lugares.length === 1
              ? <button type="button" className="rc-btn" disabled={pend || !!falta} title={falta ?? undefined} onClick={() => guardar(form(), true)}>{pend ? "Guardando…" : "Guardar · sigue →"}</button>
              : <button type="button" className="rc-btn" disabled={pend || !!falta} title={falta ?? undefined} onClick={() => guardar(form(), false)}>{pend ? "Guardando…" : `Guardar las ${lugares.length}`}</button>}
          </div>
        ) : <button type="button" className="rc-btn plano" onClick={cerrar}>Cerrar</button>}
      </div>
    </div>
  );
}

/* =====================================================================================================
   EL CIERRE: resumen por material y novedades, observación y cerrar
   ===================================================================================================== */
function Cierre({ tipo, viaje, materiales, nFotos, estibas, total, pend, cerrar, confirmar }: {
  tipo: TipoVerif; viaje: Viaje; materiales: Item[]; nFotos: number; estibas: Estiba[]; total: number; pend: boolean; cerrar: () => void;
  confirmar: (obs: string, estibasTipo?: { madera: number; pt: number }) => void;
}) {
  const despacho = tipo === "despacho";
  /* DESPACHO: como los TOTAL del formato, cuántas estibas son de madera y cuántas de PT/ERR (por defecto, todas de madera). */
  const [madera, setMadera] = useState(viaje.estibas_madera ?? estibas.length);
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
  const faltan = total - estibas.length;
  return (
    <div className="rc-velo" role="dialog" aria-modal="true" aria-labelledby="rc-c-t" onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="rc-hoja">
        <div className="asa" aria-hidden />
        <h2 id="rc-c-t">Revisar y cerrar <small>{verPlaca(viaje.placa)} · {estibas.length} de {total} estibas</small></h2>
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
