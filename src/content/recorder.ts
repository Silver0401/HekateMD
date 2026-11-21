import { randomId } from "../shared/random-id";
import { LEARNABLE_FIELDS, type LearnableFieldKey } from "../connectors/field-keys";
import { selectorsForFrame, selectorsForTarget, visibleText } from "../connectors/selectors";
import { saveRecipe } from "../recipes/store";
import { RECIPE_VERSION, type DraftRecipeStep, type RecipeStep, type ValueSource } from "../recipes/types";

declare global {
  interface Window {
    __hekateRecorderOpen?: boolean;
  }
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function startRecording(): { ok: boolean; message: string } {
  if (window.__hekateRecorderOpen) return { ok: false, message: "Ya hay una grabación activa." };
  window.__hekateRecorderOpen = true;

  const steps: DraftRecipeStep[] = [];
  const fields = new Map<Field, DraftRecipeStep>();
  const documents = new Set<Document>();
  const observers: MutationObserver[] = [];
  const host = document.createElement("div");
  host.id = "hekate-recorder";
  host.style.cssText = "position:fixed;inset:0 auto auto 0;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = panel();
  document.documentElement.append(host);
  const count = shadow.querySelector<HTMLElement>("#hekate-record-count")!;
  const feedback = shadow.querySelector<HTMLElement>("#hekate-record-feedback")!;

  const onClick = (event: MouseEvent) => {
    const raw = event.target;
    if (!raw || !("nodeType" in raw) || (raw as Node).nodeType !== Node.ELEMENT_NODE) return;
    const target = (raw as Element).closest<HTMLElement>("button, a, [role=button], [role=tab], input[type=submit], input[type=button]");
    if (!target) return;
    if (isFinalControl(target)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      feedback.textContent = `Botón final detectado y excluido: ${visibleText(target) || "Guardar"}.`;
      return;
    }
    steps.push(stepFor(target, "click"));
    renderCount();
  };

  const onValue = (event: Event) => {
    const target = event.target;
    if (!isField(target) || (target.tagName === "INPUT" && ["submit", "button", "hidden"].includes(target.type))) return;
    if (target.tagName === "INPUT" && target.type === "radio" && !(target as HTMLInputElement).checked) return;
    const recordedValue = target.tagName === "INPUT" && target.type === "checkbox" ? (target as HTMLInputElement).checked : target.value;
    const existing = fields.get(target);
    if (existing) existing.recordedValue = recordedValue;
    else {
      const step = { ...stepFor(target, "set"), recordedValue };
      steps.push(step);
      fields.set(target, step);
    }
    renderCount();
  };

  attach(document);
  shadow.querySelector("#hekate-record-cancel")!.addEventListener("click", close);
  shadow.querySelector("#hekate-record-stop")!.addEventListener("click", review);

  function attach(current: Document): void {
    if (documents.has(current)) return;
    documents.add(current);
    current.addEventListener("click", onClick, true);
    current.addEventListener("input", onValue, true);
    current.addEventListener("change", onValue, true);
    attachFrames(current);
    const observer = new MutationObserver(() => attachFrames(current));
    observer.observe(current.documentElement, { childList: true, subtree: true });
    observers.push(observer);
  }

  function attachFrames(current: Document): void {
    for (const frame of Array.from(current.querySelectorAll("iframe"))) {
      try {
        if (frame.contentDocument) attach(frame.contentDocument);
        frame.addEventListener("load", () => {
          try { if (frame.contentDocument) attach(frame.contentDocument); } catch { /* Requires explicit cross-origin access. */ }
        }, { once: true });
      } catch {
        // Cross-origin frames are intentionally outside the activeTab scope.
      }
    }
  }

  function detach(): void {
    for (const current of documents) {
      current.removeEventListener("click", onClick, true);
      current.removeEventListener("input", onValue, true);
      current.removeEventListener("change", onValue, true);
    }
    for (const observer of observers) observer.disconnect();
  }

  function review(): void {
    if (!steps.length) {
      feedback.textContent = "Realiza al menos una acción antes de terminar.";
      return;
    }
    detach();
    shadow.innerHTML = reviewPanel();
    const slots = shadow.querySelector<HTMLElement>("#hekate-slots")!;
    const valueSteps = steps.filter((step) => step.action === "set");
    valueSteps.forEach((step, index) => slots.append(slotRow(step, index)));
    shadow.querySelector("#hekate-review-cancel")!.addEventListener("click", close);
    shadow.querySelector("#hekate-recipe-save")!.addEventListener("click", () => void save(valueSteps));
  }

  async function save(valueSteps: DraftRecipeStep[]): Promise<void> {
    const name = shadow.querySelector<HTMLInputElement>("#hekate-recipe-name")!.value.trim();
    const saveFeedback = shadow.querySelector<HTMLElement>("#hekate-review-feedback")!;
    if (!name) {
      saveFeedback.textContent = "Escribe el nombre del escenario.";
      return;
    }
    const sources = new Map(valueSteps.map((step, index) => [step.id, sourceFromRow(index, step)]));
    const persisted: RecipeStep[] = steps.map(({ recordedValue: _recordedValue, ...step }) => step.action === "set" ? { ...step, source: sources.get(step.id)! } : step);
    const now = Date.now();
    await saveRecipe({
      version: RECIPE_VERSION,
      id: `recipe-${randomId()}`,
      name,
      portal: { origin: location.origin, path: location.pathname || "/" },
      steps: persisted,
      timeoutMs: 10_000,
      isDefault: shadow.querySelector<HTMLInputElement>("#hekate-recipe-default")!.checked,
      createdAt: now,
      updatedAt: now
    });
    close();
  }

  function sourceFromRow(index: number, step: DraftRecipeStep): ValueSource {
    const row = shadow.querySelector<HTMLElement>(`[data-slot="${index}"]`)!;
    const type = row.querySelector<HTMLSelectElement>("[data-source]")!.value;
    if (type === "patient") return { type, key: row.querySelector<HTMLSelectElement>("[data-key]")!.value as LearnableFieldKey };
    if (type === "fixed") return { type, value: step.recordedValue ?? "" };
    return { type: "prompt" };
  }

  function renderCount(): void {
    count.textContent = `${steps.length} paso${steps.length === 1 ? "" : "s"}`;
  }

  function close(): void {
    detach();
    steps.splice(0);
    fields.clear();
    host.remove();
    window.__hekateRecorderOpen = false;
  }

  return { ok: true, message: "Grabación activa. Completa el recorrido con datos ficticios." };
}

function stepFor(target: HTMLElement, action: "click" | "set"): DraftRecipeStep {
  const frame = target.ownerDocument === document ? null : target.ownerDocument.defaultView?.frameElement as HTMLIFrameElement | null;
  const heading = target.ownerDocument.querySelector("h1, [aria-current=page], [role=dialog] h2");
  return {
    id: randomId(),
    action,
    label: labelFor(target),
    selectors: selectorsForTarget(target),
    ...(frame ? { frameSelectors: selectorsForFrame(frame) } : {}),
    page: { origin: location.origin, path: location.pathname || "/", ...(heading?.textContent?.trim() ? { screen: heading.textContent.trim() } : {}) }
  };
}

function labelFor(target: HTMLElement): string {
  if (isField(target)) return target.labels?.[0]?.textContent?.trim() || target.getAttribute("aria-label") || target.getAttribute("name") || target.id || "Campo";
  return visibleText(target) || target.getAttribute("title") || "Acción";
}

function isFinalControl(target: HTMLElement): boolean {
  return (target.tagName === "INPUT" || target.tagName === "BUTTON") && (target as HTMLInputElement | HTMLButtonElement).type === "submit";
}

function isField(value: EventTarget | null): value is Field {
  return value !== null && "tagName" in value && ["INPUT", "SELECT", "TEXTAREA"].includes((value as Element).tagName);
}

function slotRow(step: DraftRecipeStep, index: number): HTMLElement {
  const row = document.createElement("article");
  row.dataset.slot = String(index);
  const title = document.createElement("strong");
  title.textContent = step.label;
  const preview = document.createElement("code");
  preview.textContent = String(step.recordedValue ?? "");
  const source = document.createElement("select");
  source.dataset.source = "";
  source.innerHTML = '<option value="patient">Dato del paciente</option><option value="fixed">Valor fijo del portal</option><option value="prompt">Preguntar al reproducir</option>';
  const key = document.createElement("select");
  key.dataset.key = "";
  key.innerHTML = LEARNABLE_FIELDS.map((field) => `<option value="${field.key}">${field.label}</option>`).join("");
  key.value = suggestedKey(step.label);
  source.addEventListener("change", () => { key.hidden = source.value !== "patient"; });
  row.append(title, preview, source, key);
  return row;
}

function suggestedKey(label: string): LearnableFieldKey {
  const normalized = label.toLocaleLowerCase("es-MX");
  return LEARNABLE_FIELDS.find((field) => normalized.includes(field.label.toLocaleLowerCase("es-MX")))?.key ?? "nombreCompleto";
}

function panel(): string {
  return `${styles()}<aside><h1>Grabar recorrido</h1><p>Completa el portal una vez. Los valores permanecen solo en memoria hasta la revisión.</p><strong id="hekate-record-count">0 pasos</strong><p id="hekate-record-feedback" role="status"></p><div><button id="hekate-record-cancel" type="button">Cancelar</button><button id="hekate-record-stop" class="primary" type="button">Terminar y revisar</button></div></aside>`;
}

function reviewPanel(): string {
  return `${styles()}<aside class="review"><h1>Asignar ranuras</h1><p>El valor visible se descartará al guardar. Usa “fijo” solo para catálogos constantes del portal.</p><label>Escenario<input id="hekate-recipe-name" value="Escenario ${location.host}" /></label><label class="check"><input id="hekate-recipe-default" type="checkbox" checked /> Receta predeterminada para esta ruta</label><section id="hekate-slots"></section><p id="hekate-review-feedback" role="status"></p><div><button id="hekate-review-cancel" type="button">Descartar</button><button id="hekate-recipe-save" class="primary" type="button">Guardar receta</button></div></aside>`;
}

function styles(): string {
  return `<style>*{box-sizing:border-box}aside{width:min(440px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;margin:12px;padding:16px;border:1px solid #c7cbb5;border-radius:10px;color:#25291d;background:#fff;box-shadow:0 12px 32px #0003;font:14px/1.4 system-ui,sans-serif}h1{margin:0 0 6px;font-size:18px}p{color:#596044}label{display:grid;gap:5px;margin:10px 0;font-weight:700}input,select,button{min-height:38px;padding:7px 9px;border:1px solid #aeb39b;border-radius:6px;font:inherit}aside>div{display:flex;gap:8px}button{flex:1;cursor:pointer;font-weight:700;background:#f4f5ef}.primary{border-color:#718327;color:#fff;background:#718327}article{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:10px 0;border-top:1px solid #ddd}article strong,article code{overflow:hidden;text-overflow:ellipsis}article select{grid-column:auto}.check{display:flex;align-items:center}.check input{min-height:auto;width:auto}</style>`;
}
