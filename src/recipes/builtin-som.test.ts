import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILTIN_RECIPES, BUILTIN_SOM_FLOW, getBuiltinRecipe, isSomUrl } from "./builtin-som";
import { applyTransforms, conditionMatches, isRecipe } from "./recipe";
import { matchOption } from "./options";
import type { RecipeStep } from "./types";

const nuevo = getBuiltinRecipe(BUILTIN_SOM_FLOW.nuevoId)!;
const subsecuente = getBuiltinRecipe(BUILTIN_SOM_FLOW.subsecuenteId)!;
const buscar = getBuiltinRecipe(BUILTIN_SOM_FLOW.buscarId)!;
const bySelector = (steps: readonly RecipeStep[], selector: string) => steps.find((step) => step.selectors.some((item) => item.value === selector));

test("los tres recorridos incluidos son válidos, sin pasos «No llenar» ni pausas", () => {
  assert.equal(BUILTIN_RECIPES.length, 3);
  for (const recipe of BUILTIN_RECIPES) {
    assert.ok(isRecipe(recipe), recipe.name);
    assert.ok(recipe.steps.every((step) => step.source?.type !== "skip" && step.action !== "checkpoint"), recipe.name);
    assert.equal(new Set(recipe.steps.map((step) => step.id)).size, recipe.steps.length);
  }
  assert.ok(buscar && nuevo && subsecuente);
});

test("paciente nuevo: datos de Cronos, gineco solo mujer, pulsos y fin antes de medicamentos", () => {
  assert.deepEqual(bySelector(nuevo.steps, "#MainContent_ddlSexo")?.source, { type: "patient", key: "sexo" });
  const civil = bySelector(nuevo.steps, "#MainContent_ddlEstadoCivil")!;
  assert.deepEqual(civil.source, { type: "patient", key: "estadoCivil" });
  assert.equal(civil.fallback, "Desconocido");
  assert.equal(bySelector(nuevo.steps, "#MainContent_txtAvisoFechaNacimiento")?.widget?.type, "datepicker");
  assert.deepEqual(bySelector(nuevo.steps, "#MainContent_txtPeea")?.source, { type: "patient", key: "notas" });
  assert.deepEqual(bySelector(nuevo.steps, "#MainContent_txtMotivoConsulta")?.source, { type: "fixed", value: "malestar" });

  const gineco = bySelector(nuevo.steps, "#MainContent_cbxGinecoObstetricos")!;
  for (const sexo of ["Fem", "Femenino", "FEMENINO"]) assert.equal(conditionMatches(gineco.condition, { sexo }), true, sexo);
  for (const sexo of ["Masc", "Masculino", ""]) assert.equal(conditionMatches(gineco.condition, { sexo }), false, sexo);

  for (const recipe of [nuevo, subsecuente]) {
    assert.ok(bySelector(recipe.steps, "#chkMiembrosPPresentesSuperiores"), `${recipe.name}: pulsos superiores`);
    assert.ok(bySelector(recipe.steps, "#chkMiembrosPPresentesInferiores"), `${recipe.name}: pulsos inferiores`);
    assert.equal(bySelector(recipe.steps, "#MainContent_imgAgregarMedicamento"), undefined, `${recipe.name}: no entra a medicamentos`);
  }
  assert.equal(nuevo.steps.at(-1)?.label, "Continuar sin membresía");

  for (const selector of ["#MainContent_txtPermiteMDATelefono", "#MainContent_txtPermiteMDATelefonoConfirmar"]) {
    const phone = bySelector(nuevo.steps, selector)!;
    assert.deepEqual(phone.source, { type: "patient", key: "telefono" });
    assert.equal(phone.askIfMissing, true);
    assert.equal(applyTransforms("+52 (81) 1234-5678", phone.transforms), "8112345678");
  }
});

test("subsecuente empieza en ConsultaMedica (el flujo lo salta) y busca el diagnóstico de Cronos", () => {
  assert.match(subsecuente.steps[0]!.label, /CONSULTA/);
  assert.deepEqual(bySelector(subsecuente.steps, "#MainContent_txtBuscaDiagnostico")?.source, { type: "patient", key: "diagnostico" });
  assert.equal(subsecuente.steps.filter((step) => step.selectors[0]?.value === "#MainContent_imgBuscarDiagnostico").length, 1);
});

test("estado civil de Cronos contra las opciones del SOM", () => {
  const som = ["Casado", "Desconocido", "Divorciado", "Soltero", "Viudo"].map((text, index) => ({ value: String(index + 1), text }));
  assert.equal(matchOption(som, "Soltera")?.text, "Soltero");
  assert.equal(matchOption(som, "Casada")?.text, "Casado");
  assert.equal(matchOption(som, "Viuda")?.text, "Viudo");
  assert.equal(matchOption(som, "Divorciada")?.text, "Divorciado");
  assert.equal(matchOption(som, "Soltero")?.text, "Soltero");
  assert.equal(matchOption(som, "No Aplica"), null);
});

test("SOM en cualquier sucursal", () => {
  assert.equal(isSomUrl(new URL("http://10.0.1.140/SOM_Plus/Paginas/Pacientes.aspx")), true);
  assert.equal(isSomUrl(new URL("http://192.168.5.20/som_plus/Inicio.aspx")), true);
  assert.equal(isSomUrl(new URL("http://10.0.1.140/Otro/SOM_Plus")), false);
});
