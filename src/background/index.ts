import { APP_IDS, isAllowedAppOrigin, isAppId } from "../apps/registry";
import { getAuthStatus, removeToken, setToken, verifyToken } from "../auth/token-store";
import { getConnectorTarget } from "../connectors/registry";
import { connectorMatchesUrl, getLearnedConnector, listLearnedConnectors, toPublicConnector } from "../connectors/learned-store";
import type { InternalMessage } from "../shared/internal";
import type { LastFillResult } from "../shared/internal";
import type { FieldFillResult } from "../connectors/types";
import { defaultRecipeForUrl, getRecipe, recipeMatchesUrl } from "../recipes/store";
import { isSomUrl } from "../recipes/builtin-som";
import { SESSION_TTL_MS, recordingKey, replayKey, type HelloResponse, type RecordingState, type ReplayState, type SegmentResult } from "../shared/session";
import type { Recipe } from "../recipes/types";
import { getSomFlow } from "../recipes/som-flow";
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

declare const __ECHOMD_BUILD__: string;
const LAST_FILL_KEY = "last-fill-result";

chrome.runtime.onMessageExternal.addListener((message: unknown, sender, sendResponse) => {
  void handleExternal(message, sender).then(sendResponse);
  return true;
});

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  void handleInternal(message, sender).then(sendResponse);
  return true;
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== "replay-default-recipe" || tab?.id === undefined || !tab.url) return;
  void replayShortcut(tab).catch(() => undefined);
});

