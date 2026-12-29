import { expect, test, chromium, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { spawn, type ChildProcess } from "node:child_process";

const extensionId = "fimdpeonhpgaffmffbchdlljmgbccnoc";
const token = "token-pruebas-echomd-2026";
const extensionPath = resolve(".e2e-extension");
const SOM = "http://localhost:4100";

let context: BrowserContext;
let worker: Worker;
let portal: Page;

test.beforeAll(async () => {
  await rm(extensionPath, { force: true, recursive: true });
  await mkdir(extensionPath, { recursive: true });
  await cp(resolve("dist"), extensionPath, { recursive: true });
  const manifestPath = resolve(extensionPath, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.host_permissions.push("http://localhost:3000/*", `${SOM}/*`);
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  });
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  expect(worker.url()).toContain(extensionId);
  await worker.evaluate(({ token }) => chrome.storage.local.set({
    "auth:cronos": { token, expiresAt: Date.now() + 3_600_000 }
  }), { token });
  portal = await context.newPage();
  await portal.goto("http://localhost:3000/portal/patient");
});

test.afterAll(async () => {
  await context?.close();
  await rm(extensionPath, { force: true, recursive: true });
});

test("aprende, rellena sin enviar, reporta y deshace en formulario e iframe", async () => {
  await startLearning(portal);
  await mapField(portal, "nombre", "#patient-name-primary");
  await mapField(portal, "apellidos", "[name=familyName]");
  await mapField(portal, "fechaNacimiento", "#birth-date");
  await mapField(portal, "sexo", "#patient-sex");
  await mapField(portal, "diagnostico", "input[value=follow-up]");
  await mapField(portal, "notas", "#consent");
  await mapFrameField(portal, "telefono", "#contact-phone");
  await portal.locator("#echomd-name").fill("Portal mock paciente");
  await portal.locator("#echomd-save").click();

  const connectorId = await learnedConnectorId("/portal/patient");
  await portal.locator("#patient-name-primary").evaluate((field) => field.removeAttribute("id"));
  const response = await sendFromEmitter(connectorId, {
    nombre: "Ada",
    apellidos: "Prueba Local",
    fechaNacimiento: "1990-01-01",
    sexo: "Femenino",
    diagnostico: "Seguimiento",
    notas: false,
    telefono: "5550001122"
  });

  expect(response.ok).toBe(true);
  expect(response.data.fields).toHaveLength(7);
  expect(response.data.fields.every((field: { status: string }) => field.status === "filled")).toBe(true);
  await expect(portal.locator("[name=givenName]")).toHaveValue("Ada");
  await expect(portal.locator("[name=familyName]")).toHaveValue("Prueba Local");
  await expect(portal.locator("#birth-date")).toHaveValue("1990-01-01");
  await expect(portal.locator("#patient-sex")).toHaveValue("female");
  await expect(portal.locator("input[value=follow-up]")).toBeChecked();
  await expect(portal.locator("#consent")).not.toBeChecked();
  await expect(portal.frameLocator("iframe").locator("#contact-phone")).toHaveValue("5550001122");
  expect(await portal.evaluate(() => window.__mockSubmitCount ?? 0)).toBe(0);
  await expect(portal.locator("#controlled-state")).toContainText('"givenName": "Ada"');

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/index.html`);
  await expect(popup.locator("#step-patients")).toBeVisible();
  await expect(popup.locator("#open-clinic")).toHaveText("Ver pacientes");
  await expect(popup.locator("#status-details")).not.toHaveAttribute("open", "");
  await expect(popup.locator("#field-results li")).toHaveCount(7);
  // Último llenado y Deshacer viven escondidos en «Versión y estado».
  await popup.locator("#status-details summary").click();
  await popup.locator("#undo-fill").click();
  await expect(popup.locator("#status-indicator")).toHaveText("Restaurado");
  await popup.close();
  await expect(portal.locator("[name=givenName]")).toHaveValue("");
  await expect(portal.frameLocator("iframe").locator("#contact-phone")).toHaveValue("");
});

test("aprende una ruta SPA y reporta campo ausente y valor inválido", async () => {
  await portal.locator('[data-route="/portal/encounter"]').click();
  await expect(portal).toHaveURL(/\/portal\/encounter$/);
  await startLearning(portal);
  await mapField(portal, "diagnostico", "#diagnosis");
  await mapField(portal, "motivoConsulta", "#reason");
  await mapField(portal, "notas", "#notes");
  await portal.locator("#echomd-name").fill("Portal mock consulta");
  await portal.locator("#echomd-save").click();
  const connectorId = await learnedConnectorId("/portal/encounter");

  await portal.locator("#reason").evaluate((field) => field.remove());
  const response = await sendFromEmitter(connectorId, {
    diagnostico: "Opción inexistente",
    motivoConsulta: "Valoración ficticia",
    notas: "Texto clínico simulado"
  });

  expect(response.ok).toBe(true);
  expect(response.data.fields).toEqual([
    { key: "diagnostico", status: "invalid-value" },
    { key: "motivoConsulta", status: "not-found" },
    { key: "notas", status: "filled" }
  ]);
  await expect(portal.locator("#notes")).toHaveValue("Texto clínico simulado");
  expect(await portal.evaluate(() => window.__mockSubmitCount ?? 0)).toBe(0);
});

test("captura un diagnóstico sin valores del formulario", async () => {
  await portal.goto("http://localhost:3000/portal/patient");
  const tabId = await tabIdFor(portal.url());
  await worker.evaluate((tabId) => chrome.scripting.executeScript({ target: { tabId }, files: ["content/index.js"] }), tabId);
  const response = await worker.evaluate((tabId) => chrome.tabs.sendMessage(tabId, { type: "diagnostic:capture" }), tabId);

  expect(response.ok).toBe(true);
  expect(response.structure.fields).toContainEqual({ tag: "input", type: "text", id: "patient-name-primary", name: "givenName", frame: null });
  expect(response.structure.fields).toContainEqual({ tag: "input", type: "text", id: "contact-phone", name: "phone", frame: 0 });
  expect(JSON.stringify(response.structure)).not.toContain("Ada");
  expect(JSON.stringify(response.structure)).not.toContain("5550001122");
});

test("graba y reproduce pantallas, modal tardío, combo dependiente e iframe y guarda sola", async () => {
  await portal.goto("http://localhost:3000/portal/workflow");
  await startRecording(portal);
  await portal.locator("#workflow-name").fill("Paciente Temporal E2E");
  await portal.locator("#workflow-next").click();
  await portal.locator("#workflow-region").selectOption("norte");
  await expect(portal.locator('#workflow-facility option[value="clinica-b"]')).toBeAttached();
  await portal.locator("#workflow-facility").selectOption("clinica-b");
  await portal.locator("#workflow-open-modal").click();
  await expect(portal.locator("#workflow-modal")).toBeVisible();
  await portal.locator("#workflow-reference").fill("CATALOGO-7");
  await portal.frameLocator('iframe[title="Detalle adicional del flujo"]').locator("#workflow-frame-note").fill("5551112233");
  await portal.locator("#workflow-save").click();
  // Al grabar, el Guardar del usuario sí se ejecuta (paciente de prueba) y queda como clic.
  expect(await portal.evaluate(() => window.__mockSubmitCount ?? 0)).toBe(1);
  await portal.locator("#echomd-record-stop").click();

  await assignSlot(portal, "Nombre completo", "patient", "nombreCompleto");
  await assignSlot(portal, "Estado", "fixed");
  await assignSlot(portal, "Unidad", "fixed");
  await assignSlot(portal, "Referencia fija", "fixed");
  await assignSlot(portal, "Nota del iframe", "patient", "telefono");
  await portal.locator("#echomd-recipe-name").fill("Primera vez E2E");
  await portal.locator("#echomd-recipe-save").click();
  await expect(portal.locator("#echomd-recorder")).toHaveCount(0);

  const stored = await worker.evaluate(async () => JSON.stringify((await chrome.storage.local.get("recipes")).recipes));
  expect(stored).not.toContain("Paciente Temporal E2E");
  expect(stored).not.toContain("5551112233");
  expect(stored).toContain("CATALOGO-7");

  await portal.reload();
  const recipeId = await recipeIdByName("Primera vez E2E");
  const resultPromise = bg({ type: "replay:start", recipeId, payload: { nombreCompleto: "Ada Ficticia", telefono: "5550001122" }, patientId: "e2e" });

  await expect(portal.locator("#workflow-screen-2")).toBeVisible();
  await expect(portal.locator("#workflow-region")).toHaveValue("norte");
  await expect(portal.locator("#workflow-facility")).toHaveValue("clinica-b");
  await expect(portal.locator("#workflow-modal")).toBeVisible();
  await expect(portal.locator("#workflow-reference")).toHaveValue("CATALOGO-7");
  await expect(portal.frameLocator('iframe[title="Detalle adicional del flujo"]').locator("#workflow-frame-note")).toHaveValue("5550001122");
  const result = await resultPromise;
  expect(result.ok).toBe(true);
  expect(result.data.fieldsFilled).toBe(5);
  expect(result.data.status).toBe("done");
  // La recarga reinició el contador del mock: el único envío es el Guardar que EchoMD pulsó sola.
  expect(await portal.evaluate(() => window.__mockSubmitCount ?? 0)).toBe(1);
  await expect(portal.locator("#echomd-replay-review")).toBeVisible();
  await expect(portal.locator("#echomd-replay-review")).toContainText("Recorrido terminado");
});

test("vincula, lista, imprime y rellena desde el backend Cronos local", async () => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options/index.html`);
  await options.locator('#cronos-link-form [name="code"]').fill("ECHOMD01");
  await options.locator('#cronos-link-form [name="name"]').fill("PC E2E");
  // Conexión y backend están en «Opciones avanzadas», escondidas al inicio.
  await expect(options.locator('#cronos-link-form [name="transport"]')).toBeHidden();
  await options.locator("#advanced-toggle").click();
  await options.locator('#cronos-link-form [name="transport"]').selectOption("direct");
  await options.locator('#cronos-link-form [name="environment"]').selectOption("local");
  await options.locator("#cronos-link-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(options.locator("#cronos-link-status")).toContainText("Vigente");
  await expect(options.locator("#builtin-recipes li")).toHaveCount(4);
  await options.close();

  await portal.goto("http://localhost:3000/portal/patient");
  const clinic = await context.newPage();
  await clinic.goto(`chrome-extension://${extensionId}/clinic/index.html`);
  await expect(clinic.locator("#patients button")).toHaveCount(1);
  await clinic.locator("#patients button").click();
  await expect(clinic.locator(".patient-heading h2")).toHaveText("Ada Prueba Local");
  await expect(clinic.locator(".note-text")).toContainText("Evolución ficticia");
  await expect(clinic.locator("#prescription-list .prescription-card")).toHaveCount(1);
  await expect(clinic.locator("#study-request-list")).toContainText("Biometría hemática");
  await expect(clinic.locator("#note-panel")).toBeHidden();
  await clinic.locator("#note-toggle").click();
  await expect(clinic.locator("#note-panel")).toBeVisible();

  await clinic.evaluate(() => {
    window.print = () => { window.__printCalled = true; };
  });
  await clinic.locator("#prescription-list .prescription-card button").click();
  expect(await clinic.evaluate(() => window.__printCalled)).toBe(true);
  await expect(clinic.locator(".prescription-print")).toContainText("Medicamento ficticio");

  // «Registro Automático» encuentra el formulario aprendido de la pestaña del portal.
  await clinic.locator("#auto-register").click();
  await expect(clinic.locator("#fill-feedback")).toContainText("campos rellenados");
  await expect(portal.locator("[name=givenName]")).toHaveValue("Ada");
  await expect(portal.locator("[name=familyName]")).toHaveValue("Prueba Local");
  await expect(portal.frameLocator("iframe").locator("#contact-phone")).toHaveValue("525550001122");
  expect(await portal.evaluate(() => window.__mockSubmitCount ?? 0)).toBe(0);

  const storage = await worker.evaluate(async () => JSON.stringify({
    local: await chrome.storage.local.get(),
    session: await chrome.storage.session.get()
  }));
  for (const phi of ["Ada Prueba Local", "MOCK900101MNLCCC01", "Evolución ficticia", "Medicamento ficticio", "5550001122"]) {
    expect(storage).not.toContain(phi);
  }
  await clinic.close();
});

