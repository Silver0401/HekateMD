import { dispatchEvents, setNativeChecked, setNativeValue, type UndoEntry } from "../connectors/learned-fill";
import { resolveFrame, resolveTarget } from "../connectors/selectors";
import type { FieldFillResult } from "../connectors/types";
import { applyTransforms, conditionMatches, toIsoDate, widgetApplies, withPortalDefaults } from "../recipes/recipe";
import type { Recipe, RecipeStep } from "../recipes/types";
import { isSaveControl, isSubmitControl } from "../connectors/save-controls";
import { matchOption } from "../recipes/options";
import { randomId } from "../shared/random-id";
import type { MonederoStatus, ReplayFlow, ReplayState, ReviewState, SegmentResult } from "../shared/session";
import { fillDatePicker } from "./datepicker";
import { branchAfterSearch, resolveMonedero } from "./som-branch";
import { isSinMonederoStep, sinMonederoEnd } from "../recipes/som-flow";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

let unloading = false;
addEventListener("beforeunload", () => { unloading = true; });
addEventListener("pagehide", () => { unloading = true; });

let activeRun: Promise<SegmentResult> | null = null;

/**
 * Ejecuta la receta desde `state.next` hasta una pausa de guardado, el final o
 * una recarga del documento. El avance se reporta al background ANTES de cada
 * acción: si el portal recarga (postback), la página nueva retoma en el paso
 * siguiente. Varias llamadas concurrentes comparten la misma ejecución.
 */
export function runReplay(recipe: Recipe, state: ReplayState, payload: Record<string, unknown>): Promise<SegmentResult> {
  if (!activeRun) activeRun = runSegment(recipe, state, payload).finally(() => { activeRun = null; });
  return activeRun;
}

