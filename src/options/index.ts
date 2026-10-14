import "../ui.css";
import { APP_IDS, APP_REGISTRY, type AppId } from "../apps/registry";
import type { AuthStatus, InternalMessage } from "../shared/internal";

const appsContainer = document.querySelector<HTMLDivElement>("#apps")!;
const feedback = document.querySelector<HTMLParagraphElement>("#feedback")!;

void render();

async function render(): Promise<void> {
  const response = (await send({ type: "auth:list" })) as { ok: boolean; apps: AuthStatus[] };
  const statusByApp = new Map(response.apps.map((status) => [status.app, status]));
  appsContainer.replaceChildren(...APP_IDS.map((app) => createAppSection(app, statusByApp.get(app))));
}

function createAppSection(app: AppId, status?: AuthStatus): HTMLElement {
  const registration = APP_REGISTRY[app];
  const section = document.createElement("section");
  section.className = "app-row";

  const expiryDefault = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 16);
  section.innerHTML = `
    <div class="app-meta">
      <div>
        <h2>${registration.name}</h2>
        <p>${registration.origins.join(" · ")}${registration.placeholder ? " (placeholder)" : ""}</p>
      </div>
      <span class="indicator" data-state="${status?.configured ? "success" : "idle"}">
        ${status?.configured ? "Vigente" : "Sin token"}
      </span>
    </div>
    <form data-app="${app}">
      <label>Token manual<input name="token" type="password" minlength="16" autocomplete="new-password" required /></label>
      <label>Vence el<input name="expiresAt" type="datetime-local" value="${expiryDefault}" required /></label>
      <div class="actions">
        <button class="primary" type="submit">Guardar token</button>
        <button class="text-button" type="button" data-remove="${app}" ${status?.configured ? "" : "disabled"}>Eliminar</button>
      </div>
    </form>
  `;

  section.querySelector("form")!.addEventListener("submit", handleSave);
  section.querySelector("[data-remove]")!.addEventListener("click", () => void handleRemove(app));
  return section;
}

async function handleSave(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const app = form.dataset.app as AppId;
  const data = new FormData(form);
  const expiresAt = new Date(String(data.get("expiresAt"))).getTime();

  const response = (await send({ type: "auth:set", app, token: String(data.get("token")), expiresAt })) as { ok: boolean; message?: string };
  feedback.textContent = response.ok ? `Token de ${APP_REGISTRY[app].name} guardado.` : (response.message ?? "No fue posible guardar el token.");
  if (response.ok) await render();
}

async function handleRemove(app: AppId): Promise<void> {
  await send({ type: "auth:remove", app });
  feedback.textContent = `Token de ${APP_REGISTRY[app].name} eliminado.`;
  await render();
}

function send(payload: InternalMessage): Promise<unknown> {
  return chrome.runtime.sendMessage(payload);
}
