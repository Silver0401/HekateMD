import { APP_IDS, isAllowedAppOrigin, isAppId } from "../apps/registry";
import { getAuthStatus, removeToken, setToken, verifyToken } from "../auth/token-store";
import { getConnectorTarget } from "../connectors/registry";
import { connectorMatchesUrl, getLearnedConnector, listLearnedConnectors, toPublicConnector } from "../connectors/learned-store";
import type { InternalMessage } from "../shared/internal";
import type { LastFillResult } from "../shared/internal";
import type { FieldFillResult } from "../connectors/types";
import { defaultRecipeForUrl, getRecipe, recipeMatchesUrl } from "../recipes/store";
import type { Recipe } from "../recipes/types";
import {
  PROTOCOL_VERSION,
  parseRouterRequest,
  type RouterErrorCode,
  type RouterRequest,
  type RouterResponse
} from "../shared/protocol";

const DEMO_PAYLOAD = {
  patient: {
    fullName: "Paciente de demostración",
    curp: "HEKD900101HDFKMM01",
    birthDate: "1990-01-01",
    sex: "other"
  },
  encounter: {
    reason: "Valoración clínica inicial de demostración"
  }
};

const LAST_FILL_KEY = "last-fill-result";
let armedPayload: Record<string, unknown> | null = null;

chrome.runtime.onMessageExternal.addListener((message: unknown, sender, sendResponse) => {
  void handleExternal(message, sender).then(sendResponse);
  return true;
});

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  void handleInternal(message).then(sendResponse);
  return true;
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== "replay-default-recipe" || tab.id === undefined || !tab.url) return;
  void replayDefault(tab).catch(() => undefined);
});

async function handleExternal(message: unknown, sender: chrome.runtime.MessageSender): Promise<RouterResponse> {
  const parsed = parseRouterRequest(message);
  if (!parsed.ok) return failure(parsed.requestId, "INVALID_MESSAGE", parsed.message);

  const request = parsed.value;
  if (!isAllowedAppOrigin(request.app, sender.url)) {
    return failure(request.requestId, "ORIGIN_NOT_ALLOWED", "El origen no está autorizado para esta aplicación.");
  }

  if (request.action === "ping") return { ok: true, requestId: request.requestId, data: { action: "ping", installed: true } };

  const auth = await verifyToken(request.app, request.token);
  if (auth === "expired") return failure(request.requestId, "AUTH_EXPIRED", "El token de la aplicación venció.");
  if (auth !== "valid") return failure(request.requestId, "AUTH_REQUIRED", "La autenticación de la aplicación falló.");

  if (request.action === "list-connectors") {
    const connectors = (await listLearnedConnectors()).map(toPublicConnector);
    return { ok: true, requestId: request.requestId, data: { action: "list-connectors", connectors } };
  }
  return dispatch(request);
}

async function handleInternal(message: unknown): Promise<unknown> {
  if (!isInternalMessage(message)) return { ok: false, message: "Mensaje interno no válido." };

  try {
    switch (message.type) {
      case "router:status":
        return { ok: true, apps: await Promise.all(APP_IDS.map(getAuthStatus)), lastFill: await getLastFill() };
      case "auth:list":
        return { ok: true, apps: await Promise.all(APP_IDS.map(getAuthStatus)) };
      case "auth:set":
        await setToken(message.app, message.token, message.expiresAt);
        return { ok: true };
      case "auth:remove":
        await removeToken(message.app);
        return { ok: true };
      case "router:dispatch": {
        const parsed = parseRouterRequest(message.request);
        return parsed.ok ? dispatch(parsed.value) : failure(parsed.requestId, "INVALID_MESSAGE", parsed.message);
      }
      case "demo:run":
        return runDemo();
      case "fill:undo":
        return undoLastFill();
      case "recipe:replay":
        if (Object.keys(message.payload).length) armedPayload = message.payload;
        return dispatchRecipe(message.recipeId, message.payload);
      case "recipe:arm":
        armedPayload = message.payload;
        return { ok: true };
      case "recipe:clear-payload":
        armedPayload = null;
        return { ok: true };
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "La operación interna falló." };
  }
}