// Además de estos eventos, el popup pide `portal:sync` al abrirse y rec/replay sincronizan al iniciar:
// cubre desactivar/reactivar la extensión, donde no corre onInstalled ni onStartup.
chrome.runtime.onInstalled.addListener(() => void syncPortalScriptsSerial());
chrome.runtime.onStartup.addListener(() => void syncPortalScriptsSerial());
chrome.permissions.onAdded.addListener(() => void syncPortalScriptsSerial());
chrome.permissions.onRemoved.addListener(() => void syncPortalScriptsSerial());
chrome.tabs.onRemoved.addListener((tabId) => void chrome.storage.session.remove([recordingKey(tabId), replayKey(tabId)]));
// Pestañas que abre el portal durante una reproducción (p. ej. «Imprimir» aviso de privacidad): se cierran solas.
chrome.tabs.onCreated.addListener((tab) => {
  if (tab.id === undefined || tab.openerTabId === undefined) return;
  const opened = tab.id;
  void getReplay(tab.openerTabId).then((state) => {
    if (state) setTimeout(() => void chrome.tabs.remove(opened).catch(() => undefined), 2_500);
  });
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

async function handleInternal(message: unknown, sender: chrome.runtime.MessageSender): Promise<unknown> {
  if (!isInternalMessage(message)) return { ok: false, message: "Mensaje interno no válido." };
  const senderTab = sender.tab?.id;

  try {
    switch (message.type) {
      case "router:status":
        return { ok: true, apps: await Promise.all(APP_IDS.map(getAuthStatus)), lastFill: await getLastFill(), build: __ECHOMD_BUILD__ };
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
      case "portal:sync":
        return { ok: true, origins: await syncPortalScriptsSerial() };

      case "session:hello":
        if (senderTab === undefined || sender.frameId !== 0) return {};
        return hello(senderTab);

      case "rec:start":
        await syncPortalScriptsSerial();
        await setSession(recordingKey(message.tabId), { steps: [], startedAt: Date.now() } satisfies RecordingState);
        return sendToTab(message.tabId, { type: "recorder:mount", count: 0 });
      case "rec:resume": {
        const recording = await getRecording(message.tabId);
        if (!recording) return { ok: false, message: "No hay una grabación en curso en esta pestaña." };
        return sendToTab(message.tabId, { type: "recorder:mount", count: recording.steps.length });
      }
      case "rec:status": {
        const recording = await getRecording(message.tabId);
        return { ok: true, active: Boolean(recording), count: recording?.steps.length ?? 0 };
      }
      case "rec:upsert":
        if (senderTab === undefined) return { ok: false };
        return serial(async () => {
          const recording = await getRecording(senderTab);
          if (!recording) return { ok: false, message: "La grabación ya no está activa." };
          const index = recording.steps.findIndex((step) => step.id === message.step.id);
          if (index >= 0) recording.steps[index] = message.step;
          else recording.steps.push(message.step);
          await setSession(recordingKey(senderTab), recording);
          return { ok: true, count: recording.steps.length };
        });
      case "rec:remove":
        if (senderTab === undefined) return { ok: false };
        return serial(async () => {
          const recording = await getRecording(senderTab);
          if (!recording) return { ok: false };
          const ids = new Set(message.ids);
          recording.steps = recording.steps.filter((step) => !ids.has(step.id));
          await setSession(recordingKey(senderTab), recording);
          return { ok: true, count: recording.steps.length };
        });
      case "rec:get":
        return { ok: true, steps: senderTab === undefined ? [] : (await getRecording(senderTab))?.steps ?? [] };
      case "rec:clear":
        if (senderTab !== undefined) await chrome.storage.session.remove(recordingKey(senderTab));
        return { ok: true };

      case "replay:start":
        return startReplay(message.recipeId, message.payload, message.patientId, message.tabId);
      case "replay:resume":
        return resumeReplay(message.tabId);
      case "replay:abort":
        await serial(() => chrome.storage.session.remove(replayKey(message.tabId)));
        await Promise.race([
          chrome.tabs.sendMessage(message.tabId, { type: "replay:abort" }, { frameId: 0 }).catch(() => undefined),
          new Promise<void>((resolve) => setTimeout(resolve, 3_000))
        ]);
        return { ok: true };
      case "page:click": {
        if (senderTab === undefined) return { ok: false };
        const [result] = await chrome.scripting.executeScript({
          target: { tabId: senderTab, frameIds: [sender.frameId ?? 0] },
          world: "MAIN",
          func: (token: string) => {
            const element = document.querySelector<HTMLElement>(`[data-echomd-click="${token}"]`);
            if (!element) return false;
            element.removeAttribute("data-echomd-click");
            element.click();
            return true;
          },
          args: [message.token]
        });
        return { ok: Boolean(result?.result) };
      }
      case "page:busy": {
        // ¿Sigue en curso un postback parcial (ASP.NET AJAX / UpdatePanel) o una petición jQuery? Se pregunta al mundo de la página.
        if (senderTab === undefined) return { ok: false };
        const [result] = await chrome.scripting.executeScript({
          target: { tabId: senderTab, frameIds: [sender.frameId ?? 0] },
          world: "MAIN",
          func: () => {
            const page = window as unknown as { Sys?: { WebForms?: { PageRequestManager?: { getInstance?: () => { get_isInAsyncPostBack?: () => boolean } } } }; jQuery?: { active?: number } };
            let prm: { get_isInAsyncPostBack?: () => boolean } | undefined;
            try { prm = page.Sys?.WebForms?.PageRequestManager?.getInstance?.(); } catch { prm = undefined; }
            const ajax = Boolean(prm?.get_isInAsyncPostBack?.()) || (page.jQuery?.active ?? 0) > 0;
            return { known: Boolean(prm) || typeof page.jQuery?.active === "number", busy: ajax };
          }
        });
        return { ok: true, ...(result?.result as { known: boolean; busy: boolean } | undefined ?? { known: false, busy: false }) };
      }
      case "flow:start":
        return startFlow(message.payload, message.patientId, message.tabId);
      case "auto:start":
        return startAuto(message.payload, message.patientId);
      case "replay:switch":
        if (senderTab === undefined) return { ok: false };
        return serial(async () => {
          const state = await getReplay(senderTab);
          const recipe = await getRecipe(message.recipeId);
          if (!state || !recipe) return { ok: false, message: "No se encontró el recorrido de la rama. Revisa el Flujo SOM en Opciones." };
          const next: ReplayState = { ...state, recipeId: recipe.id, next: message.next, flow: message.flow };
          await setSession(replayKey(senderTab), next);
          return { ok: true, recipe, state: next };
        });
      case "replay:status": {
        const state = await getReplay(message.tabId);
        if (!state) return { ok: true, active: false };
        const recipe = await getRecipe(state.recipeId);
        return { ok: true, active: true, blocked: state.blocked ?? null, next: state.next, total: recipe?.steps.length ?? 0, name: recipe?.name ?? "", stage: state.flow?.stage ?? null };
      }
      case "replay:progress":
        if (senderTab === undefined) return { ok: false };
        return serial(async () => {
          const state = await getReplay(senderTab);
          if (!state) return { ok: false };
          if (message.next !== undefined) state.next = message.next;
          if (message.review) Object.assign(state.review, message.review);
          if (message.fields) Object.assign(state.fields, message.fields);
          if (message.blocked === null) delete state.blocked;
          else if (message.blocked !== undefined) state.blocked = message.blocked;
          await setSession(replayKey(senderTab), state);
          if (message.transactionId) await storeLastFill(senderTab, state, message.transactionId);
          return { ok: true };
        });
      case "replay:finish":
        if (senderTab === undefined) return { ok: false };
        return serial(async () => {
          const state = await getReplay(senderTab);
          await chrome.storage.session.remove(replayKey(senderTab));
          return { ok: true, review: state?.review ?? {} };
        });
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "La operación interna falló." };
  }
}

/* ---------- Portales autorizados: content script en cada recarga ---------- */

// Persisted Chrome scripting ID: changing it would leave prior installations registered under the old ID.
const PORTAL_SCRIPT_ID = "hekate-portales";
const API_HOSTS = new Set([
  "cronos-backend-production.up.railway.app",
  "cronos-backend-development.up.railway.app",
  "script.google.com",
  "script.googleusercontent.com",
  "localhost:3030"
]);

/**
 * Registra el content script en los orígenes que el usuario autorizó con
 * "Activar en este portal" (permiso de host opcional). Así grabación y
 * reproducción continúan tras cada recarga completa del portal (WebForms).
 */
async function syncPortalScripts(): Promise<string[]> {
  const granted = (await chrome.permissions.getAll()).origins ?? [];
  const matches = granted.filter((pattern) => {
    const match = /^(https?):\/\/([^/]+)\//.exec(pattern);
    return Boolean(match && !match[2]!.includes("*") && !API_HOSTS.has(match[2]!));
  });
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [PORTAL_SCRIPT_ID] });
  const current = [...(existing[0]?.matches ?? [])].sort().join("|");
  if (existing.length && current === [...matches].sort().join("|")) return matches; // sin cambios: no tocar el registro
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [PORTAL_SCRIPT_ID] });
  if (matches.length) {
    await chrome.scripting.registerContentScripts([{
      id: PORTAL_SCRIPT_ID,
      matches,
      js: ["content/index.js"],
      runAt: "document_idle",
      allFrames: false,
      persistAcrossSessions: true
    }]);
  }
  return matches;
}