export async function runSegment(recipe: Recipe, state: ReplayState, payload: Record<string, unknown>): Promise<SegmentResult> {
  const undo: UndoEntry[] = [];
  const review = { ...state.review };
  const fields: Record<string, FieldFillResult> = { ...state.fields };
  let filledHere = 0;
  let failuresInSection = 0; // con fallos, el guardado automático se suspende en esa sección

  const progress = (message: { next?: number; review?: ReplayState["review"]; fields?: ReplayState["fields"]; transactionId?: string }) =>
    chrome.runtime.sendMessage({ type: "replay:progress", ...message }).catch(() => undefined);
  const record = async (step: RecipeStep, status: ReviewState, fill: FieldFillResult["status"]) => {
    review[step.id] = { label: step.label, state: status };
    fields[step.id] = { key: step.label, status: fill };
    await progress({ review: { [step.id]: review[step.id]! }, fields: { [step.id]: fields[step.id]! } });
  };
  const finishUndo = async () => {
    const transactionId = randomId();
    lastReplayUndo = { transactionId, entries: undo };
    await progress({ transactionId });
    return transactionId;
  };

  let flow: ReplayFlow | undefined = state.flow;
  const inSearch = flow?.stage === "buscar";

  for (let index = state.next; index < recipe.steps.length; index += 1) {
    if (unloading) return { ok: true, status: "navigating", fieldsFilled: filledHere };
    const step = withPortalDefaults(recipe.steps[index]!);
    // Tras «Permitir sin MDA» u otra pausa del flujo, el primer paso espera a que el usuario llegue a la pantalla.
    const waitingFirst = Boolean(flow?.waitFirst) && index === state.next;
    const timeout = waitingFirst ? 600_000 : recipe.timeoutMs;
    const removeBanner = waitingFirst ? waitBanner(step.label) : () => undefined;
    if (!conditionMatches(step.condition, payload)) {
      await progress({ next: index + 1 });
      continue;
    }
    // Identificación de SOM: con monedero en Cronos se captura antes de «Permitir sin Monedero».
    // Válido → se salta el tramo del SMS; rechazado o sin campo → sigue el recorrido grabado.
    const cardId = String(payload.monedero ?? "").trim();
    if (flow && isSinMonederoStep(step) && (flow.monedero === "ok" || (cardId && flow.monedero !== "rejected" && flow.monedero !== "missing"))) {
      let status: MonederoStatus | undefined = flow.monedero;
      if (status !== "ok") {
        removeBanner();
        const outcome = await resolveMonedero(cardId, status === "sent", recipe.id, index, flow, () => unloading).catch(() => "rejected" as const);
        if (outcome === "navigating") return { ok: true, status: "navigating", fieldsFilled: filledHere };
        status = outcome;
        flow = { ...flow, monedero: outcome };
      }
      if (status === "ok") {
        const end = sinMonederoEnd(recipe.steps, index);
        await progress({ next: end + 1 });
        index = end;
        continue;
      }
    }
    let completed = false;
    while (!completed) {
      try {
        if (step.action === "checkpoint") {
          const root = await waitForRoot(step, timeout);
          const target = await waitForTarget(step, root, undefined, timeout);
          await progress({ next: index + 1 });
          if (!isSaveControl(target)) {
            // Lupa, Nuevo, Aceptar, Sí… (submit/imagen de WebForms que no guardan): HEKATE los pulsa sin pausa.
            removeBanner();
            if (await pressAndSettle(target, followingStep(recipe, index, payload))) return { ok: true, status: "navigating", fieldsFilled: filledHere };
            completed = true;
            continue;
          }
          const transactionId = await finishUndo();
          // En «Buscar» el último botón no termina: tras los resultados viene la rama.
          const isLast = !inSearch && recipe.steps.slice(index + 1).every((next) => !conditionMatches(next.condition, payload));
          // En el Flujo SOM todo es automático (con 3 s para detener), salvo que algo haya fallado en la sección.
          const auto = (Boolean(recipe.autoSave) || Boolean(flow)) && failuresInSection === 0;
          if (isLast) {
            await chrome.runtime.sendMessage({ type: "replay:finish" }).catch(() => undefined);
            showReview(recipe, review, false, step.label, target);
            if (auto && await countdown(step.label)) click(target);
            return { ok: true, status: "done", fieldsFilled: filledHere, fields: Object.values(fields), transactionId };
          }
          const following = recipe.steps.slice(index + 1).find((next) => conditionMatches(next.condition, payload));
          showCheckpoint(index, step, target, following, () => void runReplay(recipe, { ...state, ...(flow ? { flow } : {}), next: index + 1, review, fields }, payload));
          if (auto) {
            void countdown(step.label).then((go) => { if (go) click(target); });
          }
          return { ok: true, status: "checkpoint", fieldsFilled: filledHere, fields: Object.values(fields), transactionId };
        }

        let value: unknown;
        let target: HTMLElement;
        if (step.action === "set" && step.source?.type === "skip") {
          await progress({ next: index + 1 });
          completed = true;
          continue;
        }
        if (step.action === "set" && step.source?.type === "patient" && valueFor(step, payload) === undefined) {
          // Cronos no tiene ese dato para este paciente: se deja vacío, sin detener la reproducción.
          await record(step, "missing", "not-found");
          await progress({ next: index + 1 });
          completed = true;
          continue;
        }
        const forcedDate = step.action === "set" && Boolean(flow?.forced) && step.source?.type === "patient" && step.source.key === "fechaNacimiento";
        const useWidget = widgetApplies(step);
        if (step.action === "set" && (useWidget || forcedDate)) {
          const root = await waitForRoot(step, timeout);
          target = await waitForTarget({ ...step, action: "click" }, root, undefined, timeout);
          removeBanner();
          const raw = forcedDate ? askForcedDate(payload.fechaNacimiento)
            : step.source?.type === "patient" ? payload[step.source.key]
            : step.source?.type === "fixed" ? step.source.value
            : askValue(step, target);
          const iso = toIsoDate(raw);
          if (!iso) throw new Error(forcedDate ? "No se capturó la fecha a registrar." : "La fecha no es válida (usa AAAA-MM-DD o DD/MM/AAAA).");
          await progress({ next: index + 1 });
          undo.push({ field: target as Field, value: (target as Field).value });
          const how = useWidget && step.widget ? await fillDatePicker(target as HTMLInputElement, iso, step.widget.format) : undefined;
          if (!useWidget) setField(target, applyTransforms(iso, step.transforms), undo);
          if (how === "directo") {
            // Sin calendario el portal puede descartar el valor (TextBox de solo lectura): marcarlo para revisión.
            target.style.outline = "4px solid #b83b31";
            dateNotice(step.label);
          }
          filledHere += 1;
          await record(step, how === "directo" || forcedDate || step.source?.type === "prompt" ? "missing" : step.source?.type === "patient" ? "direct" : "derived", "filled");
          completed = true;
          continue;
        }
        if (step.action === "set" && step.source?.type === "prompt") {
          // Primero el campo, para poder mostrar las opciones del combo al preguntar.
          const root = await waitForRoot(step, timeout);
          target = await waitForTarget({ ...step, action: "click" }, root, undefined, timeout);
          value = askValue(step, target);
          if (value === undefined) throw new Error("No se capturó un valor para esta ranura.");
        } else {
          value = step.action === "set" ? valueFor(step, payload) : undefined;
          if (step.action === "set" && value === undefined) throw new Error("No hay un valor disponible para esta ranura.");
          const root = await waitForRoot(step, timeout);
          target = await waitForTarget(step, root, value, timeout);
        }
        removeBanner();
        if (waitingFirst && flow) {
          // Ya llegó la pantalla: a partir de aquí, tiempos normales aunque el portal recargue.
          flow = { ...flow, waitFirst: false };
          await chrome.runtime.sendMessage({ type: "replay:switch", recipeId: recipe.id, next: index, flow }).catch(() => undefined);
        }
        if (step.action === "click" && isSaveControl(target)) {
          throw new Error("Este botón guarda o envía el formulario: HEKATE no lo pulsa. Márcalo como pausa en el recorrido.");
        }
        await progress({ next: index + 1 });
        if (step.action === "click") {
          if (isSubmitControl(target)) {
            if (await pressAndSettle(target, followingStep(recipe, index, payload))) return { ok: true, status: "navigating", fieldsFilled: filledHere };
          } else {
            click(target);
            await sleep(1_000);
          }
        } else {
          setField(target, value, undo);
          filledHere += 1;
          await record(step, step.source?.type === "patient" && !step.transforms?.length ? "direct" : step.source?.type === "prompt" ? "missing" : "derived", "filled");
          await sleep(isTag(target, "SELECT") || (target as HTMLInputElement).type === "checkbox" || (target as HTMLInputElement).type === "radio" ? 600 : 120);
        }
        completed = true;
      } catch (error) {
        removeBanner();
        if (unloading) return { ok: true, status: "navigating", fieldsFilled: filledHere };
        await progress({ next: index });
        failuresInSection += 1;
        const choice = await showFailure(index, step, error instanceof Error ? error.message : "El paso falló.");
        if (choice === "abort") {
          await chrome.runtime.sendMessage({ type: "replay:finish", aborted: true }).catch(() => undefined);
          showReview(recipe, review, true);
          return { ok: false, status: "aborted", message: `Reproducción abortada en “${step.label}”.` };
        }
        if (choice === "skip") {
          if (step.action === "set") await record(step, "missing", "not-found");
          await progress({ next: index + 1 });
          completed = true;
        }
      }
    }
  }

  if (inSearch) {
    await finishUndo();
    return branchAfterSearch({ ...state, ...(flow ? { flow } : {}), review, fields }, payload, () => unloading);
  }
  const transactionId = await finishUndo();
  await chrome.runtime.sendMessage({ type: "replay:finish" }).catch(() => undefined);
  showReview(recipe, review, false);
  return { ok: true, status: "done", fieldsFilled: filledHere, fields: Object.values(fields), transactionId };
}

