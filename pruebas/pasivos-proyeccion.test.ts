/**
 * PASIVOS · PROYECCIÓN DE BAJA — saldo = proyectado − bajas reales; sale del bloqueado BAJA, primero AG22 y luego AG18;
 * lo que no alcanza queda en «Falta»; las listas para SAP van de a 9 y solo con lo que sí se mueve.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularProyeccion, cuentaComoBloqueado, enDocumentos } from "@/modulos/pasivos/proyeccion";

test("primero AG22 y lo que falta de AG18", () => {
  const [f] = calcularProyeccion([{ codigo: "3500005", unidades: 10000 }], {}, [
    { codigo: "3500005", almacen: "AG22", unidades: 6000 }, { codigo: "3500005", almacen: "AG18", unidades: 9000 }]);
  assert.deepEqual([f.saldo, f.mover_ag22, f.mover_ag18, f.falta], [10000, 6000, 4000, 0]);
});

test("las bajas reales gastan el saldo (no se vuelve a subir)", () => {
  const [f] = calcularProyeccion([{ codigo: "3500005", unidades: 10000 }], { "3500005": 3500 }, [
    { codigo: "3500005", almacen: "AG22", unidades: 20000 }]);
  assert.deepEqual([f.ya_de_baja, f.saldo, f.mover_ag22, f.mover_ag18], [3500, 6500, 6500, 0]);
});

test("si las bajas ya pasaron lo proyectado, el saldo queda en 0", () => {
  const [f] = calcularProyeccion([{ codigo: "1", unidades: 100 }], { "1": 250 }, [{ codigo: "1", almacen: "AG22", unidades: 500 }]);
  assert.deepEqual([f.saldo, f.mover_ag22, f.falta], [0, 0, 0]);
});

test("sin bloqueado suficiente queda en Falta", () => {
  const [f] = calcularProyeccion([{ codigo: "1", unidades: 1000 }], {}, [{ codigo: "1", almacen: "AG18", unidades: 300 }]);
  assert.deepEqual([f.mover_ag22, f.mover_ag18, f.falta], [0, 300, 700]);
});

test("solo cuenta el bloqueado BAJA que suma y va al cuadre", () => {
  assert.equal(cuentaComoBloqueado({ estado: "BAJA", causal: "BAJA SORTING" }), true);
  assert.equal(cuentaComoBloqueado({ estado: "LAVADO", causal: "LAVADO" }), false);
  assert.equal(cuentaComoBloqueado({ estado: "BAJA", causal: "BAJA SORTING", descartada: true }), false);
  assert.equal(cuentaComoBloqueado({ estado: "BAJA", causal: "X", fueraCuadre: true }), false);
  assert.equal(cuentaComoBloqueado({ estado: "BAJA", causal: "BAJA PROYECTADA" }), false);
});

test("documentos de a 9 sin los ceros", () => {
  const xs = Array.from({ length: 20 }, (_, i) => ({ c: String(i), q: i % 5 === 0 ? 0 : 10 }));
  const docs = enDocumentos(xs, (x) => x.q);
  assert.deepEqual(docs.map((d) => d.length), [9, 7]);
});
