import "../ui.css";
import { APP_IDS, APP_REGISTRY, type AppId } from "../apps/registry";
import type { AuthStatus, InternalMessage } from "../shared/internal";
import { importLearnedConnectors, listLearnedConnectors, removeLearnedConnector, renameLearnedConnector, type LearnedConnector } from "../connectors/learned-store";
import { redeemCronosCode } from "../cronos/client";
import { clearCronosSession, getCronosSession, normalizeRelayUrl, type CronosEnvironment } from "../cronos/session-store";
import { importRecipes, listRecipes, removeRecipe, saveRecipe } from "../recipes/store";
import type { Recipe } from "../recipes/types";
import { getSomFlow, setSomFlow } from "../recipes/som-flow";

const RELAY_URL_KEY = "cronos-relay-url";

const appsContainer = document.querySelector<HTMLDivElement>("#apps")!;
const feedback = document.querySelector<HTMLParagraphElement>("#feedback")!;
const connectorsContainer = document.querySelector<HTMLDivElement>("#connectors")!;
const recipesContainer = document.querySelector<HTMLDivElement>("#recipes")!;

void render();
void renderConnectors();
void renderCronosLink();
void restoreRelayUrl();
void renderRecipes();
document.querySelector<HTMLFormElement>("#flow-form")!.addEventListener("submit", (event) => void saveFlow(event));
document.querySelector("#flow-clear")!.addEventListener("click", () => void clearFlow());

document.querySelector("#export-connectors")!.addEventListener("click", () => void exportConnectors());
document.querySelector<HTMLInputElement>("#import-connectors")!.addEventListener("change", (event) => void importConnectors(event));
document.querySelector("#export-recipes")!.addEventListener("click", () => void exportRecipes());
document.querySelector<HTMLInputElement>("#import-recipes")!.addEventListener("change", (event) => void importRecipeFile(event));
document.querySelector<HTMLFormElement>("#cronos-link-form")!.addEventListener("submit", (event) => void linkCronos(event));
document.querySelector("#unlink-cronos")!.addEventListener("click", () => void unlinkCronos());

async function renderCronosLink(): Promise<void> {
  const session = await getCronosSession();
  const indicator = document.querySelector<HTMLSpanElement>("#cronos-link-status")!;
  const via = session?.relayUrl ? " · vía Apps Script" : "";
  indicator.textContent = session ? `Vigente hasta ${new Date(session.expiresAt).toLocaleDateString("es-MX")}${via}` : "Sin vincular";
  indicator.dataset.state = session ? "success" : "idle";
}

async function linkCronos(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const data = new FormData(form);
  try {
    const relayUrl = data.get("transport") === "apps-script" ? normalizeRelayUrl(String(data.get("relayUrl") ?? "")) : undefined;
    await redeemCronosCode(
      String(data.get("code")),
      String(data.get("name")),
      String(data.get("environment")) as CronosEnvironment,
      relayUrl
    );
    if (relayUrl) await chrome.storage.local.set({ [RELAY_URL_KEY]: relayUrl });
    feedback.textContent = "Hekate quedó vinculado a Cronos con acceso de solo lectura.";
    form.reset();
    await restoreRelayUrl();
    await renderCronosLink();
  } catch (error) {
    showError(error);
  }
}

declare const __HEKATE_DEFAULT_RELAY_URL__: string;

async function restoreRelayUrl(): Promise<void> {
  const saved = (await chrome.storage.local.get(RELAY_URL_KEY))[RELAY_URL_KEY];
  // La última URL usada gana; si no hay, la precargada en el build.
  const value = typeof saved === "string" && saved ? saved : __HEKATE_DEFAULT_RELAY_URL__;
  if (value) document.querySelector<HTMLInputElement>('#cronos-link-form [name="relayUrl"]')!.value = value;
}

async function unlinkCronos(): Promise<void> {
  await clearCronosSession();
  feedback.textContent = "La sesión de Cronos se eliminó de esta PC.";
  await renderCronosLink();
}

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

async function renderConnectors(): Promise<void> {
  const connectors = await listLearnedConnectors();
  if (connectors.length === 0) {
    connectorsContainer.innerHTML = '<p class="empty-state">Todavía no hay conectores aprendidos.</p>';
    return;
  }
  connectorsContainer.replaceChildren(...connectors.map(createConnectorRow));
}

function createConnectorRow(connector: LearnedConnector): HTMLElement {
  const row = document.createElement("article");
  row.className = "connector-row";
  const info = document.createElement("div");
  const title = document.createElement("h3");
  const location = document.createElement("p");
  title.textContent = connector.name;
  location.textContent = `${connector.host}${connector.path}`;
  info.append(title, location);

  const actions = document.createElement("div");
  actions.className = "connector-actions";
  actions.append(
    connectorButton("Renombrar", async () => {
      const name = prompt("Nuevo nombre del conector", connector.name);
      if (name === null) return;
      await renameLearnedConnector(connector.id, name);
      feedback.textContent = "Conector renombrado.";
      await renderConnectors();
    }),
    connectorButton("Borrar", async () => {
      if (!confirm(`¿Borrar el conector ${connector.name}?`)) return;
      await removeLearnedConnector(connector.id);
      feedback.textContent = "Conector eliminado.";
      await renderConnectors();
    })
  );
  row.append(info, actions);
  return row;
}

