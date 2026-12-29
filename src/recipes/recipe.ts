import { sexGroup } from "./options";
import { isLearnableFieldKey } from "../connectors/field-keys";
import type { SelectorRef } from "../connectors/selectors";
import { RECIPE_VERSION, type Recipe, type RecipeStep, type StepCondition, type Transform, type TransformSpec } from "./types";

export const defaultTransform: Transform = {
  apply(value, spec) {
    if (spec.type === "uppercase") return String(value).toLocaleUpperCase("es-MX");
    if (spec.type === "sex-map") {
      const group = sexGroup(String(value));
      if (group === "female") return spec.female;
      if (group === "male") return spec.male;
      return spec.other;
    }
    if (spec.type === "phone-mx" || spec.type === "phone-10") return phoneMx(value);
    if (spec.type === "name-part") {
      const parts = String(value).trim().split(/\s+/);
      return spec.part === "first" ? (parts[0] ?? "") : parts.slice(1).join(" ");
    }
    const date = parseDate(value);
    if (!date) return "";
    const yyyy = String(date.getUTCFullYear());
    const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(date.getUTCDate()).padStart(2, "0");
    return spec.format === "YYYY-MM-DD" ? `${yyyy}-${mm}-${dd}` : `${dd}/${mm}/${yyyy}`;
  }
};

export function phoneMx(raw: unknown): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return "";
  // Si hay menos de 10 dígitos, también devuelve 52 seguido de los disponibles.
  return `52${digits.slice(-10)}`;
}

export function applyTransforms(value: unknown, specs: TransformSpec[] = [], transform: Transform = defaultTransform): unknown {
  return specs.reduce((current, spec) => transform.apply(current, spec), value);
}

export function conditionMatches(condition: StepCondition | undefined, payload: Record<string, unknown>): boolean {
  if (!condition) return true;
  const current = payload[condition.key];
  if (condition.operator === "exists") return current !== undefined && current !== null && current !== "";
  if (condition.operator === "sex") return sexGroup(String(current ?? "")) === condition.value;
  const equal = String(current ?? "") === String(condition.value ?? "");
  return condition.operator === "equals" ? equal : !equal;
}

export function isRecipe(value: unknown): value is Recipe {
  if (!record(value) || value.version !== RECIPE_VERSION || typeof value.id !== "string" || typeof value.name !== "string") return false;
  if (!record(value.portal) || typeof value.portal.origin !== "string" || typeof value.portal.path !== "string") return false;
  if (!Number.isFinite(value.timeoutMs) || Number(value.timeoutMs) < 100 || Number(value.timeoutMs) > 60_000) return false;
  if (value.autoSave !== undefined && typeof value.autoSave !== "boolean") return false;
  if (typeof value.isDefault !== "boolean" || typeof value.createdAt !== "number" || typeof value.updatedAt !== "number") return false;
  return Array.isArray(value.steps) && value.steps.length > 0 && value.steps.every(isStep) &&
    value.steps.every((step: RecipeStep, index: number) => step.skipTo === undefined ||
      value.steps.slice(index + 1).some((target: RecipeStep) => target.id === step.skipTo));
}

function isStep(value: unknown): boolean {
  if (!record(value) || typeof value.id !== "string" || !["click", "set", "checkpoint"].includes(String(value.action)) || typeof value.label !== "string") return false;
  if (value.skipTo !== undefined && (typeof value.skipTo !== "string" || !value.skipTo)) return false;
  if (!selectors(value.selectors) || (value.frameSelectors !== undefined && !selectors(value.frameSelectors))) return false;
  if (!record(value.page) || typeof value.page.origin !== "string" || typeof value.page.path !== "string") return false;
  if (value.action === "click" || value.action === "checkpoint") return value.source === undefined && value.widget === undefined;
  if (value.widget !== undefined && !(record(value.widget) && value.widget.type === "datepicker" && (value.widget.format === undefined || ["DD/MM/YYYY", "YYYY-MM-DD"].includes(String(value.widget.format))))) return false;
  if (!record(value.source) || !["patient", "fixed", "prompt", "skip"].includes(String(value.source.type))) return false;
  if (value.source.type === "patient" && !isLearnableFieldKey(value.source.key)) return false;
  if (value.source.type === "fixed" && !["string", "boolean"].includes(typeof value.source.value)) return false;
  if (value.transforms !== undefined && (!Array.isArray(value.transforms) || !value.transforms.every(isTransform))) return false;
  if (value.fallback !== undefined && typeof value.fallback !== "string") return false;
  if (value.askIfMissing !== undefined && typeof value.askIfMissing !== "boolean") return false;
  return value.condition === undefined || isCondition(value.condition);
}

