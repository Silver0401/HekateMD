import type { LearnableFieldKey } from "../connectors/field-keys";
import type { SelectorRef } from "../connectors/selectors";

export const RECIPE_VERSION = 1 as const;

/** `checkpoint`: botón que el usuario pulsa a mano (Guardar por sección). HEKATE espera y sigue en la pantalla siguiente. */
export type RecipeAction = "click" | "set" | "checkpoint";

export type ValueSource =
  | { type: "patient"; key: LearnableFieldKey }
  | { type: "fixed"; value: string | boolean }
  | { type: "prompt" }
  /** Sin dato en Cronos: el campo se deja como esté, sin preguntar. */
  | { type: "skip" };

export type TransformSpec =
  | { type: "date"; format: "YYYY-MM-DD" | "DD/MM/YYYY" }
  | { type: "uppercase" }
  | { type: "sex-map"; female: string; male: string; other: string }
  | { type: "name-part"; part: "first" | "rest" };

export interface StepCondition {
  key: LearnableFieldKey;
  operator: "equals" | "not-equals" | "exists";
  value?: string | boolean;
}

export interface RecipeStep {
  id: string;
  action: RecipeAction;
  label: string;
  selectors: SelectorRef[];
  frameSelectors?: SelectorRef[];
  page: { origin: string; path: string; screen?: string };
  source?: ValueSource;
  transforms?: TransformSpec[];
  condition?: StepCondition;
  /** Campo que no acepta teclado: la fecha se elige en el calendario del portal (año → mes → día). */
  widget?: DateWidget;
}

export interface DateWidget {
  type: "datepicker";
  /** Formato que deja el calendario en el campo; sirve de respaldo si no se puede operar el calendario. */
  format?: "DD/MM/YYYY" | "YYYY-MM-DD";
}

export interface Recipe {
  version: typeof RECIPE_VERSION;
  id: string;
  name: string;
  portal: { origin: string; path: string };
  steps: RecipeStep[];
  timeoutMs: number;
  isDefault: boolean;
  /** Pulsar los botones de guardar del recorrido tras una cuenta regresiva cancelable. */
  autoSave?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface DraftRecipeStep extends Omit<RecipeStep, "source"> {
  recordedValue?: string | boolean;
  /** Botón con texto de guardar/enviar: siempre pausa, el usuario no puede automatizarlo. */
  forcedPause?: boolean;
  /** Tipo de control grabado (solo para sugerir la fuente en la revisión; no se guarda). */
  fieldKind?: "select" | "radio" | "checkbox" | "text";
}

export interface Transform {
  apply(value: unknown, spec: TransformSpec): unknown;
}