export let lastReplayUndo: { transactionId: string; entries: UndoEntry[] } | null = null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function askValue(step: RecipeStep, target: HTMLElement): unknown {
  let hint = "";
  if (isTag(target, "SELECT")) {
    const options = Array.from((target as HTMLSelectElement).options).filter((option) => option.value).map((option) => option.text.trim());
    hint = `\nOpciones: ${options.join(" · ")}`;
  } else if (isTag(target, "INPUT") && ["checkbox", "radio"].includes((target as HTMLInputElement).type)) {
    hint = "\nEscribe sí o no";
  }
  const answer = window.prompt(`Valor para ${step.label}${hint}`);
  return answer === null || answer.trim() === "" ? undefined : applyTransforms(answer.trim(), step.transforms);
}

/** Paciente al que SOM exige monedero: la fecha a registrar la decide el usuario; HEKATE no la inventa. */
function askForcedDate(real: unknown): string | undefined {
  const iso = toIsoDate(real);
  const shown = iso ? iso.split("-").reverse().join("/") : "";
  const answer = window.prompt(
    "SOM ya tiene a este paciente y le exige el Monedero del Ahorro.\n" +
    "Escribe la fecha de nacimiento que vas a registrar (DD/MM/AAAA). HEKATE usa exactamente lo que escribas.",
    shown
  );
  return answer === null || !answer.trim() ? undefined : answer.trim();
}

