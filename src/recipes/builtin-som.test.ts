import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILTIN_RECIPES, BUILTIN_SOM_FLOW, getBuiltinRecipe, isSomUrl } from "./builtin-som";
import { applyTransforms, conditionMatches, isRecipe } from "./recipe";
import { matchOption } from "./options";
import type { RecipeStep } from "./types";

const nuevo = getBuiltinRecipe(BUILTIN_SOM_FLOW.nuevoId)!;
const subsecuente = getBuiltinRecipe(BUILTIN_SOM_FLOW.subsecuenteId)!;
const buscar = getBuiltinRecipe(BUILTIN_SOM_FLOW.buscarId)!;
const permitir = getBuiltinRecipe(BUILTIN_SOM_FLOW.permitirId!)!;
const bySelector = (steps: readonly RecipeStep[], selector: string) => steps.find((step) => step.selectors.some((item) => item.value === selector));

test("los cuatro recorridos incluidos son válidos, sin pasos «No llenar» ni pausas", () => {
  assert.equal(BUILTIN_RECIPES.length, 4);
  for (const recipe of BUILTIN_RECIPES) {
    assert.ok(isRecipe(recipe), recipe.name);
    assert.ok(recipe.steps.every((step) => step.source?.type !== "skip" && step.action !== "checkpoint"), recipe.name);
    assert.equal(new Set(recipe.steps.map((step) => step.id)).size, recipe.steps.length);
  }
  assert.ok(buscar && nuevo && permitir && subsecuente);
});

test("buscar empieza directamente en Nombre y permitir sin MDA captura teléfono, envío y cierre", () => {
  assert.deepEqual(buscar.steps.map((step) => step.label), ["Nombre", "Apellido paterno", "Apellido materno", "Fecha de nacimiento", "Buscar"]);
  assert.equal(permitir.steps.length, 4);
  for (const selector of ["#MainContent_txtPermiteMDATelefono", "#MainContent_txtPermiteMDATelefonoConfirmar"]) {
    const step = bySelector(permitir.steps, selector)!;
    assert.deepEqual(step.source, { type: "patient", key: "telefono" });
    assert.deepEqual(step.transforms, [{ type: "phone-mx" }]);
    assert.equal(step.askIfMissing, true);
  }
  assert.equal(bySelector(permitir.steps, "#btnPermiteMDAEnviar")?.action, "click");
  assert.equal(bySelector(permitir.steps, "#MainContent_btnCerrarModalAlertaPermiteMDA")?.action, "click");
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
    assert.deepEqual(phone.transforms, [{ type: "phone-mx" }]);
    assert.equal(applyTransforms("+52 (81) 1234-5678", phone.transforms), "528112345678");
  }
});

test("subsecuente empieza en ConsultaMedica (el flujo lo salta) y busca el diagnóstico de Cronos", () => {
  assert.match(subsecuente.steps[0]!.label, /CONSULTA/);
  assert.deepEqual(bySelector(subsecuente.steps, "#MainContent_txtBuscaDiagnostico")?.source, { type: "patient", key: "diagnostico" });
  assert.equal(subsecuente.steps.filter((step) => step.selectors[0]?.value === "#MainContent_imgBuscarDiagnostico").length, 1);
});

test("Tipo de consulta subsecuente conserva el valor fijo y usa respaldo por texto", () => {
  const tipoConsulta = subsecuente.steps.find((step) => step.id === "som-subsecuente-01")!;
  const sinOpcionHabitual = [{ value: "0", text: "--Seleccione--" }, { value: "9", text: "PRIMERA VISITA" }];
  const conOpcionHabitual = [...sinOpcionHabitual, { value: "2", text: "OPCIÓN HABITUAL" }];

  assert.deepEqual(tipoConsulta.source, { type: "fixed", value: "2" });
  assert.equal(tipoConsulta.fallback, "PRIMERA VISITA");
  assert.equal(matchOption(sinOpcionHabitual, "2"), null);
  assert.equal(matchOption(sinOpcionHabitual, tipoConsulta.fallback!)?.text, "PRIMERA VISITA");
  assert.equal(matchOption(conOpcionHabitual, "2")?.value, "2");
});

test("subsecuente incluye los siete antecedentes de paciente nuevo antes de tipo de consulta", () => {
  const expected = nuevo.steps.filter((step) => /^som-nuevo-(2[0-6])$/.test(step.id));
  const actual = subsecuente.steps.slice(1, 8);
  const content = ({ id: _id, skipTo: _skipTo, ...step }: RecipeStep) => step;
  assert.equal(expected.length, 7);
  assert.deepEqual(actual.map(content), expected.map(content));
  assert.equal(subsecuente.steps[0]?.id, "som-subsecuente-00");
  assert.equal(subsecuente.steps[8]?.label, "Tipo de consulta");
  assert.equal(actual[0]?.skipTo, subsecuente.steps[8]?.id);
  assert.ok(subsecuente.steps.filter((step) => step.skipTo !== undefined).length === 1);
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
