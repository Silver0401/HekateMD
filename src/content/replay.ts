import { dispatchEvents, setNativeChecked, setNativeValue, type UndoEntry } from "../connectors/learned-fill";
import { resolveFrame, resolveTarget } from "../connectors/selectors";
import type { FieldFillResult } from "../connectors/types";
import { applyTransforms, conditionMatches, phoneMx, toIsoDate, widgetApplies, withPortalDefaults } from "../recipes/recipe";
import type { Recipe, RecipeStep } from "../recipes/types";
import { isSaveControl, isSubmitControl } from "../connectors/save-controls";
import { matchOption } from "../recipes/options";
import { randomId } from "../shared/random-id";
import type { MonederoStatus, ReplayFlow, ReplayState, ReviewState, SegmentResult } from "../shared/session";
import { fillDatePicker } from "./datepicker";
import { branchAfterPermit, branchAfterSearch, resolveMonedero } from "./som-branch";
import { isSinMonederoStep, sinMonederoEnd } from "../recipes/som-flow";
import { ReplayAborted, ReplayCoordinator, assertReplayRunning, replayRunControl, subscribeReplayAbort } from "./run-control";
import { decideSkipTo } from "../recipes/skip-to";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

let unloading = false;
addEventListener("beforeunload", () => { unloading = true; });
addEventListener("pagehide", () => { unloading = true; });
/** Navigation API (Chrome 102+): avisa al ENVIAR un postback completo, antes de que el servidor responda. */
const navigationApi = (globalThis as unknown as { navigation?: EventTarget }).navigation;
let navigationStarted = 0;
navigationApi?.addEventListener("navigate", (event) => {
  if (!(event as unknown as { destination?: { sameDocument?: boolean } }).destination?.sameDocument) navigationStarted += 1;
});

const replayCoordinator = new ReplayCoordinator<SegmentResult>();

/**
 * Ejecuta la receta desde `state.next` hasta el final o
 * una recarga del documento. El avance se reporta al background ANTES de cada
 * acción: si el portal recarga (postback), la página nueva retoma en el paso
 * siguiente. Varias llamadas concurrentes comparten la misma ejecución.
 */
export function runReplay(recipe: Recipe, state: ReplayState, payload: Record<string, unknown>): Promise<SegmentResult> {
  const aborted = { ok: false, status: "aborted", message: "Registro abortado. Lo que el portal ya guardó se conserva." } satisfies SegmentResult;
  return replayCoordinator.run(async () => {
    replayRunControl.start();
    try {
      const result = await runSegment(recipe, state, payload);
      assertReplayRunning();
      return result;
    } catch (error) {
      if (error instanceof ReplayAborted) return aborted;
      throw error;
    }
  }, aborted);
}

export async function abortReplay(): Promise<void> {
  replayCoordinator.abort();
  replayRunControl.abort();
  for (const selector of ["#echomd-replay-failure", "#echomd-replay-wait", "#echomd-som-branch", "#echomd-som-toast"]) document.querySelector(selector)?.remove();
  await replayCoordinator.waitActive();
}

