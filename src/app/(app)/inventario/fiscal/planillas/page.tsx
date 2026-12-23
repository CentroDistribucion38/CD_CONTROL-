import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { MODULOS_DE_LA_HOJA } from "@/modulos/inventario/modulos-hoja";
import { fechaConDia } from "@/modulos/inventario/fiscal";
import { compensarCruce, moduloDeUbicacion, type FilaCruce } from "@/modulos/inventario/fiscal-cruce";
import { aUnidades, partir, upcDe } from "@/modulos/inventario/unidades";
import { cargarFiscales } from "../datos";
import { Planillas, type HojaP } from "./Planillas";
import "./planillas.css";

export const dynamic = "force-dynamic";

/**
 * INVENTARIO · PLAN FISCAL · PLANILLAS DE CONTEO.
 * Una planilla por pareja (por hoja), en carta horizontal, lista para imprimir y firmar. Trae lo que contó CADA UNO de la pareja
 * (el operador logístico y Bavaria), renglón por renglón, y la diferencia entre los dos. Si la hoja todavía no tiene conteo, sale con los
 * módulos de su calle en blanco para contar a mano. Abajo, dos cuadros LIBRES para la firma de los responsables, y GRUPO y ÁREA ASIGN.
 * también libres: si la hoja es de PT o de EER sale del conteo, no se escribe de antemano.
 */
const FILAS = 18; /* renglones por página */
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

type Linea = {
  equipo: string; ubicacion: string; sku: string; material: string;
  cajas_por_estiba: number | null; estibas: number | null; saldo: number | null; cajas: number | null; total_cajas: number | string | null;
  venc_dia: number | null; venc_mes: number | null; venc_anio: number | null; estado_envase?: string | null; averia?: boolean | null; pnc?: boolean | null;
  /** Unidades sueltas (no completan una caja) y unidades por caja del material. */
  unidades?: number | null; unidades_por_caja?: number | null;
  nota?: string | null;
};
type Lado = { estibas: number; saldo: number; cajas: number; unidades: number; total: number; pallets: number };
/** `porPallet`: el renglón se contó en PALLETS de Carnaval (la nota dice «Pallet: 166 × 5.616 = …»): en la planilla los pallets van en
 *  la columna de estibas y las unidades por pallet en la de «uds»; el total sigue saliendo en unidades. */
type Fila = { modulo: string; sku: string; material: string; udsCaja: number | null; upc: number | null; detalle: string; ol: Lado | null; bav: Lado | null; compensada?: boolean; porPallet?: number };

const vacio = (): Lado => ({ estibas: 0, saldo: 0, cajas: 0, unidades: 0, total: 0, pallets: 0 });
const PALLET = /^\s*Pallet:\s*([\d.]+)\s*[×x]\s*([\d.]+)/i;

/** Junta lo que contó cada equipo igual que el cruce del Control fiscal: por MÓDULO (sin lado), material y estado; el vencimiento NO cuenta
 *  (importan el SKU y la cantidad). Después marca lo que se compensa (mismas cajas de más y de menos) para que se lea igual que allá. */
