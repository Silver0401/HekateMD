import assert from "node:assert/strict";
import { test } from "node:test";
import { matchOption } from "./options";
import { applyTransforms } from "./recipe";

const som = [{ value: "", text: "Seleccione" }, { value: "H", text: "Hombre" }, { value: "M", text: "Mujer" }];

test("combo de sexo: equivalencias Cronos → portal sin configuración", () => {
  assert.equal(matchOption(som, "Femenino")?.value, "M");
  assert.equal(matchOption(som, "Masculino")?.value, "H");
  assert.equal(matchOption(som, "Fem")?.value, "M");
  assert.equal(matchOption(som, "Masc")?.value, "H");
  assert.equal(matchOption(som, "Intersexual"), null);
});

test("combo: valor y texto exactos tienen prioridad", () => {
  assert.equal(matchOption(som, "M")?.text, "Mujer");
  assert.equal(matchOption(som, "hombre")?.value, "H");
  const fm = [{ value: "F", text: "Femenino" }, { value: "M", text: "Masculino" }];
  assert.equal(matchOption(fm, "Masculino")?.value, "M");
  assert.equal(matchOption(fm, "Fem")?.value, "F");
});

test("sex-map reconoce Masc/Fem de Cronos", () => {
  const spec = [{ type: "sex-map" as const, female: "M", male: "H", other: "" }];
  assert.equal(applyTransforms("Masc", spec), "H");
  assert.equal(applyTransforms("Fem", spec), "M");
  assert.equal(applyTransforms("Femenino", spec), "M");
  assert.equal(applyTransforms("Masculino", spec), "H");
  assert.equal(applyTransforms("Intersexual", spec), "");
});

test("estado civil de Cronos contra opciones con (a) y prefijos", () => {
  const civil = [{ value: "", text: "Seleccione" }, { value: "S", text: "Soltero(a)" }, { value: "C", text: "Casado(a)" }, { value: "U", text: "Unión libre" }, { value: "V", text: "Viudo/a" }];
  assert.equal(matchOption(civil, "Soltero")?.value, "S");
  assert.equal(matchOption(civil, "Casado")?.value, "C");
  assert.equal(matchOption(civil, "Viudo")?.value, "V");
  assert.equal(matchOption(civil, "Union")?.value, "U");
  assert.equal(matchOption(civil, "Divorciado"), null);
  assert.equal(matchOption(civil, "No Aplica"), null);
});
