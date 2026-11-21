import { randomId } from "../shared/random-id";
import { getConnector } from "../connectors/registry";
import { fillLearnedConnector, restoreFields, type LearnedFillOutcome } from "../connectors/learned-fill";
import { connectorMatchesUrl, type LearnedConnector } from "../connectors/learned-store";
import { captureFormStructure } from "./diagnostics";
import { startLearning } from "./learner";
import { startRecording } from "./recorder";
import { replayRecipe } from "./replay";
import { isRecipe } from "../recipes/recipe";
import type { Recipe } from "../recipes/types";

interface FillMessage {
  type: "connector:fill";
  target: string;
  payload: Record<string, unknown>;
  connector?: LearnedConnector;
}

interface LearnMessage {
  type: "learner:start";
}

interface DiagnosticMessage {
  type: "diagnostic:capture";
}

interface UndoMessage {
  type: "connector:undo";
  transactionId: string;
}

interface RecordMessage {
  type: "recipe:record";
}

interface ReplayMessage {
  type: "recipe:replay";
  recipe: Recipe;
  payload: Record<string, unknown>;
}

declare global {
  interface Window {
    __hekateContentReady?: boolean;
  }
}

if (!window.__hekateContentReady) {
  window.__hekateContentReady = true;
  let lastUndo: { transactionId: string; entries: LearnedFillOutcome["undo"] } | null = null;

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return false;

    if (isLearnMessage(message)) {
      sendResponse(startLearning());
      return false;
    }
    if (isRecordMessage(message)) {
      sendResponse(startRecording());
      return false;
    }
    if (isDiagnosticMessage(message)) {
      sendResponse({ ok: true, structure: captureFormStructure() });
      return false;
    }
    if (isUndoMessage(message)) {
      if (!lastUndo || lastUndo.transactionId !== message.transactionId) {
        sendResponse({ ok: false, message: "Ya no hay cambios disponibles para deshacer." });
        return false;
      }
      restoreFields(lastUndo.entries);
      lastUndo = null;
      sendResponse({ ok: true });
      return false;
    }
    if (isReplayMessage(message)) {
      void replayRecipe(message.recipe, message.payload).then(({ undo, ...result }) => {
        const transactionId = randomId();
        lastUndo = { transactionId, entries: undo };
        sendResponse({ ok: true, ...result, transactionId });
      }).catch((error) => sendResponse({ ok: false, message: error instanceof Error ? error.message : "La reproducción falló." }));
      return true;
    }
    if (!isFillMessage(message)) return false;

    try {
      if (message.connector) {
        if (!connectorMatchesUrl(message.connector, new URL(window.location.href))) throw new Error("El conector aprendido no corresponde a esta ruta.");
        const { undo, ...result } = fillLearnedConnector(message.connector, message.payload);
        const transactionId = randomId();
        lastUndo = { transactionId, entries: undo };
        sendResponse({ ok: true, ...result, transactionId });
        return false;
      }
      const connector = getConnector(message.target, new URL(window.location.href));
      if (!connector) throw new Error("No existe un conector compatible con esta página.");
      if (!connector.validate(message.payload)) throw new Error("El payload no cumple el contrato del conector.");
      sendResponse({ ok: true, ...connector.fill(message.payload) });
    } catch (error) {
      sendResponse({ ok: false, message: error instanceof Error ? error.message : "El conector falló." });
    }
    return false;
  });
}

function isFillMessage(value: unknown): value is FillMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<FillMessage>;
  return message.type === "connector:fill" && typeof message.target === "string" && typeof message.payload === "object" && message.payload !== null;
}

function isLearnMessage(value: unknown): value is LearnMessage {
  return typeof value === "object" && value !== null && (value as Partial<LearnMessage>).type === "learner:start";
}

function isUndoMessage(value: unknown): value is UndoMessage {
  return typeof value === "object" && value !== null && (value as Partial<UndoMessage>).type === "connector:undo" && typeof (value as Partial<UndoMessage>).transactionId === "string";
}

function isDiagnosticMessage(value: unknown): value is DiagnosticMessage {
  return typeof value === "object" && value !== null && (value as Partial<DiagnosticMessage>).type === "diagnostic:capture";
}

function isRecordMessage(value: unknown): value is RecordMessage {
  return typeof value === "object" && value !== null && (value as Partial<RecordMessage>).type === "recipe:record";
}

function isReplayMessage(value: unknown): value is ReplayMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<ReplayMessage>;
  return message.type === "recipe:replay" && isRecipe(message.recipe) && typeof message.payload === "object" && message.payload !== null;
}
