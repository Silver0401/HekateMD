import { dispatchEvents, setNativeValue } from "../connectors/learned-fill";
import { controlText } from "../connectors/save-controls";
import { resolveTarget } from "../connectors/selectors";
import {
  MDA_PATTERN, NOT_FOUND_PATTERN, PERMIT_PATTERN, classifyCard, decideSearch, getSomFlow, monederoResult, nameTokens, normalizeSom, textDateMatches, textHasName,
  type CardInfo, type CardKind
} from "../recipes/som-flow";
import type { Recipe, RecipeStep } from "../recipes/types";
import type { MonederoStatus, ReplayFlow, ReplayState, SegmentResult } from "../shared/session";
import { click, panelStyles, runSegment } from "./replay";
import { ReplayAborted, assertReplayRunning, isReplayAborted, subscribeReplayAbort } from "./run-control";

interface FoundCard { element: HTMLElement; info: CardInfo; consulta: HTMLElement | null }

type Choice = { kind: CardKind; index: number } | { kind: "new" } | { kind: "manual" } | { kind: "stop" };

/**
 * Pantalla de resultados del buscador de SOM: elige la rama del Flujo SOM y
 * sigue con el recorrido correspondiente en la misma ejecución.
 */
export async function branchAfterSearch(state: ReplayState, payload: Record<string, unknown>, isUnloading: () => boolean): Promise<SegmentResult> {
  const config = await getSomFlow();

  let found: FoundCard[] = [];
  let decision = null as ReturnType<typeof decideSearch>;
  const started = Date.now();
  while (Date.now() - started < 12_000) {
    assertReplayRunning();
    if (isUnloading()) return { ok: true, status: "navigating" };
    found = collectCards(payload);
    decision = decideSearch(found.map((card) => card.info), payload, notFoundShown());
    if (decision) break;
    await sleep(400);
  }
  if (isUnloading()) return { ok: true, status: "navigating" };

  // Nunca se registra un paciente nuevo por tiempo agotado: duplicaría el expediente.
  const choice: Choice = decision && decision.kind !== "ask" ? decision : await askBranch(found, decision?.kind === "ask" ? decision.indexes : found.map((_, index) => index));
  assertReplayRunning();

  if (choice.kind === "stop") return stop("Reproducción detenida en el buscador.");
  if (choice.kind === "new" || choice.kind === "forced") {
    toast(choice.kind === "new" ? "Paciente no registrado en SOM → alta de paciente nuevo." : "SOM exige monedero a este expediente → alta nueva; tú decides la fecha.");
    return switchTo(config.nuevoId, 0, { stage: "nuevo", ...(choice.kind === "forced" ? { forced: true } : {}) }, state, payload);
  }
  if (choice.kind === "permit") {
    const card = found[choice.index]!;
    const link = Array.from(card.element.querySelectorAll<HTMLElement>("a, input, button")).find((element) => visible(element) && PERMIT_PATTERN.test(normalizeSom(`${controlText(element)} ${element.textContent ?? ""}`)));
    if (link) {
      toast("Paciente sin monedero con «Permitir sin MDA» → Consulta Médica.");
      const response = await switchState(config.permitirId ?? "builtin:som-permitir", 0, { stage: "permitir" });
      if (!response) return stop("No se encontró el recorrido Permitir sin MDA. Revisa el Flujo SOM en Opciones.");
      const beforeService = new Set(findServiceButtons());
      link.scrollIntoView({ block: "center" });
      click(link);
      const started = Date.now();
      let service: HTMLElement | null = null;
      while (Date.now() - started < 8_000) {
        assertReplayRunning();
        if (isUnloading()) return { ok: true, status: "navigating" };
        const first = response.recipe.steps[response.state.next];
        if (first && isVisibleTarget(first)) return runSegment(response.recipe, { ...response.state, review: state.review, fields: state.fields }, payload);
        service = findServiceButtons().find((item) => !beforeService.has(item)) ?? null;
        if (service) break;
        await sleep(200);
      }
      if (service) {
        const next = await switchState(config.subsecuenteId, null, { stage: "subsecuente" });
        if (!next) return stop("No se encontró el recorrido Subsecuente. Revisa el Flujo SOM en Opciones.");
        const nextStep = next.recipe.steps[next.state.next];
        if (!(nextStep && resolveTarget(nextStep.selectors) === service)) click(service);
        await sleep(1_200);
        if (isUnloading()) return { ok: true, status: "navigating" };
        return runSegment(next.recipe, { ...next.state, review: state.review, fields: state.fields }, payload);
      }
      return runSegment(response.recipe, { ...response.state, review: state.review, fields: state.fields }, payload);
    }
  }
  if (choice.kind === "manual" || choice.kind === "permit") {
    if (choice.kind === "permit") found[choice.index]!.element.style.outline = "4px solid #c28622";
    toast(choice.kind === "permit"
      ? "Este paciente tiene «Permitir sin MDA». Resuélvelo tú y entra a la consulta: EchoMD sigue en cuanto aparezca."
      : "Abre tú la consulta del paciente: EchoMD sigue en cuanto aparezca.", 10_000);
    return switchTo(config.subsecuenteId, null, { stage: "subsecuente", waitFirst: true }, state, payload);
  }

  const card = found[choice.index]!;
  if (!card.consulta) return stop("No encontré el botón ConsultaMedica en la tarjeta del paciente.");
  toast("Paciente con monedero → ConsultaMedica.");
  const response = await switchState(config.subsecuenteId, null, { stage: "subsecuente" });
  if (!response) return stop("No se encontró el recorrido Subsecuente. Revisa el Flujo SOM en Opciones.");
  card.consulta.scrollIntoView({ block: "center" });
  click(card.consulta);
  await sleep(1_200);
  if (isUnloading()) return { ok: true, status: "navigating" };
  return runSegment(response.recipe, { ...response.state, review: state.review, fields: state.fields }, payload);
}

