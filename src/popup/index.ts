import "../ui.css";
import type { InternalMessage, LastFillResult } from "../shared/internal";
import { getCronosSession } from "../cronos/session-store";

/**
 * Popup de EchoMD en pasos: 1) habilitar el sitio, 2) ver pacientes. Mientras hay un registro
 * o una grabación en la pestaña, muestra su avance. Versión, estado, último llenado,
 * Configuración y «Grabar recorrido» van escondidos en «Versión y estado».
 */

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const steps = {
  enable: $("#step-enable"),
  patients: $("#step-patients"),
  running: $("#step-running"),
  blocked: $("#step-blocked"),
  aborted: $("#step-aborted"),
  recording: $("#step-recording")
};
const indicator = $<HTMLSpanElement>("#status-indicator");
const statusMessage = $<HTMLParagraphElement>("#status-message");
const reloadWarning = $<HTMLParagraphElement>("#reload-warning");
const results = $<HTMLUListElement>("#field-results");
const undoButton = $<HTMLButtonElement>("#undo-fill");
let activeTab: chrome.tabs.Tab | undefined;
let abortedTabId: number | null = null;

declare const __ECHOMD_BUILD__: string;
$("#echomd-version").textContent = `${chrome.runtime.getManifest().version} · ${__ECHOMD_BUILD__}`;
void refreshStatus();
void renderCronos();
void send({ type: "portal:sync" }).finally(() => void render());

$("#enable-portal").addEventListener("click", async () => {
  const origin = tabOrigin(activeTab);
  if (!origin) return;
  // El diálogo de permiso puede cerrar el popup; el background sincroniza con permissions.onAdded.
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] }).catch(() => false);
  if (granted) await send({ type: "portal:sync" });
  await render();
});

$("#open-clinic").addEventListener("click", () => void openClinic());
$("#skip-to-patients").addEventListener("click", () => void openClinic());
$("#open-clinic-aborted").addEventListener("click", () => void openClinic());
$("#open-options").addEventListener("click", () => chrome.runtime.openOptionsPage());

document.querySelectorAll<HTMLButtonElement>(".abort-replay").forEach((button) => button.addEventListener("click", () => void abortRegistration(button)));

$("#resume-replay").addEventListener("click", async () => {
  if (activeTab?.id === undefined) return;
  const response = await send({ type: "replay:resume", tabId: activeTab.id }) as { ok: boolean; message?: string };
  setState(response?.ok ? "Operativo" : "Atención", response?.ok ? "EchoMD retomó el registro." : response?.message ?? "No fue posible continuar.", response?.ok ? "success" : "error");
  await render();
});

// El aviso de fallo está abierto en la página: se resuelve ahí (nunca se lanza otra ejecución en paralelo).
$("#go-portal").addEventListener("click", async () => {
  if (activeTab?.id !== undefined) await chrome.tabs.update(activeTab.id, { active: true });
  window.close();
});

const startRecording = async () => {
  try {
    const tab = activeTab;
    if (tab?.id === undefined || !tabOrigin(tab)) throw new Error("Abre primero el portal que quieres grabar.");
    const recording = await send({ type: "rec:status", tabId: tab.id }) as { active?: boolean };
    const response = await send({ type: recording?.active ? "rec:resume" : "rec:start", tabId: tab.id }) as { ok: boolean; message: string };
    if (!response?.ok) throw new Error(response?.message ?? "No fue posible grabar.");
    window.close();
  } catch (error) {
    setState("Atención", error instanceof Error ? error.message : "No fue posible grabar.", "error");
  }
};
$("#record-recipe").addEventListener("click", () => void startRecording());
$("#resume-recording").addEventListener("click", () => void startRecording());

undoButton.addEventListener("click", async () => {
  undoButton.disabled = true;
  const response = await send({ type: "fill:undo" }) as { ok: boolean; message?: string };
  if (response.ok) {
    $("#fill-report").hidden = true;
    $("#report-label").hidden = true;
    setState("Restaurado", "Se restauraron los valores anteriores del formulario.", "success");
  } else {
    setState("Atención", response.message ?? "No fue posible deshacer el llenado.", "error");
    undoButton.disabled = false;
  }
});