test("graba y reproduce un portal WebForms multipágina y guarda cada sección sola", async () => {
  await fetch("http://localhost:3000/legacy/reset", { method: "POST" });
  await portal.goto("http://localhost:3000/legacy/datos.aspx");
  await startRecording(portal);
  await portal.locator("#ctl00_txtNombre").fill("Paciente Prueba SOM");
  await portal.locator("#ctl00_ddlSexo").selectOption("F");
  await portal.locator("#ctl00_txtFechaNac").fill("15/03/1988");
  await portal.locator("#ctl00_btnGuardar").click();

  await portal.waitForURL("**/legacy/nota.aspx");
  await expect(portal.locator("#echomd-recorder")).toBeVisible();
  await expect(portal.locator("#echomd-recorder #echomd-record-count")).toHaveText("4 pasos");
  await portal.locator("#ctl00_txtNota").fill("Nota de prueba grabada");
  await portal.locator("#ctl00_txtCie").fill("Z00");
  await portal.locator("#ctl00_lnkGuardar").click();

  await portal.waitForURL("**/legacy/fin.aspx");
  await expect(portal.locator("#echomd-recorder #echomd-record-count")).toHaveText("7 pasos");
  await portal.locator("#echomd-record-stop").click();
  await assignSlot(portal, "Nombre del paciente", "patient", "nombreCompleto");
  await assignSlot(portal, "Sexo", "patient", "sexo");
  await slotRow(portal, "Sexo").locator("[data-sex-female]").fill("F");
  await slotRow(portal, "Sexo").locator("[data-sex-male]").fill("M");
  await assignSlot(portal, "Fecha de nacimiento", "patient", "fechaNacimiento");
  await slotRow(portal, "Fecha de nacimiento").locator("[data-date]").selectOption("DD/MM/YYYY");
  await assignSlot(portal, "Nota de evolución", "patient", "notas");
  await assignSlot(portal, "CIE-10", "patient", "cie");
  // Botón imagen (asp:ImageButton) y enlace con solo ícono: clics normales, sin pausa.
  await expect(portal.locator("#echomd-clicks input[data-pause]")).toHaveCount(0);
  await portal.locator("#echomd-recipe-name").fill("SOM consulta E2E");
  await portal.locator("#echomd-recipe-save").click();
  await expect(portal.locator("#echomd-recorder")).toHaveCount(0);

  const stored = await worker.evaluate(async () => JSON.stringify((await chrome.storage.local.get("recipes")).recipes));
  for (const typed of ["Paciente Prueba SOM", "15/03/1988", "Nota de prueba grabada"]) expect(stored).not.toContain(typed);
  const recipe = JSON.parse(stored).find((item: { name: string }) => item.name === "SOM consulta E2E");
  expect(recipe.portal.path).toBe("/legacy/datos.aspx");
  expect(recipe.steps.filter((step: { action: string }) => step.action === "checkpoint")).toHaveLength(0);
  expect((await (await fetch("http://localhost:3000/legacy/state")).json()).saves).toBe(2);

  // Reproducción real: vista clínica con el paciente del backend mock.
  await portal.goto("http://localhost:3000/legacy/datos.aspx");
  const clinic = await context.newPage();
  await clinic.goto(`chrome-extension://${extensionId}/clinic/index.html`);
  await clinic.locator("#patients button").click();
  await expect(clinic.locator(".patient-heading h2")).toHaveText("Ada Prueba Local");
  // «Registro Automático» encuentra el recorrido grabado para la ruta abierta en el portal.
  await clinic.locator("#auto-register").click();
  await expect(clinic.locator("#fill-feedback")).toContainText("EchoMD");

  // EchoMD llena, pulsa Guardar, sigue sola en la página siguiente y pulsa el Guardar final.
  await portal.waitForURL("**/legacy/fin.aspx");
  await expect(portal.locator("#echomd-replay-review")).toBeVisible();
  await expect(portal.locator("#echomd-replay-review")).toContainText("Recorrido terminado");
  const state = await (await fetch("http://localhost:3000/legacy/state")).json();
  expect(state.saves).toBe(4);
  expect(state.datos["ctl00$txtNombre"]).toBe("Ada Prueba Local");
  expect(state.datos["ctl00$ddlSexo"]).toBe("F");
  expect(state.datos["ctl00$txtFechaNac"]).toBe("01/01/1990");
  expect(state.nota["ctl00$txtNota"]).toBe("Evolución ficticia para prueba local.");
  expect(state.nota["ctl00$txtCie"]).toBe("Z09");

  const storage = await worker.evaluate(async () => JSON.stringify({ local: await chrome.storage.local.get(), session: await chrome.storage.session.get() }));
  for (const phi of ["Ada Prueba Local", "Evolución ficticia", "MOCK900101MNLCCC01"]) expect(storage).not.toContain(phi);
  await clinic.close();
});

