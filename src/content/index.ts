import { getConnector } from "../connectors/registry";

interface FillMessage {
  type: "connector:fill";
  target: string;
  payload: Record<string, unknown>;
}

declare global {
  interface Window {
    __hekateContentReady?: boolean;
  }
}

if (!window.__hekateContentReady) {
  window.__hekateContentReady = true;

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || !isFillMessage(message)) return false;

    try {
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
