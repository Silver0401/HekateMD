import "../ui.css";
import type { AuthStatus, InternalMessage, LastFillResult } from "../shared/internal";
import type { RouterResponse } from "../shared/protocol";
import { listRecipes } from "../recipes/store";

const indicator = document.querySelector<HTMLSpanElement>("#status-indicator")!;
const message = document.querySelector<HTMLParagraphElement>("#status-message")!;
const demoButton = document.querySelector<HTMLButtonElement>("#run-demo")!;
const learnButton = document.querySelector<HTMLButtonElement>("#learn-form")!;
const diagnosticButton = document.querySelector<HTMLButtonElement>("#capture-diagnostic")!;
const report = document.querySelector<HTMLElement>("#fill-report")!;
const results = document.querySelector<HTMLUListElement>("#field-results")!;
const undoButton = document.querySelector<HTMLButtonElement>("#undo-fill")!;
const clinicButton = document.querySelector<HTMLButtonElement>("#open-clinic")!;
const recordButton = document.querySelector<HTMLButtonElement>("#record-recipe")!;
const replayButton = document.querySelector<HTMLButtonElement>("#replay-recipe")!;
const recipeSelect = document.querySelector<HTMLSelectElement>("#recipe-select")!;
const portalSection = document.querySelector<HTMLElement>("#portal-access")!;
const portalIndicator = document.querySelector<HTMLSpanElement>("#portal-indicator")!;
const portalMessage = document.querySelector<HTMLParagraphElement>("#portal-message")!;
const enablePortalButton = document.querySelector<HTMLButtonElement>("#enable-portal")!;
let activeTab: chrome.tabs.Tab | undefined;
let recordingActive = false;
let replayActive = false;

declare const __HEKATE_BUILD__: string;
document.querySelector("#hekate-version")!.textContent = `v${chrome.runtime.getManifest().version} · ${__HEKATE_BUILD__}`;
void refreshStatus();
void renderRecipes();
void send({ type: "portal:sync" }).finally(() => void renderSession());

demoButton.addEventListener("click", async () => {
  setBusy(true);
  message.textContent = "Abriendo y preparando el formulario demo...";
  const response = (await send({ type: "demo:run" })) as RouterResponse;

  if (response.ok) {
    setState("Listo", response.data.action === "fill" ? `Se rellenaron ${response.data.fieldsFilled} campos en la demostración.` : "Demostración completada.", "success");
  } else {
    setState("Atención", response.error.message, "error");
  }
  setBusy(false);
});

learnButton.addEventListener("click", async () => {
  setBusy(true);
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) throw new Error("Abre primero el formulario web que quieres aprender.");
    let response: { ok: boolean; message: string };
    try {
      response = await chrome.tabs.sendMessage(tab.id, { type: "learner:start" });
    } catch {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/index.js"] });
      response = await chrome.tabs.sendMessage(tab.id, { type: "learner:start" });
    }
    if (!response.ok) throw new Error(response.message);
    setState("Aprendiendo", "Selecciona una clave y haz clic en cada campo de la página.", "success");
  } catch (error) {
    setState("Atención", error instanceof Error ? error.message : "No fue posible activar el modo aprender.", "error");
  }
  setBusy(false);
});

recordButton.addEventListener("click", async () => {
  setBusy(true);
  try {
    const tab = await requireHttpTab("Abre primero el portal que quieres grabar.");
    const response = await send({ type: recordingActive ? "rec:resume" : "rec:start", tabId: tab.id! }) as { ok: boolean; message: string };
    if (!response?.ok) throw new Error(response?.message ?? "No fue posible grabar.");
    setState("Grabando", "Completa el recorrido con el paciente de prueba y termina desde el panel de HEKATE.", "success");
    window.close();
  } catch (error) {
    setState("Atención", error instanceof Error ? error.message : "No fue posible grabar.", "error");
  }
  setBusy(false);
});

replayButton.addEventListener("click", async () => {
  setBusy(true);
  try {
    const tab = await requireHttpTab("Abre primero el portal.");
    const response = await send(replayActive ? { type: "replay:resume", tabId: tab.id! } : { type: "replay:start", recipeId: recipeSelect.value, tabId: tab.id! }) as { ok: boolean; message?: string; data?: { status?: string; fieldsFilled: number } };
    if (!response?.ok) throw new Error(response?.message ?? "No fue posible reproducir.");
    setState("Reproduciendo", replayMessage(response.data?.status, response.data?.fieldsFilled ?? 0), "success");
  } catch (error) {
    setState("Atención", error instanceof Error ? error.message : "No fue posible reproducir.", "error");
  }
  setBusy(false);
});

enablePortalButton.addEventListener("click", async () => {
  const origin = tabOrigin(activeTab);
  if (!origin) return;
  // El diálogo de permiso puede cerrar el popup; el background sincroniza con permissions.onAdded.
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] }).catch(() => false);
  if (granted) await send({ type: "portal:sync" });
  await renderSession();
});

diagnosticButton.addEventListener("click", async () => {
  setBusy(true);
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) throw new Error("Abre primero el formulario web que quieres diagnosticar.");
    let response: { ok: boolean; structure?: unknown };
    try {
      response = await chrome.tabs.sendMessage(tab.id, { type: "diagnostic:capture" });
    } catch {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/index.js"] });
      response = await chrome.tabs.sendMessage(tab.id, { type: "diagnostic:capture" });
    }
    if (!response.ok || !response.structure) throw new Error("No fue posible capturar la estructura del formulario.");
    downloadDiagnostic(response.structure);
    setState("Diagnóstico listo", "Se descargó la estructura de campos sin valores.", "success");
  } catch (error) {
    setState("Atención", error instanceof Error ? error.message : "No fue posible capturar el diagnóstico.", "error");
  }
  setBusy(false);
});