test("postback parcial (UpdatePanel): espera a que termine cada Guardar y no escribe en la sección vieja", async () => {
  await fetch("http://localhost:3000/legacy/parcial/reset", { method: "POST" });
  await portal.goto("http://localhost:3000/legacy/parcial.aspx");
  const page = { origin: "http://localhost:3000", path: "/legacy/parcial.aspx" };
  const step = (id: string, action: string, label: string, css: string, source?: unknown) =>
    ({ id, action, label, selectors: [{ strategy: "id", value: css }], page, ...(source ? { source } : {}) });
  const recipe = {
    version: 1, id: "e2e-parcial", name: "Parcial E2E", portal: page, timeoutMs: 15_000, isDefault: false, createdAt: Date.now(), updatedAt: Date.now(),
    steps: [
      step("p1", "set", "Nombre", "#ctl00_txtNombre1", { type: "fixed", value: "Ana" }),
      step("p2", "click", "Guardar", "#ctl00_btnGuardar1"),
      step("p3", "set", "Sin antecedentes", "#ctl00_chkSeccion2", { type: "fixed", value: true }),
      step("p4", "set", "Nota", "#ctl00_txtNota2", { type: "fixed", value: "nota dos" }),
      step("p5", "click", "Guardar", "#ctl00_btnGuardar2")
    ]
  };
  await worker.evaluate(async (item) => {
    const current = ((await chrome.storage.local.get("recipes")).recipes ?? []) as Array<{ id: string }>;
    await chrome.storage.local.set({ recipes: [...current.filter((entry) => entry.id !== item.id), item] });
  }, recipe);

  const started = Date.now();
  const result = await bg({ type: "replay:start", recipeId: "e2e-parcial", payload: {}, patientId: "e2e" });
  expect(result.ok).toBe(true);
  await expect.poll(async () => (await (await fetch("http://localhost:3000/legacy/parcial/state")).json()).saves.length, { timeout: 20_000 }).toBe(2);
  const elapsed = Date.now() - started;
  const { saves } = await (await fetch("http://localhost:3000/legacy/parcial/state")).json();
  expect(saves[0]["ctl00$btnGuardar1"]).toBe("Guardar");
  expect(saves[0]["ctl00$txtNombre1"]).toBe("Ana");
  // La sección 2 se llenó DESPUÉS de que el panel se volvió a pintar: el segundo Guardar la trae completa.
  expect(saves[1]["ctl00$btnGuardar2"]).toBe("Guardar");
  expect(saves[1]["ctl00$chkSeccion2"]).toBe("on");
  expect(saves[1]["ctl00$txtNota2"]).toBe("nota dos");
  // Dos postbacks de 2.5 s: sin esperas fijas de 10–30 s por Guardar.
  expect(elapsed).toBeLessThan(12_000);
});