function connectorButton(label: string, action: () => Promise<void>): HTMLButtonElement {
  const button = document.createElement("button");
  button.className = "text-button";
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", () => void action().catch(showError));
  return button;
}

async function exportConnectors(): Promise<void> {
  const blob = new Blob([JSON.stringify(await listLearnedConnectors(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "hekate-conectores.json";
  link.click();
  URL.revokeObjectURL(url);
}

async function importConnectors(event: Event): Promise<void> {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const count = await importLearnedConnectors(JSON.parse(await file.text()));
    feedback.textContent = `${count} conectores importados.`;
    await renderConnectors();
  } catch (error) {
    showError(error);
  } finally {
    input.value = "";
  }
}

async function renderRecipes(): Promise<void> {
  void renderFlow();
  const recipes = await listRecipes();
  if (!recipes.length) {
    recipesContainer.innerHTML = '<p class="empty-state">Todavía no hay recorridos grabados.</p>';
    return;
  }
  recipesContainer.replaceChildren(...recipes.map(recipeRow));
}

const FLOW_FIELDS = [["flow-buscar", "buscarId", /busca/i], ["flow-nuevo", "nuevoId", /nuevo|alta/i], ["flow-subsecuente", "subsecuenteId", /subsecuente|consulta/i]] as const;

async function renderFlow(): Promise<void> {
  const recipes = await listRecipes();
  const flow = await getSomFlow();
  for (const [id, key, hint] of FLOW_FIELDS) {
    const select = document.querySelector<HTMLSelectElement>(`#${id}`)!;
    select.replaceChildren(new Option("— Elige un recorrido —", ""), ...recipes.map((recipe) => new Option(`${recipe.name} · ${recipe.steps.length} pasos`, recipe.id)));
    select.value = flow?.[key] && recipes.some((recipe) => recipe.id === flow[key]) ? flow[key] : recipes.find((recipe) => hint.test(recipe.name))?.id ?? "";
  }
}

async function saveFlow(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const [buscarId, nuevoId, subsecuenteId] = FLOW_FIELDS.map(([id]) => document.querySelector<HTMLSelectElement>(`#${id}`)!.value);
  if (!buscarId || !nuevoId || !subsecuenteId) {
    feedback.textContent = "Elige los tres recorridos del Flujo SOM.";
    return;
  }
  await setSomFlow({ buscarId, nuevoId, subsecuenteId });
  feedback.textContent = "Flujo SOM guardado. En Pacientes de Cronos elige «Flujo SOM completo».";
}

async function clearFlow(): Promise<void> {
  await setSomFlow(null);
  feedback.textContent = "Flujo SOM quitado.";
  await renderFlow();
}

function recipeRow(recipe: Recipe): HTMLElement {
  const row = document.createElement("article");
  row.className = "connector-row";
  const info = document.createElement("div");
  const title = document.createElement("h3");
  const location = document.createElement("p");
  title.textContent = `${recipe.name}${recipe.isDefault ? " · predeterminada" : ""}`;
  location.textContent = `${recipe.portal.origin}${recipe.portal.path} · v${recipe.version} · ${recipe.steps.length} pasos · ${recipe.steps.filter((step) => step.action === "checkpoint").length} pausas de guardado`;
  const auto = document.createElement("label");
  auto.className = "check";
  const autoBox = document.createElement("input");
  autoBox.type = "checkbox";
  autoBox.checked = Boolean(recipe.autoSave);
  autoBox.addEventListener("change", async () => {
    await saveRecipe({ ...recipe, autoSave: autoBox.checked, updatedAt: Date.now() });
    feedback.textContent = autoBox.checked ? `«${recipe.name}»: guardado automático activado.` : `«${recipe.name}»: guardas tú cada sección.`;
  });
  auto.append(autoBox, document.createTextNode(" Guardar automáticamente cada sección (3 s para detener)"));
  info.append(title, location, auto);
  row.append(info, connectorButton("Borrar", async () => {
    if (!confirm(`¿Borrar el recorrido ${recipe.name}?`)) return;
    await removeRecipe(recipe.id);
    feedback.textContent = "Recorrido eliminado.";
    await renderRecipes();
  }));
  return row;
}

async function exportRecipes(): Promise<void> {
  downloadJson(await listRecipes(), "hekate-recorridos.json");
}

async function importRecipeFile(event: Event): Promise<void> {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const count = await importRecipes(JSON.parse(await file.text()));
    feedback.textContent = `${count} recorridos importados.`;
    await renderRecipes();
  } catch (error) {
    showError(error);
  } finally {
    input.value = "";
  }
}

function downloadJson(value: unknown, name: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function showError(error: unknown): void {
  feedback.textContent = error instanceof Error ? error.message : "La operación no pudo completarse.";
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
