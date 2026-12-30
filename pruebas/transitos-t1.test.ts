/**
 * TRÁNSITOS · PLANILLA T1 — que la clasificación de cada entrega siga igual.
 *
 * Lo más delicado: «Transporte · Sin arribar» + el T1 dice ATENDIDO o NAVE → pasa a «Pendiente ingreso SAP».
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { clasificar, cruzarT1, llego, sumarHora, type FilaT1, type TransitoT1 } from "@/modulos/transitos/t1";

const HOY = "2026-12-30";
const PEND = "id-pendiente";
const fila = (x: Partial<FilaT1>): FilaT1 => ({
  fila: 5, entrega: "8000001", entregaTexto: "8000001", placa: "ABC123", placaDoc: "", ubicacion: "ATENDIDO", horaN1: "07:15", fecha: HOY, ...x,
} as FilaT1);
const base = (x: Partial<Parameters<typeof clasificar>[0]> = {}) => ({
  entrega: "8000001", posiciones: [], placa: "ABC123", cd: "Valledupar", fecha_sm: HOY,
  tipo: null as string | null, tipoId: null as string | null, causal: null as string | null, interna: false, ...x,
});

test("ATENDIDO y en una NAVE cuentan como llegó; lo demás no", () => {
  assert.equal(llego("ATENDIDO"), true);
  assert.equal(llego("NAVE 2"), true);
  assert.equal(llego("PATIO"), false);
  assert.equal(llego(""), false);
});

test("Transporte · Sin arribar + llegó → sin_arribar (pasa a Pendiente ingreso SAP)", () => {
  const r = clasificar(base({ tipo: "Transporte", tipoId: "id-transporte", causal: "Sin arribar" }), fila({}), HOY, PEND);
  assert.equal(r.estado, "sin_arribar");
  const n = clasificar(base({ tipo: "Transporte", tipoId: "id-transporte", causal: "Sin arribar" }), fila({ ubicacion: "NAVE 1" }), HOY, PEND);
  assert.equal(n.estado, "sin_arribar");
});

test("ya en Pendiente ingreso SAP → ya_pendiente; sin novedad → hoy / otro_dia; con otra novedad → con_novedad", () => {
  assert.equal(clasificar(base({ tipoId: PEND, tipo: "Pendiente ingreso SAP" }), fila({}), HOY, PEND).estado, "ya_pendiente");
  assert.equal(clasificar(base(), fila({}), HOY, PEND).estado, "hoy");
  assert.equal(clasificar(base(), fila({ fecha: "2026-12-29" }), HOY, PEND).estado, "otro_dia");
  assert.equal(clasificar(base({ tipo: "Facturación", tipoId: "id-fact", causal: "Origen" }), fila({}), HOY, PEND).estado, "con_novedad");
});

test("placa distinta o sin llegar → revisar (no se asume nada)", () => {
  const p = clasificar(base(), fila({ placa: "XYZ999" }), HOY, PEND);
  assert.equal(p.estado, "revisar");
  assert.equal(p.motivo, "placa");
  const u = clasificar(base({ causal: "Sin arribar", tipo: "Transporte", tipoId: "t" }), fila({ ubicacion: "PATIO" }), HOY, PEND);
  assert.equal(u.estado, "revisar");
  assert.equal(u.motivo, "no_atendido");
});

test("entrega repetida en el T1 → revisar; sin noticia se cuenta aparte", () => {
  const t: TransitoT1[] = [
    { entrega: "8000001", pos: "10", placa: "ABC123", cd: "Valledupar", fecha_sm: HOY, tipo: null, tipo_id: null, causal: null, causal_id: null, observacion: null, cantidad: 100 } as TransitoT1,
    { entrega: "8000002", pos: "10", placa: "QQQ111", cd: "Valledupar", fecha_sm: HOY, tipo: null, tipo_id: null, causal: null, causal_id: null, observacion: null, cantidad: 5 } as TransitoT1,
  ];
  const r = cruzarT1(t, [fila({ fila: 5 }), fila({ fila: 9 })], HOY, PEND);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].motivo, "repetida");
  assert.equal(r.sinNoticia, 1);
});

test("sumarHora · lo que estaba escrito no se borra", () => {
  assert.equal(sumarHora(null, "VH ingresó a las 07:15"), "VH ingresó a las 07:15");
  assert.equal(sumarHora("Llamar a transporte", "VH ingresó a las 07:15"), "Llamar a transporte · VH ingresó a las 07:15");
  assert.equal(sumarHora("VH ingresó a las 06:00", "VH ingresó a las 07:15"), "VH ingresó a las 06:00");
});