function slotRow(page: Page, label: string) {
  return page.locator("#echomd-slots article").filter({ has: page.locator("strong", { hasText: label }) });
}

async function startLearning(page: Page): Promise<void> {
  const tabId = await tabIdFor(page.url());
  await worker.evaluate((tabId) => chrome.scripting.executeScript({ target: { tabId }, files: ["content/index.js"] }), tabId);
  const response = await worker.evaluate((tabId) => chrome.tabs.sendMessage(tabId, { type: "learner:start" }), tabId);
  expect(response.ok).toBe(true);
  await expect(page.locator("#echomd-name")).toBeVisible();
}

async function startRecording(page: Page): Promise<void> {
  const tabId = await tabIdFor(page.url());
  const response = await bg({ type: "rec:start", tabId });
  expect(response.ok).toBe(true);
  await expect(page.locator("#echomd-recorder")).toBeVisible();
}

/** Mensaje interno al background desde una página de la extensión (como el popup). */
async function bg(message: Record<string, unknown>): Promise<any> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options/index.html`);
  const response = await page.evaluate((payload) => chrome.runtime.sendMessage(payload), message);
  await page.close();
  return response;
}

async function recipeIdByName(name: string): Promise<string> {
  return worker.evaluate(async (name) => ((await chrome.storage.local.get("recipes")).recipes as Array<{ id: string; name: string }>).find((item) => item.name === name)!.id, name);
}

async function assignSlot(page: Page, label: string, source: "patient" | "fixed" | "prompt", key?: string): Promise<void> {
  const row = page.locator("#echomd-slots article").filter({ has: page.locator("strong", { hasText: label }) });
  await row.locator("[data-source]").selectOption(source);
  if (key) await row.locator("[data-key]").selectOption(key);
}

async function mapField(page: Page, key: string, selector: string): Promise<void> {
  await page.locator("#echomd-key").selectOption(key);
  await page.locator(selector).click({ force: true });
}

async function mapFrameField(page: Page, key: string, selector: string): Promise<void> {
  await page.locator("#echomd-key").selectOption(key);
  await page.frameLocator("iframe").locator(selector).click({ force: true });
}

async function learnedConnectorId(path: string): Promise<string> {
  return worker.evaluate(async (path) => {
    const connectors = (await chrome.storage.local.get("learned-connectors"))["learned-connectors"];
    return connectors.find((connector: { path: string }) => connector.path === path).id;
  }, path);
}

async function sendFromEmitter(target: string, payload: Record<string, unknown>): Promise<any> {
  const emitter = await context.newPage();
  await emitter.goto("http://localhost:3000/emitter");
  const response = await emitter.evaluate(({ extensionId, target, token, payload }) => chrome.runtime.sendMessage(extensionId, {
    app: "cronos",
    action: "fill",
    target,
    token,
    payload
  }), { extensionId, target, token, payload });
  await emitter.close();
  return response;
}

async function tabIdFor(url: string): Promise<number> {
  return worker.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((item) => item.url === url);
    if (tab?.id === undefined) throw new Error(`No se encontró la pestaña ${url}`);
    return tab.id;
  }, url);
}

declare global {
  interface Window {
    __mockSubmitCount?: number;
    __printCalled?: boolean;
  }
}

test("vincula y consulta pacientes a través del relay estilo Apps Script", async () => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options/index.html`);
  await options.locator('#cronos-link-form [name="code"]').fill("ECHOMD01");
  await options.locator('#cronos-link-form [name="name"]').fill("PC Relay");
  await options.locator("#advanced-toggle").click();
  await options.locator('#cronos-link-form [name="transport"]').selectOption("apps-script");
  await options.locator('#cronos-link-form [name="relayUrl"]').fill("https://evil.example/macros/s/x/exec");
  await options.locator("#cronos-link-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(options.locator("#feedback")).toContainText("script.google.com");

  await options.locator('#cronos-link-form [name="relayUrl"]').fill("http://localhost:3030/macros/s/MOCK_RELAY/exec");
  await options.locator("#cronos-link-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(options.locator("#cronos-link-status")).toContainText("vía Apps Script");
  await expect(options.locator('#cronos-link-form [name="relayUrl"]')).toHaveValue("http://localhost:3030/macros/s/MOCK_RELAY/exec");
  await options.close();

  const clinic = await context.newPage();
  await clinic.goto(`chrome-extension://${extensionId}/clinic/index.html`);
  await expect(clinic.locator("#patients button")).toHaveCount(1);
  await clinic.locator("#patients button").click();
  await expect(clinic.locator(".patient-heading h2")).toHaveText("Ada Prueba Local");
  await expect(clinic.locator("#prescription-list .prescription-card")).toHaveCount(1);
  await clinic.close();
});

