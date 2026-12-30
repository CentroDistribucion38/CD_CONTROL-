/**
 * TRÁNSITOS · CRUCE ZEXI — que las reglas sigan dando lo mismo con los casos reales.
 *
 * Caso del 30/12/2026: la ZLTIC y la ZEXI se bajaron a horas distintas y en ese rato salieron Z11 del AG40.
 * Diferencias: 3500163 = −436 y 3500159 = −11.970. Las dos CUADRAN con el corte por hora: «la ZEXI se bajó entre
 * las 06:46 y las 06:47». Si un cambio rompe eso, esta prueba falla antes de llegar a producción.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  explicarPorEntrega, cuadranConMb51, unirExplicaciones, llaveMov, textoMov, type MovDia, type Ag40Entregas, type Explicacion,
} from "@/modulos/transitos/explicar";

type Caso = {
  dia: [string, string, string, number, string, string, string, string][];
  zltic: [string, string, number][];
  cargar: [string, string, string, number, string, string, string, string, string][];
};
const caso = JSON.parse(readFileSync(join(process.cwd(), "pruebas/datos/zexi-30dic-corte.json"), "utf8")) as Caso;
const DIA = "2026-12-30";

/* Igual que leerMb51Dia (datos.ts): la MB51 del día ya trae signo y se le pone la fecha del día. */
const movsDia: MovDia[] = caso.dia.map(([documento, posicion, material, cantidad, almacen, clase, referencia, hora]) => ({
  documento, posicion, material, texto: "", cantidad, um: "", almacen, centro: "", clase, referencia, usuario: "", hora, fecha: DIA,
}));
/* Igual que leerAg40Entregas (datos.ts): la MB51 de Cargar viene SIN signo; Z11 y 102 salen del AG40. */
const SALEN = new Set(["Z11", "102"]);
const ag40: Ag40Entregas = {
  zltic: caso.zltic.map(([entrega, material, cantidad]) => ({ entrega, material, cantidad })),
  movs: caso.cargar.map(([documento, posicion, material, cantidad, almacen, clase, referencia, fecha, hora]) => ({
    documento, posicion, material, texto: "", cantidad: Math.abs(cantidad) * (SALEN.has(clase) ? -1 : 1),
    um: "", almacen, centro: "", clase, referencia, usuario: "", hora, fecha,
  })),
};
const DIFS = [{ material: "3500163", diferencia: -436 }, { material: "3500159", diferencia: -11970 }];
const suma = (e: Explicacion) => e.movs.reduce((a, m) => a + m.cantidad, 0);

test("30/12 · las dos diferencias cuadran con el corte por hora (06:46–06:47)", () => {
  const r = explicarPorEntrega(DIFS, ag40, movsDia, ["AG40"]);
  for (const d of DIFS) {
    const e = r.get(d.material);
    assert.ok(e, `${d.material}: no salió explicación`);
    assert.equal(e.cuadra, true, `${d.material}: debía cuadrar`);
    assert.equal(e.cabecera, true, `${d.material}: debía ser el corte por hora`);
    assert.match(e.texto, /entre las 06:46 y las 06:47/, `${d.material}: hora del corte`);
    assert.ok(Math.abs(suma(e) - d.diferencia) < 0.001, `${d.material}: los movimientos suman ${suma(e)}, no ${d.diferencia}`);
    assert.equal(e.lineas?.length, e.movs.length + 1, `${d.material}: una línea por movimiento más el título`);
    assert.ok(e.movs.every((m) => m.clase === "Z11" && (m.hora ?? "") <= "06:46:59"), `${d.material}: solo Z11 hasta las 06:46`);
  }
});

test("30/12 · el correo, el Excel y la pantalla los cuentan como CUADRA (cuadranConMb51)", () => {
  const cruce = DIFS.map((d) => ({ ...d, almacen: "AG40" }));
  const r = cuadranConMb51(cruce, { movs: movsDia, rango: null, ag40 }, "2026-12-30T11:50:58Z", "2026-12-30T11:50:44Z");
  assert.deepEqual([...r.keys()].sort(), ["3500159", "3500163"]);
});

test("sin la MB51 de Cargar no se inventa nada", () => {
  const vacio: Ag40Entregas = { zltic: ag40.zltic, movs: [] };
  const r = explicarPorEntrega([{ material: "9999999", diferencia: -10 }], vacio, [], ["AG40"]);
  assert.equal(r.size, 0);
});

test("regla A · ZEXI con más: una sola entrega en el AG40 (101 sin Z11) que la ZLTIC no trae → CUADRA", () => {
  const m = (doc: string, ref: string, q: number, clase = "101"): MovDia =>
    ({ documento: doc, posicion: "10", material: "M1", texto: "", cantidad: q, um: "", almacen: "AG40", centro: "", clase, referencia: ref, usuario: "", hora: "10:00:00", fecha: "2026-12-24" });
  const r = explicarPorEntrega([{ material: "M1", diferencia: 43814 }], { zltic: [], movs: [m("1", "421509", 43814)] }, [], ["AG40"]);
  const e = r.get("M1");
  assert.equal(e?.cuadra, true);
  assert.match(e?.texto ?? "", /421509 · en el AG40 desde el 24\/12 \(101, sin Z11\) · la ZLTIC no la trae/);
});

test("regla A · si dos entregas dan la misma cantidad no se escoge a ciegas: salen como Posibles", () => {
  const m = (doc: string, ref: string): MovDia =>
    ({ documento: doc, posicion: "10", material: "M1", texto: "", cantidad: 500, um: "", almacen: "AG40", centro: "", clase: "101", referencia: ref, usuario: "", hora: "10:00:00", fecha: "2026-12-24" });
  const r = explicarPorEntrega([{ material: "M1", diferencia: 500 }], { zltic: [], movs: [m("1", "A1"), m("2", "B2")] }, [], ["AG40"]);
  const e = r.get("M1");
  assert.equal(e?.cuadra, false);
  assert.equal(e?.posibles?.length, 2);
});

test("unirExplicaciones · lo que cuadra por hora manda sobre lo que cuadra por entrega", () => {
  const hora: Explicacion = { cuadra: true, movs: [], delDia: [], texto: "por hora" };
  const entrega: Explicacion = { cuadra: true, movs: [], delDia: [], texto: "por entrega" };
  const r = unirExplicaciones(new Map([["X", hora]]), new Map([["X", entrega], ["Y", entrega]]));
  assert.equal(r.get("X")?.texto, "por hora");
  assert.equal(r.get("Y")?.texto, "por entrega");
});

test("llaveMov · el mismo movimiento con o sin signo es el mismo (no se cuenta dos veces)", () => {
  const a = { documento: "6373167515", material: "3500163", clase: "Z11", cantidad: -40 };
  assert.equal(llaveMov(a), llaveMov({ ...a, cantidad: 40 }));
});

test("textoMov · formato de la columna MB51", () => {
  const t = textoMov({ documento: "6372647420", clase: "Z11", referencia: "2884390258", hora: "09:33:10", usuario: "", cantidad: -1080 });
  assert.equal(t, "Z11 doc 6372647420 · ref 2884390258 · 09:33 · −1080".replace("−1080", new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3, signDisplay: "exceptZero" }).format(-1080)));
});
