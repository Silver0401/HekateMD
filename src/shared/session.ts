import type { FieldFillResult } from "../connectors/types";
import type { DraftRecipeStep, Recipe } from "../recipes/types";

/**
 * Estado de grabación/reproducción por pestaña. Vive en `chrome.storage.session`
 * (memoria del navegador, nunca disco) para sobrevivir recargas del portal y
 * reinicios del service worker. La reproducción NO guarda datos del paciente:
 * el payload se pide a la vista clínica abierta en cada pantalla.
 */
export type ReviewState = "direct" | "derived" | "missing";

export interface ReplayState {
  recipeId: string;
  next: number;
  patientId: string;
  /** Resultado por id de paso: solo etiquetas de campo, sin valores. */
  review: Record<string, { label: string; state: ReviewState }>;
  fields: Record<string, FieldFillResult>;
  startedAt: number;
}

export interface RecordingState {
  steps: DraftRecipeStep[];
  startedAt: number;
}

export interface HelloResponse {
  recording?: { count: number };
  replay?: { recipe: Recipe; state: ReplayState; payload: Record<string, unknown> };
  replayBlocked?: { message: string };
}

export type SegmentStatus = "checkpoint" | "done" | "navigating" | "aborted";

export interface SegmentResult {
  ok: boolean;
  status?: SegmentStatus;
  fieldsFilled?: number;
  fields?: FieldFillResult[];
  transactionId?: string;
  message?: string;
}

export const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
export const recordingKey = (tabId: number) => `recording:${tabId}`;
export const replayKey = (tabId: number) => `replay:${tabId}`;