/* ---------- Flujo SOM contra EchoMDTester ---------- */

const SOM_PAGES = "/SOM_Plus/Paginas";
type E2EStep = Record<string, unknown>;
const somStep = (action: string, label: string, selector: string, path: string, extra: Record<string, unknown> = {}): E2EStep => ({
  id: `e2e-${Math.random().toString(36).slice(2)}`,
  action,
  label,
  selectors: [selector.startsWith("#") ? { strategy: "id", value: selector } : { strategy: "css", value: selector }],
  page: { origin: SOM, path: `${SOM_PAGES}/${path}` },
  ...extra
});
const patient = (key: string) => ({ source: { type: "patient", key } });
const fixed = (value: string | boolean) => ({ source: { type: "fixed", value } });
const somRecipe = (id: string, name: string, path: string, steps: E2EStep[]) => ({
  version: 1, id, name, portal: { origin: SOM, path: `${SOM_PAGES}/${path}` }, steps, timeoutMs: 15_000, isDefault: false, createdAt: Date.now(), updatedAt: Date.now()
});

function consultaSteps(): E2EStep[] {
  const hc = "HistoriaClinica.aspx";
  return [
    somStep("set", "Tipo de consulta", "#ctl00_MainContent_ddlTipoConsulta", hc, fixed("2")),
    somStep("set", "Padecimiento actual (PEEA)", "#ctl00_MainContent_txtPEEA", hc, patient("notas")),
    somStep("set", "Consciente y orientado", "#ctl00_MainContent_chkEF1", hc, fixed(true)),
    somStep("checkpoint", "Guardar", "#ctl00_MainContent_btnGuardar", hc),
    somStep("checkpoint", "Aceptar", "#ctl00_MainContent_btnAceptar", hc)
  ];
}

function antecedentesSteps(): E2EStep[] {
  return ["APP", "AHF", "APNP"].flatMap((prefix) => [
    somStep("set", `${prefix} 1`, `#ctl00_MainContent_chk${prefix}1`, "HistoriaClinica.aspx", fixed(true)),
    somStep("checkpoint", "Guardar", "#ctl00_MainContent_btnGuardar", "HistoriaClinica.aspx")
  ]);
}

const subsecuenteConsulta = consultaSteps();
const subsecuenteAntecedentes = antecedentesSteps();
subsecuenteAntecedentes[0]!.skipTo = subsecuenteConsulta[0]!.id;

