/**
 * PROYECCIÓN DE BAJA (30 dic 2026). Se sube CODIGO + CANTIDAD (en unidades) desde una fecha, y el Balance la descuenta
 * del pendiente por baja: primero de Baja · Bodega 38 (BAJA|PRESORTING, AG22) y, si no alcanza, de Baja · Fábrica
 * (BAJA|SORTING, AG18). Nunca se descuenta más de lo que está pendiente en cada uno.
 *
 * Si el pendiente por baja SUPERA la proyección, avisa: «la cantidad inicial ya no la puedes seguir proyectando».
 * Si la proyección es mayor que el pendiente, se descuenta todo el pendiente y se dice cuánto quedó sin descontar.
 *
 * Aquí solo está la cuenta (sin base de datos), para poder probarla.
 */
export const SQL_PROYECCION = "supabase/migraciones/2026-12-balance-proyeccion-baja.sql";

/**
 * EN PRODUCCIÓN (30 dic 2026: «súbelo oficial»). Antes solo descontaba en el link de pruebas. Si hubiera que apagarla
 * en todos lados sin tocar los datos, esta línea vuelve a `false`: el Balance queda exactamente como antes y las cargas
 * se conservan. Para reversar un día puntual está «Quitar desde esta fecha». Solo se llama en el servidor.
 */
export const proyeccionActiva = () => true;

/**
 * 31 dic 2026: «colocamos esa proyección en el pasivo … porque allá en el Balance me enredo». La proyección pasó a
 * Pasivos · Proyección de baja (con los movimientos para copiar a SAP). El Balance vuelve a como era, sin descontar
 * nada; las cargas son las mismas. Si algún día se quiere otra vez el descuento en el Balance, esto vuelve a `true`.
 */
export const proyeccionEnBalance = () => false;

export type MaterialProyectado = { codigo: string; unidades: number };

/** Lo que el Balance trae de cada renglón de baja ANTES de la proyección. */
export type RenglonBaja = { estado: string; alcance: string; codigo: string; dif_cajas: number; un_caja: number | null; descripcion?: string | null };

export type ResumenProyeccion = {
  codigo: string; descripcion: string | null; un_caja: number | null;
  /** Lo proyectado, en unidades (como se subió) y en cajas. */
  proy_unidades: number; proy_cajas: number | null;
  /** El pendiente por baja antes de la proyección, en cajas (solo lo positivo). */
  pend_ag22: number; pend_ag18: number;
  /** Lo que se descontó de cada uno, en cajas. */
  desc_ag22: number; desc_ag18: number;
  /** Lo proyectado que no se pudo descontar porque no había pendiente, en cajas. */
  sin_descontar: number;
  /** El pendiente por baja supera la proyección. */
  supera: boolean;
  /** Por qué no se pudo calcular (sin unidades por caja). */
  nota: string | null;
};

export const PRESORTING = "PRESORTING";
export const SORTING = "SORTING";
const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Reparte la proyección. Devuelve, por renglón (`BAJA|ALCANCE|CODIGO`), las cajas a descontar, y el resumen por material.
 */
export function repartirProyeccion(proy: MaterialProyectado[], renglones: RenglonBaja[]) {
  const porRenglon = new Map<string, number>();
  const resumen: ResumenProyeccion[] = [];
  const de = (alcance: string, codigo: string) => renglones.find((r) => r.estado === "BAJA" && r.alcance === alcance && r.codigo === codigo) ?? null;
  for (const p of proy) {
    const codigo = String(p.codigo).trim();
    const unidades = Number(p.unidades) || 0;
    if (!codigo || unidades <= 0) continue;
    const a22 = de(PRESORTING, codigo), a18 = de(SORTING, codigo);
    const unCaja = a22?.un_caja ?? a18?.un_caja ?? null;
    const descripcion = a22?.descripcion ?? a18?.descripcion ?? null;
    const pend22 = Math.max(0, a22?.dif_cajas ?? 0), pend18 = Math.max(0, a18?.dif_cajas ?? 0);
    if (!unCaja || unCaja <= 0) {
      resumen.push({ codigo, descripcion, un_caja: null, proy_unidades: unidades, proy_cajas: null, pend_ag22: pend22, pend_ag18: pend18,
        desc_ag22: 0, desc_ag18: 0, sin_descontar: 0, supera: false,
        nota: a22 || a18 ? "Sin unidades por caja en el maestro: no se puede pasar a cajas" : "No está en el Balance de baja de ese día" });
      continue;
    }
    const cajas = r2(unidades / unCaja);
    let resto = cajas;
    const d22 = r2(Math.min(resto, pend22)); resto = r2(resto - d22);
    const d18 = r2(Math.min(resto, pend18)); resto = r2(resto - d18);
    if (d22 > 0) porRenglon.set(`BAJA|${PRESORTING}|${codigo}`, d22);
    if (d18 > 0) porRenglon.set(`BAJA|${SORTING}|${codigo}`, d18);
    resumen.push({
      codigo, descripcion, un_caja: unCaja, proy_unidades: unidades, proy_cajas: cajas, pend_ag22: pend22, pend_ag18: pend18,
      desc_ag22: d22, desc_ag18: d18, sin_descontar: resto, supera: r2(pend22 + pend18) > cajas,
      nota: !a22 && !a18 ? "No está en el Balance de baja de ese día" : null,
    });
  }
  resumen.sort((x, y) => Number(y.supera) - Number(x.supera) || x.codigo.localeCompare(y.codigo, "es", { numeric: true }));
  return { porRenglon, resumen };
}

/** Lee la plantilla: busca la fila de títulos con CODIGO y CANTIDAD (en cualquier hoja) y devuelve los materiales sumados por código. */
export function leerFilasProyeccion(hojas: { nombre: string; filas: unknown[][] }[]): { materiales: MaterialProyectado[]; error: string | null } {
  const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
  for (const h of hojas) {
    for (let i = 0; i < Math.min(h.filas.length, 40); i++) {
      const fila = h.filas[i] ?? [];
      const cCod = fila.findIndex((v) => /^(CODIGO|COD|MATERIAL|SKU)$/.test(norm(v)));
      const cCan = fila.findIndex((v) => /^(CANTIDAD|UNIDADES|CANT)$/.test(norm(v)));
      if (cCod < 0 || cCan < 0) continue;
      const suma = new Map<string, number>();
      for (const f of h.filas.slice(i + 1)) {
        const cod = String(f?.[cCod] ?? "").trim().replace(/\.0+$/, "");
        const can = Number(String(f?.[cCan] ?? "").replace(/[^\d.,-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
        if (!cod || !Number.isFinite(can) || can <= 0) continue;
        suma.set(cod, (suma.get(cod) ?? 0) + can);
      }
      if (!suma.size) return { materiales: [], error: `La hoja «${h.nombre}» tiene los títulos pero ningún renglón con código y cantidad mayor que cero.` };
      return { materiales: [...suma].map(([codigo, unidades]) => ({ codigo, unidades })), error: null };
    }
  }
  return { materiales: [], error: "No encontré los títulos CODIGO y CANTIDAD. Usa la plantilla de proyección." };
}
