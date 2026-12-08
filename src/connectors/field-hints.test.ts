import assert from "node:assert/strict";
import { test } from "node:test";
import { fieldNameLabel, meaningful, suggestedKey } from "./field-hints";

test("«Requerido» y asteriscos no sirven como nombre del campo", () => {
  assert.equal(meaningful("Requerido"), "");
  assert.equal(meaningful(" * "), "");
  assert.equal(meaningful("Fecha de nacimiento"), "Fecha de nacimiento");
});

test("nombre legible desde ids reales de SOM_Plus", () => {
  assert.equal(fieldNameLabel("MainContent_txtAvisoFechaNacimiento"), "Aviso Fecha Nacimiento");
  assert.equal(fieldNameLabel("", "ctl00$MainContent$txtPermiteMDATelefonoConfirmar"), "Permite MDA Telefono Confirmar");
  assert.equal(fieldNameLabel("MainContent_ddlSexo"), "Sexo");
  assert.equal(fieldNameLabel("MainContent_txtEmail"), "Email");
});

test("sugiere el dato de Cronos por id aunque la etiqueta sea «Requerido»", () => {
  const signals = (id: string) => `Requerido #${id} [name="ctl00$MainContent$${id.replace("MainContent_", "")}"]`;
  assert.equal(suggestedKey(signals("MainContent_txtAvisoFechaNacimiento")), "fechaNacimiento");
  assert.equal(suggestedKey(signals("MainContent_txtPermiteMDATelefono")), "telefono");
  assert.equal(suggestedKey(signals("MainContent_txtPermiteMDATelefonoConfirmar")), "telefono");
  assert.equal(suggestedKey(signals("MainContent_ddlSexo")), "sexo");
  assert.equal(suggestedKey(signals("MainContent_txtPeea")), "notas");
  assert.equal(suggestedKey(signals("MainContent_txtAvisoApePaterno")), "apellidoPaterno");
  assert.equal(suggestedKey(signals("MainContent_ddlLugarNacPais")), null);
  assert.equal(suggestedKey(signals("MainContent_ddlTipoConsulta")), null);
});