/** Tras el modal de teléfono, vuelve a localizar la tarjeta y pulsa su Consulta Médica. */
export async function branchAfterPermit(state: ReplayState, payload: Record<string, unknown>, isUnloading: () => boolean): Promise<SegmentResult> {
  const config = await getSomFlow();
  const started = Date.now();
  let matches: FoundCard[] = [];
  while (Date.now() - started < 12_000) {
    assertReplayRunning();
    if (isUnloading()) return { ok: true, status: "navigating" };
    matches = collectCards(payload).filter((card) => textHasName(card.info.text, nameTokens(payload)) && textDateMatches(card.info.text, payload.fechaNacimiento) !== false);
    if (matches.length === 1 && matches[0]!.consulta) break;
    await sleep(400);
  }
  if (isUnloading()) return { ok: true, status: "navigating" };
  if (matches.length !== 1 || !matches[0]!.consulta) {
    toast("No pude identificar una sola tarjeta con Consulta Médica. Continúa manualmente.", 10_000);
    return switchTo(config.subsecuenteId, null, { stage: "subsecuente", waitFirst: true }, state, payload);
  }
  const response = await switchState(config.subsecuenteId, null, { stage: "subsecuente" });
  if (!response) return stop("No se encontró el recorrido Subsecuente. Revisa el Flujo SOM en Opciones.");
  matches[0]!.consulta.scrollIntoView({ block: "center" });
  click(matches[0]!.consulta);
  await sleep(1_200);
  if (isUnloading()) return { ok: true, status: "navigating" };
  return runSegment(response.recipe, { ...response.state, review: state.review, fields: state.fields }, payload);
}

async function switchTo(recipeId: string, next: number | null, flow: ReplayFlow, state: ReplayState, payload: Record<string, unknown>): Promise<SegmentResult> {
  const response = await switchState(recipeId, next, flow);
  if (!response) return stop("No se encontró el recorrido de la rama. Revisa el Flujo SOM en Opciones.");
  return runSegment(response.recipe, { ...response.state, review: state.review, fields: state.fields }, payload);
}

/** `next: null` = saltar los clics iniciales en ConsultaMedica (ya los hizo el flujo o el usuario). */
async function switchState(recipeId: string, next: number | null, flow: ReplayFlow): Promise<{ recipe: Recipe; state: ReplayState } | null> {
  assertReplayRunning();
  let response = await chrome.runtime.sendMessage({ type: "replay:switch", recipeId, next: next ?? 0, flow }) as { ok?: boolean; recipe?: Recipe; state?: ReplayState } | undefined;
  if (!response?.ok || !response.recipe || !response.state) {
    if (isReplayAborted()) throw new ReplayAborted();
    return null;
  }
  if (next === null) {
    const skip = leadingConsultaSteps(response.recipe);
    if (skip) {
      response = await chrome.runtime.sendMessage({ type: "replay:switch", recipeId, next: skip, flow }) as typeof response;
      if (!response?.ok || !response.recipe || !response.state) {
        if (isReplayAborted()) throw new ReplayAborted();
        return null;
      }
    }
  }
  return { recipe: response.recipe, state: response.state };
}