const SOM_RECIPES = [
  somRecipe("e2e-buscar", "SOM Buscar", "Inicio.aspx", [
    somStep("set", "Nombre", "#MainContent_txtNombre", "BuscarPaciente.aspx", patient("nombre")),
    somStep("set", "Apellido Paterno", "#MainContent_txtApPaterno", "BuscarPaciente.aspx", patient("apellidoPaterno")),
    somStep("set", "Apellido Materno", "#MainContent_txtApMaterno", "BuscarPaciente.aspx", patient("apellidoMaterno")),
    somStep("set", "Fecha de Nacimiento", "#MainContent_txtFechaNac", "BuscarPaciente.aspx", { ...patient("fechaNacimiento"), widget: { type: "datepicker", format: "DD/MM/YYYY" } }),
    somStep("checkpoint", "Buscar", "#imgBuscar", "BuscarPaciente.aspx")
  ]),
  somRecipe("e2e-permitir", "SOM Permitir sin MDA", "BuscarPaciente.aspx", [
    somStep("set", "Teléfono (SMS)", "#MainContent_txtPermiteMDATelefono", "BuscarPaciente.aspx", { ...patient("telefono"), transforms: [{ type: "phone-mx" }], askIfMissing: true }),
    somStep("set", "Confirmar teléfono (SMS)", "#MainContent_txtPermiteMDATelefonoConfirmar", "BuscarPaciente.aspx", { ...patient("telefono"), transforms: [{ type: "phone-mx" }], askIfMissing: true }),
    somStep("click", "Enviar SMS", "#btnPermiteMDAEnviar", "BuscarPaciente.aspx"),
    somStep("click", "Cerrar aviso", "#MainContent_btnCerrarModalAlertaPermiteMDA", "BuscarPaciente.aspx")
  ]),
  somRecipe("e2e-nuevo", "SOM Paciente nuevo", "BuscarPaciente.aspx", [
    somStep("click", "Nuevo", "#MainContent_imgNuevo", "BuscarPaciente.aspx"),
    somStep("click", "Consulta Médica", "#MainContent_btnConsultaMedica", "BuscarPaciente.aspx"),
    somStep("set", "Nombre", "#MainContent_txtAltaNombre", "BuscarPaciente.aspx", patient("nombre")),
    somStep("set", "Apellido Paterno", "#MainContent_txtAltaApPaterno", "BuscarPaciente.aspx", patient("apellidoPaterno")),
    somStep("set", "Apellido Materno", "#MainContent_txtAltaApMaterno", "BuscarPaciente.aspx", patient("apellidoMaterno")),
    somStep("set", "Fecha de Nacimiento", "#MainContent_txtAltaFechaNac", "BuscarPaciente.aspx", { ...patient("fechaNacimiento"), widget: { type: "datepicker", format: "DD/MM/YYYY" } }),
    somStep("checkpoint", "Aceptar", "#MainContent_btnAceptarAlta", "BuscarPaciente.aspx"),
    somStep("click", "Imprimir", "#MainContent_btnImprimirAviso", "BuscarPaciente.aspx"),
    somStep("checkpoint", "Aceptar", "#MainContent_btnAceptarAviso", "BuscarPaciente.aspx"),
    somStep("checkpoint", "Sí", "#MainContent_btnSiAlta", "BuscarPaciente.aspx"),
    somStep("set", "Sexo", "#ctl00_MainContent_ddlSexo", "HistoriaClinica.aspx", patient("sexo")),
    somStep("set", "Correo electrónico", "#ctl00_MainContent_txtCorreo", "HistoriaClinica.aspx", fixed("sincorreo@sincorreo")),
    somStep("set", "Teléfono", "#ctl00_MainContent_txtTelefono", "HistoriaClinica.aspx", patient("telefono")),
    somStep("click", "Permitir sin Monedero", "#MainContent_lnkPermitirSinMonedero", "HistoriaClinica.aspx"),
    somStep("set", "Teléfono celular", "#MainContent_txtCelular", "HistoriaClinica.aspx", patient("telefono")),
    somStep("set", "Confirmar teléfono", "#MainContent_txtConfirmaCelular", "HistoriaClinica.aspx", patient("telefono")),
    somStep("checkpoint", "Enviar", "#MainContent_btnEnviarSms", "HistoriaClinica.aspx"),
    somStep("click", "Salir", "#MainContent_btnSalirSms", "HistoriaClinica.aspx"),
    somStep("set", "Directo", "#ctl00_MainContent_chkDirecto", "HistoriaClinica.aspx", fixed(true)),
    somStep("checkpoint", "Guardar", "#ctl00_MainContent_btnGuardar", "HistoriaClinica.aspx"),
    ...antecedentesSteps(),
    ...consultaSteps()
  ]),
  somRecipe("e2e-subsecuente", "SOM Subsecuente", "HistoriaClinica.aspx", [
    // Grabado desde la tarjeta: el flujo ya pulsó ConsultaMedica y lo salta.
    somStep("checkpoint", "ConsultaMedica", "#MainContent_lvResultado_ctrl0_imgConsulta_0", "BuscarPaciente.aspx"),
    ...subsecuenteAntecedentes,
    ...subsecuenteConsulta
  ])
];

async function somState(): Promise<any> {
  return (await fetch(`${SOM}/api/estado`)).json();
}

async function somEstado(id: string, estado: string): Promise<void> {
  await fetch(`${SOM}/tester/estado`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ id, estado }) });
}

async function somMonedero(respuesta: "valido" | "rechazado", modo: "cliente" | "postback" = "cliente"): Promise<void> {
  await fetch(`${SOM}/tester/monedero?json=1`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ respuesta, modo }) });
}

async function runSomFlow(som: Page, clinic: Page): Promise<void> {
  await som.goto(`${SOM}${SOM_PAGES}/BuscarPaciente.aspx`);
  await clinic.bringToFront();
  await clinic.locator("#auto-register").click();
  await expect(clinic.locator("#fill-feedback")).not.toHaveText("Buscando la pestaña del portal…", { timeout: 30_000 });
  const said = await clinic.locator("#fill-feedback").textContent();
  if (!said?.includes("Registro en marcha en el SOM")) { await som.screenshot({ path: "test-results/som-flow.png" }); throw new Error(`Flujo: ${said} · ${som.url()}`); }
}

