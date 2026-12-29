import "../ui.css";
import { redeemCronosCode } from "../cronos/client";
import { clearCronosSession, getCronosSession, normalizeRelayUrl, type CronosEnvironment } from "../cronos/session-store";
import { BUILTIN_RECIPES } from "../recipes/builtin-som";
import { importRecipes, listRecipes, removeRecipe } from "../recipes/store";
import type { Recipe } from "../recipes/types";

/**
 * Configuración de EchoMD: solo vinculación con Cronos y recorridos. Desde 0.5.0 quedan ocultas
 * (comentadas al final de este archivo y en options/index.html) las secciones de tokens de
 * aplicaciones, conectores aprendidos y Flujo SOM manual.
 */

const RELAY_URL_KEY = "cronos-relay-url";

const BUILTIN_DETAILS: Record<string, string> = {
  "builtin:som-buscar": "Busca en el SOM por nombre, apellidos y fecha de nacimiento",
  "builtin:som-nuevo": "Alta completa: datos, teléfono, antecedentes, exploración y diagnóstico",
  "builtin:som-subsecuente": "Consulta de un paciente existente, con antecedentes cuando están disponibles"
};

const feedback = document.querySelector<HTMLParagraphElement>("#feedback")!;
const recipesFeedback = document.querySelector<HTMLSpanElement>("#recipes-feedback")!;
const recipesContainer = document.querySelector<HTMLDivElement>("#recipes")!;
const advancedToggle = document.querySelector<HTMLButtonElement>("#advanced-toggle")!;

void renderCronosLink();
void restoreRelayUrl();
void renderRecipes();
renderBuiltinRecipes();

document.querySelector("#export-recipes")!.addEventListener("click", () => void exportRecipes());
document.querySelector<HTMLInputElement>("#import-recipes")!.addEventListener("change", (event) => void importRecipeFile(event));
document.querySelector<HTMLFormElement>("#cronos-link-form")!.addEventListener("submit", (event) => void linkCronos(event));
document.querySelector("#unlink-cronos")!.addEventListener("click", () => void unlinkCronos());
advancedToggle.addEventListener("click", () => {
  const open = advancedToggle.getAttribute("aria-expanded") !== "true";
  advancedToggle.setAttribute("aria-expanded", String(open));
  document.querySelector<HTMLElement>("#advanced")!.hidden = !open;
});

async function renderCronosLink(): Promise<void> {
  const session = await getCronosSession();
  const indicator = document.querySelector<HTMLSpanElement>("#cronos-link-status")!;
  const via = session?.relayUrl ? " · vía Apps Script" : "";
  indicator.textContent = session ? `Vigente hasta ${new Date(session.expiresAt).toLocaleDateString("es-MX")}${via}` : "Sin vincular";
  indicator.dataset.state = session ? "success" : "idle";
  document.querySelector<HTMLButtonElement>("#unlink-cronos")!.hidden = !session;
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
    feedback.textContent = "EchoMD quedó vinculado a Cronos con acceso de solo lectura.";
    form.reset();
    await restoreRelayUrl();
    await renderCronosLink();
  } catch (error) {
    showError(error);
  }
}

declare const __ECHOMD_DEFAULT_RELAY_URL__: string;

async function restoreRelayUrl(): Promise<void> {
  const saved = (await chrome.storage.local.get(RELAY_URL_KEY))[RELAY_URL_KEY];
  // La última URL usada gana; si no hay, la precargada en el build.
  const value = typeof saved === "string" && saved ? saved : __ECHOMD_DEFAULT_RELAY_URL__;
  if (value) document.querySelector<HTMLInputElement>('#cronos-link-form [name="relayUrl"]')!.value = value;
}

async function unlinkCronos(): Promise<void> {
  await clearCronosSession();
  feedback.textContent = "La sesión de Cronos se eliminó de esta PC.";
  await renderCronosLink();
}

function renderBuiltinRecipes(): void {
  document.querySelector("#builtin-recipes")!.replaceChildren(...BUILTIN_RECIPES.map((recipe) => {
    const item = document.createElement("li");
    item.className = "recipe-row";
    const info = document.createElement("div");
    const title = document.createElement("h3");
    const detail = document.createElement("p");
    detail.className = "detail";
    title.textContent = recipe.name;
    detail.textContent = BUILTIN_DETAILS[recipe.id] ?? `${recipe.steps.length} pasos`;
    const badge = document.createElement("span");
    badge.className = "indicator";
    badge.dataset.state = "success";
    badge.textContent = "Incluido";
    info.append(title, detail);
    item.append(info, badge);
    return item;
  }));
}

