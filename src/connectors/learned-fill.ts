import type { LearnedConnector, LearnedField } from "./learned-store";
import { resolveSelector } from "./selectors";

export function fillLearnedConnector(connector: LearnedConnector, payload: Record<string, unknown>): { fieldsFilled: number } {
  let fieldsFilled = 0;
  for (const mapping of connector.fields) {
    const value = payload[mapping.key];
    if (value === undefined || value === null) continue;
    fillField(mapping, value);
    fieldsFilled += 1;
  }
  if (fieldsFilled === 0) throw new Error("El payload no contiene ninguna clave aprendida por este conector.");
  return { fieldsFilled };
}

function fillField(mapping: LearnedField, rawValue: unknown): void {
  const field = resolveSelector(mapping.selectors);
  if (!field) throw new Error(`No se encontró el campo aprendido para ${mapping.key}.`);

  if (mapping.type === "radio") {
    const radio = findRadio(field as HTMLInputElement, String(rawValue));
    if (!radio) throw new Error(`No existe una opción compatible para ${mapping.key}.`);
    radio.checked = true;
    dispatchEvents(radio);
    return;
  }

  if (mapping.type === "checkbox") {
    (field as HTMLInputElement).checked = Boolean(rawValue);
    dispatchEvents(field);
    return;
  }

  const value = String(rawValue);
  if (field instanceof HTMLSelectElement) {
    const option = Array.from(field.options).find((item) => item.value === value || item.text.trim().toLocaleLowerCase() === value.trim().toLocaleLowerCase());
    if (!option) throw new Error(`No existe una opción compatible para ${mapping.key}.`);
    setNativeValue(field, option.value);
  } else {
    setNativeValue(field, value);
  }
  dispatchEvents(field);
}

function findRadio(field: HTMLInputElement, value: string): HTMLInputElement | null {
  if (!field.name) return field.value === value ? field : null;
  return Array.from(document.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${field.name.replaceAll('"', '\\"')}"]`))
    .find((radio) => radio.value === value || radio.labels?.[0]?.textContent?.trim().toLocaleLowerCase() === value.trim().toLocaleLowerCase()) ?? null;
}

function setNativeValue(field: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string): void {
  const prototype = field instanceof HTMLInputElement ? HTMLInputElement.prototype : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, value);
}

function dispatchEvents(field: HTMLElement): void {
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  field.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
}
