import assert from "node:assert/strict";
import test from "node:test";
import { applyTransforms, conditionMatches, isRecipe, MOTIVO_CONSULTA, phoneMx, widgetApplies, withPortalDefaults } from "./recipe";
import { RECIPE_VERSION, type Recipe } from "./types";

const recipe: Recipe = {
  version: RECIPE_VERSION,
  id: "recipe-test",
  name: "Primera vez",
  portal: { origin: "http://localhost:3000", path: "/portal/workflow" },
  timeoutMs: 10_000,
  isDefault: true,
  createdAt: 1,
  updatedAt: 1,
  steps: [{
    id: "step-1",
    action: "set",
    label: "Nombre",
    selectors: [{ strategy: "id", value: "#name" }],
    page: { origin: "http://localhost:3000", path: "/portal/workflow" },
    source: { type: "patient", key: "nombre" }
  }]
};

test("valida el formato versionado y rechaza pasos sin fuente", () => {
  assert.equal(isRecipe(recipe), true);
  assert.equal(isRecipe({ ...recipe, version: 2 }), false);
  assert.equal(isRecipe({ ...recipe, steps: [{ ...recipe.steps[0], source: undefined }] }), false);
});

test("valida que skipTo sea un ID de un paso posterior", () => {
  const first = recipe.steps[0]!;
  const second = { ...first, id: "step-2" };
  const check = (steps: unknown[]) => isRecipe({ ...recipe, steps });
  assert.equal(check([{ ...first, skipTo: "step-2" }, second]), true);
  for (const skipTo of ["", "missing", "step-1", 2, null]) {
    assert.equal(check([{ ...first, skipTo }, second]), false);
  }
  assert.equal(check([first, { ...second, skipTo: "step-1" }]), false);
});

test("aplica fecha, mayúsculas, sexo y separación de nombre declarativamente", () => {
  assert.equal(applyTransforms("1990-01-02", [{ type: "date", format: "DD/MM/YYYY" }]), "02/01/1990");
  assert.equal(applyTransforms("clínica norte", [{ type: "uppercase" }]), "CLÍNICA NORTE");
  assert.equal(applyTransforms("F", [{ type: "sex-map", female: "female", male: "male", other: "other" }]), "female");
  assert.equal(applyTransforms("Ada Prueba Local", [{ type: "name-part", part: "rest" }]), "Prueba Local");
});

test("normaliza teléfonos mexicanos con prefijo 52", () => {
  assert.equal(phoneMx("+52 (81) 1234-5678"), "528112345678");
  assert.equal(phoneMx("8112345678"), "528112345678");
  assert.equal(phoneMx("5218112345678"), "528112345678");
  assert.equal(phoneMx(""), "");
  assert.equal(applyTransforms("8112345678", [{ type: "phone-10" }]), "528112345678");
});

test("evalúa condiciones opcionales contra el paciente", () => {
  const payload = { sexo: "F", telefono: "5550001122" };
  assert.equal(conditionMatches({ key: "sexo", operator: "equals", value: "F" }, payload), true);
  assert.equal(conditionMatches({ key: "sexo", operator: "not-equals", value: "M" }, payload), true);
  assert.equal(conditionMatches({ key: "telefono", operator: "exists" }, payload), true);
  assert.equal(conditionMatches({ key: "correo", operator: "exists" }, payload), false);
});

test("la receta persistida no contiene el valor temporal de grabación", () => {
  assert.doesNotMatch(JSON.stringify(recipe), /Paciente Temporal/);
});

test("recorrido con guardado automático y ranura sin llenar es válido", async () => {
  const { isRecipe } = await import("./recipe");
  const base = {
    version: 1, id: "r", name: "n", portal: { origin: "http://10.0.1.140", path: "/x" }, timeoutMs: 15000, isDefault: true, createdAt: 1, updatedAt: 1,
    steps: [
      { id: "a", action: "set", label: "Motivo", selectors: [{ strategy: "id", value: "#m" }], page: { origin: "http://10.0.1.140", path: "/x" }, source: { type: "skip" } },
      { id: "b", action: "checkpoint", label: "Guardar", selectors: [{ strategy: "id", value: "#g" }], page: { origin: "http://10.0.1.140", path: "/x" } }
    ]
  };
  assert.equal(isRecipe({ ...base, autoSave: true }), true);
  assert.equal(isRecipe({ ...base, autoSave: "sí" }), false);
});

test("motivo de consulta siempre va como «malestar» (Cronos no lo tiene)", () => {
  const base = { id: "m", action: "set" as const, selectors: [{ strategy: "id" as const, value: "#MainContent_txtMotivo" }], page: { origin: "http://10.0.1.140", path: "/x" } };
  const motivo = withPortalDefaults({ ...base, label: "Motivo de consulta", source: { type: "skip" } });
  assert.deepEqual(motivo.source, { type: "fixed", value: MOTIVO_CONSULTA });
  const porId = withPortalDefaults({ ...base, label: "Campo", source: { type: "prompt" } });
  assert.deepEqual(porId.source, { type: "fixed", value: "malestar" });
  const otro = withPortalDefaults({ ...base, label: "Padecimiento actual", selectors: [{ strategy: "id", value: "#txtPadecimiento" }], source: { type: "skip" } });
  assert.deepEqual(otro.source, { type: "skip" });
});

test("monedero: el campo del número lo maneja el Flujo SOM; los teléfonos del SMS no se tocan", () => {
  const page = { origin: "http://10.0.1.140", path: "/x" };
  const monedero = withPortalDefaults({ id: "a", action: "set", label: "Monedero del Ahorro", selectors: [{ strategy: "id", value: "#MainContent_txtMonedero" }], page, source: { type: "patient", key: "monedero" } });
  assert.deepEqual(monedero.source, { type: "skip" });
  const celular = withPortalDefaults({ id: "b", action: "set", label: "Teléfono celular", selectors: [{ strategy: "id", value: "#pnlSinMonedero_txtCelular" }], page, source: { type: "patient", key: "telefono" } });
  assert.deepEqual(celular.source, { type: "patient", key: "telefono" });
  const confirma = withPortalDefaults({ id: "c", action: "set", label: "Confirmar celular (Monedero)", selectors: [{ strategy: "id", value: "#txtConfirma" }], page, source: { type: "patient", key: "telefono" } });
  assert.deepEqual(confirma.source, { type: "patient", key: "telefono" });
});

test("calendario solo si el valor es fecha: un correo marcado por error se llena normal", () => {
  const page = { origin: "http://10.0.1.140", path: "/x" };
  const widget = { type: "datepicker" as const, format: "DD/MM/YYYY" as const };
  const base = { id: "w", action: "set" as const, selectors: [{ strategy: "id" as const, value: "#txtCorreo" }], page, widget };
  assert.equal(widgetApplies({ ...base, label: "Correo electrónico", source: { type: "fixed", value: "sincorreo@sincorreo" } }), false);
  assert.equal(widgetApplies({ ...base, label: "Teléfono", source: { type: "patient", key: "telefono" } }), false);
  assert.equal(widgetApplies({ ...base, label: "Fecha de nacimiento", source: { type: "patient", key: "fechaNacimiento" } }), true);
  assert.equal(widgetApplies({ ...base, label: "Fecha", source: { type: "fixed", value: "15/01/1990" } }), true);
  const { widget: _w, ...plain } = base;
  assert.equal(widgetApplies({ ...plain, label: "Fecha de nacimiento", source: { type: "patient", key: "fechaNacimiento" } }), false);
});