document.querySelector("#open-options")!.addEventListener("click", () => chrome.runtime.openOptionsPage());
clinicButton.addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("clinic/index.html") }));

undoButton.addEventListener("click", async () => {
  undoButton.disabled = true;
  const response = await send({ type: "fill:undo" }) as { ok: boolean; message?: string };
  if (response.ok) {
    report.hidden = true;
    setState("Restaurado", "Se restauraron los valores anteriores del formulario.", "success");
  } else {
    setState("Atención", response.message ?? "No fue posible deshacer el llenado.", "error");
    undoButton.disabled = false;
  }
});

async function refreshStatus(): Promise<void> {
  try {
    const response = (await send({ type: "router:status" })) as { ok: boolean; apps: AuthStatus[]; lastFill: LastFillResult | null; build?: string };
    const configured = response.apps.filter((app) => app.configured).length;
    if (response.build !== __HEKATE_BUILD__) {
      // El popup se lee del disco al abrirse; el fondo y los scripts del portal solo al recargar la extensión.
      setState("Recarga HEKATE", `La extensión corre una versión anterior (${response.build ?? "desconocida"}). Desactívala y actívala en la página de extensiones, y vuelve a abrir el portal.`, "error");
    } else {
      setState("Operativo", `${configured} de ${response.apps.length} aplicaciones tienen un token vigente.`, "success");
    }
    renderReport(response.lastFill);
  } catch {
    setState("Sin conexión", "El service worker no respondió.", "error");
  }
}

function renderReport(lastFill: LastFillResult | null): void {
  report.hidden = !lastFill;
  if (!lastFill) return;
  const labels = { filled: "Llenado", "not-found": "No encontrado", "invalid-value": "Valor inválido" } as const;
  results.replaceChildren(...lastFill.fields.map((field) => {
    const item = document.createElement("li");
    item.dataset.status = field.status;
    item.textContent = `${field.key}: ${labels[field.status]}`;
    return item;
  }));
  undoButton.hidden = !lastFill.transactionId;
}

function send(payload: InternalMessage): Promise<unknown> {
  return chrome.runtime.sendMessage(payload);
}

function setBusy(busy: boolean): void {
  demoButton.disabled = busy;
  learnButton.disabled = busy;
  diagnosticButton.disabled = busy;
  clinicButton.disabled = busy;
  undoButton.disabled = busy;
  recordButton.disabled = busy;
  replayButton.disabled = busy || (!recipeSelect.value && !replayActive);
  demoButton.textContent = busy ? "Ejecutando..." : "Abrir y rellenar demo";
}

async function renderRecipes(): Promise<void> {
  const recipes = await listRecipes();
  recipeSelect.replaceChildren(...(recipes.length ? recipes.map((recipe) => {
    const option = document.createElement("option");
    option.value = recipe.id;
    option.textContent = `${new URL(recipe.portal.origin).host} · ${recipe.name}`;
    return option;
  }) : [new Option("Sin recorridos guardados", "")]));
  replayButton.disabled = !recipeSelect.value && !replayActive;
}

async function renderSession(): Promise<void> {
  [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const origin = tabOrigin(activeTab);
  if (!origin || activeTab?.id === undefined) return;
  const granted = await chrome.permissions.contains({ origins: [`${origin}/*`] }).catch(() => false);
  portalSection.hidden = false;
  portalIndicator.textContent = granted ? "Activado" : "Sin activar";
  portalIndicator.dataset.state = granted ? "success" : "error";
  portalMessage.textContent = granted
    ? `${origin}: HEKATE continúa solo en cada página del portal.`
    : `${origin}: sin activar, tras cada recarga tendrás que abrir este popup y pulsar «Continuar».`;
  enablePortalButton.hidden = granted;
  const recording = await send({ type: "rec:status", tabId: activeTab.id }) as { active?: boolean; count?: number };
  recordingActive = Boolean(recording?.active);
  recordButton.textContent = recordingActive ? `Continuar grabación (${recording.count ?? 0} pasos)` : "Grabar recorrido";
  const replay = await send({ type: "replay:status", tabId: activeTab.id }) as { active?: boolean };
  replayActive = Boolean(replay?.active);
  replayButton.textContent = replayActive ? "Continuar reproducción" : "Reproducir";
  replayButton.disabled = !recipeSelect.value && !replayActive;
}

function tabOrigin(tab: chrome.tabs.Tab | undefined): string | null {
  try {
    const url = tab?.url ? new URL(tab.url) : null;
    return url && /^https?:$/.test(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

async function requireHttpTab(message: string): Promise<chrome.tabs.Tab> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) throw new Error(message);
  return tab;
}

function replayMessage(status: string | undefined, filled: number): string {
  if (status === "checkpoint") return `${filled} campos listos. Revisa la sección y pulsa Guardar en el portal; HEKATE sigue en la pantalla siguiente.`;
  if (status === "navigating") return "El portal cambió de página; HEKATE continúa allí.";
  return `${filled} campos preparados. Revisa el portal antes de guardar.`;
}

function downloadDiagnostic(structure: unknown): void {
  const blob = new Blob([`${JSON.stringify(structure, null, 2)}\n`], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "hekate-form-structure.json";
  link.click();
  URL.revokeObjectURL(link.href);
}

function setState(label: string, detail: string, state: "success" | "error"): void {
  indicator.textContent = label;
  indicator.dataset.state = state;
  message.textContent = detail;
}
