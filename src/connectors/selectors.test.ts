import assert from "node:assert/strict";
import test from "node:test";
import { selectorCandidates } from "./selectors";

test("ordena selectores robustos por id, name, aria-label, label y CSS", () => {
  assert.deepEqual(
    selectorCandidates({ id: "fecha paciente", name: "birthDate", ariaLabel: "Fecha", label: "Nacimiento", css: "form > input:nth-of-type(2)" }),
    [
      { strategy: "id", value: "#fecha\\20 paciente" },
      { strategy: "name", value: '[name="birthDate"]' },
      { strategy: "aria-label", value: "Fecha" },
      { strategy: "label", value: "Nacimiento" },
      { strategy: "css", value: "form > input:nth-of-type(2)" }
    ]
  );
});

test("escapa valores especiales en id y name", () => {
  const selectors = selectorCandidates({ id: "1:curp", name: 'patient"name' });
  assert.equal(selectors[0]?.value, "#\\31 \\3a curp");
  assert.equal(selectors[1]?.value, '[name="patient\\"name"]');
});

test("usa texto visible antes de la ruta CSS para acciones", () => {
  assert.deepEqual(selectorCandidates({ text: "Siguiente", css: "main > button" }), [
    { strategy: "text", value: "Siguiente" },
    { strategy: "css", value: "main > button" }
  ]);
});
