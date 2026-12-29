import { randomId } from "../shared/random-id";
import { getConnector } from "../connectors/registry";
import { fillLearnedConnector, restoreFields, type LearnedFillOutcome } from "../connectors/learned-fill";
import { connectorMatchesUrl, type LearnedConnector } from "../connectors/learned-store";
import { captureFormStructure } from "./diagnostics";
import { startLearning } from "./learner";
import { mountRecorder } from "./recorder";
import { abortReplay, lastReplayUndo, runReplay } from "./replay";
import { isRecipe } from "../recipes/recipe";
import type { Recipe } from "../recipes/types";
import type { HelloResponse, ReplayState } from "../shared/session";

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

interface MountMessage {
  type: "recorder:mount";
  count: number;
}

interface ReplayMessage {
  type: "replay:run";
  recipe: Recipe;
  state: ReplayState;
  payload: Record<string, unknown>;
}

interface ReplayAbortMessage { type: "replay:abort" }

declare global {
  interface Window {
    __echomdContentReady?: boolean;
  }
}

if (!window.__echomdContentReady) {
  window.__echomdContentReady = true;
  let lastUndo: { transactionId: string; entries: LearnedFillOutcome["undo"] } | null = null;

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return false;

    if (isLearnMessage(message)) {
      sendResponse(startLearning());
      return false;
    }
    if (isMountMessage(message)) {
      sendResponse(mountRecorder(message.count));
      return false;
    }
    if (isDiagnosticMessage(message)) {
      sendResponse({ ok: true, structure: captureFormStructure() });
      return false;
    }
    if (isUndoMessage(message)) {
      if (lastReplayUndo?.transactionId === message.transactionId) {
        restoreFields(lastReplayUndo.entries);
        sendResponse({ ok: true });
        return false;
      }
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
      void runReplay(message.recipe, message.state, message.payload)
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, message: error instanceof Error ? error.message : "La reproducción falló." }));
      return true;
    }
    if (isReplayAbortMessage(message)) {
      void abortReplay().then(() => {
        showNotice("Registro abortado. Lo que el portal ya guardó se conserva.");
        sendResponse({ ok: true });
      });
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

  // En portales activados este script se carga en cada página: retoma la sesión de la pestaña.
  if (window.top === window) {
    void chrome.runtime.sendMessage({ type: "session:hello" }).then((response: HelloResponse | undefined) => {
      if (response?.recording) mountRecorder(response.recording.count);
      else if (response?.replay) void runReplay(response.replay.recipe, response.replay.state, response.replay.payload);
      else if (response?.replayBlocked) showNotice(response.replayBlocked.message);
    }).catch(() => undefined);
  }
}

function showNotice(text: string): void {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = '<style>p{max-width:340px;margin:0;padding:12px 14px;border:1px solid #c28622;border-radius:10px;background:#fff8ea;color:#3d2b05;font:14px/1.4 system-ui;box-shadow:0 8px 24px #0003}</style><p role="status"></p>';
  shadow.querySelector("p")!.textContent = text;
  document.documentElement.append(host);
  setTimeout(() => host.remove(), 15_000);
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

function isMountMessage(value: unknown): value is MountMessage {
  return typeof value === "object" && value !== null && (value as Partial<MountMessage>).type === "recorder:mount" && typeof (value as Partial<MountMessage>).count === "number";
}

function isReplayMessage(value: unknown): value is ReplayMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<ReplayMessage>;
  return message.type === "replay:run" && isRecipe(message.recipe) && typeof message.state === "object" && message.state !== null && typeof message.payload === "object" && message.payload !== null;
}

function isReplayAbortMessage(value: unknown): value is ReplayAbortMessage {
  return typeof value === "object" && value !== null && (value as Partial<ReplayAbortMessage>).type === "replay:abort";
}