let portalSync: Promise<string[]> = Promise.resolve([]);
function syncPortalScriptsSerial(): Promise<string[]> {
  portalSync = portalSync.catch(() => []).then(syncPortalScripts);
  return portalSync;
}

/* ---------- Sesiones por pestaña ---------- */

let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

async function setSession(key: string, value: unknown): Promise<void> {
  await chrome.storage.session.set({ [key]: value });
}

async function getRecording(tabId: number): Promise<RecordingState | null> {
  const value = (await chrome.storage.session.get(recordingKey(tabId)))[recordingKey(tabId)] as RecordingState | undefined;
  if (!value || Date.now() - value.startedAt > SESSION_TTL_MS) return null;
  return value;
}

async function getReplay(tabId: number): Promise<ReplayState | null> {
  const value = (await chrome.storage.session.get(replayKey(tabId)))[replayKey(tabId)] as ReplayState | undefined;
  if (!value || Date.now() - value.startedAt > SESSION_TTL_MS) return null;
  return value;
}

async function hello(tabId: number): Promise<HelloResponse> {
  const recording = await getRecording(tabId);
  if (recording) return { recording: { count: recording.steps.length } };
  let state = await getReplay(tabId);
  if (!state) return {};
  const clinic = await clinicPayload();
  const current = await getReplay(tabId);
  if (!current || current.startedAt !== state.startedAt || current.patientId !== state.patientId) return {};
  state = current;
  const recipe = await getRecipe(current.recipeId);
  if (!recipe) {
    await chrome.storage.session.remove(replayKey(tabId));
    return {};
  }
  if (!clinic || clinic.patientId !== state.patientId) {
    return { replayBlocked: { message: "EchoMD pausó el registro: abre «Pacientes de Cronos» con el mismo paciente y pulsa «Continuar registro» en el ícono de EchoMD." } };
  }
  return { replay: { recipe, state, payload: clinic.payload } };
}