/** Solo el primer paso: el clic en ConsultaMedica de la tarjeta (el flujo ya lo hizo). Modales posteriores se conservan. */
function leadingConsultaSteps(recipe: Recipe): number {
  const first = recipe.steps[0];
  return first && first.action !== "set" && /CONSULTA/.test(normalizeSom(first.label).replace(/\s/g, "")) ? 1 : 0;
}

/* ---------- Lectura de la página de resultados ---------- */

function collectCards(payload: Record<string, unknown>): FoundCard[] {
  const tokens = nameTokens(payload);
  const all = Array.from(document.body.querySelectorAll<HTMLElement>("*")).filter((element) => !element.closest("[id^=echomd-]") && visible(element));
  const controls = all.filter(isConsultaControl);
  const nameElements = tokens.length
    ? all.filter((element) => textHasName(element.textContent ?? "", tokens) && !Array.from(element.children).some((child) => textHasName(child.textContent ?? "", tokens)))
    : [];
  const hasAnchor = (element: HTMLElement) => controls.some((control) => element.contains(control)) || MDA_PATTERN.test(normalizeSom(element.innerText)) || PERMIT_PATTERN.test(normalizeSom(element.innerText));
  const hasSearchFields = (element: HTMLElement) => Array.from(element.querySelectorAll<HTMLElement>("input[type=text], input:not([type]), input[type=search], select, textarea")).some(visible);

  const cards: HTMLElement[] = [];
  for (const nameElement of nameElements) {
    let card = nameElement;
    while (!hasAnchor(card)) {
      const parent = card.parentElement;
      if (!parent || parent === document.body || hasSearchFields(parent)) break;
      if (nameElements.some((other) => other !== nameElement && parent.contains(other))) break;
      card = parent;
    }
    // Avisos y botones pueden ir en bloques hermanos (SOM: textos en un tbody, opciones en otro): subir hasta incluir ConsultaMedica.
    for (let level = 0; level < 4 && !controls.some((control) => card.contains(control)); level += 1) {
      const parent = card.parentElement;
      if (!parent || parent === document.body || hasSearchFields(parent)) break;
      if (nameElements.some((other) => other !== nameElement && parent.contains(other))) break;
      card = parent;
    }
    if (!cards.includes(card)) cards.push(card);
  }
  // Resultados de otras personas: también cuentan (para no registrar a ciegas).
  for (const control of controls) {
    if (cards.some((card) => card.contains(control))) continue;
    let card: HTMLElement = control;
    while (card.parentElement && card.parentElement !== document.body && !hasSearchFields(card.parentElement) && controls.filter((other) => card.parentElement!.contains(other)).length === 1) card = card.parentElement;
    cards.push(card);
  }
  return cards.map((element) => {
    const text = element.innerText;
    const normalized = normalizeSom(text);
    return {
      element,
      info: { text, mda: MDA_PATTERN.test(normalized), permit: PERMIT_PATTERN.test(normalized) },
      consulta: controls.find((control) => element.contains(control)) ?? null
    };
  });
}

function isConsultaControl(element: HTMLElement): boolean {
  const tag = element.tagName;
  const isControl = tag === "A" || tag === "BUTTON" || (tag === "INPUT" && ["image", "submit", "button"].includes((element as HTMLInputElement).type));
  if (!isControl) return false;
  const text = normalizeSom(`${controlText(element)} ${element.textContent ?? ""} ${element.id}`).replace(/\s/g, "");
  return text.includes("CONSULTA") && !PERMIT_PATTERN.test(normalizeSom(element.textContent ?? ""));
}

/** Botón «Consulta Médica» del modal de servicio (no el ConsultaMedica de la tarjeta). */
function findServiceButtons(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("input[type=button], input[type=submit], button, a"))
    .filter((element) => visible(element) && !element.closest("[id^=echomd-]") && normalizeSom(controlText(element) || element.textContent) === "CONSULTA MEDICA");
}

function isVisibleTarget(step: RecipeStep): boolean {
  const target = resolveTarget(step.selectors);
  return Boolean(target && visible(target));
}

async function waitForElement(find: () => HTMLElement | null, timeoutMs: number, isUnloading: () => boolean): Promise<HTMLElement | null> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    assertReplayRunning();
    if (isUnloading()) return null;
    const element = find();
    if (element) return element;
    await sleep(200);
  }
  return null;
}