test("flujo SOM: no registrado → alta, con monedero → consulta, forzado → alta con la fecha que elige el usuario", async () => {
  test.setTimeout(240_000);
  const tester: ChildProcess = spawn(process.execPath, [resolve("EchoMDTester/server.js")], { env: { ...process.env, PORT: "4100", DELAY_MS: "150", NO_PRINT: "1" }, stdio: "ignore" });
  try {
    await expect.poll(async () => (await fetch(`${SOM}/api/estado`).catch(() => null))?.ok ?? false, { timeout: 15_000 }).toBe(true);
    await fetch(`${SOM}/api/reiniciar?json=1`, { method: "POST" });
    expect((await somState()).modoAntecedentes).toBe("app");
    await worker.evaluate(async ({ recipes }) => {
      const current = ((await chrome.storage.local.get("recipes")).recipes ?? []) as Array<{ id: string }>;
      await chrome.storage.local.set({
        recipes: [...current.filter((item) => !item.id.startsWith("e2e-")), ...recipes],
        // Recorridos del EchoMDTester en lugar de los incluidos de Farmacias del Ahorro.
        "flow:som:override": { buscarId: "e2e-buscar", nuevoId: "e2e-nuevo", permitirId: "e2e-permitir", subsecuenteId: "e2e-subsecuente" }
      });
    }, { recipes: SOM_RECIPES });

    const som = await context.newPage();
    const clinic = await context.newPage();
    await clinic.goto(`chrome-extension://${extensionId}/clinic/index.html`);
    await clinic.locator("#patients button").click();
    await expect(clinic.locator(".patient-heading h2")).toHaveText("Ada Prueba Local");

    // 1) No existe en SOM → alta completa con la fecha REAL (calendario año → mes → día).
    //    Cronos manda monedero, SOM lo rechaza → «Salir» del modal y sigue con «Permitir sin Monedero» (SMS).
    await somMonedero("rechazado");
    await runSomFlow(som, clinic);
    await expect.poll(async () => (await somState()).pacientes.find((item: any) => item.nombre === "ADA")?.consultas ?? 0, { timeout: 90_000 }).toBe(1);
    let state = await somState();
    const ada = state.pacientes.find((item: any) => item.nombre === "ADA");
    expect(ada).toMatchObject({ apPaterno: "PRUEBA", apMaterno: "LOCAL", fechaNac: "1990-01-01", origen: "alta" });
    const alta = state.visitas[ada.id][0].secciones;
    expect(alta.identificacion).toMatchObject({ ddlSexo: "M", txtCorreo: "sincorreo@sincorreo", txtTelefono: "525550001122", txtMonedero: "", hdnMonederoValido: "", hdnSinMonedero: "1", chkDirecto: "on" });
    expect(alta.consulta).toMatchObject({ ddlTipoConsulta: "2", txtPEEA: "Evolución ficticia para prueba local." });
    // La pestaña del aviso de privacidad se cerró sola.
    expect(context.pages().some((page) => page.url().includes("AvisoPrivacidad"))).toBe(false);

    // 2) Ya registrado y con monedero → antecedentes → consulta.
    await somEstado(ada.id, "monedero");
    await runSomFlow(som, clinic);
    await expect.poll(async () => (await somState()).pacientes.find((item: any) => item.id === ada.id).consultas, { timeout: 60_000 }).toBe(2);
    state = await somState();
    const subsecuente = state.visitas[ada.id][1];
    expect(subsecuente.desde).toBe("app");
    expect(subsecuente.secciones.app).toMatchObject({ chkAPP1: "on" });
    expect(subsecuente.secciones.ahf).toMatchObject({ chkAHF1: "on" });
    expect(subsecuente.secciones.apnp).toMatchObject({ chkAPNP1: "on" });
    expect(subsecuente.secciones.consulta).toMatchObject({ ddlTipoConsulta: "2", txtPEEA: "Evolución ficticia para prueba local." });
    expect(state.pacientes.filter((item: any) => item.nombre === "ADA")).toHaveLength(1);

    // 2b) Sin monedero pero con «Permitir sin MDA» → teléfono → Consulta Médica → Subsecuente.
    const config = await fetch(`${SOM}/tester/antecedentes?json=1`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ modo: "consulta" }) });
    expect(await config.json()).toMatchObject({ ok: true, modoAntecedentes: "consulta" });
    expect((await somState()).modoAntecedentes).toBe("consulta");
    await somEstado(ada.id, "permitir");
    await runSomFlow(som, clinic);
    await expect.poll(async () => (await somState()).visitas[ada.id].filter((visita: any) => visita.terminada).length, { timeout: 60_000 }).toBe(3);
    state = await somState();
    expect(state.visitas[ada.id][2]).toMatchObject({ desde: "consulta", secciones: { consulta: { ddlTipoConsulta: "2" } } });
    expect(Object.keys(state.visitas[ada.id][2].secciones)).toEqual(["consulta"]);
    expect(state.permitirTelefonos).toEqual(expect.arrayContaining([expect.objectContaining({ pac: ada.id, telefono: "525550001122" })]));
    expect(state.pacientes.filter((item: any) => item.nombre === "ADA")).toHaveLength(1);

    // 3) SOM le exige monedero → alta nueva; EchoMD pregunta la fecha (propone la real) y usa la que escribe el usuario.
    //    Esta vez SOM acepta el monedero de Cronos (validando con postback) → se salta «Permitir sin Monedero» y el SMS.
    await somEstado(ada.id, "forzado");
    await somMonedero("valido", "postback");
    let asked = "";
    som.once("dialog", (dialog) => { asked = dialog.defaultValue(); void dialog.accept("15/01/1990"); });
    await runSomFlow(som, clinic);
    await expect.poll(async () => (await somState()).pacientes.filter((item: any) => item.nombre === "ADA" && item.consultas === 1 && item.id !== ada.id).length, { timeout: 90_000 }).toBe(1);
    expect(asked).toBe("01/01/1990");
    state = await somState();
    const forzada = state.pacientes.find((item: any) => item.nombre === "ADA" && item.id !== ada.id);
    expect(forzada.fechaNac).toBe("1990-01-15");
    expect(forzada.estado).toBe("monedero");
    expect(state.visitas[forzada.id][0].secciones.identificacion).toMatchObject({ txtMonedero: "4000123456789", hdnMonederoValido: "1", hdnSinMonedero: "" });
    // Nunca pulsó el «Salir» del encabezado (cerrar sesión), solo el del modal.
    expect(state.sesionCerrada).toBe(false);

    const storage = await worker.evaluate(async () => JSON.stringify({ local: await chrome.storage.local.get(), session: await chrome.storage.session.get() }));
    for (const phi of ["Ada Prueba Local", "Evolución ficticia", "5550001122", "4000123456789"]) expect(storage).not.toContain(phi);
    await fetch(`${SOM}/api/reiniciar?json=1`, { method: "POST" });
    expect((await somState()).modoAntecedentes).toBe("app");
    await som.close();
    await clinic.close();
  } finally {
    tester.kill();
  }
});