function isTransform(value: unknown): boolean {
  if (!record(value) || !["date", "uppercase", "sex-map", "name-part", "phone-mx", "phone-10"].includes(String(value.type))) return false;
  if (value.type === "date") return ["YYYY-MM-DD", "DD/MM/YYYY"].includes(String(value.format));
  if (value.type === "name-part") return ["first", "rest"].includes(String(value.part));
  if (value.type === "sex-map") return [value.female, value.male, value.other].every((item) => typeof item === "string");
  return true;
}

function isCondition(value: unknown): boolean {
  if (!record(value) || !isLearnableFieldKey(value.key)) return false;
  if (value.operator === "sex") return value.value === "female" || value.value === "male";
  return ["equals", "not-equals", "exists"].includes(String(value.operator));
}

function selectors(value: unknown): value is SelectorRef[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) => record(item) && ["id", "name", "aria-label", "label", "text", "css"].includes(String(item.strategy)) && typeof item.value === "string" && item.value.length > 0);
}

function parseDate(value: unknown): Date | null {
  const iso = toIsoDate(value);
  if (!iso) return null;
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day));
}

/** AAAA-MM-DD (también con hora ISO) o DD/MM/AAAA → AAAA-MM-DD; null si no es una fecha válida. */
export function toIsoDate(value: unknown): string | null {
  const text = String(value ?? "").trim();
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  let parts: [number, number, number] | null = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
  if (!parts) {
    match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
    if (match) parts = [Number(match[3]), Number(match[2]), Number(match[1])];
  }
  if (!parts) return null;
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function record(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** SOM_Plus: Cronos no tiene motivo de consulta; el portal lo exige, así que siempre va «malestar». */
export const MOTIVO_CONSULTA = "malestar";

/**
 * ¿Se usa el calendario de este paso? Solo si el valor es de verdad una fecha. Un campo marcado
 * como calendario por error (p. ej. correo elegido del autocompletado del navegador) se llena normal.
 */
export function widgetApplies(step: RecipeStep): boolean {
  if (!step.widget || step.action !== "set") return false;
  const source = step.source;
  if (source?.type === "patient") return source.key === "fechaNacimiento";
  if (source?.type === "fixed") return toIsoDate(source.value) !== null;
  if (source?.type === "prompt") return /fecha|nac|date|cumple/i.test(step.label);
  return false;
}

function withoutWidget(step: RecipeStep): RecipeStep {
  const { widget: _widget, ...rest } = step;
  return rest;
}

export function withPortalDefaults(step: RecipeStep): RecipeStep {
  if (step.action !== "set" || widgetApplies(step)) return step;
  const signals = [step.label, ...step.selectors.map((selector) => selector.value)].join(" ");
  const plain = signals.normalize("NFD").replace(/\p{Diacritic}/gu, "");
  // El monedero lo captura el Flujo SOM (con su modal de validación), no el recorrido grabado.
  // Solo el campo del número: los teléfonos del modal «Permitir sin Monedero» (SMS) se siguen llenando.
  if (/monedero|\bmda\b/i.test(step.label) && !/tel|cel|confirm|sin\s*monedero/i.test(plain)) return { ...withoutWidget(step), source: { type: "skip" } };
  if (!/motivo/i.test(plain)) return step;
  return { ...withoutWidget(step), source: { type: "fixed", value: MOTIVO_CONSULTA } };
}