function notFoundShown(): boolean {
  return NOT_FOUND_PATTERN.test(normalizeSom(document.body.innerText));
}

function visible(element: HTMLElement): boolean {
  return typeof element.checkVisibility === "function" ? element.checkVisibility() : element.getClientRects().length > 0;
}

/* ---------- Interfaz ---------- */

function askBranch(cards: FoundCard[], indexes: number[]): Promise<Choice> {
  document.querySelector("#echomd-som-branch")?.remove();
  const host = document.createElement("div");
  host.id = "echomd-som-branch";
  host.style.cssText = "position:fixed;inset:12px 12px auto auto;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `${panelStyles()}<aside role="alertdialog"><h1>¿Cuál es el paciente?</h1><p data-reason></p><ol></ol><button data-choice="new">Registrar paciente nuevo</button><button data-choice="manual">Ya abrí yo la consulta (o la abro)</button><button data-choice="stop">Terminar</button></aside>`;
  shadow.querySelector("[data-reason]")!.textContent = indexes.length
    ? "Hay varios resultados o ninguno coincide exacto con nombre y fecha de Cronos. Elige la tarjeta correcta (marcada en la página) o cómo seguir."
    : "No vi resultados ni el aviso de «no encontrado». Revisa la página y elige cómo seguir.";
  const list = shadow.querySelector("ol")!;
  for (const index of indexes) {
    const card = cards[index]!;
    card.element.style.outline = "3px dashed #0d5266";
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.dataset.card = String(index);
    button.textContent = card.info.text.replace(/\s+/g, " ").trim().slice(0, 140);
    item.append(button);
    list.append(item);
  }
  document.documentElement.append(host);
  return new Promise((resolve) => {
    const unsubscribe = subscribeReplayAbort(() => { host.remove(); unsubscribe(); resolve({ kind: "stop" }); });
    shadow.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest("button");
      if (!button) return;
      unsubscribe();
      for (const index of indexes) cards[index]!.element.style.outline = "";
      host.remove();
      if (button.dataset.card !== undefined) {
        const index = Number(button.dataset.card);
        resolve({ kind: classifyCard(cards[index]!.info), index });
        return;
      }
      resolve({ kind: button.dataset.choice as "new" | "manual" | "stop" });
    });
  });
}

function toast(message: string, ms = 4_000): void {
  document.querySelector("#echomd-som-toast")?.remove();
  const host = document.createElement("div");
  host.id = "echomd-som-toast";
  host.style.cssText = "position:fixed;inset:12px auto auto 12px;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `${panelStyles()}<aside role="status"><h1>Flujo SOM</h1><p></p></aside>`;
  shadow.querySelector("p")!.textContent = message;
  document.documentElement.append(host);
  setTimeout(() => host.remove(), ms);
}

/* ---------- Monedero del Ahorro (Identificación) ---------- */

/**
 * Captura el monedero de Cronos en el campo «Monedero del Ahorro», espera el modal
 * de SOM («… válido» u otro mensaje), lo cierra con su «Salir» y devuelve la rama.
 * El estado (nunca el número) se guarda en la sesión por si SOM valida con postback.
 */
export async function resolveMonedero(
  cardId: string,
  alreadySent: boolean,
  recipeId: string,
  index: number,
  flow: ReplayFlow,
  isUnloading: () => boolean
): Promise<MonederoStatus | "navigating"> {
  const persist = (monedero: MonederoStatus) =>
    chrome.runtime.sendMessage({ type: "replay:switch", recipeId, next: index, flow: { ...flow, monedero } }).catch(() => undefined);
  let before: Set<Element> | undefined;
  if (!alreadySent) {
    const input = await waitForElement(() => findMonederoInput(), 10_000, isUnloading) as HTMLInputElement | null;
    if (isUnloading()) return "navigating";
    if (!input) {
      await persist("missing");
      toast("No encontré el campo «Monedero del Ahorro»: sigo con «Permitir sin Monedero».", 6_000);
      return "missing";
    }
    before = new Set(salirButtons());
    await persist("sent");
    input.scrollIntoView({ block: "center" });
    input.focus();
    assertReplayRunning();
    setNativeValue(input, cardId);
    dispatchEvents(input);
    input.blur();
    const validate = validateButtonFor(input);
    if (validate) click(validate);
  }
  const modal = await readMonederoModal(before, alreadySent ? 8_000 : 20_000, isUnloading);
  if (modal === "navigating") return "navigating";
  if (modal) {
    click(modal.salir);
    await sleep(700);
    if (isUnloading()) {
      await persist(modal.result);
      return "navigating";
    }
  }
  const result = modal?.result ?? "rejected";
  if (result === "rejected") {
    // Un monedero rechazado no debe viajar con Identificación: se borra sin disparar otra validación.
    const field = findMonederoInput();
    if (field) {
      assertReplayRunning();
      setNativeValue(field, "");
    }
  }
  await persist(result);
  toast(result === "ok"
    ? "Monedero del Ahorro válido: EchoMD se salta «Permitir sin Monedero»."
    : `SOM no aceptó el monedero${modal ? ` («${modal.message}»)` : " (sin respuesta)"}. Sigo con «Permitir sin Monedero». Revisa el monedero en Cronos.`, 7_000);
  return result;
}