/** El payload vive solo en la vista clínica abierta; nunca se guarda. */
async function clinicPayload(): Promise<{ patientId: string; payload: Record<string, unknown> } | null> {
  try {
    const response = await chrome.runtime.sendMessage({ type: "clinic:payload" }) as { ok?: boolean; patientId?: string; payload?: Record<string, unknown> } | undefined;
    return response?.ok && response.patientId && response.payload ? { patientId: response.patientId, payload: response.payload } : null;
  } catch {
    return null;
  }
}

async function sendToTab(tabId: number, payload: unknown): Promise<any> {
  try {
    return await chrome.tabs.sendMessage(tabId, payload, { frameId: 0 });
  } catch (error) {
    // Solo reinyectar si la página no tenía content script. Si la página navegó a media
    // ejecución (canal cerrado), reenviar repetiría pasos: la página nueva retoma sola con session:hello.
    if (!/Receiving end does not exist|Could not establish connection/i.test(error instanceof Error ? error.message : String(error))) throw error;
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content/index.js"] });
    return chrome.tabs.sendMessage(tabId, payload, { frameId: 0 });
  }
}

async function startReplay(recipeId: string, payload?: Record<string, unknown>, patientId?: string, tabId?: number): Promise<unknown> {
  await syncPortalScriptsSerial();
  const recipe = await getRecipe(recipeId);
  if (!recipe) return { ok: false, message: "No se encontró el recorrido." };
  const tab = tabId === undefined ? await findRecipeTab(recipe) : await chrome.tabs.get(tabId);
  if (!tab?.id || !tab.url || !recipeMatchesUrl(recipe, new URL(tab.url))) {
    return { ok: false, message: "Abre en el portal la pantalla donde empieza el recorrido. Si el portal no está habilitado, pulsa «Habilitar para este sitio» en el ícono de EchoMD sobre esa pestaña." };
  }
  const data = payload && patientId ? { payload, patientId } : await clinicPayload();
  if (!data) return { ok: false, message: "Abre «Pacientes de Cronos» y selecciona al paciente antes de reproducir." };
  const state: ReplayState = { recipeId, next: 0, patientId: data.patientId, review: {}, fields: {}, startedAt: Date.now() };
  await setSession(replayKey(tab.id), state);
  return runOnTab(tab.id, recipe, state, data.payload);
}

/** Flujo SOM: arranca con el buscador de pacientes ya abierto. */
async function startFlow(payload: Record<string, unknown>, patientId: string, tabId?: number): Promise<unknown> {
  await syncPortalScriptsSerial();
  const flow = await getSomFlow();
  const recipe = await getRecipe(flow.buscarId);
  if (!recipe || !(await getRecipe(flow.nuevoId)) || !(await getRecipe(flow.permitirId ?? "builtin:som-permitir")) || !(await getRecipe(flow.subsecuenteId))) {
    return { ok: false, message: "Falta alguno de los recorridos del flujo de Farmacias del Ahorro." };
  }
  // Solo en un origen que el usuario habilitó a mano («Habilitar para este sitio»): la ruta /SOM_Plus/ sola no basta.
  const candidates = tabId === undefined ? (await recentWebTabs()).filter((item) => isFlowTab(item, recipe)) : [await chrome.tabs.get(tabId)];
  if (!candidates.length) return { ok: false, message: "Abre el SOM en otra pestaña. Si es la primera vez, pulsa «Habilitar para este sitio» en el ícono de EchoMD sobre esa pestaña y vuelve a intentar." };
  let tab: chrome.tabs.Tab | undefined;
  for (const item of candidates) if (!tab && await originGranted(item.url)) tab = item;
  if (!tab?.id) return { ok: false, message: "Habilita EchoMD en el SOM: abre el ícono de EchoMD en esa pestaña y pulsa «Habilitar para este sitio»." };
  const state: ReplayState = { recipeId: recipe.id, next: 0, patientId, review: {}, fields: {}, startedAt: Date.now(), flow: { stage: "buscar" } };
  await setSession(replayKey(tab.id), state);
  await chrome.tabs.update(tab.id, { active: true });
  return { ...(await runOnTab(tab.id, recipe, state, payload) as object), kind: "flow" };
}