function dateNotice(label: string): void {
  const host = document.createElement("div");
  host.id = "hekate-date-notice";
  host.style.cssText = "position:fixed;inset:12px auto auto 12px;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `${panelStyles()}<aside role="alert"><h1>Verifica la fecha</h1><p></p></aside>`;
  shadow.querySelector("p")!.textContent = `«${label}»: no pude usar el calendario y escribí la fecha directo. Verifica que SOM la conserve al guardar.`;
  document.documentElement.append(host);
  setTimeout(() => host.remove(), 8_000);
}

function waitBanner(label: string): () => void {
  document.querySelector("#hekate-replay-wait")?.remove();
  const host = document.createElement("div");
  host.id = "hekate-replay-wait";
  host.style.cssText = "position:fixed;inset:auto 12px 12px auto;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `${panelStyles()}<aside role="status"><h1>HEKATE espera</h1><p></p></aside>`;
  shadow.querySelector("p")!.textContent = `Resuelve lo pendiente en el portal. En cuanto aparezca «${label}», HEKATE sigue sola.`;
  document.documentElement.append(host);
  return () => host.remove();
}

function followingStep(recipe: Recipe, index: number, payload: Record<string, unknown>): RecipeStep | undefined {
  return recipe.steps.slice(index + 1).find((next) => conditionMatches(next.condition, payload));
}

/**
 * Pulsa un botón que envía el formulario o abre un modal y espera a que el portal reaccione.
 * true = la página está navegando (la reproducción sigue en la página nueva).
 */
async function pressAndSettle(target: HTMLElement, following: RecipeStep | undefined): Promise<boolean> {
  const wasReady = stepReady(following);
  click(target);
  const started = Date.now();
  while (Date.now() - started < 10_000) {
    await sleep(250);
    if (unloading) return true;
    if (following && !wasReady && stepReady(following)) return false;
  }
  return unloading;
}

function valueFor(step: RecipeStep, payload: Record<string, unknown>): unknown {
  let value: unknown;
  if (step.source?.type === "patient") value = payload[step.source.key];
  else if (step.source?.type === "fixed") value = step.source.value;
  else if (step.source?.type === "prompt") {
    const answer = window.prompt(`Valor para ${step.label}`);
    value = answer === null ? undefined : answer;
  }
  return value === undefined || value === null || value === "" ? undefined : applyTransforms(value, step.transforms);
}

async function waitForRoot(step: RecipeStep, timeoutMs: number): Promise<Document> {
  if (!step.frameSelectors) return document;
  return waitFor(() => {
    try {
      const frame = resolveFrame(step.frameSelectors!);
      const current = frame?.contentDocument;
      if (!frame || !current || current.readyState !== "complete") return null;
      if (frame.getAttribute("src") && current.URL === "about:blank") return null;
      return current;
    } catch { return null; }
  }, document, timeoutMs, "No apareció el iframe del paso.");
}

async function waitForTarget(step: RecipeStep, root: Document, value: unknown, timeoutMs: number): Promise<HTMLElement> {
  let hiddenSince = 0;
  return waitFor(() => {
    const target = resolveTarget(step.selectors, root);
    if (!target) return null;
    if (!actionable(target)) {
      // Enlace de un menú desplegable que solo se muestra con el mouse encima: el clic programático funciona igual.
      if (step.action !== "click" || !isTag(target, "A") || !target.getAttribute("href")) return null;
      hiddenSince ||= Date.now();
      return Date.now() - hiddenSince > 2_500 ? target : null;
    }
    if (step.action === "set" && isTag(target, "SELECT") && !matchOption(Array.from((target as HTMLSelectElement).options), String(value))) return null;
    return target;
  }, root, timeoutMs, "El elemento no apareció visible y habilitado a tiempo.").catch(() => {
    const found = resolveTarget(step.selectors, root);
    if (!found) throw new Error(`No se encontró «${step.label}» en esta pantalla (${location.pathname}). ¿Es la sección correcta?`);
    if (!actionable(found)) throw new Error(`«${step.label}» está en la página pero oculto o deshabilitado.`);
    if (step.action === "set" && isTag(found, "SELECT")) {
      const options = Array.from((found as HTMLSelectElement).options).filter((option) => option.value).map((option) => option.text.trim());
      throw new Error(`El combo no tiene una opción para «${String(value)}». Opciones: ${options.join(" · ")}. Ajusta el mapeo en el recorrido o elige «Preguntar al reproducir».`);
    }
    throw new Error(`«${step.label}» no estuvo listo a tiempo.`);
  });
}

