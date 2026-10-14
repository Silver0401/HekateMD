import "../ui.css";
import type { AuthStatus, InternalMessage } from "../shared/internal";
import type { RouterResponse } from "../shared/protocol";

const indicator = document.querySelector<HTMLSpanElement>("#status-indicator")!;
const message = document.querySelector<HTMLParagraphElement>("#status-message")!;
const demoButton = document.querySelector<HTMLButtonElement>("#run-demo")!;
const learnButton = document.querySelector<HTMLButtonElement>("#learn-form")!;

void refreshStatus();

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

document.querySelector("#open-options")!.addEventListener("click", () => chrome.runtime.openOptionsPage());

async function refreshStatus(): Promise<void> {
  try {
    const response = (await send({ type: "router:status" })) as { ok: boolean; apps: AuthStatus[] };
    const configured = response.apps.filter((app) => app.configured).length;
    setState("Operativo", `${configured} de ${response.apps.length} aplicaciones tienen un token vigente.`, "success");
  } catch {
    setState("Sin conexión", "El service worker no respondió.", "error");
  }
}

function send(payload: InternalMessage): Promise<unknown> {
  return chrome.runtime.sendMessage(payload);
}

function setBusy(busy: boolean): void {
  demoButton.disabled = busy;
  learnButton.disabled = busy;
  demoButton.textContent = busy ? "Ejecutando..." : "Abrir y rellenar demo";
}

function setState(label: string, detail: string, state: "success" | "error"): void {
  indicator.textContent = label;
  indicator.dataset.state = state;
  message.textContent = detail;
}
