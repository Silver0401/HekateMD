import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILTIN_SOM_FLOW } from "./builtin-som";
import { decideSearch, isSinMonederoStep, isSomFlowConfig, monederoResult, sinMonederoEnd, textDateMatches, textHasName } from "./som-flow";
import { toIsoDate } from "./recipe";

const juan = { nombre: "Juan", apellidoPaterno: "Pérez", apellidoMaterno: "López", fechaNacimiento: "1985-03-12" };
const card = (text: string, extra: { mda?: boolean; permit?: boolean } = {}) => ({ text, mda: Boolean(extra.mda), permit: Boolean(extra.permit) });

test("nombre: palabras completas sin acentos ni mayúsculas", () => {
  assert.equal(textHasName("JUAN PEREZ LOPEZ Fecha de nacimiento: 12/03/1985", ["JUAN", "PEREZ", "LOPEZ"]), true);
  assert.equal(textHasName("JUANA PEREZ LOPEZ", ["JUAN", "PEREZ", "LOPEZ"]), false);
  assert.equal(textHasName("JUAN PEREZ", ["JUAN", "PEREZ", "LOPEZ"]), false);
});

test("fecha en la tarjeta: dd/mm/aaaa, aaaa-mm-dd o ausente", () => {
  assert.equal(textDateMatches("Nac: 12/03/1985", "1985-03-12"), true);
  assert.equal(textDateMatches("Nac: 1985-03-12", "1985-03-12"), true);
  assert.equal(textDateMatches("Nac: 13/03/1985", "1985-03-12"), false);
  assert.equal(textDateMatches("Sin fecha", "1985-03-12"), null);
});

test("rama: tarjeta sin avisos = subsecuente; avisos = permitir o forzado", () => {
  assert.deepEqual(decideSearch([card("JUAN PEREZ LOPEZ 12/03/1985 ConsultaMedica")], juan, false), { kind: "existing", index: 0 });
  assert.deepEqual(decideSearch([card("JUAN PEREZ LOPEZ 12/03/1985", { mda: true })], juan, false), { kind: "forced", index: 0 });
  assert.deepEqual(decideSearch([card("JUAN PEREZ LOPEZ 12/03/1985", { mda: true, permit: true })], juan, false), { kind: "permit", index: 0 });
});

test("rama: no encontrado = nuevo; resultados ajenos o dobles = preguntar; nada aún = esperar", () => {
  assert.deepEqual(decideSearch([], juan, true), { kind: "new" });
  assert.equal(decideSearch([], juan, false), null);
  assert.deepEqual(decideSearch([card("JUAN PEREZ RUIZ 12/03/1985")], juan, false), { kind: "ask", indexes: [0] });
  assert.deepEqual(decideSearch([card("JUAN PEREZ LOPEZ 12/03/1985"), card("JUAN PEREZ LOPEZ 12/03/1985", { mda: true })], juan, false), { kind: "ask", indexes: [0, 1] });
  // Misma persona con otra fecha (expediente distinto): no es su tarjeta.
  assert.deepEqual(decideSearch([card("JUAN PEREZ LOPEZ 14/03/1985")], juan, true), { kind: "ask", indexes: [0] });
});

test("fechas: ISO, con hora y dd/mm/aaaa; rechaza fechas imposibles", () => {
  assert.equal(toIsoDate("1985-03-12T00:00:00.000Z"), "1985-03-12");
  assert.equal(toIsoDate("12/03/1985"), "1985-03-12");
  assert.equal(toIsoDate("31/02/1985"), null);
});

test("monedero: el modal de SOM decide la rama", () => {
  assert.equal(monederoResult("Monedero válido"), "ok");
  assert.equal(monederoResult("MDA VALIDO  Salir"), "ok");
  assert.equal(monederoResult("Monedero no válido"), "rejected");
  assert.equal(monederoResult("El monedero no corresponde a los datos del paciente"), "rejected");
  assert.equal(monederoResult("Monedero inválido"), "rejected");
  assert.equal(monederoResult("Ocurrió un error al consultar"), "rejected");
  assert.equal(monederoResult(""), "rejected");
});

test("monedero válido: salta del enlace «Permitir sin Monedero» hasta «Salir» del SMS", () => {
  const steps = [
    { action: "set", label: "Teléfono" },
    { action: "click", label: "Permitir sin Monedero" },
    { action: "set", label: "Teléfono celular" },
    { action: "set", label: "Confirmar teléfono" },
    { action: "checkpoint", label: "Enviar" },
    { action: "click", label: "Salir" },
    { action: "set", label: "Directo" },
    { action: "checkpoint", label: "Guardar" }
  ];
  assert.equal(isSinMonederoStep(steps[1]!), true);
  assert.equal(isSinMonederoStep(steps[0]!), false);
  assert.equal(sinMonederoEnd(steps, 1), 5);
  assert.equal(sinMonederoEnd([{ action: "click", label: "Permitir sin Monedero" }, { action: "checkpoint", label: "Guardar" }], 0), 0);
});

test("un override antiguo sin permitirId sigue siendo válido", () => {
  const override = { buscarId: "buscar", nuevoId: "nuevo", subsecuenteId: "subsecuente" };
  assert.equal(isSomFlowConfig(override), true);
  assert.equal(BUILTIN_SOM_FLOW.permitirId, "builtin:som-permitir");
});