function armarFilas(lineas: Linea[]): Fila[] {
  const m = new Map<string, Fila>();
  for (const l of lineas) {
    const mod = moduloDeUbicacion(l.ubicacion);
    const pl = PALLET.exec(l.nota ?? "");
    const porPallet = pl ? Number(pl[2].replace(/\./g, "")) : 0;
    const k = [mod, l.sku, l.estado_envase ?? "", l.averia ? 1 : 0, l.pnc ? 1 : 0, porPallet ? `pallet${porPallet}` : ""].join("|");
    let f = m.get(k);
    if (!f) {
      const partes: string[] = [];
      if (porPallet) partes.push("PALLET");
      if (/^\s*te[oó]rico\b/i.test(l.nota ?? "")) partes.push("TEÓRICO SAP");
      if (l.estado_envase) partes.push(l.estado_envase);
      if (l.averia) partes.push("AVERÍA");
      if (l.pnc) partes.push("PNC");
      f = { modulo: mod.replace(/_/g, " "), sku: l.sku, material: l.material, udsCaja: l.cajas_por_estiba || null, upc: upcDe(l.unidades_por_caja) > 1 ? upcDe(l.unidades_por_caja) : null, detalle: partes.join(" · "), ol: null, bav: null,
            ...(porPallet ? { porPallet } : {}) };
      m.set(k, f);
    }
    const lado = l.equipo === "BAVARIA" ? (f.bav ??= vacio()) : (f.ol ??= vacio());
    if (pl) lado.pallets += Number(pl[1].replace(/\./g, ""));
    lado.estibas += Number(l.estibas ?? 0); lado.saldo += Number(l.saldo ?? 0); lado.cajas += Number(l.cajas ?? 0); lado.unidades += Number(l.unidades ?? 0); lado.total += Number(l.total_cajas ?? 0);
  }
  const filas = [...m.values()].sort((a, b) => a.modulo.localeCompare(b.modulo, "es", { numeric: true }) || a.sku.localeCompare(b.sku));
  /* Las unidades sueltas CUENTAN: se compara en unidades exactas (cajas × unidades por caja + sueltas). */
  const cruce: FilaCruce[] = filas.map((f) => {
    const upc = f.upc ?? 1;
    const uo = f.ol ? aUnidades(f.ol.total, f.ol.unidades, upc) : null, ub = f.bav ? aUnidades(f.bav.total, f.bav.unidades, upc) : null;
    const du = (uo ?? 0) - (ub ?? 0);
    const po = uo == null ? null : partir(uo, upc), pb = ub == null ? null : partir(ub, upc);
    return { ubicacion: f.modulo, sku: f.sku, material: f.material, vencDia: null, vencMes: null, vencAnio: null, upc,
      cajasOl: po ? po.cajas : null, sueltasOl: po ? po.unidades : null, cajasBavaria: pb ? pb.cajas : null, sueltasBavaria: pb ? pb.unidades : null,
      diferencia: Math.trunc(du / upc), difU: du, estado: uo == null ? "SOLO_BAVARIA" : ub == null ? "SOLO_OL" : uo === ub ? "COINCIDE" : "DIFIERE" };
  });
  const r = compensarCruce(cruce);
  /* Lo que se compensaba NO se muestra como compensado: el mismo material contado en varios sitios de la hoja se junta en UN renglón,
     en el primer sitio donde aparece, con el conteo de los dos: ahí la diferencia sale en cero. */
  const sale = new Set<number>();
  const primero = new Map<string, number>();
  const unidas = filas.map((f) => ({ ...f, ol: f.ol ? { ...f.ol } : null, bav: f.bav ? { ...f.bav } : null }));
  /* Lo que se compensa con OTRO código del MISMO módulo (las mismas cajas anotadas con el código cambiado: A05 22613 del operador y
     9139 de Bavaria) sale como lo aprobado: UN renglón con el código del operador logístico y lo de Bavaria pasado a ese código.
     No se junta con renglones de otros módulos (antes las 88 de B23 aparecían en A05 y salía una diferencia que no existe). */
  const ponerCajas = (l: Lado, total: number, uds: number | null) => {
    const t = Math.max(0, total);
    l.estibas = uds ? Math.floor(t / uds) : 0; l.saldo = 0; l.cajas = uds ? t % uds : t; l.total = t;
  };
  filas.forEach((f, i) => {
    const otro = r.filas[i]?.compensaCon;
    if (!otro || sale.has(i)) return;
    const d = (f.ol?.total ?? 0) - (f.bav?.total ?? 0);
    if (d <= 0) return; /* recibe el renglón donde el operador tiene de más: ese es su código */
    const j = filas.findIndex((g, x) => x !== i && !sale.has(x) && g.modulo === f.modulo && g.sku === otro && r.filas[x]?.compensaCon === f.sku
      && (g.bav?.total ?? 0) - (g.ol?.total ?? 0) === d);
    if (j < 0) return;
    const a = unidas[i], b = unidas[j];
    ponerCajas((a.bav ??= vacio()), (a.bav.total ?? 0) + d, a.udsCaja);
    ponerCajas(b.bav!, (b.bav!.total ?? 0) - d, b.udsCaja);
    if (b.bav!.total === 0 && b.bav!.unidades === 0) b.bav = null;
    if (!b.ol && !b.bav) sale.add(j);
  });
  filas.forEach((f, i) => {
    if (!r.filas[i]?.compensada || r.filas[i]?.compensaCon) return;
    const j = primero.get(f.sku);
    if (j === undefined) { primero.set(f.sku, i); return }
    const base = unidas[j];
    for (const eq of ["ol", "bav"] as const) {
      const o = f[eq];
      if (!o) continue;
      const b = (base[eq] ??= vacio());
      b.estibas += o.estibas; b.saldo += o.saldo; b.cajas += o.cajas; b.unidades += o.unidades; b.total += o.total;
    }
    sale.add(i);
  });
  return unidas.filter((_, i) => !sale.has(i)).map((f) => ({ ...f, compensada: false }));
}