export async function runSegment(recipe: Recipe, state: ReplayState, payload: Record<string, unknown>): Promise<SegmentResult> {
  const undo: UndoEntry[] = [];
  const review = { ...state.review };
  const fields: Record<string, FieldFillResult> = { ...state.fields };
  let filledHere = 0;

  const progress = async (message: { next?: number; review?: ReplayState["review"]; fields?: ReplayState["fields"]; transactionId?: string; blocked?: string | null }) => {
    const response = await chrome.runtime.sendMessage({ type: "replay:progress", ...message }).catch(() => undefined) as { ok?: boolean } | undefined;
    if (response?.ok === false) throw new ReplayAborted();
  };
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
    assertReplayRunning();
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
        const outcome = await resolveMonedero(cardId, status === "sent", recipe.id, index, flow, () => unloading).catch((error) => {
          if (error instanceof ReplayAborted) throw error;
          return "rejected" as const;
        });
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
        if (step.skipTo) {
          const destinationIndex = recipe.steps.findIndex((candidate, i) => i > index && candidate.id === step.skipTo);
          const destination = recipe.steps[destinationIndex];
          const decision = await waitFor(() => {
            assertReplayRunning();
            if (unloading) throw new Error("La página está recargando.");
            const result = decideSkipTo(stepReady(step), stepReady(destination));
            return result === "wait" ? null : result;
          }, document, timeout, "El elemento no apareció visible y habilitado a tiempo.").catch(async (error: unknown) => {
            if (error instanceof ReplayAborted || unloading) throw error;
            const root = await waitForRoot(step, 0);
            await waitForTarget(step, root, step.action === "set" ? valueFor(step, payload) ?? step.fallback : undefined, 0, step.fallback);
            return "step" as const;
          });
          if (decision === "skip") {
            removeBanner();
            if (waitingFirst && flow) {
              flow = { ...flow, waitFirst: false };
              await chrome.runtime.sendMessage({ type: "replay:switch", recipeId: recipe.id, next: destinationIndex, flow }).catch(() => undefined);
            }
            await progress({ next: destinationIndex });
            index = destinationIndex - 1;
            completed = true;
            continue;
          }
        }
        if (step.action === "checkpoint") {
          const root = await waitForRoot(step, timeout);
          const target = await waitForTarget(step, root, undefined, timeout);
          await progress({ next: index + 1 });
          // Todo checkpoint se pulsa solo, incluidos los Guardar: EchoMD es autónoma (orden de Ismael, 2026-12-01).
          // Si la página recarga, la reproducción sigue en el paso siguiente; si fue el último, la página nueva cierra con la revisión.
          removeBanner();
          if (await pressAndSettle(target, followingStep(recipe, index, payload), settleTime(target, followingStep(recipe, index, payload)), recipe)) {
            return { ok: true, status: "navigating", fieldsFilled: filledHere };
          }
          completed = true;
          continue;
        }

        let value: unknown;
        let target: HTMLElement;
        if (step.action === "set" && step.source?.type === "skip") {
          await progress({ next: index + 1 });
          completed = true;
          continue;
        }
        if (step.action === "set" && step.source?.type === "patient" && valueFor(step, payload) === undefined) {
          if (step.askIfMissing) {
            // Dato indispensable (p. ej. teléfono del SMS): se pregunta una vez y lo reusa el paso de confirmación.
            removeBanner();
            const answer = askMissing(step);
            assertReplayRunning();
            if (answer) payload[step.source.key] = step.source.key === "telefono" ? phoneMx(answer) : answer;
          }
          if (valueFor(step, payload) === undefined && step.fallback === undefined) {
            // En Buscar hay que borrar el valor anterior; fuera de esta etapa se conserva el comportamiento histórico.
            if (inSearch) {
              const root = await waitForRoot(step, timeout);
              const target = await waitForTarget({ ...step, action: "click" }, root, undefined, timeout);
              setField(target, "", undo);
            }
            await record(step, "missing", "not-found");
            await progress({ next: index + 1 });
            completed = true;
            continue;
          }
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
          assertReplayRunning();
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
          assertReplayRunning();
          if (value === undefined) throw new Error("No se capturó un valor para esta ranura.");
        } else {
          value = step.action === "set" ? valueFor(step, payload) ?? step.fallback : undefined;
          if (step.action === "set" && value === undefined) throw new Error("No hay un valor disponible para esta ranura.");
          const root = await waitForRoot(step, timeout);
          target = await waitForTarget(step, root, value, timeout, step.fallback);
          // Combo sin opción para el dato de Cronos (p. ej. estado civil «No aplica») → valor de respaldo.
          if (step.fallback !== undefined && isTag(target, "SELECT") && !matchOption(Array.from((target as HTMLSelectElement).options), String(value))) value = step.fallback;
        }
        removeBanner();
        if (waitingFirst && flow) {
          // Ya llegó la pantalla: a partir de aquí, tiempos normales aunque el portal recargue.
          flow = { ...flow, waitFirst: false };
          await chrome.runtime.sendMessage({ type: "replay:switch", recipeId: recipe.id, next: index, flow }).catch(() => undefined);
        }
        await progress({ next: index + 1 });
        if (step.action === "click") {
          // Submit, imagen o enlace javascript:__doPostBack: todos pueden mandar la página al servidor.
          if (await pressAndSettle(target, followingStep(recipe, index, payload), settleTime(target, followingStep(recipe, index, payload)), recipe)) return { ok: true, status: "navigating", fieldsFilled: filledHere };
        } else {
          setField(target, value, undo);
          filledHere += 1;
          await record(step, step.source?.type === "patient" && !step.transforms?.length ? "direct" : step.source?.type === "prompt" ? "missing" : "derived", "filled");
          await sleep(isTag(target, "SELECT") || (target as HTMLInputElement).type === "checkbox" || (target as HTMLInputElement).type === "radio" ? 600 : 120);
        }
        completed = true;
      } catch (error) {
        removeBanner();
        if (error instanceof ReplayAborted) throw error;
        if (unloading) return { ok: true, status: "navigating", fieldsFilled: filledHere };
        const reason = error instanceof Error ? error.message : "El paso falló.";
        await progress({ next: index, blocked: `«${step.label}»: ${reason}` });
        const choice = await showFailure(index, step, reason);
        assertReplayRunning();
        await progress({ blocked: null });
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
  if (flow?.stage === "permitir") {
    await finishUndo();
    return branchAfterPermit({ ...state, flow, review, fields }, payload, () => unloading);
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
  assertReplayRunning();
  return answer === null || answer.trim() === "" ? undefined : applyTransforms(answer.trim(), step.transforms);
}

function askMissing(step: RecipeStep): string | undefined {
  const answer = window.prompt(`Cronos no tiene «${step.label}» de este paciente. Escríbelo para que EchoMD continúe:`);
  assertReplayRunning();
  return answer?.trim() || undefined;
}

/** Paciente al que SOM exige monedero: la fecha a registrar la decide el usuario; EchoMD no la inventa. */
function askForcedDate(real: unknown): string | undefined {
  const iso = toIsoDate(real);
  const shown = iso ? iso.split("-").reverse().join("/") : "";
  const answer = window.prompt(
    "SOM ya tiene a este paciente y le exige el Monedero del Ahorro.\n" +
    "Escribe la fecha de nacimiento que vas a registrar (DD/MM/AAAA). EchoMD usa exactamente lo que escribas.",
    shown
  );
  assertReplayRunning();
  return answer === null || !answer.trim() ? undefined : answer.trim();
}

function dateNotice(label: string): void {
  const host = document.createElement("div");
  host.id = "echomd-date-notice";
  host.style.cssText = "position:fixed;inset:12px auto auto 12px;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `${panelStyles()}<aside role="alert"><h1>Verifica la fecha</h1><p></p></aside>`;
  shadow.querySelector("p")!.textContent = `«${label}»: no pude usar el calendario y escribí la fecha directo. Verifica que SOM la conserve al guardar.`;
  document.documentElement.append(host);
  setTimeout(() => host.remove(), 8_000);
}

function waitBanner(label: string): () => void {
  document.querySelector("#echomd-replay-wait")?.remove();
  const host = document.createElement("div");
  host.id = "echomd-replay-wait";
  host.style.cssText = "position:fixed;inset:auto 12px 12px auto;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `${panelStyles()}<aside role="status"><h1>EchoMD espera</h1><p></p></aside>`;
  shadow.querySelector("p")!.textContent = `Resuelve lo pendiente en el portal. En cuanto aparezca «${label}», EchoMD sigue sola.`;
  document.documentElement.append(host);
  return () => host.remove();
}

function followingStep(recipe: Recipe, index: number, payload: Record<string, unknown>): RecipeStep | undefined {
  return recipe.steps.slice(index + 1).find((next) => conditionMatches(next.condition, payload));
}

/** Tope de espera tras un clic; el tiempo real lo marca el portal (ver `pressAndSettle`). */
function settleTime(target: HTMLElement, following: RecipeStep | undefined): number {
  return following && isSaveControl(target) ? 30_000 : 10_000;
}

/** ¿Hay un postback parcial (UpdatePanel) o petición AJAX en curso? null = no se pudo preguntar. */
async function pageBusy(): Promise<{ known: boolean; busy: boolean } | null> {
  const response = await chrome.runtime.sendMessage({ type: "page:busy" }).catch(() => null) as { ok?: boolean; known?: boolean; busy?: boolean } | null;
  return response?.ok ? { known: Boolean(response.known), busy: Boolean(response.busy) } : null;
}

/**
 * Pulsa un control y espera a que el portal termine de reaccionar, sin tiempos fijos:
 *  - postback completo (recarga): se detecta al enviarse y se espera la página nueva → true;
 *  - postback parcial de ASP.NET AJAX: se espera a que termine la petición → false;
 *  - aparece el paso siguiente (modal, sección nueva) → false;
 *  - nada en curso tras un instante de gracia → false.
 * Sin señales del portal (navegador viejo, sin ASP.NET AJAX) se usa la espera acotada de antes.
 */
async function pressAndSettle(target: HTMLElement, following: RecipeStep | undefined, timeoutMs = 10_000, recipe?: Recipe): Promise<boolean> {
  assertReplayRunning();
  const alternate = following?.skipTo && recipe ? recipe.steps.slice(recipe.steps.indexOf(following) + 1).find((step) => step.id === following.skipTo) : undefined;
  const ready = () => stepReady(following) || stepReady(alternate);
  const wasReady = ready();
  const navigationsBefore = navigationStarted;
  click(target);
  const started = Date.now();
  let sawBusy = false;
  while (true) {
    await sleep(200);
    assertReplayRunning();
    if (unloading) return true;
    const elapsed = Date.now() - started;
    if (navigationStarted !== navigationsBefore) {
      // Postback completo enviado: la respuesta puede tardar; se espera la recarga (hasta 60 s).
      if (elapsed > Math.max(timeoutMs, 60_000)) return unloading;
      continue;
    }
    if (elapsed > timeoutMs) return unloading;
    if (following && !wasReady && ready()) return false;
    const state = await pageBusy();
    if (unloading) return true;
    if (state?.busy) { sawBusy = true; continue; }
    if (sawBusy) {
      await sleep(250); // el portal termina de pintar la sección
      return unloading;
    }
    // Con el portal respondiendo y Navigation API disponible, si nada arrancó en 1.2 s no hay nada que esperar.
    if (state && navigationApi && elapsed > 1_200) return unloading;
    // Sin poder preguntar al portal: un clic que no envía nada (casilla, tarjeta, modal local) sigue como antes, a 1 s.
    if (!state && elapsed > 1_000 && !isSubmitControl(target) && !target.closest("a[href^='javascript:' i]")) return unloading;
  }
}

function valueFor(step: RecipeStep, payload: Record<string, unknown>): unknown {
  let value: unknown;
  if (step.source?.type === "patient") value = payload[step.source.key];
  else if (step.source?.type === "fixed") value = step.source.value;
  else if (step.source?.type === "prompt") {
    const answer = window.prompt(`Valor para ${step.label}`);
    assertReplayRunning();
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

async function waitForTarget(step: RecipeStep, root: Document, value: unknown, timeoutMs: number, fallback?: string): Promise<HTMLElement> {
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
    if (step.action === "set" && isTag(target, "SELECT")) {
      const options = Array.from((target as HTMLSelectElement).options);
      if (!matchOption(options, String(value)) && !(fallback !== undefined && matchOption(options, fallback))) return null;
    }
    return target;
  }, root, timeoutMs, "El elemento no apareció visible y habilitado a tiempo.").catch((error) => {
    if (error instanceof ReplayAborted) throw error;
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
  assertReplayRunning();
  const immediate = find();
  if (immediate) return Promise.resolve(immediate);
  return new Promise((resolve, reject) => {
    let settled = false;
    let timeout: number;
    let interval: number;
    let observer: MutationObserver;
    let unsubscribe: () => void = () => undefined;
    const finishError = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearInterval(interval);
      observer.disconnect();
      unsubscribe();
      reject(error);
    };
    const finish = (value: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearInterval(interval);
      observer.disconnect();
      unsubscribe();
      resolve(value);
    };
    const check = () => {
      try {
        const value = find();
        if (value) finish(value);
      } catch (error) {
        finishError(error instanceof Error ? error : new Error(String(error)));
      }
    };
    observer = new MutationObserver(check);
    observer.observe(root.documentElement, { attributes: true, childList: true, subtree: true });
    interval = window.setInterval(check, 100);
    timeout = window.setTimeout(() => finishError(new Error(message)), timeoutMs);
    unsubscribe = replayRunControl.subscribe(() => finishError(new ReplayAborted()));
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
  assertReplayRunning();
  const view = element.ownerDocument.defaultView!;
  const scriptLink = element.closest<HTMLAnchorElement>("a[href^='javascript:' i]");
  if (scriptLink && element.ownerDocument === document) {
    // Enlaces de WebForms (javascript:__doPostBack): Chrome no los ejecuta si los pulsa una extensión.
    // Se pulsan desde el contexto de la página (permiso del portal activado).
    const token = randomId();
    scriptLink.setAttribute("data-echomd-click", token);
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
  assertReplayRunning();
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
  const existing = document.querySelector("#echomd-replay-failure");
  existing?.remove();
  const host = document.createElement("div");
  host.id = "echomd-replay-failure";
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#0005;display:grid;place-items:center";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>aside{width:min(420px,calc(100vw - 32px));padding:20px;border-radius:10px;background:#fff;color:#282b21;font:14px/1.5 system-ui}h1{font-size:18px}button{padding:9px 12px;margin-right:6px;border:1px solid #aaa;border-radius:6px;background:#fff}button:last-child{color:#fff;background:#8d3028}</style><aside role="alertdialog"><h1>Paso ${index + 1}: ${escapeHtml(step.label)}</h1><p>${escapeHtml(reason)}</p><button data-choice="retry">Reintentar</button><button data-choice="skip">Saltar</button><button data-choice="abort">Abortar</button></aside>`;
  document.documentElement.append(host);
  const target = resolveTarget(step.selectors);
  if (target) target.style.outline = "4px solid #b83b31";
  return new Promise((resolve) => {
    const unsubscribe = subscribeReplayAbort(() => { host.remove(); unsubscribe(); resolve("abort"); });
    shadow.addEventListener("click", (event) => {
    const choice = (event.target as HTMLElement).dataset.choice as "retry" | "skip" | "abort" | undefined;
    if (!choice) return;
    unsubscribe();
    if (target) target.style.outline = "";
    host.remove();
    resolve(choice);
    });
  });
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

function showReview(recipe: Recipe, review: ReplayState["review"], aborted: boolean): void {
  document.querySelector("#echomd-replay-review")?.remove();
  const host = document.createElement("div");
  host.id = "echomd-replay-review";
  host.style.cssText = "position:fixed;inset:auto 12px 12px auto;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  const labels = { direct: "Cronos", derived: "Transform/fijo", missing: "Faltante/preguntar" };
  const items = recipe.steps.filter((step) => review[step.id]).map((step) => review[step.id]!);
  shadow.innerHTML = `${panelStyles()}<aside><h1>${aborted ? "Reproducción interrumpida" : "Recorrido terminado"}</h1><p data-final></p><ul></ul><button type="button">Cerrar revisión</button></aside>`;
  shadow.querySelector("[data-final]")!.textContent = aborted ? "EchoMD se detuvo antes del final." : "EchoMD llenó y guardó cada sección. Revisa en el portal que todo haya quedado.";
  const list = shadow.querySelector("ul")!;
  for (const item of items) {
    const li = document.createElement("li");
    li.dataset.state = item.state;
    li.textContent = `${item.label} · ${labels[item.state]}`;
    list.append(li);
  }
  shadow.querySelector("button")!.addEventListener("click", () => host.remove());
  document.documentElement.append(host);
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