/** Campo de texto «Monedero del Ahorro» (por id/name o por su etiqueta). */
export function findMonederoInput(doc: Document = document): HTMLInputElement | null {
  const inputs = Array.from(doc.querySelectorAll<HTMLInputElement>("input"))
    .filter((input) => ["text", "search", "tel", "number", ""].includes(input.type) && !input.readOnly && !input.disabled && visible(input) && !input.closest("[id^=echomd-]"));
  return inputs.find((input) => /monedero|mda/i.test(`${input.id} ${input.name}`))
    ?? inputs.find((input) => /MONEDERO/.test(normalizeSom(labelFor(input))))
    ?? null;
}

function labelFor(input: HTMLInputElement): string {
  const labels = Array.from(input.labels ?? []).map((label) => label.textContent ?? "").join(" ");
  const cell = input.closest("td")?.previousElementSibling?.textContent ?? "";
  return `${labels} ${cell} ${input.placeholder} ${input.title}`;
}

/** Botón junto al campo que valida el monedero (si SOM lo tiene; si no, valida al salir del campo). */
function validateButtonFor(input: HTMLInputElement): HTMLElement | null {
  const container = input.closest("td") ?? input.parentElement;
  if (!container) return null;
  return Array.from(container.querySelectorAll<HTMLElement>("input[type=button], input[type=image], input[type=submit], button"))
    .find((element) => element !== input && visible(element) && /VALID|VERIFIC|CONSULT|BUSCAR/.test(normalizeSom(`${controlText(element)} ${element.id}`))) ?? null;
}

/** Contenedor tipo modal (role=dialog, clase modal/popup, o posición fija/absoluta) cuyo texto habla del monedero. */
function monederoDialog(element: HTMLElement): HTMLElement | null {
  for (let box = element.parentElement; box && box !== document.body; box = box.parentElement) {
    const position = getComputedStyle(box).position;
    const dialogLike = box.getAttribute("role") === "dialog" || box.getAttribute("aria-modal") === "true" ||
      /modal|popup|dialog|overlay|ventana|mdl/i.test(`${box.id} ${box.className}`) || position === "fixed" || position === "absolute";
    if (!dialogLike) continue;
    return /MONEDERO|MDA|VALID/.test(normalizeSom(box.textContent)) ? box : null;
  }
  return null;
}

function salirButtons(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("input[type=button], input[type=submit], input[type=image], button, a"))
    .filter((element) => visible(element) && !element.closest("[id^=echomd-]") && normalizeSom(controlText(element) || element.textContent).toUpperCase() === "SALIR");
}

async function readMonederoModal(before: Set<Element> | undefined, timeoutMs: number, isUnloading: () => boolean): Promise<{ salir: HTMLElement; result: "ok" | "rejected"; message: string } | null | "navigating"> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    assertReplayRunning();
    if (isUnloading()) return "navigating";
    // Solo un «Salir» dentro de un modal que hable del monedero: nunca el «Salir» (cerrar sesión) del encabezado.
    const salir = salirButtons().find((element) => !before?.has(element) && monederoDialog(element));
    if (salir) {
      await sleep(300); // que el modal termine de pintar el mensaje
      const box = monederoDialog(salir);
      if (box) {
        const message = (box.innerText || box.textContent || "").replace(/\bSalir\b/gi, "").replace(/\s+/g, " ").trim().slice(0, 160);
        return { salir, result: monederoResult(message), message };
      }
    }
    await sleep(250);
  }
  return null;
}

async function stop(message: string): Promise<SegmentResult> {
  await chrome.runtime.sendMessage({ type: "replay:finish", aborted: true }).catch(() => undefined);
  toast(message, 8_000);
  return { ok: false, status: "aborted", message };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