/** Los renglones de módulo de una calle, en el orden en que se recorre, para la planilla en blanco de una hoja sin conteo. */
function modulosDe(calle: string): string[] {
  const out: string[] = [];
  for (const m of MODULOS_DE_LA_HOJA[calle] ?? []) {
    if (/^\d/.test(m)) out.push(`${calle}${m} IZQ`, `${calle}${m} DER`); else out.push(`${calle} ${m}`);
  }
  return out;
}

/* LA HOJA DE CARNAVAL, CUANDO CARNAVAL SE CONTÓ APARTE.
   Si el fiscal no trae una hoja de Carnaval pero Carnaval (AG07) se contó y se balanceó en el Cuadre SAP ese día o hasta 2 días antes
   (p. ej. el sábado, con el fiscal el domingo), sale una hoja más, «CARNAVAL», armada con lo CONTADO en ese balance: los pallets
   (pallets × unidades por pallet) y el inventario de la hoja de Carnaval (estibas y cajas; las cajas plásticas y las estibas de madera con
   su total, que incluye las que van con el envase o debajo del producto). Solo se lee: el fiscal y el balance no cambian.
   Los contadores salen del balance (cierre.contadores = { ol, bav }) si están. */
type F1 = { codigo: string; descripcion: string; pallets: number; undPorPallet: number; conteo: number; destino?: string };
type F2 = { codigo: string; descripcion: string; tipo: string; estibas: number; cajas: number; unidades: number };
async function hojaCarnaval(supabase: Awaited<ReturnType<typeof createClient>>, fecha: string, numero: number):
  Promise<{ hoja: HojaP; de: string; ag71: { ol: string; bav: string } } | null> {
  const d = new Date(`${fecha}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 2);
  const desde = d.toISOString().slice(0, 10);
  const { data, error } = await supabase.from("cuadre_sap").select("fecha, cierre").eq("almacen", "AG07")
    .gte("fecha", desde).lte("fecha", fecha).not("cerrado_en", "is", null).order("fecha", { ascending: false }).limit(1);
  const c = !error ? (data?.[0] as { fecha: string; cierre: { ag07?: { filas1?: F1[]; filas2?: F2[] }; contadores?: { ol?: string; bav?: string }; contadores_ag71?: { ol?: string; bav?: string } } | null } | undefined) : undefined;
  const ag = c?.cierre?.ag07;
  if (!c || !ag) return null;
  const f1 = (ag.filas1 ?? []).filter((x) => Number(x.pallets) > 0);
  const f2 = (ag.filas2 ?? []).filter((x) => Number(x.unidades) > 0);
  if (!f1.length && !f2.length) return null;
  const cods = [...new Set(f2.map((x) => x.codigo))];
  const fa = cods.length ? await supabase.from("pasivos_maestro").select("codigo, unidades_por_caja, cajas_por_estiba").in("codigo", cods) : { data: [] };
  const fac = new Map(((fa.data ?? []) as { codigo: string; unidades_por_caja: number | null; cajas_por_estiba: number | null }[])
    .map((x) => [String(x.codigo), { upc: Number(x.unidades_por_caja) || 1, cpe: Number(x.cajas_por_estiba) || 0 }]));
  const lado = (estibas: number, cajas: number) => ({ estibas, saldo: 0, cajas, unidades: 0 });
  const filas: HojaP["filas"] = [];
  for (const x of f1) filas.push({ modulo: "CARNAVAL", sku: x.codigo, material: x.descripcion, udsCaja: null, upc: null, detalle: /AG71/i.test(x.destino ?? "") ? "PALLET · AG71" : "PALLET",
    porPallet: Number(x.undPorPallet), ol: lado(Number(x.pallets), 0), bav: lado(Number(x.pallets), 0) });
  for (const x of f2) {
    const k = fac.get(x.codigo); const est = Number(x.estibas) || 0, caj = Number(x.cajas) || 0, u = Number(x.unidades) || 0;
    /* Si estibas y cajas dan exacto las unidades, salen así; si no (cajas plásticas con las del envase, estibas de madera), sale el total. */
    const exacto = x.tipo !== "CAJA" && !!k && k.upc > 1 && (est * k.cpe + caj) * k.upc === u;
    filas.push(exacto
      ? { modulo: "CARNAVAL", sku: x.codigo, material: x.descripcion, udsCaja: k!.cpe || null, upc: k!.upc, detalle: "", ol: lado(est, caj), bav: lado(est, caj) }
      : { modulo: "CARNAVAL", sku: x.codigo, material: x.descripcion, udsCaja: null, upc: null,
          detalle: x.tipo === "CAJA" ? "CAJAS · incluye las que van con el envase" : x.codigo === "3500163" ? "ESTIBAS · incluye las que van debajo del producto" : "TOTAL DEL BALANCE",
          ol: lado(0, u), bav: lado(0, u) });
  }
  return {
    de: c.fecha,
    /* Quien contó AG71 (si fue otra pareja): cierre.contadores_ag71; si no está, los mismos de Carnaval. */
    ag71: { ol: c.cierre?.contadores_ag71?.ol?.trim() || (c.cierre?.contadores?.ol?.trim() ?? ""), bav: c.cierre?.contadores_ag71?.bav?.trim() || (c.cierre?.contadores?.bav?.trim() ?? "") },
    hoja: { numero, calle: "", grupo: "EER", olNombre: c.cierre?.contadores?.ol?.trim() ?? "", bavNombre: c.cierre?.contadores?.bav?.trim() ?? "",
      sentidoOl: "", sentidoBav: "", filas, blancos: [], conConteo: true, np: Math.max(1, Math.ceil(filas.length / FILAS)) },
  };
}

/* HOJAS AL TEÓRICO DE SAP: Carnaval (AG07 + AG71), BTS (AG16) y Exportación (AG17), armadas con la ZEXI del día del fiscal.
   Cada renglón es un código en un estado de stock (libre, control de calidad, bloqueado), partido en estibas, cajas y unidades con el
   maestro. En Carnaval lo de CONTROL DE CALIDAD (y todo AG71) son PALLETS: pallets × unidades por pallet del maestro de Carnaval. */
type FilaZexi = { almacen?: string; codigo: string; descripcion: string; libre?: number; calidad?: number; bloqueado?: number };
async function filasTeoricas(supabase: Awaited<ReturnType<typeof createClient>>, modulo: string, zx: FilaZexi[], conPallets: boolean): Promise<HojaP["filas"]> {
  const cods = [...new Set(zx.map((x) => String(x.codigo)))];
  if (!cods.length) return [];
  const [fa, pl] = await Promise.all([
    supabase.from("pasivos_maestro").select("codigo, unidades_por_caja, cajas_por_estiba").in("codigo", cods),
    conPallets ? supabase.from("carnaval_productos").select("codigo, und_por_pallet").in("codigo", cods) : Promise.resolve({ data: [] }),
  ]);
  const fac = new Map(((fa.data ?? []) as { codigo: string; unidades_por_caja: number | null; cajas_por_estiba: number | null }[])
    .map((x) => [String(x.codigo), { upc: Number(x.unidades_por_caja) || 1, cpe: Number(x.cajas_por_estiba) || 0 }]));
  const upp = new Map(((pl.data ?? []) as { codigo: string; und_por_pallet: number | null }[]).map((x) => [String(x.codigo), Number(x.und_por_pallet) || 0]));
  const out: HojaP["filas"] = [];
  const lado = (e: number, c: number, u: number) => ({ estibas: e, saldo: 0, cajas: c, unidades: u });
  for (const x of zx) {
    const cod = String(x.codigo); const k = fac.get(cod) ?? { upc: 1, cpe: 0 };
    const partes: [string, number][] = [["LIBRE", Number(x.libre) || 0], ["CONTROL DE CALIDAD", Number(x.calidad) || 0], ["BLOQUEADO", Number(x.bloqueado) || 0]];
    for (const [estado, u] of partes) {
      if (u <= 0) continue;
      const pallet = conPallets && (estado === "CONTROL DE CALIDAD" || x.almacen === "AG71") ? upp.get(cod) ?? 0 : 0;
      const almTxt = x.almacen && x.almacen !== "AG07" ? ` · ${x.almacen}` : "";
      if (pallet > 0 && u % pallet === 0) {
        out.push({ modulo, sku: cod, material: x.descripcion, udsCaja: null, upc: null, detalle: `PALLET · TEÓRICO SAP${almTxt}`, porPallet: pallet,
          ol: lado(u / pallet, 0, 0), bav: lado(u / pallet, 0, 0) });
        continue;
      }
      const cajas = Math.floor(u / k.upc), sueltas = u - cajas * k.upc;
      const est = k.cpe > 0 ? Math.floor(cajas / k.cpe) : 0, cj = cajas - est * k.cpe;
      out.push({ modulo, sku: cod, material: x.descripcion, udsCaja: k.cpe || null, upc: k.upc > 1 ? k.upc : null, detalle: `${estado} · TEÓRICO SAP${almTxt}`,
        ol: lado(est, cj, sueltas), bav: lado(est, cj, sueltas) });
    }
  }
  return out;
}
const hojaDe = (numero: number, filas: HojaP["filas"], grupo: string, ol = "", bav = ""): HojaP =>
  ({ numero, calle: "", grupo, olNombre: ol, bavNombre: bav, sentidoOl: "", sentidoBav: "", filas, blancos: [], conConteo: true, np: Math.max(1, Math.ceil(filas.length / FILAS)) });
/** La ZEXI más reciente de un almacén del Cuadre SAP, del día del fiscal o hasta 2 días antes. */
async function zexiCuadre(supabase: Awaited<ReturnType<typeof createClient>>, almacen: string, fecha: string): Promise<{ filas: FilaZexi[]; ol: string; bav: string } | null> {
  const d = new Date(`${fecha}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 2);
  const { data, error } = await supabase.from("cuadre_sap").select("fecha, zexi, cierre").eq("almacen", almacen).gte("fecha", d.toISOString().slice(0, 10)).lte("fecha", fecha)
    .not("zexi", "is", null).order("fecha", { ascending: false }).limit(1);
  const x = !error ? (data?.[0] as { zexi: FilaZexi[] | null; cierre: { contadores?: { ol?: string; bav?: string } } | null } | undefined) : undefined;
  const z = x?.zexi;
  /* Los contadores de esa hoja, guardados en el cierre del balance (cierre.contadores = { ol, bav }). */
  return Array.isArray(z) && z.length ? { filas: z, ol: x?.cierre?.contadores?.ol?.trim() ?? "", bav: x?.cierre?.contadores?.bav?.trim() ?? "" } : null;
}