async function replayDefault(tab: chrome.tabs.Tab): Promise<void> {
  const recipe = await defaultRecipeForUrl(new URL(tab.url!));
  if (!recipe || tab.id === undefined) return;
  await dispatchRecipe(recipe.id, armedPayload ?? {}, tab.id);
}

async function dispatchRecipe(recipeId: string, payload: Record<string, unknown>, preferredTabId?: number): Promise<unknown> {
  const recipe = await getRecipe(recipeId);
  if (!recipe) return { ok: false, message: "No se encontró la receta." };
  const tab = preferredTabId === undefined ? await findRecipeTab(recipe) : await chrome.tabs.get(preferredTabId);
  if (!tab?.id || !tab.url || !recipeMatchesUrl(recipe, new URL(tab.url))) return { ok: false, message: "Abre la ruta de la receta y activa HEKATE en esa pestaña." };
  const contentMessage = { type: "recipe:replay", recipe, payload };
  let result: { ok: boolean; fieldsFilled?: number; fields?: FieldFillResult[]; transactionId?: string; message?: string };
  try {
    result = await chrome.tabs.sendMessage(tab.id, contentMessage);
  } catch {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/index.js"] });
    result = await chrome.tabs.sendMessage(tab.id, contentMessage);
  }
  if (!result.ok || result.fieldsFilled === undefined || !result.fields) return { ok: false, message: result.message ?? "No fue posible reproducir la receta." };
  const lastFill: LastFillResult = { tabId: tab.id, target: recipe.id, transactionId: result.transactionId ?? null, fields: result.fields };
  await chrome.storage.session.set({ [LAST_FILL_KEY]: lastFill });
  return { ok: true, data: { fieldsFilled: result.fieldsFilled, fields: result.fields } };
}

async function findRecipeTab(recipe: Recipe): Promise<chrome.tabs.Tab | null> {
  const tabs = await chrome.tabs.query({});
  return tabs.find((tab) => {
    try { return Boolean(tab.url && recipeMatchesUrl(recipe, new URL(tab.url))); } catch { return false; }
  }) ?? null;
}

async function runDemo(): Promise<RouterResponse> {
  const tab = await chrome.tabs.create({ active: false, url: chrome.runtime.getURL("demo/form.html") });
  if (tab.id === undefined) return failure("demo-local", "TARGET_NOT_FOUND", "No fue posible abrir el formulario demo.");

  await waitForTab(tab.id);
  const request: RouterRequest = {
    version: PROTOCOL_VERSION,
    requestId: crypto.randomUUID(),
    app: "cronos",
    action: "fill",
    target: "demo-patient-form",
    payload: DEMO_PAYLOAD
  };
  const response = await dispatch(request, tab.id);
  await chrome.tabs.update(tab.id, { active: true });
  return response;
}

async function dispatch(request: RouterRequest, preferredTabId?: number): Promise<RouterResponse> {
  if (!request.target || !request.payload) return failure(request.requestId, "INVALID_MESSAGE", "El llenado requiere destino y payload.");
  const target = getConnectorTarget(request.target);
  const learned = target ? null : await getLearnedConnector(request.target);
  if (!target && !learned) return failure(request.requestId, "TARGET_NOT_FOUND", "No existe un conector para el destino solicitado.");

  const tab = preferredTabId === undefined ? (target ? await findTargetTab(target.hostPatterns) : await findLearnedTab(learned!)) : await chrome.tabs.get(preferredTabId);
  if (!tab?.id) return failure(request.requestId, "TARGET_NOT_FOUND", learned ? "Abre la ruta aprendida, activa HEKATE en esa pestaña e inténtalo de nuevo." : "Abre el sistema destino en una pestaña e inténtalo de nuevo.");

  const contentMessage = { type: "connector:fill", target: request.target, payload: request.payload, ...(learned ? { connector: learned } : {}) };

  try {
    let result: { ok: boolean; fieldsFilled?: number; fields?: FieldFillResult[]; transactionId?: string; message?: string };
    try {
      result = await chrome.tabs.sendMessage(tab.id, contentMessage);
    } catch {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/index.js"] });
      result = await chrome.tabs.sendMessage(tab.id, contentMessage);
    }

    if (!result.ok || result.fieldsFilled === undefined || !result.fields) {
      return failure(request.requestId, "CONNECTOR_ERROR", result.message ?? "El conector no pudo rellenar el formulario.");
    }
    const lastFill: LastFillResult = { tabId: tab.id, target: request.target, transactionId: result.transactionId ?? null, fields: result.fields };
    await chrome.storage.session.set({ [LAST_FILL_KEY]: lastFill });
    return { ok: true, requestId: request.requestId, data: { action: "fill", target: request.target, fieldsFilled: result.fieldsFilled, fields: result.fields, canUndo: result.transactionId !== undefined } };
  } catch {
    return failure(request.requestId, "CONNECTOR_ERROR", "No fue posible ejecutar el conector en la página destino.");
  }
}

