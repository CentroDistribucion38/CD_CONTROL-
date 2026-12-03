/**
 * VERIFICACIÓN — las páginas de Recibo y de Despacho son las mismas pantallas con otro maestro y otras rutas.
 * Aquí está cada página una sola vez; las carpetas recibo/ y despacho/ solo dicen cuál rama son.
 */
import "../../inventario/fefo.css";
import "./verificacion.css";
import { notFound } from "next/navigation";
import { misPermisos } from "@/lib/permisos";
import { usuarioActual } from "@/lib/sesion";
import {
  fotosRecibo, maestroRecibo, resumenPorSku, verificadores, viajeConEstibas, viajesRecibo,
  RUTAS, type Item, type TipoVerif,
} from "@/modulos/recibo/datos";
import { Falta } from "./Falta";
import { Verificar } from "./Verificar";
import { Llegadas } from "./Llegadas";
import { Maestro } from "./Maestro";
import { Camion } from "./Camion";
import { Facturacion } from "./Facturacion";
import { DespachoHoja } from "./DespachoHoja";
import { DespachoLista } from "./DespachoLista";

const NOMBRE: Record<TipoVerif, string> = { recibo: "RECIBO", despacho: "DESPACHO" };
const DIAS = [1, 7, 30];

function Cabeza({ ojo, titulo, sub }: { ojo: string; titulo: string; sub: string }) {
  return <section className="cabeza"><div><p className="ojo">{ojo}</p><h1>{titulo}</h1><p className="sub">{sub}</p></div></section>;
}

/** Lo que se escoge en cada estiba: el área de trabajo (código ↔ boom) en recibo, el producto con su factor en despacho. */
async function itemsDe(tipo: TipoVerif) {
  const m = await maestroRecibo(tipo);
  const items: Item[] = tipo === "recibo"
    ? m.materiales.filter((x) => x.activo).map((x) => ({ codigo: x.codigo, boom: x.boom, descripcion: x.descripcion, familia: x.familia, cajas_estiba: x.cajas_estiba }))
    : m.productos.filter((x) => x.activo).map((x) => ({ codigo: x.codigo, boom: null, descripcion: x.descripcion, familia: x.familia ?? "", cajas_estiba: x.factor }));
  return { m, items };
}

export async function PaginaVerificar({ tipo }: { tipo: TipoVerif }) {
  const desde = new Date(Date.now() - 36 * 3600_000).toISOString();
  if (tipo === "despacho") {
    const [d, m, permisos] = await Promise.all([viajesRecibo(desde, "despacho"), maestroRecibo("despacho"), misPermisos()]);
    if (d.error || m.error) return <Falta falta={d.falta || m.falta} error={d.error ?? m.error} />;
    return (
      <div className="fe rc">
        <Cabeza ojo="DESPACHO · VERIFICAR" titulo="Verificación de despacho"
          sub="Escribe la placa y el destino, y llena el formato: SKU, estibas, factor, cajas cubicadas y fecha de vencimiento, con el soporte 360° del vehículo." />
        <DespachoLista viajes={d.viajes.filter((v) => v.estado !== "anulado")} origenes={m.origenes} puedeEditar={permisos.puedeEditar(RUTAS.despacho.base)} />
      </div>
    );
  }
  const [d, permisos, yo] = await Promise.all([viajesRecibo(desde, tipo), misPermisos(), usuarioActual()]);
  if (d.error) return <Falta falta={d.falta} error={d.error} />;
  return (
    <div className="fe rc">
      <Cabeza ojo={`${NOMBRE[tipo]} · VERIFICAR`} titulo="Escoge la placa"
        sub={tipo === "recibo"
          ? "Los camiones que llegan y cargó la torre de control. Tocas la placa y llenas el camión estiba por estiba."
          : "Los camiones que salen y cargó la torre de control. Tocas la placa, verificas en muelle estiba por estiba (SKU, cajas y FV) y el 360° del vehículo."} />
      <Verificar tipo={tipo} viajes={d.viajes.filter((v) => v.estado !== "anulado")} yo={yo?.id ?? null} puedeEditar={permisos.puedeEditar(RUTAS[tipo].base)} />
    </div>
  );
}

export async function PaginaTorre({ tipo, dias: q }: { tipo: TipoVerif; dias?: string }) {
  const dias = DIAS.includes(Number(q)) ? Number(q) : 1;
  const desde = new Date(Date.now() - dias * 86400_000).toISOString();
  const [d, m, gente, permisos] = await Promise.all([viajesRecibo(desde, tipo), maestroRecibo(tipo), verificadores(), misPermisos()]);
  if (d.error || m.error) return <Falta falta={d.falta || m.falta} error={d.error ?? m.error} />;
  return (
    <div className="fe rc">
      <Cabeza ojo={`${NOMBRE[tipo]} · TORRE DE CONTROL`} titulo={tipo === "recibo" ? "Camiones que llegan" : "Camiones que salen"}
        sub={tipo === "recibo"
          ? "Carga el camión al llegar. El verificador solo escoge la placa en su celular y llena el camión."
          : "Carga el camión que se va a despachar. El verificador lo revisa en muelle y después facturación lo valida contra la factura."} />
      <Llegadas tipo={tipo} viajes={d.viajes} dias={dias} origenes={m.origenes} tipos={m.tipos}
        placas={m.placas} gente={gente} puedeEditar={permisos.puedeEditar(RUTAS[tipo].torre)} />
    </div>
  );
}

