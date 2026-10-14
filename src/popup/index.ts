import "../ui.css";
import type { AuthStatus, InternalMessage } from "../shared/internal";
import type { RouterResponse } from "../shared/protocol";

const indicator = document.querySelector<HTMLSpanElement>("#status-indicator")!;
const message = document.querySelector<HTMLParagraphElement>("#status-message")!;
const demoButton = document.querySelector<HTMLButtonElement>("#run-demo")!;

void refreshStatus();

demoButton.addEventListener("click", async () => {
  setBusy(true);
  message.textContent = "Abriendo y preparando el formulario demo...";
  const response = (await send({ type: "demo:run" })) as RouterResponse;

  if (response.ok) {
    setState("Listo", `Se rellenaron ${response.data.fieldsFilled} campos en la demostración.`, "success");
  } else {
    setState("Atención", response.error.message, "error");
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
  demoButton.textContent = busy ? "Ejecutando..." : "Abrir y rellenar demo";
}

function setState(label: string, detail: string, state: "success" | "error"): void {
  indicator.textContent = label;
  indicator.dataset.state = state;
  message.textContent = detail;
}