async function getLastFill(): Promise<LastFillResult | null> {
  const value = (await chrome.storage.session.get(LAST_FILL_KEY))[LAST_FILL_KEY];
  return isLastFill(value) ? value : null;
}

async function undoLastFill(): Promise<{ ok: boolean; message?: string }> {
  const lastFill = await getLastFill();
  if (!lastFill?.transactionId) return { ok: false, message: "No hay cambios disponibles para deshacer." };
  const response = await chrome.tabs.sendMessage(lastFill.tabId, { type: "connector:undo", transactionId: lastFill.transactionId }) as { ok: boolean; message?: string };
  if (response.ok) await chrome.storage.session.remove(LAST_FILL_KEY);
  return response;
}

async function findLearnedTab(connector: NonNullable<Awaited<ReturnType<typeof getLearnedConnector>>>): Promise<chrome.tabs.Tab | null> {
  const tabs = await chrome.tabs.query({});
  return tabs.find((tab) => {
    if (!tab.url || tab.id === undefined) return false;
    try {
      return connectorMatchesUrl(connector, new URL(tab.url));
    } catch {
      return false;
    }
  }) ?? null;
}

async function findTargetTab(hostPatterns: string[]): Promise<chrome.tabs.Tab | null> {
  const tabs = await chrome.tabs.query({ url: hostPatterns });
  return tabs.find((tab) => tab.id !== undefined) ?? null;
}

function waitForTab(tabId: number): Promise<void> {
  return chrome.tabs.get(tabId).then((tab) => {
    if (tab.status === "complete") return;

    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(listener);
        reject(new Error("El formulario demo tardó demasiado en abrir."));
      }, 10_000);

      const listener = (updatedTabId: number, info: chrome.tabs.TabChangeInfo) => {
        if (updatedTabId !== tabId || info.status !== "complete") return;
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      };

      chrome.tabs.onUpdated.addListener(listener);
    });
  });
}

function failure(requestId: string, code: RouterErrorCode, message: string): RouterResponse {
  return { ok: false, requestId, error: { code, message } };
}

function isInternalMessage(value: unknown): value is InternalMessage {
  if (typeof value !== "object" || value === null || !("type" in value)) return false;
  const message = value as Record<string, unknown>;
  if (message.type === "router:status" || message.type === "auth:list" || message.type === "demo:run" || message.type === "fill:undo") return true;
  if (message.type === "recipe:replay") return typeof message.recipeId === "string" && typeof message.payload === "object" && message.payload !== null;
  if (message.type === "recipe:arm") return typeof message.payload === "object" && message.payload !== null;
  if (message.type === "recipe:clear-payload") return true;
  if (message.type === "router:dispatch") return typeof message.request === "object" && message.request !== null;
  if (message.type === "auth:remove") return isAppId(message.app);
  return (
    message.type === "auth:set" &&
    isAppId(message.app) &&
    typeof message.token === "string" &&
    typeof message.expiresAt === "number"
  );
}

function isLastFill(value: unknown): value is LastFillResult {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Partial<LastFillResult>;
  return typeof result.tabId === "number" && typeof result.target === "string" && (typeof result.transactionId === "string" || result.transactionId === null) && Array.isArray(result.fields);
}