/** Pestaña del SOM: cualquier sucursal (ruta /SOM_Plus/) o el origen de un flujo de prueba. */
function isFlowTab(tab: chrome.tabs.Tab, buscar: Recipe): boolean {
  try {
    const url = new URL(tab.url ?? "");
    return isSomUrl(url) || url.origin === buscar.portal.origin;
  } catch {
    return false;
  }
}

/** ¿El usuario concedió este origen exacto («Habilitar para este sitio»)? */
async function originGranted(url: string | undefined): Promise<boolean> {
  try {
    const { origin, protocol } = new URL(url ?? "");
    if (!/^https?:$/.test(protocol)) return false;
    return await chrome.permissions.contains({ origins: [`${origin}/*`] });
  } catch {
    return false;
  }
}

/** Pestañas http(s), la usada más recientemente primero (`lastAccessed` existe desde Chrome 121). */
async function recentWebTabs(): Promise<chrome.tabs.Tab[]> {
  const tabs = (await chrome.tabs.query({})).filter((tab) => /^https?:/.test(tab.url ?? ""));
  const seen = (tab: chrome.tabs.Tab) => (tab as chrome.tabs.Tab & { lastAccessed?: number }).lastAccessed ?? (tab.active ? 1 : 0);
  return tabs.sort((a, b) => seen(b) - seen(a) || (b.id ?? 0) - (a.id ?? 0));
}

/**
 * «Registro Automático» desde Pacientes de Cronos. Recorre las pestañas habilitadas, de la más
 * reciente a la más vieja: SOM → flujo de Farmacias del Ahorro; otra página con un recorrido
 * grabado para esa ruta → ese recorrido; con un formulario aprendido → lo rellena.
 */
async function startAuto(payload: Record<string, unknown>, patientId: string): Promise<unknown> {
  const flow = await getSomFlow();
  const buscar = await getRecipe(flow.buscarId);
  const connectors = await listLearnedConnectors();
  let needsPermission: string | null = null;
  for (const tab of await recentWebTabs()) {
    if (tab.id === undefined) continue;
    const url = new URL(tab.url!);
    const som = Boolean(buscar && isFlowTab(tab, buscar));
    const recipe = som ? null : await defaultRecipeForUrl(url);
    const connector = som || recipe ? null : connectors.find((item) => connectorMatchesUrl(item, url));
    if (!som && !recipe && !connector) continue;
    if (!(await originGranted(tab.url))) {
      needsPermission ??= url.host;
      continue;
    }
    if (som) return startFlow(payload, patientId, tab.id);
    if (recipe) {
      await chrome.tabs.update(tab.id, { active: true });
      return { ...(await startReplay(recipe.id, payload, patientId, tab.id) as object), kind: "recipe" };
    }
    const response = await dispatch({ version: PROTOCOL_VERSION, requestId: `auto-${Date.now()}`, app: "cronos", action: "fill", target: connector!.id, payload }, tab.id);
    return response.ok && response.data.action === "fill"
      ? { ok: true, kind: "form", data: { status: "done", fieldsFilled: response.data.fieldsFilled } }
      : { ok: false, message: response.ok ? "No fue posible rellenar el formulario." : response.error.message };
  }
  if (needsPermission) return { ok: false, message: `Habilita EchoMD en ${needsPermission}: abre el ícono de EchoMD en esa pestaña y pulsa «Habilitar para este sitio».` };
  // Sin permiso Chrome no deja ver la URL de la pestaña: no se puede distinguir «sin SOM» de «SOM sin habilitar».
  return { ok: false, message: "Abre el SOM en otra pestaña. Si es la primera vez, pulsa «Habilitar para este sitio» en el ícono de EchoMD sobre esa pestaña y vuelve a intentar." };
}

async function resumeReplay(tabId: number): Promise<unknown> {
  const response = await hello(tabId);
  if (response.replayBlocked) return { ok: false, message: response.replayBlocked.message };
  if (!response.replay) return { ok: false, message: "No hay una reproducción en curso en esta pestaña." };
  return runOnTab(tabId, response.replay.recipe, response.replay.state, response.replay.payload);
}

