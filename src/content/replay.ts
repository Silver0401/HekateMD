import { dispatchEvents, setNativeChecked, setNativeValue, type UndoEntry } from "../connectors/learned-fill";
import { resolveFrame, resolveTarget } from "../connectors/selectors";
import type { FieldFillResult } from "../connectors/types";
import { applyTransforms, conditionMatches } from "../recipes/recipe";
import type { Recipe, RecipeStep } from "../recipes/types";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type ReviewState = "direct" | "derived" | "missing";

export interface ReplayOutcome {
  fieldsFilled: number;
  fields: FieldFillResult[];
  undo: UndoEntry[];
}

export async function replayRecipe(recipe: Recipe, payload: Record<string, unknown>): Promise<ReplayOutcome> {
  const fields: FieldFillResult[] = [];
  const undo: UndoEntry[] = [];
  const review: Array<{ label: string; state: ReviewState }> = [];

  for (let index = 0; index < recipe.steps.length; index += 1) {
    const step = recipe.steps[index]!;
    if (!conditionMatches(step.condition, payload)) continue;
    let completed = false;
    while (!completed) {
      try {
        const value = step.action === "set" ? valueFor(step, payload) : undefined;
        if (step.action === "set" && value === undefined) throw new Error("No hay un valor disponible para esta ranura.");
        const root = await waitForRoot(step, recipe.timeoutMs);
        const target = await waitForTarget(step, root, value, recipe.timeoutMs);
        if (step.action === "click") click(target);
        else setField(target, value, undo);
        if (step.action === "set") {
          fields.push({ key: step.label, status: "filled" });
          review.push({ label: step.label, state: step.source?.type === "patient" && !step.transforms?.length ? "direct" : step.source?.type === "prompt" ? "missing" : "derived" });
        }
        completed = true;
      } catch (error) {
        const choice = await showFailure(index, step, error instanceof Error ? error.message : "El paso falló.");
        if (choice === "abort") {
          showReview(review, true);
          throw new Error(`Reproducción abortada en “${step.label}”.`);
        }
        if (choice === "skip") {
          if (step.action === "set") {
            fields.push({ key: step.label, status: "not-found" });
            review.push({ label: step.label, state: "missing" });
          }
          completed = true;
        }
      }
    }
  }

  showReview(review, false);
  return { fieldsFilled: fields.filter((field) => field.status === "filled").length, fields, undo };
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
  return waitFor(() => {
    const target = resolveTarget(step.selectors, root);
    if (!target || !actionable(target)) return null;
    if (step.action === "set" && target.tagName === "SELECT") {
      const wanted = String(value);
      const option = Array.from((target as HTMLSelectElement).options).find((item) => item.value === wanted || normalize(item.text) === normalize(wanted));
      if (!option) return null;
    }
    return target;
  }, root, timeoutMs, "El elemento no apareció visible y habilitado a tiempo.");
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

function click(element: HTMLElement): void {
  if (isFinalControl(element)) throw new Error("HEKATE nunca pulsa el botón final de guardar o enviar.");
  const view = element.ownerDocument.defaultView!;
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
  if (element.tagName === "INPUT" && (element.type === "checkbox" || element.type === "radio")) {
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
  if (element.tagName === "SELECT") {
    const option = Array.from((element as HTMLSelectElement).options).find((item) => item.value === value || normalize(item.text) === normalize(value));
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
  return radios.find((radio) => radio.value === value || normalize(radio.labels?.[0]?.textContent ?? "") === normalize(value)) ?? null;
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

function showReview(items: Array<{ label: string; state: ReviewState }>, aborted: boolean): void {
  document.querySelector("#hekate-replay-review")?.remove();
  const host = document.createElement("div");
  host.id = "hekate-replay-review";
  host.style.cssText = "position:fixed;inset:auto 12px 12px auto;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  const labels = { direct: "Cronos", derived: "Transform/fijo", missing: "Faltante/preguntar" };
  shadow.innerHTML = `<style>aside{width:min(360px,calc(100vw - 24px));max-height:70vh;overflow:auto;padding:16px;border:1px solid #bbb;border-radius:10px;background:#fff;box-shadow:0 12px 32px #0003;color:#282b21;font:14px/1.4 system-ui}h1{font-size:17px}ul{padding:0;list-style:none}li{margin:6px 0;padding-left:9px;border-left:4px solid}li[data-state=direct]{border-color:#398553}li[data-state=derived]{border-color:#c28622}li[data-state=missing]{border-color:#b83b31}button{width:100%;padding:8px}</style><aside><h1>${aborted ? "Reproducción interrumpida" : "Revisión antes de guardar"}</h1><p>HEKATE no pulsó el botón final del portal.</p><ul>${items.map((item) => `<li data-state="${item.state}">${escapeHtml(item.label)} · ${labels[item.state]}</li>`).join("")}</ul><button type="button">Cerrar revisión</button></aside>`;
  shadow.querySelector("button")!.addEventListener("click", () => host.remove());
  document.documentElement.append(host);
}

function isFinalControl(element: HTMLElement): boolean {
  return (element.tagName === "BUTTON" || element.tagName === "INPUT") && (element as HTMLButtonElement).type === "submit";
}

function isField(element: HTMLElement): element is Field {
  return ["INPUT", "SELECT", "TEXTAREA"].includes(element.tagName);
}

function parseBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true") return true;
  if (value === 0 || value === "0" || value === "false") return false;
  return null;
}

const normalize = (value: string) => value.trim().toLocaleLowerCase("es-MX");
const escapeAttribute = (value: string) => value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
const escapeHtml = (value: string) => value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]!);