function waitFor<T>(find: () => T | null, root: Document, timeoutMs: number, message: string): Promise<T> {
  const immediate = find();
  if (immediate) return Promise.resolve(immediate);
  return new Promise((resolve, reject) => {
    const finish = (value: T) => {
      clearTimeout(timeout);
      clearInterval(interval);
      observer.disconnect();
      resolve(value);
    };
    const check = () => {
      const value = find();
      if (value) finish(value);
    };
    const observer = new MutationObserver(check);
    observer.observe(root.documentElement, { attributes: true, childList: true, subtree: true });
    const interval = window.setInterval(check, 100);
    const timeout = window.setTimeout(() => {
      clearInterval(interval);
      observer.disconnect();
      reject(new Error(message));
    }, timeoutMs);
  });
}

function actionable(element: HTMLElement): boolean {
  const view = element.ownerDocument.defaultView;
  if (!view || !element.isConnected) return false;
  const style = view.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  const disabled = "disabled" in element && Boolean((element as HTMLButtonElement).disabled);
  return !disabled && style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
}

export function click(element: HTMLElement): void {
  const view = element.ownerDocument.defaultView!;
  const scriptLink = element.closest<HTMLAnchorElement>("a[href^='javascript:' i]");
  if (scriptLink && element.ownerDocument === document) {
    // Enlaces de WebForms (javascript:__doPostBack): Chrome no los ejecuta si los pulsa una extensión.
    // Se pulsan desde el contexto de la página (permiso del portal activado).
    const token = randomId();
    scriptLink.setAttribute("data-hekate-click", token);
    void chrome.runtime.sendMessage({ type: "page:click", token });
    return;
  }
  const pointer = (type: string) => element.dispatchEvent(new view.PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true }));
  const mouse = (type: string) => element.dispatchEvent(new view.MouseEvent(type, { bubbles: true, button: 0 }));
  pointer("pointerdown");
  mouse("mousedown");
  pointer("pointerup");
  mouse("mouseup");
  element.click();
}