async function runOnTab(tabId: number, recipe: Recipe, state: ReplayState, payload: Record<string, unknown>): Promise<unknown> {
  let result: SegmentResult;
  try {
    const current = await getReplay(tabId);
    if (!current || current.startedAt !== state.startedAt) return { ok: false, message: "Registro abortado." };
    result = await sendToTab(tabId, { type: "replay:run", recipe, state, payload }) as SegmentResult;
  } catch (error) {
    if (/message (port|channel) closed|back\/forward cache/i.test(error instanceof Error ? error.message : String(error))) {
      return { ok: true, data: { status: "navigating", fieldsFilled: 0 } };
    }
    return { ok: false, message: "No fue posible ejecutar el recorrido en la pestaña del portal." };
  }
  if (!result?.ok) return { ok: false, message: result?.message ?? "No fue posible reproducir el recorrido." };
  return { ok: true, data: { status: result.status, fieldsFilled: result.fieldsFilled ?? 0 } };
}

async function replayShortcut(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  if (await getReplay(tab.id)) {
    await resumeReplay(tab.id);
    return;
  }
  const recipe = await defaultRecipeForUrl(new URL(tab.url!));
  if (recipe) await startReplay(recipe.id, undefined, undefined, tab.id);
}

async function storeLastFill(tabId: number, state: ReplayState, transactionId: string): Promise<void> {
  const lastFill: LastFillResult = { tabId, target: state.recipeId, transactionId, fields: Object.values(state.fields) };
  await chrome.storage.session.set({ [LAST_FILL_KEY]: lastFill });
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
  if (!tab?.id) return failure(request.requestId, "TARGET_NOT_FOUND", learned ? "Abre la ruta aprendida, habilita EchoMD en esa pestaña e inténtalo de nuevo." : "Abre el sistema destino en una pestaña e inténtalo de nuevo.");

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
  const isTab = (id: unknown) => typeof id === "number" && Number.isInteger(id);
  const isObject = (item: unknown) => typeof item === "object" && item !== null && !Array.isArray(item);
  switch (message.type) {
    case "router:status": case "auth:list": case "demo:run": case "fill:undo": case "portal:sync":
    case "session:hello": case "rec:get": case "rec:clear":
      return true;
    case "page:click":
      return typeof message.token === "string" && /^[\w-]{8,64}$/.test(message.token);
    case "page:busy":
      return true;
    case "rec:remove":
      return Array.isArray(message.ids) && message.ids.every((id) => typeof id === "string");
    case "flow:start":
      return isObject(message.payload) && typeof message.patientId === "string" && (message.tabId === undefined || isTab(message.tabId));
    case "replay:switch":
      return typeof message.recipeId === "string" && isTab(message.next) && isObject(message.flow) && ["buscar", "nuevo", "permitir", "subsecuente"].includes(String((message.flow as Record<string, unknown>).stage));
    case "replay:start":
      return typeof message.recipeId === "string" && (message.payload === undefined || isObject(message.payload)) && (message.patientId === undefined || typeof message.patientId === "string") && (message.tabId === undefined || isTab(message.tabId));
    case "replay:resume": case "replay:status": case "replay:abort": case "rec:start": case "rec:resume": case "rec:status":
      return isTab(message.tabId);
    case "replay:progress":
      return (message.next === undefined || isTab(message.next)) && (message.review === undefined || isObject(message.review)) && (message.fields === undefined || isObject(message.fields))
        && (message.blocked === undefined || message.blocked === null || (typeof message.blocked === "string" && message.blocked.length <= 500));
    case "auto:start":
      return isObject(message.payload) && typeof message.patientId === "string";
    case "replay:finish":
      return true;
    case "rec:upsert":
      return isObject(message.step) && typeof (message.step as Record<string, unknown>).id === "string";
    case "router:dispatch":
      return isObject(message.request);
    case "auth:remove":
      return isAppId(message.app);
    case "auth:set":
      return isAppId(message.app) && typeof message.token === "string" && typeof message.expiresAt === "number";
    default:
      return false;
  }
}

function isLastFill(value: unknown): value is LastFillResult {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Partial<LastFillResult>;
  return typeof result.tabId === "number" && typeof result.target === "string" && (typeof result.transactionId === "string" || result.transactionId === null) && Array.isArray(result.fields);
}