async function renderRecipes(): Promise<void> {
  const recipes = await listRecipes();
  if (!recipes.length) {
    recipesContainer.innerHTML = '<p class="empty-state">Todavía no has grabado recorridos.</p>';
    return;
  }
  recipesContainer.replaceChildren(...recipes.map(recipeRow));
}

function connectorButton(label: string, action: () => Promise<void>): HTMLButtonElement {
  const button = document.createElement("button");
  button.className = "text-button";
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", () => void action().catch(showError));
  return button;
}

function recipeRow(recipe: Recipe): HTMLElement {
  const row = document.createElement("article");
  row.className = "recipe-row";
  const info = document.createElement("div");
  const title = document.createElement("h3");
  const location = document.createElement("p");
  title.textContent = recipe.name;
  location.className = "detail";
  location.textContent = `${new URL(recipe.portal.origin).host} · ${recipe.steps.length} pasos`;
  info.append(title, location);
  row.append(info, connectorButton("Borrar", async () => {
    if (!confirm(`¿Borrar el recorrido ${recipe.name}?`)) return;
    await removeRecipe(recipe.id);
    recipesFeedback.textContent = "Recorrido eliminado.";
    await renderRecipes();
  }));
  return row;
}

async function exportRecipes(): Promise<void> {
  downloadJson(await listRecipes(), "echomd-recorridos.json");
}