function setField(element: HTMLElement, rawValue: unknown, undo: UndoEntry[]): void {
  if (!isField(element)) throw new Error("El destino ya no es un campo compatible.");
  if (isTag(element, "INPUT") && ((element as HTMLInputElement).type === "checkbox" || element.type === "radio")) {
    const input = element as HTMLInputElement;
    if (input.type === "radio") {
      const radio = findRadio(input, String(rawValue));
      if (!radio) throw new Error("La opción de radio no existe.");
      const group = radio.name ? Array.from(radio.ownerDocument.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${escapeAttribute(radio.name)}"]`)) : [radio];
      for (const item of group) undo.push({ field: item, value: item.value, checked: item.checked });
      setNativeChecked(radio, true);
      dispatchEvents(radio);
      return;
    }
    const checked = parseBoolean(rawValue);
    if (checked === null) throw new Error("El valor del checkbox no es booleano.");
    undo.push({ field: input, value: input.value, checked: input.checked });
    setNativeChecked(input, checked);
    dispatchEvents(input);
    return;
  }

  let value = String(rawValue);
  if (isTag(element, "SELECT")) {
    const option = matchOption(Array.from((element as HTMLSelectElement).options), value);
    if (!option) throw new Error("La opción del combo no está disponible.");
    value = option.value;
  }
  const field = element as Field;
  undo.push({ field, value: field.value });
  setNativeValue(field, value);
  dispatchEvents(field);
  if (field.value !== value) throw new Error("El portal rechazó el valor.");
}

function findRadio(field: HTMLInputElement, value: string): HTMLInputElement | null {
  const radios = field.name ? Array.from(field.ownerDocument.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${escapeAttribute(field.name)}"]`)) : [field];
  return matchOption(radios.map((radio) => ({ radio, value: radio.value, text: radio.labels?.[0]?.textContent ?? "" })), value)?.radio ?? null;
}

function showFailure(index: number, step: RecipeStep, reason: string): Promise<"retry" | "skip" | "abort"> {
  const existing = document.querySelector("#hekate-replay-failure");
  existing?.remove();
  const host = document.createElement("div");
  host.id = "hekate-replay-failure";
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#0005;display:grid;place-items:center";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>aside{width:min(420px,calc(100vw - 32px));padding:20px;border-radius:10px;background:#fff;color:#282b21;font:14px/1.5 system-ui}h1{font-size:18px}button{padding:9px 12px;margin-right:6px;border:1px solid #aaa;border-radius:6px;background:#fff}button:last-child{color:#fff;background:#8d3028}</style><aside role="alertdialog"><h1>Paso ${index + 1}: ${escapeHtml(step.label)}</h1><p>${escapeHtml(reason)}</p><button data-choice="retry">Reintentar</button><button data-choice="skip">Saltar</button><button data-choice="abort">Abortar</button></aside>`;
  document.documentElement.append(host);
  const target = resolveTarget(step.selectors);
  if (target) target.style.outline = "4px solid #b83b31";
  return new Promise((resolve) => shadow.addEventListener("click", (event) => {
    const choice = (event.target as HTMLElement).dataset.choice as "retry" | "skip" | "abort" | undefined;
    if (!choice) return;
    if (target) target.style.outline = "";
    host.remove();
    resolve(choice);
  }));
}

/** ¿El elemento del paso está en la página y se puede usar? (sin esperar) */
function stepReady(step: RecipeStep | undefined): boolean {
  if (!step) return false;
  try {
    let root: Document = document;
    if (step.frameSelectors) {
      const frame = resolveFrame(step.frameSelectors);
      if (!frame?.contentDocument) return false;
      root = frame.contentDocument;
    }
    const element = resolveTarget(step.selectors, root);
    return Boolean(element && actionable(element));
  } catch {
    return false;
  }
}

function showCheckpoint(index: number, step: RecipeStep, target: HTMLElement, following: RecipeStep | undefined, onContinue: () => void): void {
  document.querySelector("#hekate-replay-checkpoint")?.remove();
  target.style.outline = "4px solid #59b99a";
  target.scrollIntoView({ block: "center" });
  const host = document.createElement("div");
  host.id = "hekate-replay-checkpoint";
  host.style.cssText = "position:fixed;inset:auto 12px 12px auto;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `${panelStyles()}<aside role="status"><h1>Paso ${index + 1}: revisa y guarda</h1><p>HEKATE llenó esta sección. Revísala y pulsa <strong></strong> tú. HEKATE continúa sola en la pantalla o el modal siguiente.</p><button type="button" data-continue>Ya guardé y la pantalla no cambió</button><button type="button" data-stop>Terminar aquí</button></aside>`;
  shadow.querySelector("strong")!.textContent = `«${step.label}»`;
  let continued = false;
  const proceed = () => { if (continued) return; continued = true; cleanup(); onContinue(); };
  // Si tras el clic del usuario APARECE el siguiente campo (p. ej. un modal) sin recargar, HEKATE sigue sola.
  // Si ya estaba visible antes (secciones con los mismos IDs), espera a la página nueva: nunca escribe en la vieja.
  const followingWasReady = stepReady(following);
  const onTargetClick = () => {
    if (followingWasReady) return;
    const started = Date.now();
    const poll = setInterval(() => {
      if (unloading || continued || Date.now() - started > 20_000) { clearInterval(poll); return; }
      if (stepReady(following)) { clearInterval(poll); proceed(); }
    }, 300);
  };
  target.addEventListener("click", onTargetClick, { capture: true, once: true });
  const cleanup = () => { target.style.outline = ""; target.removeEventListener("click", onTargetClick, { capture: true }); host.remove(); };
  shadow.querySelector("[data-continue]")!.addEventListener("click", proceed);
  shadow.querySelector("[data-stop]")!.addEventListener("click", () => {
    cleanup();
    void chrome.runtime.sendMessage({ type: "replay:finish", aborted: true });
  });
  document.documentElement.append(host);
}

function showReview(recipe: Recipe, review: ReplayState["review"], aborted: boolean, finalSave?: string, target?: HTMLElement): void {
  document.querySelector("#hekate-replay-review")?.remove();
  const host = document.createElement("div");
  host.id = "hekate-replay-review";
  host.style.cssText = "position:fixed;inset:auto 12px 12px auto;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  const labels = { direct: "Cronos", derived: "Transform/fijo", missing: "Faltante/preguntar" };
  const items = recipe.steps.filter((step) => review[step.id]).map((step) => review[step.id]!);
  shadow.innerHTML = `${panelStyles()}<aside><h1>${aborted ? "Reproducción interrumpida" : "Revisión antes de guardar"}</h1><p data-final></p><ul></ul><button type="button">Cerrar revisión</button></aside>`;
  shadow.querySelector("[data-final]")!.textContent = finalSave ? `Revisa y pulsa «${finalSave}» tú. HEKATE no guarda.` : "HEKATE no pulsó ningún botón de guardar.";
  const list = shadow.querySelector("ul")!;
  for (const item of items) {
    const li = document.createElement("li");
    li.dataset.state = item.state;
    li.textContent = `${item.label} · ${labels[item.state]}`;
    list.append(li);
  }
  if (target) {
    target.style.outline = "4px solid #59b99a";
    target.scrollIntoView({ block: "center" });
  }
  shadow.querySelector("button")!.addEventListener("click", () => {
    if (target) target.style.outline = "";
    host.remove();
  });
  document.documentElement.append(host);
}

/** Cuenta regresiva visible antes de pulsar Guardar; resuelve false si el usuario la detiene. */
function countdown(label: string, seconds = 3): Promise<boolean> {
  document.querySelector("#hekate-autosave")?.remove();
  const host = document.createElement("div");
  host.id = "hekate-autosave";
  host.style.cssText = "position:fixed;inset:12px 12px auto auto;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `${panelStyles()}<aside role="alert"><h1></h1><button type="button">Detener (lo guardo yo)</button></aside>`;
  const title = shadow.querySelector("h1")!;
  document.documentElement.append(host);
  return new Promise((resolve) => {
    let left = seconds;
    const paint = () => { title.textContent = `HEKATE pulsará «${label}» en ${left} s`; };
    paint();
    const timer = setInterval(() => {
      left -= 1;
      if (left > 0) return paint();
      clearInterval(timer);
      host.remove();
      resolve(!unloading);
    }, 1_000);
    shadow.querySelector("button")!.addEventListener("click", () => {
      clearInterval(timer);
      host.remove();
      resolve(false);
    });
  });
}

export function panelStyles(): string {
  return "<style>aside{width:min(360px,calc(100vw - 24px));max-height:70vh;overflow:auto;padding:16px;border:1px solid #9fc3c9;border-radius:10px;background:#fff;box-shadow:0 12px 32px #0003;color:#13323a;font:14px/1.4 system-ui}h1{font-size:17px;margin:0 0 6px}ul{padding:0;list-style:none}li{margin:6px 0;padding-left:9px;border-left:4px solid}li[data-state=direct]{border-color:#398553}li[data-state=derived]{border-color:#c28622}li[data-state=missing]{border-color:#b83b31}button{width:100%;margin-top:6px;padding:8px;border:1px solid #9fb4b9;border-radius:6px;background:#f2f7f7;font:inherit;font-weight:700;cursor:pointer}</style>";
}

function isTag(element: Element, tag: string): boolean {
  return element.tagName.toUpperCase() === tag;
}

function isField(element: HTMLElement): element is Field {
  return ["INPUT", "SELECT", "TEXTAREA"].includes(element.tagName.toUpperCase());
}

function parseBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  const text = typeof value === "string" ? value.trim().toLocaleLowerCase("es-MX") : value;
  if (text === 1 || text === "1" || text === "true" || text === "sí" || text === "si" || text === "x") return true;
  if (text === 0 || text === "0" || text === "false" || text === "no") return false;
  return null;
}

const normalize = (value: string) => value.trim().toLocaleLowerCase("es-MX");
const escapeAttribute = (value: string) => value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
const escapeHtml = (value: string) => value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]!);