const n = (v: number | undefined | null) => (v ? nf.format(v) : "");
const dif = (f: Fila) => (f.ol?.total ?? 0) - (f.bav?.total ?? 0);
const signo = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + nf.format(Math.abs(v));

export default async function PlanillasPage({ searchParams }: { searchParams: Promise<{ fiscal?: string; hoja?: string }> }) {
  const q = await searchParams;
  const r = await cargarFiscales();
  if ("fallo" in r) return r.fallo;
  const { fiscales, personas } = r.datos;
  const f = fiscales.find((x) => x.id === q.fiscal);
  if (!f) {
    return (
      <div className="pl">
        <p className="pl-vacio">Escoge un inventario fiscal en el <Link href="/inventario/fiscal">Plan fiscal</Link> y toca «Planillas».</p>
      </div>
    );
  }
  const nombre = new Map(personas.map((p) => [p.id, p.nombre]));
  const soloHoja = Number(q.hoja);
  const hojas = f.hojas.filter((h) => !soloHoja || h.numero === soloHoja);
  const supabase = await createClient();
  let sinConteo = false;
  const datos: HojaP[] = await Promise.all(hojas.map(async (h) => {
    const id = f.hojaIds?.[h.numero];
    let filas: Fila[] = [];
    /* Una hoja sin pareja asignada (p. ej. la que se separó para los pallets de Carnaval) toma los nombres de quien contó. */
    const quien: Record<string, string> = {};
    if (id) {
      const bd = await supabase.rpc("inv_fiscal_bd_hoja", { p_hoja: id });
      if (bd.error) sinConteo = true;
      else {
        const lineas = (bd.data ?? []) as (Linea & { persona?: string | null })[];
        filas = armarFilas(lineas);
        /* Las hojas llevadas al teórico de SAP (Exportación, BTS: la nota dice «Teórico SAP …») no las contó nadie en el piso: la
           pareja sale EN BLANCO para firmar a mano. */
        const alTeorico = lineas.length > 0 && lineas.every((l) => /^\s*te[oó]rico\b/i.test(l.nota ?? ""));
        if (!alTeorico) for (const l of lineas) if (l.persona && !quien[l.equipo]) quien[l.equipo] = l.persona;
      }
    } else sinConteo = true;
    const conConteo = filas.length > 0;
    /* PT o EER sale de lo contado: si todo es producto es PT, si todo es envase es EER, si hay de los dos, los dos. Sin conteo, queda libre. */
    let grupo = "";
    if (conConteo) {
      const tp = await supabase.from("productos").select("sku,tipo_material").in("sku", [...new Set(filas.map((x) => x.sku))]);
      const tipos = new Set((tp.data ?? []).map((x) => (x.tipo_material === "ENVASE" ? "EER" : "PT")));
      grupo = tp.error || tipos.size === 0 ? "" : [...tipos].sort().reverse().join(" + ");
    }
    const blancos = conConteo || !h.calle ? [] : modulosDe(h.calle);
    const total = conConteo ? filas.length : blancos.length;
    const numerados = h.calle ? (MODULOS_DE_LA_HOJA[h.calle] ?? []).filter((m) => /^\d/.test(m)) : [];
    const lim = numerados.length > 1 ? [numerados[0], numerados[numerados.length - 1]] : null;
    return {
      numero: h.numero, calle: h.calle ?? "", grupo,
      olNombre: h.ol ? (nombre.get(h.ol) ?? "—") : (quien.OL ?? ""), bavNombre: h.bavaria ? (nombre.get(h.bavaria) ?? "—") : (quien.BAVARIA ?? ""),
      sentidoOl: lim ? `${lim[0]} → ${lim[1]}` : "", sentidoBav: lim ? `${lim[1]} → ${lim[0]}` : "",
      filas: filas.map((x) => ({ modulo: x.modulo, sku: x.sku, material: x.material, udsCaja: x.udsCaja, upc: x.upc, detalle: x.detalle,
        /* En pallets: los pallets en «estiba» y nada más (las unidades salen de pallets × unidades por pallet). */
        ...(x.porPallet ? { porPallet: x.porPallet } : {}),
        ol: x.ol ? (x.porPallet ? { estibas: x.ol.pallets, saldo: 0, cajas: 0, unidades: 0 } : { estibas: x.ol.estibas, saldo: x.ol.saldo, cajas: x.ol.cajas, unidades: x.ol.unidades }) : null,
        bav: x.bav ? (x.porPallet ? { estibas: x.bav.pallets, saldo: 0, cajas: 0, unidades: 0 } : { estibas: x.bav.estibas, saldo: x.bav.saldo, cajas: x.bav.cajas, unidades: x.bav.unidades }) : null })),
      blancos, conConteo, np: Math.max(1, Math.ceil(total / FILAS)),
    };
  }));
  const hoy = new Date().toLocaleDateString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric" });
  /* EL NOMBRE DE CADA HOJA (MULTIEMPAQUE, EER, PT…) guardado en el plan: sale solo en el recuadro rojo de la planilla. */
  /* EL CONTADOR QUE SALE EN LA PLANILLA: si alguien contó con la cuenta de otro (p. ej. no tiene usuario), el plan guarda
     quién contó de verdad (contador_ol / contador_bav) y eso es lo que sale. Si las columnas no existen todavía, sale el usuario. */
  type FilaHoja = { numero: number; nombre: string | null; contador_ol?: string | null; contador_bav?: string | null };
  const nh1 = await supabase.from("inv_fiscal_hojas").select("numero, nombre, contador_ol, contador_bav").eq("fiscal_id", f.id);
  const nh2 = nh1.error ? await supabase.from("inv_fiscal_hojas").select("numero, nombre").eq("fiscal_id", f.id) : null;
  const filasHoja = ((nh2 ? (nh2.error ? [] : nh2.data) : nh1.data) ?? []) as unknown as FilaHoja[];
  const nombres: Record<number, string> = {};
  const contadores = new Map<number, { ol: string; bav: string }>();
  for (const x of filasHoja) {
    if (x.nombre?.trim()) nombres[x.numero] = x.nombre.trim();
    contadores.set(x.numero, { ol: x.contador_ol?.trim() ?? "", bav: x.contador_bav?.trim() ?? "" });
  }
  for (const h of datos) {
    const c = contadores.get(h.numero);
    if (c?.ol) h.olNombre = c.ol;
    if (c?.bav) h.bavNombre = c.bav;
  }
  /* La hoja de CARNAVAL que se contó aparte (ver hojaCarnaval). */
  let todas = f.hojas.map((h) => h.numero);
  const tieneCarnaval = filasHoja.some((x) => /carnaval/i.test(x.nombre ?? "")) || f.hojas.some((h) => /carnaval/i.test(h.calle ?? ""));
  if (!tieneCarnaval) {
    const nc = Math.max(0, ...todas) + 1;
    /* Lo documental es el día del fiscal: si hay ZEXI de Carnaval (AG07 + AG71) de ese día, la hoja sale de ella; si no, del balance. */
    const zc = await supabase.from("carnaval_zexi").select("filas").eq("fecha", f.fecha).maybeSingle();
    const zf = !zc.error && Array.isArray((zc.data as { filas?: unknown } | null)?.filas) ? (zc.data as { filas: FilaZexi[] }).filas : null;
    const hc = await hojaCarnaval(supabase, f.fecha, nc);
    let hoja: HojaP | null = hc?.hoja ?? null;
    if (zf?.length) {
      const filas = await filasTeoricas(supabase, "CARNAVAL", zf.filter((x) => x.almacen === "AG07" || x.almacen === "AG71"), true);
      if (filas.length) hoja = hojaDe(nc, filas, "EER", hc?.hoja.olNombre ?? "", hc?.hoja.bavNombre ?? "");
    }
    /* AG71 (los pallets que están en ese almacén) va en su propia planilla: «CARNAVAL · AG71». */
    if (hoja) {
      const de71 = hoja.filas.filter((x) => /AG71/.test(x.detalle));
      const de07 = hoja.filas.filter((x) => !/AG71/.test(x.detalle));
      if (de07.length) {
        nombres[nc] = "CARNAVAL"; todas = [...todas, nc];
        if (!soloHoja || soloHoja === nc) datos.push(hojaDe(nc, de07, hoja.grupo, hoja.olNombre, hoja.bavNombre));
      }
      if (de71.length) {
        const n71 = Math.max(0, ...todas) + 1;
        nombres[n71] = "CARNAVAL · AG71"; todas = [...todas, n71];
        if (!soloHoja || soloHoja === n71) datos.push(hojaDe(n71, de71, hoja.grupo, hc?.ag71.ol ?? hoja.olNombre, hc?.ag71.bav ?? hoja.bavNombre));
      }
    }
  }
  /* BTS (AG16) y EXPORTACIÓN (AG17) al teórico de SAP, con la ZEXI del Cuadre SAP del día, si el fiscal no las trae. */
  for (const [alm, mod, nom] of [["AG16", "BTS", "BTS · AG16"], ["AG17", "EXPORTACION", "EXPORTACIÓN · AG17"]] as const) {
    const ya = filasHoja.some((x) => new RegExp(mod.slice(0, 5), "i").test(x.nombre ?? "")) || f.hojas.some((h) => (h.calle ?? "").toUpperCase().startsWith(mod.slice(0, 5)));
    if (ya) continue;
    const zx = await zexiCuadre(supabase, alm, f.fecha);
    if (!zx) continue;
    const nn = Math.max(0, ...todas) + 1;
    const filas = await filasTeoricas(supabase, mod, zx.filas, false);
    if (!filas.length) continue;
    nombres[nn] = nom; todas = [...todas, nn];
    if (!soloHoja || soloHoja === nn) datos.push(hojaDe(nn, filas, "EER", zx.ol, zx.bav));
  }
  const aviso = sinConteo ? "No pude traer el conteo de alguna hoja (falta correr 2026-10-fiscal-cruce.sql / 2026-10-fiscal-TODO.sql en Supabase, o no hay permiso de «Inventario fiscal»). Esas hojas salen en blanco." : null;
  return <Planillas fiscalId={f.id} nombre={f.nombre} fecha={f.fecha} fechaTexto={fechaConDia(f.fecha)} hoy={hoy} hojas={datos} todas={todas} soloHoja={soloHoja} aviso={aviso} nombres={nombres} />;
}
