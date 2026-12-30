/**
 * BALANCE · PROYECCIÓN DE BAJA — primero se descuenta de AG22 (Baja · Bodega 38), luego de AG18 (Baja · Fábrica),
 * nunca más de lo pendiente, y avisa cuando el pendiente supera la proyección.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { leerFilasProyeccion, repartirProyeccion, type RenglonBaja } from "@/modulos/inventario/proyeccion-baja";

const r = (alcance: string, codigo: string, dif: number, un = 24): RenglonBaja => ({ estado: "BAJA", alcance, codigo, dif_cajas: dif, un_caja: un });

test("descuenta primero de AG22 y lo que falta de AG18", () => {
  const { porRenglon, resumen } = repartirProyeccion([{ codigo: "3500005", unidades: 2400 }], [r("PRESORTING", "3500005", 60), r("SORTING", "3500005", 80)]);
  assert.equal(porRenglon.get("BAJA|PRESORTING|3500005"), 60);
  assert.equal(porRenglon.get("BAJA|SORTING|3500005"), 40);
  assert.equal(resumen[0].sin_descontar, 0);
  assert.equal(resumen[0].supera, true); // pendiente 140 > proyección 100
});

test("si el material no tiene nada en AG22, todo sale de AG18", () => {
  const { porRenglon } = repartirProyeccion([{ codigo: "A", unidades: 240 }], [r("SORTING", "A", 50)]);
  assert.equal(porRenglon.get("BAJA|PRESORTING|A"), undefined);
  assert.equal(porRenglon.get("BAJA|SORTING|A"), 10);
});

test("nunca descuenta más de lo pendiente; lo que sobra queda sin descontar y no hay alerta", () => {
  const { porRenglon, resumen } = repartirProyeccion([{ codigo: "A", unidades: 4800 }], [r("PRESORTING", "A", 30), r("SORTING", "A", 20)]);
  assert.equal(porRenglon.get("BAJA|PRESORTING|A"), 30);
  assert.equal(porRenglon.get("BAJA|SORTING|A"), 20);
  assert.equal(resumen[0].sin_descontar, 150);
  assert.equal(resumen[0].supera, false);
});

test("un pendiente negativo (sobra casco) no se toca", () => {
  const { porRenglon, resumen } = repartirProyeccion([{ codigo: "A", unidades: 240 }], [r("PRESORTING", "A", -5), r("SORTING", "A", 3)]);
  assert.equal(porRenglon.get("BAJA|PRESORTING|A"), undefined);
  assert.equal(porRenglon.get("BAJA|SORTING|A"), 3);
  assert.equal(resumen[0].pend_ag22, 0);
});

test("sin unidades por caja no se descuenta y lo dice", () => {
  const { porRenglon, resumen } = repartirProyeccion([{ codigo: "A", unidades: 100 }], [r("PRESORTING", "A", 10, 0)]);
  assert.equal(porRenglon.size, 0);
  assert.match(resumen[0].nota ?? "", /unidades por caja/);
});

test("lee la plantilla: títulos en la fila 6, suma códigos repetidos y salta vacíos", () => {
  const filas: unknown[][] = [[], [], [], [], [], ["", "CODIGO", "CANTIDAD"], ["", "3500005", 1200], ["", "3500005", "300"], ["", "", ""], ["", 3501430, 48]];
  const { materiales, error } = leerFilasProyeccion([{ nombre: "PROYECCION", filas }]);
  assert.equal(error, null);
  assert.deepEqual(materiales, [{ codigo: "3500005", unidades: 1500 }, { codigo: "3501430", unidades: 48 }]);
});
