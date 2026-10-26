import type { LearnedConnector, LearnedField } from "./learned-store";
import { resolveFrame, resolveSelector } from "./selectors";
import type { ConnectorResult, FieldFillResult } from "./types";

type FormField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export interface UndoEntry {
  field: FormField;
  value: string;
  checked?: boolean;
}

export interface LearnedFillOutcome extends ConnectorResult {
  undo: UndoEntry[];
}

export function fillLearnedConnector(connector: LearnedConnector, payload: Record<string, unknown>): LearnedFillOutcome {
  const fields: FieldFillResult[] = [];
  const undo: UndoEntry[] = [];

  for (const mapping of connector.fields) {
    const rawValue = payload[mapping.key];
    if (rawValue === undefined || rawValue === null) {
      fields.push({ key: mapping.key, status: "invalid-value" });
      continue;
    }
    fields.push(fillField(mapping, rawValue, undo));
  }

  return { fieldsFilled: fields.filter((field) => field.status === "filled").length, fields, undo };
}

export function restoreFields(entries: UndoEntry[]): void {
  for (const entry of [...entries].reverse()) {
    if (entry.checked === undefined) setNativeValue(entry.field, entry.value);
    else setNativeChecked(entry.field as HTMLInputElement, entry.checked);
    dispatchEvents(entry.field);
  }
}

function fillField(mapping: LearnedField, rawValue: unknown, undo: UndoEntry[]): FieldFillResult {
  const root = resolveRoot(mapping);
  const field = root ? resolveSelector(mapping.selectors, root) : null;
  if (!field || !matchesLearnedType(field, mapping.type)) return { key: mapping.key, status: "not-found" };

  if (mapping.type === "radio") {
    if (!isPrimitive(rawValue)) return { key: mapping.key, status: "invalid-value" };
    const radio = findRadio(field as HTMLInputElement, String(rawValue), root!);
    if (!radio) return { key: mapping.key, status: "invalid-value" };
    const group = radio.name ? Array.from(root!.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${escapeAttribute(radio.name)}"]`)) : [radio];
    for (const item of group) undo.push({ field: item, value: item.value, checked: item.checked });
    setNativeChecked(radio, true);
    dispatchEvents(radio);
    return { key: mapping.key, status: "filled" };
  }

  if (mapping.type === "checkbox") {
    const checked = parseBoolean(rawValue);
    if (checked === null) return { key: mapping.key, status: "invalid-value" };
    const checkbox = field as HTMLInputElement;
    undo.push({ field: checkbox, value: checkbox.value, checked: checkbox.checked });
    setNativeChecked(checkbox, checked);
    dispatchEvents(checkbox);
    return { key: mapping.key, status: "filled" };
  }

  if (!isPrimitive(rawValue)) return { key: mapping.key, status: "invalid-value" };
  const value = String(rawValue);
  if (mapping.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { key: mapping.key, status: "invalid-value" };

  let nextValue = value;
  if (field.tagName === "SELECT") {
    const select = field as HTMLSelectElement;
    const option = Array.from(select.options).find((item) => item.value === value || normalize(item.text) === normalize(value));
    if (!option) return { key: mapping.key, status: "invalid-value" };
    nextValue = option.value;
  }

  undo.push({ field, value: field.value });
  setNativeValue(field, nextValue);
  dispatchEvents(field);
  return { key: mapping.key, status: field.value === nextValue ? "filled" : "invalid-value" };
}

function resolveRoot(mapping: LearnedField): Document | null {
  if (!mapping.frameSelectors) return document;
  try {
    return resolveFrame(mapping.frameSelectors)?.contentDocument ?? null;
  } catch {
    return null;
  }
}

function matchesLearnedType(field: FormField, type: LearnedField["type"]): boolean {
  if (type === "select") return field.tagName === "SELECT";
  if (type === "textarea") return field.tagName === "TEXTAREA";
  if (field.tagName !== "INPUT") return false;
  if (type === "radio" || type === "checkbox" || type === "date") return (field as HTMLInputElement).type === type;
  return !["radio", "checkbox"].includes((field as HTMLInputElement).type);
}

function findRadio(field: HTMLInputElement, value: string, root: Document): HTMLInputElement | null {
  const radios = field.name ? Array.from(root.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${escapeAttribute(field.name)}"]`)) : [field];
  return radios.find((radio) => radio.value === value || normalize(radio.labels?.[0]?.textContent ?? "") === normalize(value)) ?? null;
}

function parseBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true") return true;
  if (value === 0 || value === "0" || value === "false") return false;
  return null;
}

function isPrimitive(value: unknown): value is string | number | boolean {
  return ["string", "number", "boolean"].includes(typeof value);
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function escapeAttribute(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

export function setNativeValue(field: FormField, value: string): void {
  const view = field.ownerDocument.defaultView!;
  const prototype = field.tagName === "INPUT" ? view.HTMLInputElement.prototype : field.tagName === "SELECT" ? view.HTMLSelectElement.prototype : view.HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, value);
}

export function setNativeChecked(field: HTMLInputElement, value: boolean): void {
  const prototype = field.ownerDocument.defaultView!.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "checked")?.set?.call(field, value);
}

export function dispatchEvents(field: HTMLElement): void {
  const view = field.ownerDocument.defaultView!;
  field.dispatchEvent(new view.Event("input", { bubbles: true }));
  field.dispatchEvent(new view.Event("change", { bubbles: true }));
  field.dispatchEvent(new view.FocusEvent("blur", { bubbles: true }));
}
