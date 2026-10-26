import { expect, test, chromium, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const extensionId = "fimdpeonhpgaffmffbchdlljmgbccnoc";
const token = "token-pruebas-hekate-2026";
const extensionPath = resolve(".e2e-extension");

let context: BrowserContext;
let worker: Worker;
let portal: Page;

test.beforeAll(async () => {
  await rm(extensionPath, { force: true, recursive: true });
  await mkdir(extensionPath, { recursive: true });
  await cp(resolve("dist"), extensionPath, { recursive: true });
  const manifestPath = resolve(extensionPath, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.host_permissions.push("http://localhost:3000/*");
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
  await portal.locator("#hekate-name").fill("Portal mock paciente");
  await portal.locator("#hekate-save").click();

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
  await expect(popup.locator("#field-results li")).toHaveCount(7);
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
  await portal.locator("#hekate-name").fill("Portal mock consulta");
  await portal.locator("#hekate-save").click();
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

test("graba y reproduce pantallas, modal tardío, combo dependiente e iframe sin enviar", async () => {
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
  expect(await portal.evaluate(() => window.__mockSubmitCount ?? 0)).toBe(0);
  await portal.locator("#hekate-record-stop").click();

  await assignSlot(portal, "Nombre completo", "patient", "nombreCompleto");
  await assignSlot(portal, "Estado", "fixed");
  await assignSlot(portal, "Unidad", "fixed");
  await assignSlot(portal, "Referencia fija", "fixed");
  await assignSlot(portal, "Nota del iframe", "patient", "telefono");
  await portal.locator("#hekate-recipe-name").fill("Primera vez E2E");
  await portal.locator("#hekate-recipe-save").click();
  await expect(portal.locator("#hekate-recorder")).toHaveCount(0);

  const stored = await worker.evaluate(async () => JSON.stringify((await chrome.storage.local.get("recipes")).recipes));
  expect(stored).not.toContain("Paciente Temporal E2E");
  expect(stored).not.toContain("5551112233");
  expect(stored).toContain("CATALOGO-7");

  await portal.reload();
  const tabId = await tabIdFor(portal.url());
  const resultPromise = worker.evaluate(async ({ tabId }) => {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content/index.js"] });
    const recipe = ((await chrome.storage.local.get("recipes")).recipes as Array<{ name: string }>).find((item) => item.name === "Primera vez E2E");
    return chrome.tabs.sendMessage(tabId, { type: "recipe:replay", recipe, payload: { nombreCompleto: "Ada Ficticia", telefono: "5550001122" } });
  }, { tabId });

  await expect(portal.locator("#workflow-screen-2")).toBeVisible();
  await expect(portal.locator("#workflow-region")).toHaveValue("norte");
  await expect(portal.locator("#workflow-facility")).toHaveValue("clinica-b");
  await expect(portal.locator("#workflow-modal")).toBeVisible();
  await expect(portal.locator("#workflow-reference")).toHaveValue("CATALOGO-7");
  await expect(portal.frameLocator('iframe[title="Detalle adicional del flujo"]').locator("#workflow-frame-note")).toHaveValue("5550001122");
  const result = await resultPromise;
  expect(result.ok).toBe(true);
  expect(result.fieldsFilled).toBe(5);
  expect(await portal.evaluate(() => window.__mockSubmitCount ?? 0)).toBe(0);
  await expect(portal.locator("#hekate-replay-review")).toBeVisible();
});

test("vincula, lista, imprime y rellena desde el backend Cronos local", async () => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options/index.html`);
  await options.locator('#cronos-link-form [name="code"]').fill("HEKATE01");
  await options.locator('#cronos-link-form [name="name"]').fill("PC E2E");
  await options.locator('#cronos-link-form [name="transport"]').selectOption("direct");
  await options.locator('#cronos-link-form [name="environment"]').selectOption("local");
  await options.locator("#cronos-link-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(options.locator("#cronos-link-status")).toContainText("Vigente");
  await options.close();

  await portal.goto("http://localhost:3000/portal/patient");
  const clinic = await context.newPage();
  await clinic.goto(`chrome-extension://${extensionId}/clinic/index.html`);
  await expect(clinic.locator("#patients button")).toHaveCount(1);
  await clinic.locator("#patients button").click();
  await expect(clinic.locator(".patient-heading h2")).toHaveText("Ada Prueba Local");
  await expect(clinic.locator(".note-text")).toContainText("Evolución ficticia");
  await expect(clinic.locator(".prescription-card")).toHaveCount(1);

  await clinic.evaluate(() => {
    window.print = () => { window.__printCalled = true; };
  });
  await clinic.locator(".prescription-card button").click();
  expect(await clinic.evaluate(() => window.__printCalled)).toBe(true);
  await expect(clinic.locator(".prescription-print")).toContainText("Medicamento ficticio");

  await clinic.locator("#fill-form").click();
  await expect(clinic.locator("#fill-feedback")).toContainText("campos rellenados");
  await expect(portal.locator("[name=givenName]")).toHaveValue("Ada");
  await expect(portal.locator("[name=familyName]")).toHaveValue("Prueba Local");
  await expect(portal.frameLocator("iframe").locator("#contact-phone")).toHaveValue("5550001122");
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

async function startLearning(page: Page): Promise<void> {
  const tabId = await tabIdFor(page.url());
  await worker.evaluate((tabId) => chrome.scripting.executeScript({ target: { tabId }, files: ["content/index.js"] }), tabId);
  const response = await worker.evaluate((tabId) => chrome.tabs.sendMessage(tabId, { type: "learner:start" }), tabId);
  expect(response.ok).toBe(true);
  await expect(page.locator("#hekate-name")).toBeVisible();
}

async function startRecording(page: Page): Promise<void> {
  const tabId = await tabIdFor(page.url());
  await worker.evaluate((tabId) => chrome.scripting.executeScript({ target: { tabId }, files: ["content/index.js"] }), tabId);
  const response = await worker.evaluate((tabId) => chrome.tabs.sendMessage(tabId, { type: "recipe:record" }), tabId);
  expect(response.ok).toBe(true);
  await expect(page.locator("#hekate-recorder")).toBeVisible();
}

async function assignSlot(page: Page, label: string, source: "patient" | "fixed" | "prompt", key?: string): Promise<void> {
  const row = page.locator("#hekate-slots article").filter({ has: page.locator("strong", { hasText: label }) });
  await row.locator("[data-source]").selectOption(source);
  if (key) await row.locator("[data-key]").selectOption(key);
}

async function mapField(page: Page, key: string, selector: string): Promise<void> {
  await page.locator("#hekate-key").selectOption(key);
  await page.locator(selector).click({ force: true });
}

async function mapFrameField(page: Page, key: string, selector: string): Promise<void> {
  await page.locator("#hekate-key").selectOption(key);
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
  await options.locator('#cronos-link-form [name="code"]').fill("HEKATE01");
  await options.locator('#cronos-link-form [name="name"]').fill("PC Relay");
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
  await expect(clinic.locator(".prescription-card")).toHaveCount(1);
  await clinic.close();
});