export async function PaginaMaestro({ tipo }: { tipo: TipoVerif }) {
  const [m, permisos] = await Promise.all([maestroRecibo(tipo), misPermisos()]);
  if (m.error) return <Falta falta={m.falta} error={m.error} />;
  return (
    <div className="fe rc">
      <Cabeza ojo={`${NOMBRE[tipo]} · MAESTRO`} titulo={tipo === "recibo" ? "Maestro de recibo" : "Maestro de despacho"}
        sub={tipo === "recibo"
          ? "El área de trabajo: cada material con su código y su boom (la canasta con envase de ese código). Lo que no está aquí, el verificador lo ve en rojo."
          : "El producto terminado con su factor de estiba (cajas por estiba): con él se cubican las cajas al verificar."} />
      <Maestro tipo={tipo} {...m} puedeEditar={permisos.puedeEditar(RUTAS[tipo].maestro)} />
    </div>
  );
}

export async function PaginaCamion({ tipo, id }: { tipo: TipoVerif; id: string }) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  if (tipo === "despacho") {
    const [d, m, permisos, f] = await Promise.all([viajeConEstibas(id), maestroRecibo("despacho"), misPermisos(), fotosRecibo(id)]);
    if (d.error || m.error) return <Falta falta={d.falta || m.falta} error={d.error ?? m.error} />;
    if (!d.viaje || d.viaje.tipo !== "despacho") notFound();
    const gente = await verificadores();
    const quien = gente.find((g) => g.id === (d.viaje!.verificado_por ?? d.viaje!.verificador))?.nombre ?? "";
    return (
      <div className="fe rc">
        <DespachoHoja viaje={d.viaje} productos={m.productos} origenes={m.origenes} verificador={quien}
          puedeEditar={permisos.puedeEditar(RUTAS.despacho.base)} fotos={f.fotos} faltaFotos={f.falta} />
      </div>
    );
  }
  const [d, { m, items }, permisos, f] = await Promise.all([viajeConEstibas(id), itemsDe(tipo), misPermisos(), fotosRecibo(id)]);
  if (d.error || m.error) return <Falta falta={d.falta || m.falta} error={d.error ?? m.error} />;
  if (!d.viaje || (d.viaje.tipo ?? "recibo") !== tipo) notFound();
  const cd = (c: string | null) => { const o = m.origenes.find((x) => x.codigo === c); return o ? `${o.codigo} · ${o.nombre}` : c ?? "" };
  return (
    <div className="fe rc">
      <Camion
        tipo={tipo} viaje={d.viaje} estibasIniciales={d.estibas} items={items}
        origenNombre={cd(d.viaje.origen)} destinoNombre={cd(d.viaje.destino)}
        tipoNombre={m.tipos.find((t) => t.clave === d.viaje!.tipo_vh)?.nombre ?? d.viaje.tipo_vh}
        puedeEditar={permisos.puedeEditar(RUTAS[tipo].base)} fotos={f.fotos} faltaFotos={f.falta}
        maestro={tipo === "recibo" ? m.materiales : []}
      />
    </div>
  );
}

export async function PaginaFactura({ dias: q }: { dias?: string }) {
  const dias = DIAS.includes(Number(q)) ? Number(q) : 1;
  const desde = new Date(Date.now() - dias * 86400_000).toISOString();
  const [d, m, permisos] = await Promise.all([viajesRecibo(desde, "despacho", ["por_verificar", "verificando", "cerrado"]), maestroRecibo("despacho"), misPermisos()]);
  if (d.error || m.error) return <Falta falta={d.falta || m.falta} error={d.error ?? m.error} />;
  const viajes = d.viajes.filter((v) => v.estado === "cerrado" || v.estado === "facturado");
  const lineas = await resumenPorSku(viajes.map((v) => v.id));
  const cd = (c: string | null) => { const o = m.origenes.find((x) => x.codigo === c); return o ? `${o.codigo} · ${o.nombre}` : c ?? "" };
  return (
    <div className="fe rc">
      <Cabeza ojo="DESPACHO · FACTURACIÓN" titulo="Verificación con factura"
        sub="Los camiones que el verificador ya cerró. Compara lo cargado con la factura: # de cajas, destino, CNT y SKU. Si algo no cuadra, va en la observación." />
      <Facturacion viajes={viajes.map((v) => ({ ...v, destino_nombre: cd(v.destino),
        /* El formato nuevo guarda las líneas en el camión; los despachos de antes, por estiba. */
        resumen: v.lineas?.length
          ? v.lineas.map((l) => ({ codigo: l.sku, descripcion: l.descripcion, estibas: Number(l.estibas) || 0, cajas: Number(l.cajas) || 0, vence: l.vence }))
          : lineas.get(v.id) ?? [] }))} dias={dias}
        puedeEditar={permisos.puedeEditar(RUTAS.despacho.factura)} />
    </div>
  );
}