async function importRecipeFile(event: Event): Promise<void> {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const count = await importRecipes(JSON.parse(await file.text()));
    recipesFeedback.textContent = `${count} recorridos importados.`;
    await renderRecipes();
  } catch (error) {
    recipesFeedback.textContent = error instanceof Error ? error.message : "No se pudo importar el JSON.";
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

/* ---------- Secciones ocultas desde 0.5.0 ----------
 * Tokens de aplicaciones (Cronos, Temis, Hermes), conectores aprendidos y Flujo SOM manual.
 * Para reactivarlas: descomentar este bloque, su HTML en options/index.html y sus imports
 * (APP_IDS/APP_REGISTRY, learned-store, getSomFlow/setSomFlow, InternalMessage).

 * async function render(): Promise<void> {
 *   const response = (await send({ type: "auth:list" })) as { ok: boolean; apps: AuthStatus[] };
 *   const statusByApp = new Map(response.apps.map((status) => [status.app, status]));
 *   appsContainer.replaceChildren(...APP_IDS.map((app) => createAppSection(app, statusByApp.get(app))));
 * }
 *
 * function createAppSection(app: AppId, status?: AuthStatus): HTMLElement {
 *   const registration = APP_REGISTRY[app];
 *   const section = document.createElement("section");
 *   section.className = "app-row";
 *
 *   const expiryDefault = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 16);
 *   section.innerHTML = `
 *     <div class="app-meta">
 *       <div>
 *         <h2>${registration.name}</h2>
 *         <p>${registration.origins.join(" · ")}${registration.placeholder ? " (placeholder)" : ""}</p>
 *       </div>
 *       <span class="indicator" data-state="${status?.configured ? "success" : "idle"}">
 *         ${status?.configured ? "Vigente" : "Sin token"}
 *       </span>
 *     </div>
 *     <form data-app="${app}">
 *       <label>Token manual<input name="token" type="password" minlength="16" autocomplete="new-password" required /></label>
 *       <label>Vence el<input name="expiresAt" type="datetime-local" value="${expiryDefault}" required /></label>
 *       <div class="actions">
 *         <button class="primary" type="submit">Guardar token</button>
 *         <button class="text-button" type="button" data-remove="${app}" ${status?.configured ? "" : "disabled"}>Eliminar</button>
 *       </div>
 *     </form>
 *   `;
 *
 *   section.querySelector("form")!.addEventListener("submit", handleSave);
 *   section.querySelector("[data-remove]")!.addEventListener("click", () => void handleRemove(app));
 *   return section;
 * }
 *
 * async function renderConnectors(): Promise<void> {
 *   const connectors = await listLearnedConnectors();
 *   if (connectors.length === 0) {
 *     connectorsContainer.innerHTML = '<p class="empty-state">Todavía no hay conectores aprendidos.</p>';
 *     return;
 *   }
 *   connectorsContainer.replaceChildren(...connectors.map(createConnectorRow));
 * }
 *
 * function createConnectorRow(connector: LearnedConnector): HTMLElement {
 *   const row = document.createElement("article");
 *   row.className = "connector-row";
 *   const info = document.createElement("div");
 *   const title = document.createElement("h3");
 *   const location = document.createElement("p");
 *   title.textContent = connector.name;
 *   location.textContent = `${connector.host}${connector.path}`;
 *   info.append(title, location);
 *
 *   const actions = document.createElement("div");
 *   actions.className = "connector-actions";
 *   actions.append(
 *     connectorButton("Renombrar", async () => {
 *       const name = prompt("Nuevo nombre del conector", connector.name);
 *       if (name === null) return;
 *       await renameLearnedConnector(connector.id, name);
 *       feedback.textContent = "Conector renombrado.";
 *       await renderConnectors();
 *     }),
 *     connectorButton("Borrar", async () => {
 *       if (!confirm(`¿Borrar el conector ${connector.name}?`)) return;
 *       await removeLearnedConnector(connector.id);
 *       feedback.textContent = "Conector eliminado.";
 *       await renderConnectors();
 *     })
 *   );
 *   row.append(info, actions);
 *   return row;
 * }
 *
 * function connectorButton(label: string, action: () => Promise<void>): HTMLButtonElement {
 *   const button = document.createElement("button");
 *   button.className = "text-button";
 *   button.type = "button";
 *   button.textContent = label;
 *   button.addEventListener("click", () => void action().catch(showError));
 *   return button;
 * }
 *
 * async function exportConnectors(): Promise<void> {
 *   const blob = new Blob([JSON.stringify(await listLearnedConnectors(), null, 2)], { type: "application/json" });
 *   const url = URL.createObjectURL(blob);
 *   const link = document.createElement("a");
 *   link.href = url;
 *   link.download = "echomd-conectores.json";
 *   link.click();
 *   URL.revokeObjectURL(url);
 * }
 *
 * async function importConnectors(event: Event): Promise<void> {
 *   const input = event.currentTarget as HTMLInputElement;
 *   const file = input.files?.[0];
 *   if (!file) return;
 *   try {
 *     const count = await importLearnedConnectors(JSON.parse(await file.text()));
 *     feedback.textContent = `${count} conectores importados.`;
 *     await renderConnectors();
 *   } catch (error) {
 *     showError(error);
 *   } finally {
 *     input.value = "";
 *   }
 * }
 *
 * const FLOW_FIELDS = [["flow-buscar", "buscarId", /busca/i], ["flow-nuevo", "nuevoId", /nuevo|alta/i], ["flow-subsecuente", "subsecuenteId", /subsecuente|consulta/i]] as const;
 *
 * async function renderFlow(): Promise<void> {
 *   const recipes = await listRecipes();
 *   const flow = await getSomFlow();
 *   for (const [id, key, hint] of FLOW_FIELDS) {
 *     const select = document.querySelector<HTMLSelectElement>(`#${id}`)!;
 *     select.replaceChildren(new Option("— Elige un recorrido —", ""), ...recipes.map((recipe) => new Option(`${recipe.name} · ${recipe.steps.length} pasos`, recipe.id)));
 *     select.value = flow?.[key] && recipes.some((recipe) => recipe.id === flow[key]) ? flow[key] : recipes.find((recipe) => hint.test(recipe.name))?.id ?? "";
 *   }
 * }
 *
 * async function saveFlow(event: SubmitEvent): Promise<void> {
 *   event.preventDefault();
 *   const [buscarId, nuevoId, subsecuenteId] = FLOW_FIELDS.map(([id]) => document.querySelector<HTMLSelectElement>(`#${id}`)!.value);
 *   if (!buscarId || !nuevoId || !subsecuenteId) {
 *     feedback.textContent = "Elige los tres recorridos del Flujo SOM.";
 *     return;
 *   }
 *   await setSomFlow({ buscarId, nuevoId, subsecuenteId });
 *   feedback.textContent = "Flujo SOM guardado. En Pacientes de Cronos elige «Flujo SOM completo».";
 * }
 *
 * async function clearFlow(): Promise<void> {
 *   await setSomFlow(null);
 *   feedback.textContent = "Flujo SOM quitado.";
 *   await renderFlow();
 * }
 *
 * async function handleSave(event: SubmitEvent): Promise<void> {
 *   event.preventDefault();
 *   const form = event.currentTarget as HTMLFormElement;
 *   const app = form.dataset.app as AppId;
 *   const data = new FormData(form);
 *   const expiresAt = new Date(String(data.get("expiresAt"))).getTime();
 *
 *   const response = (await send({ type: "auth:set", app, token: String(data.get("token")), expiresAt })) as { ok: boolean; message?: string };
 *   feedback.textContent = response.ok ? `Token de ${APP_REGISTRY[app].name} guardado.` : (response.message ?? "No fue posible guardar el token.");
 *   if (response.ok) await render();
 * }
 *
 * async function handleRemove(app: AppId): Promise<void> {
 *   await send({ type: "auth:remove", app });
 *   feedback.textContent = `Token de ${APP_REGISTRY[app].name} eliminado.`;
 *   await render();
 * }
 *
 */
