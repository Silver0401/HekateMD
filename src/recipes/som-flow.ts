/**
 * Flujo SOM_Plus: un recorrido «Buscar» y, según la tarjeta del paciente en los
 * resultados, uno de dos recorridos:
 *  - tarjeta sin avisos (tiene Monedero del Ahorro) → ConsultaMedica → «Subsecuente»
 *  - no aparece → «Paciente nuevo» con la fecha real de Cronos
 *  - solo «Es necesario registrar… Monedero» → «Paciente nuevo»; la fecha la decide el usuario
 *  - «Permitir sin MDA» → modal de teléfono → Consulta Médica → «Subsecuente»
 * Las decisiones son funciones puras para poder probarlas sin DOM.
 */

import { BUILTIN_SOM_FLOW } from "./builtin-som";

export interface SomFlowConfig {
  buscarId: string;
  nuevoId: string;
  subsecuenteId: string;
  permitirId?: string;
}

/**
 * Desde 0.5.0 el flujo usa los recorridos incluidos (`BUILTIN_SOM_FLOW`). Esta clave solo la
 * escriben pruebas o desarrollo para apuntar a otros recorridos; la vieja «flow:som» (recorridos
 * grabados a mano en 0.4.x) se ignora a propósito.
 */
export const SOM_FLOW_KEY = "flow:som:override";
export const SOM_FLOW_ID = "flow:som";

export type FlowStage = "buscar" | "nuevo" | "permitir" | "subsecuente";

export interface CardInfo {
  text: string;
  /** Hay enlace/botón «Permitir sin MDA». */
  permit: boolean;
  /** Hay aviso «Es necesario registrar… Monedero del Ahorro». */
  mda: boolean;
}

export type CardKind = "existing" | "permit" | "forced";

export type SearchDecision =
  | { kind: CardKind; index: number }
  | { kind: "new" }
  /** Varias tarjetas posibles o resultados que no coinciden: decide el usuario. */
  | { kind: "ask"; indexes: number[] };

export function normalizeSom(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9/\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function nameTokens(payload: Record<string, unknown>): string[] {
  return [payload.nombre, payload.apellidoPaterno, payload.apellidoMaterno]
    .flatMap((part) => normalizeSom(part).split(" "))
    .filter(Boolean);
}

/** Todas las palabras de nombre + apellidos aparecen como palabras en el texto. */
export function textHasName(text: string, tokens: string[]): boolean {
  if (!tokens.length) return false;
  const words = new Set(normalizeSom(text).split(" "));
  return tokens.every((token) => words.has(token));
}

/** true/false si la tarjeta muestra alguna fecha; null si no muestra ninguna. */
export function textDateMatches(text: string, isoDate: unknown): boolean | null {
  const dates = Array.from(String(text).matchAll(/\b(\d{1,4})[/-](\d{1,2})[/-](\d{1,4})\b/g));
  if (!dates.length) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate ?? ""));
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return dates.some(([, a, b, c]) => {
    const [x, y, z] = [Number(a), Number(b), Number(c)];
    return (z === year && y === month && x === day) || (x === year && y === month && z === day);
  });
}

export function classifyCard(card: CardInfo): CardKind {
  if (card.permit) return "permit";
  if (card.mda) return "forced";
  return "existing";
}

export const MDA_PATTERN = /NECESARIO REGISTRAR|MONEDERO DEL AHORRO/;
export const PERMIT_PATTERN = /PERMITIR SIN (MDA|MONEDERO)/;
export const NOT_FOUND_PATTERN = /NO SE ENCONTR|SIN RESULTADOS|NO EXISTE|NO HAY (PACIENTES|REGISTROS|RESULTADOS)|0 REGISTROS/;

/**
 * `cards`: tarjetas visibles de resultados (todas, coincidan o no).
 * `notFound`: la página muestra un aviso de «no se encontró».
 * Devuelve null si todavía no hay nada que decidir (la página sigue cargando).
 */
export function decideSearch(cards: CardInfo[], payload: Record<string, unknown>, notFound: boolean): SearchDecision | null {
  const tokens = nameTokens(payload);
  const matches = cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => textHasName(card.text, tokens) && textDateMatches(card.text, payload.fechaNacimiento) !== false);
  if (matches.length === 1) {
    const { card, index } = matches[0]!;
    return { kind: classifyCard(card), index };
  }
  if (matches.length > 1) return { kind: "ask", indexes: matches.map(({ index }) => index) };
  // Ninguna tarjeta coincide: nunca registrar a ciegas si SOM mostró otros resultados.
  if (cards.length) return { kind: "ask", indexes: cards.map((_, index) => index) };
  return notFound ? { kind: "new" } : null;
}

export function isSomFlowConfig(value: unknown): value is SomFlowConfig {
  if (typeof value !== "object" || value === null) return false;
  const config = value as Record<string, unknown>;
  return ["buscarId", "nuevoId", "subsecuenteId"].every((key) => typeof config[key] === "string" && (config[key] as string).length > 0)
    && (config.permitirId === undefined || (typeof config.permitirId === "string" && config.permitirId.length > 0));
}

export async function getSomFlow(): Promise<SomFlowConfig> {
  const value = (await chrome.storage.local.get(SOM_FLOW_KEY))[SOM_FLOW_KEY];
  return isSomFlowConfig(value) ? { ...BUILTIN_SOM_FLOW, ...value } : BUILTIN_SOM_FLOW;
}

export async function setSomFlow(config: SomFlowConfig | null): Promise<void> {
  if (config === null) await chrome.storage.local.remove(SOM_FLOW_KEY);
  else await chrome.storage.local.set({ [SOM_FLOW_KEY]: config });
}

/* ---------- Monedero del Ahorro en Identificación ---------- */

const MONEDERO_REJECTED = /\b(no|sin)\b.{0,30}\bvalid|invalid|no coincide|no corresponde|no existe|no encontr|rechaz|incorrect|error|no se pudo|ya (esta|se encuentra) (asignad|registrad|ligad)/;

/** Respuesta del modal de SOM al capturar el monedero: «válido» → ok; cualquier otra cosa → rechazado. */
export function monederoResult(text: string): "ok" | "rejected" {
  const value = normalizeSom(text).toLowerCase();
  if (MONEDERO_REJECTED.test(value)) return "rejected";
  return /\bvalid[oa]\b/.test(value) ? "ok" : "rejected";
}

interface StepLike {
  action: string;
  label: string;
}

/** Clic grabado en «Permitir sin Monedero» (abre el modal del SMS). */
export function isSinMonederoStep(step: StepLike): boolean {
  return step.action !== "set" && /permitir sin monedero/.test(normalizeSom(step.label).toLowerCase());
}

/**
 * Último paso del tramo «Permitir sin Monedero» → teléfono ×2 → Enviar → Salir.
 * Con monedero válido EchoMD salta ese tramo completo. Si no encuentra «Salir»
 * en los pasos siguientes, solo salta el clic en el enlace.
 */
export function sinMonederoEnd(steps: StepLike[], start: number): number {
  for (let index = start + 1; index < steps.length && index <= start + 8; index += 1) {
    const step = steps[index]!;
    if (step.action !== "set" && normalizeSom(step.label).toLowerCase() === "salir") return index;
    if (/guardar/.test(normalizeSom(step.label).toLowerCase())) break;
  }
  return start;
}