async function render(): Promise<void> {
  [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const origin = tabOrigin(activeTab);
  const tabId = activeTab?.id;
  let show: keyof typeof steps = "patients";

  if (origin && tabId !== undefined) {
    const granted = await chrome.permissions.contains({ origins: [`${origin}/*`] }).catch(() => false);
    const recording = await send({ type: "rec:status", tabId }) as { active?: boolean; count?: number };
    const replay = await send({ type: "replay:status", tabId }) as ReplayStatus;
    if (abortedTabId === tabId) {
      show = "aborted";
    } else if (recording?.active) {
      show = "recording";
      $("#recording-detail").textContent = `${recording.count ?? 0} pasos grabados en ${new URL(origin).host}. Termina desde el panel de EchoMD en la página.`;
    } else if (replay?.active && replay.blocked) {
      show = "blocked";
      $("#blocked-reason").textContent = replay.blocked;
    } else if (replay?.active) {
      show = "running";
      renderProgress(replay);
    } else if (!granted) {
      show = "enable";
      const url = new URL(activeTab!.url!);
      $("#enable-host").textContent = url.host;
      $("#enable-path").textContent = url.pathname.split("/").filter(Boolean)[0] ?? "";
    } else {
      $("#enabled-chip").hidden = false;
      $("#enabled-host").textContent = `Habilitado en ${new URL(origin).host}`;
    }
  }
  for (const [name, element] of Object.entries(steps)) element.hidden = name !== show;
}

async function abortRegistration(button: HTMLButtonElement): Promise<void> {
  const section = button.closest<HTMLElement>(".step");
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".abort-replay"));
  buttons.forEach((item) => { item.disabled = true; });
  const error = section?.querySelector<HTMLElement>(".abort-error");
  if (error) error.textContent = "";
  const tabId = activeTab?.id;
  if (tabId === undefined) {
    if (error) error.textContent = "No se encontró la pestaña del portal.";
    buttons.forEach((item) => { item.disabled = false; });
    return;
  }
  let response: { ok?: boolean; message?: string };
  try {
    response = await send({ type: "replay:abort", tabId }) as { ok?: boolean; message?: string };
  } catch (error) {
    response = { ok: false, message: error instanceof Error ? error.message : "No fue posible abortar el registro." };
  }
  if (!response?.ok) {
    if (error) error.textContent = response?.message ?? "No fue posible abortar el registro.";
    buttons.forEach((item) => { item.disabled = false; });
    return;
  }
  abortedTabId = tabId;
  await render();
}

interface ReplayStatus { active?: boolean; blocked?: string | null; next?: number; total?: number; name?: string; stage?: string | null }

const STAGES: Record<string, string> = { buscar: "Buscando al paciente en el SOM", nuevo: "Paciente nuevo", permitir: "Permitir sin MDA", subsecuente: "Subsecuente" };

function renderProgress(replay: ReplayStatus): void {
  const total = replay.total ?? 0;
  const done = Math.min(replay.next ?? 0, total);
  $("#running-detail").textContent = (replay.stage && STAGES[replay.stage]) || replay.name || "Recorrido grabado";
  $("#running-count").textContent = total ? `Paso ${done} de ${total}` : "";
  $("#running-fill").style.width = total ? `${Math.round((done / total) * 100)}%` : "0%";
  const track = $("#running-track");
  track.setAttribute("aria-valuemax", String(total));
  track.setAttribute("aria-valuenow", String(done));
}

async function refreshStatus(): Promise<void> {
  try {
    const response = (await send({ type: "router:status" })) as { ok: boolean; lastFill: LastFillResult | null; build?: string };
    if (response.build !== __ECHOMD_BUILD__) {
      // El popup se lee del disco al abrirse; el fondo y los scripts del portal solo al recargar la extensión.
      reloadWarning.hidden = false;
      reloadWarning.innerHTML = "<b>Recarga EchoMD.</b> ";
      reloadWarning.append(`La extensión corre una versión anterior (${response.build ?? "desconocida"}). Desactívala y actívala en la página de extensiones, y vuelve a abrir el portal.`);
      setState("Recarga", "", "error");
    } else {
      setState("Operativo", "", "success");
    }
    renderReport(response.lastFill);
  } catch {
    setState("Sin conexión", "El service worker no respondió.", "error");
  }
}

async function renderCronos(): Promise<void> {
  const session = await getCronosSession().catch(() => null);
  $("#cronos-status").textContent = session ? `Vigente hasta ${new Date(session.expiresAt).toLocaleDateString("es-MX")}` : "Sin vincular";
}

function renderReport(lastFill: LastFillResult | null): void {
  $("#fill-report").hidden = !lastFill;
  $("#report-label").hidden = !lastFill;
  if (!lastFill) return;
  const labels = { filled: "Llenado", "not-found": "No encontrado", "invalid-value": "Valor inválido" } as const;
  const filled = lastFill.fields.filter((field) => field.status === "filled").length;
  $("#report-summary").textContent = `${filled} campos llenados · ${lastFill.fields.length - filled} con error`;
  results.replaceChildren(...lastFill.fields.map((field) => {
    const item = document.createElement("li");
    item.dataset.status = field.status;
    item.textContent = `${field.key}: ${labels[field.status]}`;
    return item;
  }));
  undoButton.hidden = !lastFill.transactionId;
}

async function openClinic(): Promise<void> {
  const url = chrome.runtime.getURL("clinic/index.html");
  const [existing] = await chrome.tabs.query({ url });
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
  window.close();
}

function send(payload: InternalMessage): Promise<unknown> {
  return chrome.runtime.sendMessage(payload);
}

function tabOrigin(tab: chrome.tabs.Tab | undefined): string | null {
  try {
    const url = tab?.url ? new URL(tab.url) : null;
    return url && /^https?:$/.test(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

function setState(label: string, detail: string, state: "success" | "error"): void {
  indicator.textContent = label;
  indicator.dataset.state = state;
  statusMessage.textContent = detail;
}
