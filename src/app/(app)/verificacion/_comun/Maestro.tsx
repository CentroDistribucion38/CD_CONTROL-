"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAvisos } from "@/components/Aviso";
import { useConfirmar } from "@/components/Confirmar";
import { FAMILIAS, nf, partesBoom, plano, verPlaca, type Familia, type Material, type Origen, type Placa, type Producto, type TipoVerif, type TipoVh, type Transportadora } from "@/modulos/recibo/comun";
import { borrarFila, borrarMaterial, borrarProducto, guardarFila, guardarMaterial, guardarProducto, type FormMaterial, type FormProducto } from "./actions";

type Pestana = "materiales" | "productos" | "origenes" | "placas" | "tipos";
type Corta = "origenes" | "placas" | "tipos";
const TOPE = 200; // el maestro de producto trae más de mil: se muestran los primeros que cumplan el filtro
const FAM_MAT = FAMILIAS.filter((f) => f.k !== "canasta") as { k: Familia; nombre: string }[];

export function Maestro({ tipo, materiales, productos = [], origenes, transportadoras, placas, tipos, puedeEditar }: {
  tipo: TipoVerif; materiales: Material[]; productos?: Producto[]; origenes: Origen[]; transportadoras: Transportadora[]; placas: Placa[]; tipos: TipoVh[]; puedeEditar: boolean;
}) {
  const router = useRouter();
  const [avisar, avisos] = useAvisos();
  const [pedir, dialogo] = useConfirmar();
  const [pend, start] = useTransition();
  const [pes, setPes] = useState<Pestana>(tipo === "recibo" ? "materiales" : "productos");
  const fin = (r: { error?: string; ok?: boolean }, bien: string, despues?: () => void) => {
    if (r.error) { avisar.mal(r.error); return false }
    avisar.bien(bien); despues?.(); router.refresh(); return true;
  };

  /* ---------- MATERIALES ---------- */
  const [busca, setBusca] = useState("");
  const [fam, setFam] = useState<"" | Familia>("");
  const [ed, setEd] = useState<FormMaterial | null>(null);
  const lista = useMemo(() => materiales.filter((m) => (!fam || m.familia === fam)
    && (!busca.trim() || m.codigo.startsWith(busca.trim()) || (m.boom ?? "").startsWith(busca.trim()) || plano(m.descripcion).includes(plano(busca)))), [materiales, fam, busca]);
  const nuevoMat = (): FormMaterial => ({ codigo: "", boom: "", descripcion: "", familia: fam || "envase", cajas_estiba: null, activo: true, orden: (materiales.at(-1)?.orden ?? 0) + 1 });
  const guardarMat = () => ed && start(async () => { fin(await guardarMaterial(ed), `${ed.codigo} guardado.`, () => setEd(null)) });
  const filaMat = (m: FormMaterial) => (
    <tr className="rc-fila-ed" key={m.original ?? "nuevo"}>
      <td><input className="mono" value={m.codigo} onChange={(e) => setEd({ ...m, codigo: e.target.value.replace(/\D/g, "") })} placeholder="3500162" inputMode="numeric" aria-label="Código" /></td>
      <td><input className="mono" value={m.boom ?? ""} onChange={(e) => setEd({ ...m, boom: e.target.value.replace(/\D/g, "") })} placeholder="550137" inputMode="numeric" aria-label="Boom" /></td>
      <td><input value={m.descripcion} onChange={(e) => setEd({ ...m, descripcion: e.target.value })} placeholder="Envase Marrón 330R" aria-label="Descripción" /></td>
      <td><select value={m.familia} onChange={(e) => setEd({ ...m, familia: e.target.value as Familia })} aria-label="Familia">{FAM_MAT.map((f) => <option key={f.k} value={f.k}>{f.nombre}</option>)}</select></td>
      <td><input value={m.cajas_estiba ?? ""} onChange={(e) => setEd({ ...m, cajas_estiba: e.target.value === "" ? null : Number(e.target.value.replace(",", ".")) || 0 })} inputMode="decimal" aria-label="Cajas por estiba" /></td>
      <td className="rc-amarra-ed">{m.boom ? <>
        <select value={m.boom_caja ?? (m.familia === "cajas" ? m.codigo : "")} onChange={(e) => setEd({ ...m, boom_caja: e.target.value || null })} aria-label="Caja del boom">
          <option value="">Sin caja</option>{materiales.filter((x) => x.familia === "cajas").map((x) => <option key={x.codigo} value={x.codigo}>{x.codigo} · {x.descripcion}</option>)}</select>
        <select value={m.boom_envase ?? (m.familia === "envase" ? m.codigo : "")} onChange={(e) => setEd({ ...m, boom_envase: e.target.value || null })} aria-label="Envase del boom">
          <option value="">Sin envase (canasta vacía)</option>{materiales.filter((x) => x.familia === "envase").map((x) => <option key={x.codigo} value={x.codigo}>{x.codigo} · {x.descripcion}</option>)}</select>
        <label><input value={m.boom_unidades ?? ""} onChange={(e) => setEd({ ...m, boom_unidades: e.target.value === "" ? null : Number(e.target.value.replace(",", ".")) || 0 })} inputMode="numeric" placeholder="30" aria-label="Envases por caja" /> envases por caja</label>
      </> : <span className="rc-tenue">Sin boom</span>}</td>
      <td><label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={m.activo} style={{ width: 18, minHeight: 18 }} onChange={(e) => setEd({ ...m, activo: e.target.checked })} />Activo</label></td>
      <td><div className="acc"><button type="button" onClick={() => setEd(null)}>Cancelar</button><button type="button" disabled={pend} onClick={guardarMat}><b>Guardar</b></button></div></td>
    </tr>
  );

  /* ---------- PRODUCTO (despacho) ---------- */
  const [bp, setBp] = useState("");
  const [fp, setFp] = useState("");
  const [ep, setEp] = useState<FormProducto | null>(null);
  const famsP = useMemo(() => [...new Set(productos.map((p) => p.familia).filter(Boolean) as string[])].sort(), [productos]);
  const listaP = useMemo(() => productos.filter((p) => (!fp || p.familia === fp)
    && (!bp.trim() || p.codigo.startsWith(bp.trim()) || plano(p.descripcion).includes(plano(bp)))), [productos, fp, bp]);
  const numP = (v: string) => (v === "" ? null : Number(v.replace(",", ".")) || 0);
  const guardarP = () => ep && start(async () => { fin(await guardarProducto(ep), `${ep.codigo} guardado.`, () => setEp(null)) });
  const filaP = (m: FormProducto) => {
    const auto = m.plancha && m.alto ? m.plancha * m.alto : null;
    return (
      <tr className="rc-fila-ed" key={m.original ?? "nuevo"}>
        <td><input className="mono" value={m.codigo} onChange={(e) => setEp({ ...m, codigo: e.target.value.replace(/\D/g, "") })} placeholder="2182" inputMode="numeric" aria-label="Código" /></td>
        <td><input value={m.descripcion} onChange={(e) => setEp({ ...m, descripcion: e.target.value })} placeholder="Pony Malta R 330cc X 30" aria-label="Descripción" /></td>
        <td><input value={m.familia} onChange={(e) => setEp({ ...m, familia: e.target.value })} list="rc-fams" placeholder="PONY MALTA" aria-label="Familia" /></td>
        <td><input value={m.unidades ?? ""} onChange={(e) => setEp({ ...m, unidades: numP(e.target.value) })} inputMode="numeric" aria-label="Unidades por caja" /></td>
        <td><input value={m.plancha ?? ""} onChange={(e) => setEp({ ...m, plancha: numP(e.target.value) })} inputMode="numeric" aria-label="Cajas por plancha" /></td>
        <td><input value={m.alto ?? ""} onChange={(e) => setEp({ ...m, alto: numP(e.target.value) })} inputMode="numeric" aria-label="Planchas de alto" /></td>
        <td><input value={m.factor ?? ""} onChange={(e) => setEp({ ...m, factor: numP(e.target.value) })} inputMode="numeric" placeholder={auto ? String(auto) : ""} aria-label="Factor estiba" /></td>
        <td><label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={m.activo} style={{ width: 18, minHeight: 18 }} onChange={(e) => setEp({ ...m, activo: e.target.checked })} />Activo</label></td>
        <td><div className="acc"><button type="button" onClick={() => setEp(null)}>Cancelar</button><button type="button" disabled={pend} onClick={guardarP}><b>Guardar</b></button></div></td>
      </tr>
    );
  };

  /* ---------- LISTAS CORTAS ---------- */
  const [fila, setFila] = useState<{ datos: Record<string, string | number | boolean | null>; original?: string } | null>(null);
  const guardarCorta = (l: Corta) => fila && start(async () => {
    fin(await guardarFila(l, fila.datos, fila.original), "Guardado.", () => setFila(null));
  });
  const borrarCorta = async (l: Corta, valor: string, nombre: string) => {
    if (!(await pedir({ titulo: `¿Borrar «${nombre}»?`, dice: "Si está en uso, mejor desactívalo.", confirmar: "Borrar", peligro: true }))) return;
    start(async () => { fin(await borrarFila(l, valor), "Borrado.") });
  };
  const inp = (k: string, ph = "", extra: Record<string, unknown> = {}) => (
    <input value={String(fila?.datos[k] ?? "")} placeholder={ph} onChange={(e) => setFila((f) => f && ({ ...f, datos: { ...f.datos, [k]: e.target.value } }))} aria-label={ph || k} {...extra} />
  );
  const chk = (k: string) => (
    <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={!!fila?.datos[k]}
      onChange={(e) => setFila((f) => f && ({ ...f, datos: { ...f.datos, [k]: e.target.checked } }))} />Activo</label>
  );
  const botones = (l: Corta) => (
    <div className="acc"><button type="button" onClick={() => setFila(null)}>Cancelar</button><button type="button" disabled={pend} onClick={() => guardarCorta(l)}><b>Guardar</b></button></div>
  );
  const acciones = (l: Corta, datos: Record<string, string | number | boolean | null>, llave: string, nombre: string) => puedeEditar && (
    <div className="acc"><button type="button" onClick={() => setFila({ datos, original: llave })}>Editar</button>
      <button type="button" className="peligro" onClick={() => borrarCorta(l, llave, nombre)}>Borrar</button></div>
  );

  const tabs: [Pestana, string][] = [tipo === "recibo" ? ["materiales", `Área de trabajo (${materiales.length})`] : ["productos", `Producto (${productos.length})`], ["origenes", `Centros (${origenes.length})`],
    ["placas", `Placas (${placas.length})`], ["tipos", `Vehículos (${tipos.length})`]];

  return (
    <>
      {avisos}{dialogo}
      <div className="rc-tabs" role="tablist">
        {tabs.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={pes === k} onClick={() => { setPes(k); setFila(null); setEd(null); setEp(null) }}>{t}</button>)}
      </div>

      {pes === "materiales" && (<>
        <div className="rc-mbar">
          <label><span className="lbl">Buscar</span><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Código, boom o nombre" /></label>
          <label><span className="lbl">Familia</span><select value={fam} onChange={(e) => setFam(e.target.value as "" | Familia)}>
            <option value="">Todas</option>{FAM_MAT.map((f) => <option key={f.k} value={f.k}>{f.nombre}</option>)}</select></label>
          {puedeEditar && <button type="button" className="rc-btn" onClick={() => setEd(nuevoMat())}>+ Material</button>}
        </div>
        <div className="rc-scroll">
          <table className="rc-t">
            <thead><tr><th>Código</th><th>Boom</th><th>Descripción</th><th>Familia</th><th>Cajas / estiba</th><th>El boom amarra (por canasta)</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {ed && !ed.original && filaMat(ed)}
              {lista.map((m) => ed?.original === m.codigo ? filaMat(ed) : (
                <tr key={m.codigo} className={m.activo ? "" : "off"}>
                  <td className="mono">{m.codigo}</td><td className="mono">{m.boom ?? "—"}</td><td>{m.descripcion}</td>
                  <td>{FAMILIAS.find((f) => f.k === m.familia)?.nombre}</td><td>{m.cajas_estiba == null ? "—" : nf.format(m.cajas_estiba)}</td>
                  <td className="rc-amarra">{m.boom ? partesBoom(m).map(([c, k]) => <span key={c}><b className="mono">{c}</b> ×{nf.format(k)}</span>) : "—"}</td>
                  <td>{m.activo ? "Activo" : "Inactivo"}</td>
                  <td>{puedeEditar && <div className="acc">
                    <button type="button" onClick={() => setEd({ ...m, boom: m.boom ?? "", original: m.codigo })}>Editar</button>
                    <button type="button" className="peligro" onClick={async () => {
                      if (await pedir({ titulo: `¿Borrar ${m.codigo}?`, dice: "Deja de salir al verificar. Lo ya verificado no cambia.", confirmar: "Borrar", peligro: true }))
                        start(async () => { fin(await borrarMaterial(m.codigo), `${m.codigo} borrado.`) });
                    }}>Borrar</button></div>}</td>
                </tr>
              ))}
              {!lista.length && !ed && <tr><td colSpan={8} className="rc-vacio">Nada con ese filtro.</td></tr>}
            </tbody>
          </table>
        </div>
      </>)}

      {pes === "productos" && (<>
        <div className="rc-mbar">
          <label><span className="lbl">Buscar</span><input value={bp} onChange={(e) => setBp(e.target.value)} placeholder="Código o nombre" /></label>
          <label><span className="lbl">Familia</span><select value={fp} onChange={(e) => setFp(e.target.value)}>
            <option value="">Todas</option>{famsP.map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
          {puedeEditar && <button type="button" className="rc-btn" onClick={() => setEp({ codigo: "", descripcion: "", familia: fp, unidades: null, plancha: null, alto: null, factor: null, tipo: "PT", activo: true })}>+ Producto</button>}
        </div>
        <datalist id="rc-fams">{famsP.map((f) => <option key={f} value={f} />)}</datalist>
        <div className="rc-scroll">
          <table className="rc-t">
            <thead><tr><th>Código</th><th>Descripción</th><th>Familia</th><th>Unid.</th><th>Plancha</th><th>Alto</th><th>Factor estiba</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {ep && !ep.original && filaP(ep)}
              {listaP.slice(0, TOPE).map((p) => ep?.original === p.codigo ? filaP(ep) : (
                <tr key={p.codigo} className={p.activo ? "" : "off"}>
                  <td className="mono">{p.codigo}</td><td>{p.descripcion}</td><td>{p.familia ?? "—"}</td>
                  <td>{p.unidades ?? "—"}</td><td>{p.plancha ?? "—"}</td><td>{p.alto ?? "—"}</td><td><b>{p.factor ?? "—"}</b></td>
                  <td>{p.activo ? "Activo" : "Inactivo"}</td>
                  <td>{puedeEditar && <div className="acc">
                    <button type="button" onClick={() => setEp({ ...p, familia: p.familia ?? "", tipo: p.tipo ?? "PT", original: p.codigo })}>Editar</button>
                    <button type="button" className="peligro" onClick={async () => {
                      if (await pedir({ titulo: `¿Borrar ${p.codigo}?`, dice: "Deja de salir al verificar. Lo ya verificado no cambia.", confirmar: "Borrar", peligro: true }))
                        start(async () => { fin(await borrarProducto(p.codigo), `${p.codigo} borrado.`) });
                    }}>Borrar</button></div>}</td>
                </tr>
              ))}
              {!listaP.length && !ep && <tr><td colSpan={9} className="rc-vacio">Nada con ese filtro.</td></tr>}
            </tbody>
          </table>
        </div>
        {listaP.length > TOPE && <p className="rc-vacio">Se ven {TOPE} de {nf.format(listaP.length)}: escribe código o nombre para encontrar el resto.</p>}
        <p className="rc-vacio" style={{ textAlign: "left" }}>Factor estiba = cajas por plancha × planchas de alto. Si lo dejas vacío, se calcula solo.</p>
      </>)}

      {pes === "origenes" && (<>
        {puedeEditar && !fila && <div><button type="button" className="rc-btn" onClick={() => setFila({ datos: { codigo: "", nombre: "", activo: true, orden: origenes.length + 1 } })}>+ Centro</button></div>}
        <div className="rc-scroll"><table className="rc-t"><thead><tr><th>Código</th><th>Nombre</th><th>Orden</th><th>Estado</th><th /></tr></thead><tbody>
          {fila && !fila.original && <tr className="rc-fila-ed"><td>{inp("codigo", "AV74")}</td><td>{inp("nombre", "Arenosa")}</td><td>{inp("orden", "", { inputMode: "numeric" })}</td><td>{chk("activo")}</td><td>{botones("origenes")}</td></tr>}
          {origenes.map((o) => fila?.original === o.codigo
            ? <tr key={o.codigo} className="rc-fila-ed"><td>{inp("codigo")}</td><td>{inp("nombre")}</td><td>{inp("orden", "", { inputMode: "numeric" })}</td><td>{chk("activo")}</td><td>{botones("origenes")}</td></tr>
            : <tr key={o.codigo} className={o.activo ? "" : "off"}><td className="mono">{o.codigo}</td><td>{o.nombre}</td><td>{o.orden}</td><td>{o.activo ? "Activo" : "Inactivo"}</td>
                <td>{acciones("origenes", { ...o }, o.codigo, `${o.codigo} · ${o.nombre}`)}</td></tr>)}
        </tbody></table></div>
      </>)}


      {pes === "placas" && (<>
        {puedeEditar && !fila && <div><button type="button" className="rc-btn" onClick={() => setFila({ datos: { placa: "", tipo_vh: tipos[0]?.clave ?? "sider", activo: true } })}>+ Placa</button></div>}
        <p className="rc-vacio" style={{ textAlign: "left" }}>Las placas se aprenden solas: cuando la torre carga una placa nueva, queda aquí con su tipo de vehículo.</p>
        <div className="rc-scroll"><table className="rc-t"><thead><tr><th>Placa</th><th>Vehículo</th><th>Estado</th><th /></tr></thead><tbody>
          {fila && !fila.original && (
            <tr className="rc-fila-ed"><td>{inp("placa", "ABC123", { autoCapitalize: "characters", maxLength: 6 })}</td>
              <td><select value={String(fila.datos.tipo_vh ?? "")} onChange={(e) => setFila((f) => f && ({ ...f, datos: { ...f.datos, tipo_vh: e.target.value } }))}>{tipos.map((t) => <option key={t.clave} value={t.clave}>{t.nombre}</option>)}</select></td>
              <td>{chk("activo")}</td><td>{botones("placas")}</td></tr>)}
          {placas.map((p) => fila?.original === p.placa
            ? <tr key={p.placa} className="rc-fila-ed"><td>{inp("placa")}</td>
                  <td><select value={String(fila.datos.tipo_vh ?? "")} onChange={(e) => setFila((f) => f && ({ ...f, datos: { ...f.datos, tipo_vh: e.target.value } }))}>{tipos.map((t) => <option key={t.clave} value={t.clave}>{t.nombre}</option>)}</select></td>
                <td>{chk("activo")}</td><td>{botones("placas")}</td></tr>
            : <tr key={p.placa} className={p.activo ? "" : "off"}><td className="mono"><b>{verPlaca(p.placa)}</b></td>
                <td>{tipos.find((t) => t.clave === p.tipo_vh)?.nombre ?? "—"}</td><td>{p.activo ? "Activa" : "Inactiva"}</td>
                <td>{acciones("placas", { placa: p.placa, tipo_vh: p.tipo_vh, activo: p.activo }, p.placa, verPlaca(p.placa))}</td></tr>)}
        </tbody></table></div>
      </>)}

      {pes === "tipos" && (<>
        {puedeEditar && !fila && <div><button type="button" className="rc-btn" onClick={() => setFila({ datos: { clave: "", nombre: "", columnas: 9, activo: true, orden: tipos.length + 1 } })}>+ Tipo de vehículo</button></div>}
        <div className="rc-scroll"><table className="rc-t"><thead><tr><th>Clave</th><th>Nombre</th><th>Estibas a lo largo</th><th>Total</th><th>Estado</th><th /></tr></thead><tbody>
          {fila && !fila.original && <tr className="rc-fila-ed"><td>{inp("clave", "sider")}</td><td>{inp("nombre", "Sider · 36 estibas")}</td><td>{inp("columnas", "9", { inputMode: "numeric" })}</td><td>{(Number(fila.datos.columnas) || 0) * 4}</td><td>{chk("activo")}</td><td>{botones("tipos")}</td></tr>}
          {tipos.map((t) => fila?.original === t.clave
            ? <tr key={t.clave} className="rc-fila-ed"><td>{inp("clave")}</td><td>{inp("nombre")}</td><td>{inp("columnas", "", { inputMode: "numeric" })}</td><td>{(Number(fila.datos.columnas) || 0) * 4}</td><td>{chk("activo")}</td><td>{botones("tipos")}</td></tr>
            : <tr key={t.clave} className={t.activo ? "" : "off"}><td className="mono">{t.clave}</td><td>{t.nombre}</td><td>{t.columnas}</td><td>{t.columnas * 4}</td><td>{t.activo ? "Activo" : "Inactivo"}</td>
                <td>{acciones("tipos", { ...t }, t.clave, t.nombre)}</td></tr>)}
        </tbody></table></div>
        <p className="rc-vacio" style={{ textAlign: "left" }}>El camión tiene dos lados (conductor y ayudante) y dos niveles (arriba y abajo): el total es 4 × las estibas a lo largo. Si un camión llega más largo, el verificador le agrega columnas con «+».</p>
      </>)}
    </>
  );
}