test("graba la fecha del calendario nativo junto a un campo de solo lectura como un solo paso", async () => {
  const tester: ChildProcess = spawn(process.execPath, [resolve("EchoMDTester/server.js")], { env: { ...process.env, PORT: "4100", DELAY_MS: "0", NO_PRINT: "1" }, stdio: "ignore" });
  try {
    await expect.poll(async () => (await fetch(`${SOM}/api/estado`).catch(() => null))?.ok ?? false, { timeout: 15_000 }).toBe(true);
    const som = await context.newPage();
    await som.goto(`${SOM}${SOM_PAGES}/BuscarPaciente.aspx`);
    await startRecording(som);
    // Como SOM: botón imagen → selector nativo (input type=date oculto) → el portal copia dd/mm/aaaa al texto.
    await som.locator("#MainContent_imgtxtFechaNac").click();
    await som.locator("#MainContent_txtFechaNac_cal").fill("1990-01-01", { force: true });
    await expect(som.locator("#MainContent_txtFechaNac")).toHaveValue("01/01/1990");
    const tabId = await tabIdFor(som.url());
    await expect.poll(async () => worker.evaluate(async (tabId) => JSON.stringify((await chrome.storage.session.get(`recording:${tabId}`))[`recording:${tabId}`]?.steps ?? []), tabId)).toContain("datepicker");
    const steps = await worker.evaluate(async (tabId) => (await chrome.storage.session.get(`recording:${tabId}`))[`recording:${tabId}`].steps, tabId);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ action: "set", widget: { type: "datepicker", format: "DD/MM/YYYY" }, recordedValue: "01/01/1990" });
    await som.locator("#echomd-recorder").evaluate((host) => (host.shadowRoot!.querySelector("#echomd-record-cancel") as HTMLButtonElement).click());
    await som.close();
  } finally {
    tester.kill();
  }
});

test("abortar registro elimina la sesión y no retoma después de recargar el SOM", async () => {
  test.setTimeout(90_000);
  const tester: ChildProcess = spawn(process.execPath, [resolve("EchoMDTester/server.js")], { env: { ...process.env, PORT: "4100", DELAY_MS: "150", NO_PRINT: "1" }, stdio: "ignore" });
  try {
    await expect.poll(async () => (await fetch(`${SOM}/api/estado`).catch(() => null))?.ok ?? false, { timeout: 15_000 }).toBe(true);
    await fetch(`${SOM}/api/reiniciar?json=1`, { method: "POST" });
    await worker.evaluate(async ({ recipes }) => {
      const current = ((await chrome.storage.local.get("recipes")).recipes ?? []) as Array<{ id: string }>;
      await chrome.storage.local.set({ recipes: [...current.filter((item) => !item.id.startsWith("e2e-")), ...recipes], "flow:som:override": { buscarId: "e2e-buscar", nuevoId: "e2e-nuevo", permitirId: "e2e-permitir", subsecuenteId: "e2e-subsecuente" } });
    }, { recipes: SOM_RECIPES });
    const som = await context.newPage();
    const clinic = await context.newPage();
    await clinic.goto(`chrome-extension://${extensionId}/clinic/index.html`);
    await clinic.locator("#patients button").click();
    await som.goto(`${SOM}${SOM_PAGES}/BuscarPaciente.aspx`);
    await clinic.locator("#auto-register").click();
    const tabId = await tabIdFor(som.url());
    await expect.poll(async () => bg({ type: "replay:status", tabId })).toMatchObject({ active: true });
    await bg({ type: "replay:abort", tabId });
    await expect.poll(async () => bg({ type: "replay:status", tabId })).toMatchObject({ active: false });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const afterAbort = await somState();
    const snapshot = { bitacora: afterAbort.bitacora, visitas: afterAbort.visitas, pacientes: afterAbort.pacientes };
    await som.reload();
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    const after = await somState();
    expect(after.bitacora).toEqual(snapshot.bitacora);
    expect(after.visitas).toEqual(snapshot.visitas);
    expect(after.pacientes).toEqual(snapshot.pacientes);
    expect(Object.values(after.visitas).flat().some((visita: any) => visita.terminada)).toBe(false);
    await expect.poll(async () => bg({ type: "replay:status", tabId })).toMatchObject({ active: false });
    await som.close();
    await clinic.close();
  } finally {
    tester.kill();
  }
});
