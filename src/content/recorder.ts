import { randomId } from "../shared/random-id";
import { PAYLOAD_FIELDS, type LearnableFieldKey } from "../connectors/field-keys";
import { isSaveControl, isSubmitControl, controlText } from "../connectors/save-controls";
import { selectorsForFrame, selectorsForTarget, visibleText } from "../connectors/selectors";
import { toIsoDate } from "../recipes/recipe";
import { saveRecipe } from "../recipes/store";
import { RECIPE_VERSION, type DraftRecipeStep, type RecipeStep, type TransformSpec, type ValueSource } from "../recipes/types";

declare global {
  interface Window {
    __hekateRecorder?: { setCount(count: number): void };
  }
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const FIELD_TAGS = ["INPUT", "SELECT", "TEXTAREA"];
const CLICKABLE = "button, a, [role=button], [role=tab], input[type=submit], input[type=button], input[type=image]";

/**
 * Graba un recorrido que puede abarcar varias páginas. Cada paso se manda al
 * background en cuanto ocurre (memoria de sesión, nunca disco), porque los
 * botones Guardar del portal recargan el documento. En la página siguiente el
 * content script vuelve a montar este panel con el conteo acumulado.
 */
export function mountRecorder(initialCount: number): { ok: boolean; message: string } {
  if (window.__hekateRecorder) {
    window.__hekateRecorder.setCount(initialCount);
    return { ok: true, message: "Grabación activa." };
  }

  const fields = new Map<Field, DraftRecipeStep>();
  const documents = new Set<Document>();
  const observers: MutationObserver[] = [];
  const host = document.createElement("div");
  host.id = "hekate-recorder";
  host.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = panel();
  document.documentElement.append(host);
  const count = shadow.querySelector<HTMLElement>("#hekate-record-count")!;
  const feedback = shadow.querySelector<HTMLElement>("#hekate-record-feedback")!;
  const setCount = (value: number) => { count.textContent = `${value} paso${value === 1 ? "" : "s"}`; };
  setCount(initialCount);
  window.__hekateRecorder = { setCount };
  // El último paso de la página anterior (p. ej. su Guardar) puede llegar al fondo después de abrir esta:
  // se vuelve a leer el total unos instantes después para que el contador no se quede atrás.
  for (const delay of [400, 1_200, 3_000]) {
    setTimeout(() => void chrome.runtime.sendMessage({ type: "rec:get" }).then((response: { steps?: unknown[] } | undefined) => {
      if (host.isConnected && Array.isArray(response?.steps)) setCount(response.steps.length);
    }).catch(() => undefined), delay);
  }

  /** Campos donde el usuario tecleó de verdad (no calendario). */
  const typed = new WeakSet<Element>();
  /** Campo de fecha sin teclado: se vigila su valor tras el clic; los clics del calendario se descartan. */
  let watch: { input: HTMLInputElement; baseline: string; clickIds: string[]; started: number; timer: number } | null = null;

  const stopWatch = () => {
    if (watch) clearInterval(watch.timer);
    watch = null;
  };
  const startWatch = (input: HTMLInputElement) => {
    if (watch?.input === input) return;
    stopWatch();
    const current = { input, baseline: input.value, clickIds: [] as string[], started: Date.now(), timer: 0 };
    current.timer = window.setInterval(() => {
      if (watch !== current) return;
      if (Date.now() - current.started > 90_000) return stopWatch();
      if (input.value !== current.baseline && !typed.has(input)) emitPicker(input);
    }, 250);
    watch = current;
  };
  const emitPicker = (input: HTMLInputElement) => {
    const ids = watch?.input === input ? watch.clickIds : [];
    stopWatch();
    const recordedValue = input.value;
    if (!toIsoDate(recordedValue)) {
      // No es fecha (p. ej. correo elegido del autocompletado del navegador): campo normal.
      const { widget: _widget, ...previous } = fields.get(input) ?? stepFor(input, "set");
      const step: DraftRecipeStep = { ...previous, recordedValue };
      fields.set(input, step);
      send(step);
      return;
    }
    const format = /^\d{4}-\d{2}-\d{2}$/.test(recordedValue) ? "YYYY-MM-DD" as const : "DD/MM/YYYY" as const;
    const existing = fields.get(input);
    const step: DraftRecipeStep = { ...(existing ?? stepFor(input, "set")), recordedValue, widget: { type: "datepicker", format } };
    fields.set(input, step);
    send(step);
    if (ids.length) void chrome.runtime.sendMessage({ type: "rec:remove", ids }).then((response: { count?: number } | undefined) => {
      if (typeof response?.count === "number") setCount(response.count);
    }).catch(() => undefined);
    feedback.textContent = `«${step.label}»: fecha con calendario. Al reproducir, HEKATE elige año, mes y día sola.`;
  };

  const send = (step: DraftRecipeStep) => {
    void chrome.runtime.sendMessage({ type: "rec:upsert", step }).then((response: { ok?: boolean; count?: number } | undefined) => {
      if (response?.ok && typeof response.count === "number") setCount(response.count);
      else if (response && !response.ok) feedback.textContent = "La grabación terminó en otra ventana.";
    }).catch(() => { feedback.textContent = "No se pudo guardar el paso; reabre el popup de HEKATE."; });
  };

  const onClick = (event: MouseEvent) => {
    const path = event.composedPath();
    if (path.includes(host)) return;
    const origin = path[0];
    if (!(origin instanceof Element)) return;
    if (isDateCandidate(origin)) startWatch(origin);
    const target = origin.closest<HTMLElement>(CLICKABLE);
    if (!target) return;
    // Botón de calendario junto a un campo de solo lectura: no es un paso; se vigila el campo.
    const dateField = isSaveControl(target) ? null : readonlyDateNear(target);
    if (dateField) {
      startWatch(dateField);
      return;
    }
    const forcedPause = isSaveControl(target);
    // Solo guardar es pausa; lupa, Nuevo, Aceptar, Sí… (submit/imagen de WebForms) se reproducen como clic.
    const pause = forcedPause;
    // El clic sigue su curso: el portal guarda la sección con el paciente de prueba.
    const step: DraftRecipeStep = { ...stepFor(target, pause ? "checkpoint" : "click"), ...(forcedPause ? { forcedPause } : {}) };
    if (watch && !pause && !isSubmitControl(target)) watch.clickIds.push(step.id); // posible celda del calendario
    send(step);
    if (pause) feedback.textContent = `«${controlText(target) || "Guardar"}» quedó como pausa: al reproducir lo pulsas tú.`;
  };

  const onValue = (event: Event) => {
    const target = event.composedPath()[0] ?? event.target;
    if (!isField(target) || (isTag(target, "INPUT") && ["submit", "button", "hidden", "image", "reset"].includes((target as HTMLInputElement).type))) return;
    if (isTag(target, "INPUT") && (target as HTMLInputElement).type === "radio" && !(target as HTMLInputElement).checked) return;
    // Selector nativo (input type=date oculto) que llena un texto de solo lectura: se graba el texto, no este input.
    if (isTag(target, "INPUT") && (target as HTMLInputElement).type === "date") {
      const field = readonlyDateNear(target);
      if (field) {
        startWatch(field);
        return;
      }
    }
    if (event.type === "input" && event.isTrusted && (event as InputEvent).inputType) typed.add(target);
    if (isDateCandidate(target) && !typed.has(target) && (target.readOnly || watch?.input === target)) {
      emitPicker(target);
      return;
    }
    const recordedValue = isTag(target, "INPUT") && (target as HTMLInputElement).type === "checkbox" ? (target as HTMLInputElement).checked : target.value;
    const existing = fields.get(target);
    const step = existing ? { ...existing, recordedValue } : { ...stepFor(target, "set"), recordedValue };
    fields.set(target, step);
    send(step);
  };

  attach(document);
  shadow.querySelector("#hekate-record-cancel")!.addEventListener("click", () => {
    void chrome.runtime.sendMessage({ type: "rec:clear" });
    close();
  });
  shadow.querySelector("#hekate-record-stop")!.addEventListener("click", () => void review());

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
    for (const frame of Array.from(current.querySelectorAll<HTMLIFrameElement | HTMLFrameElement>("iframe, frame"))) {
      if (frame.dataset.hekateWatched) continue;
      frame.dataset.hekateWatched = "1";
      const tryAttach = () => {
        try { if (frame.contentDocument) attach(frame.contentDocument); } catch { /* Marco de otro origen: requiere permiso explícito. */ }
      };
      tryAttach();
      frame.addEventListener("load", tryAttach);
    }
  }

  function detach(): void {
    stopWatch();
    for (const current of documents) {
      current.removeEventListener("click", onClick, true);
      current.removeEventListener("input", onValue, true);
      current.removeEventListener("change", onValue, true);
    }
    for (const observer of observers) observer.disconnect();
  }

  async function review(): Promise<void> {
    const response = await chrome.runtime.sendMessage({ type: "rec:get" }) as { steps?: DraftRecipeStep[] };
    const steps = response.steps ?? [];
    if (!steps.length) {
      feedback.textContent = "Realiza al menos una acción antes de terminar.";
      return;
    }
    detach();
    host.style.cssText = "position:fixed;inset:0 0 auto auto;z-index:2147483647";
    shadow.innerHTML = reviewPanel();
    const slots = shadow.querySelector<HTMLElement>("#hekate-slots")!;
    const clicks = shadow.querySelector<HTMLElement>("#hekate-clicks")!;
    steps.forEach((step, index) => {
      if (step.action === "set") slots.append(slotRow(step, index));
      else clicks.append(clickRow(step, index));
    });
    if (!clicks.children.length) clicks.innerHTML = "<p>Sin clics grabados.</p>";
    shadow.querySelector("#hekate-review-cancel")!.addEventListener("click", () => {
      void chrome.runtime.sendMessage({ type: "rec:clear" });
      close();
    });
    shadow.querySelector("#hekate-recipe-save")!.addEventListener("click", () => void save(steps));
  }

  async function save(steps: DraftRecipeStep[]): Promise<void> {
    const name = shadow.querySelector<HTMLInputElement>("#hekate-recipe-name")!.value.trim();
    const saveFeedback = shadow.querySelector<HTMLElement>("#hekate-review-feedback")!;
    if (!name) {
      saveFeedback.textContent = "Escribe el nombre del escenario.";
      return;
    }
    const persisted: RecipeStep[] = steps.map((draft, index) => {
      const { recordedValue: _value, forcedPause: _forced, fieldKind: _kind, ...step } = draft;
      const row = shadow.querySelector<HTMLElement>(`[data-step="${index}"]`)!;
      if (draft.action === "set") {
        const transforms = transformsFromRow(row);
        return { ...step, source: sourceFromRow(row, draft), ...(transforms.length ? { transforms } : {}) };
      }
      const pause = draft.forcedPause || row.querySelector<HTMLInputElement>("[data-pause]")!.checked;
      return { ...step, action: pause ? "checkpoint" : "click" };
    });
    const first = steps[0]!.page;
    const now = Date.now();
    try {
      await saveRecipe({
        version: RECIPE_VERSION,
        id: `recipe-${randomId()}`,
        name,
        portal: { origin: first.origin, path: first.path },
        steps: persisted,
        timeoutMs: 15_000,
        isDefault: shadow.querySelector<HTMLInputElement>("#hekate-recipe-default")!.checked,
        autoSave: shadow.querySelector<HTMLInputElement>("#hekate-recipe-autosave")!.checked,
        createdAt: now,
        updatedAt: now
      });
    } catch (error) {
      saveFeedback.textContent = error instanceof Error ? error.message : "No fue posible guardar el recorrido.";
      return;
    }
    await chrome.runtime.sendMessage({ type: "rec:clear" });
    close();
  }

  function close(): void {
    detach();
    fields.clear();
    host.remove();
    delete window.__hekateRecorder;
  }

  return { ok: true, message: "Grabación activa. Completa el recorrido con el paciente de prueba." };
}

function stepFor(target: HTMLElement, action: "click" | "set" | "checkpoint"): DraftRecipeStep {
  const frame = target.ownerDocument === document ? null : target.ownerDocument.defaultView?.frameElement as HTMLIFrameElement | HTMLFrameElement | null;
  const heading = target.ownerDocument.querySelector("h1, [aria-current=page], [role=dialog] h2");
  const kind = action !== "set" ? undefined
    : isTag(target, "SELECT") ? "select" as const
    : isTag(target, "INPUT") && ["radio", "checkbox"].includes((target as HTMLInputElement).type) ? (target as HTMLInputElement).type as "radio" | "checkbox"
    : "text" as const;
  return {
    id: randomId(),
    action,
    ...(kind ? { fieldKind: kind } : {}),
    label: labelFor(target),
    selectors: selectorsForTarget(target),
    ...(frame ? { frameSelectors: selectorsForFrame(frame) } : {}),
    page: { origin: location.origin, path: location.pathname || "/", ...(heading?.textContent?.trim() ? { screen: heading.textContent.trim().slice(0, 120) } : {}) }
  };
}

function labelFor(target: HTMLElement): string {
  const isButtonInput = isTag(target, "INPUT") && ["button", "submit", "image", "reset"].includes((target as HTMLInputElement).type);
  if (isField(target) && !isButtonInput) return target.labels?.[0]?.textContent?.trim() || target.getAttribute("aria-label") || target.getAttribute("title") || cellLabel(target) || target.getAttribute("name") || target.id || "Campo";
  return controlText(target) || visibleText(target) || target.getAttribute("title") || "Acción";
}

/** Portales con maquetación en tablas (WebForms): la etiqueta suele estar en la celda anterior. */
function cellLabel(target: HTMLElement): string {
  const cell = target.closest("td, th");
  const previous = cell?.previousElementSibling;
  const text = previous?.textContent?.trim().replace(/\s+/g, " ").replace(/[:*]+$/, "").trim() ?? "";
  return text.length > 0 && text.length <= 80 ? text : "";
}

/** Campo de texto de solo lectura en el mismo bloque que un botón de calendario o un input type=date. */
function readonlyDateNear(element: HTMLElement): HTMLInputElement | null {
  const container = element.parentElement;
  if (!container) return null;
  return Array.from(container.querySelectorAll<HTMLInputElement>("input[readonly]")).find((input) => input !== element && isDateCandidate(input) && input.type !== "date") ?? null;
}

/** Campo de texto que podría ser un calendario (solo lectura o sin teclado). */
function isDateCandidate(value: EventTarget | null | undefined): value is HTMLInputElement {
  return Boolean(value) && isTag(value!, "INPUT") && ["text", "search", "date", ""].includes((value as HTMLInputElement).type);
}

function isTag(value: EventTarget, tag: string): boolean {
  return "tagName" in value && String((value as Element).tagName).toUpperCase() === tag;
}

function isField(value: EventTarget | null | undefined): value is Field {
  return Boolean(value) && "tagName" in (value as object) && FIELD_TAGS.includes(String((value as Element).tagName).toUpperCase());
}

function slotRow(step: DraftRecipeStep, index: number): HTMLElement {
  const row = document.createElement("article");
  row.dataset.step = String(index);
  row.dataset.slot = "";
  const title = document.createElement("strong");
  title.textContent = step.widget ? `${step.label} (calendario)` : step.label;
  const preview = document.createElement("code");
  preview.textContent = String(step.recordedValue ?? "");
  const source = document.createElement("select");
  source.dataset.source = "";
  source.innerHTML = '<option value="patient">Dato del paciente</option><option value="fixed">Valor fijo del portal</option><option value="prompt">Preguntar al reproducir</option><option value="skip">No llenar</option>';
  const key = document.createElement("select");
  key.dataset.key = "";
  key.innerHTML = PAYLOAD_FIELDS.map((field) => `<option value="${field.key}">${field.label}</option>`).join("");
  const suggested = suggestedKey(step.label);
  if (typeof step.recordedValue === "boolean") source.value = "fixed"; // casillas: respuesta fija del escenario
  else if (/correo|e-?mail/i.test(step.label)) source.value = "fixed"; // correo genérico del portal (sincorreo@…)
  else if (suggested) key.value = suggested;
  else if (step.fieldKind === "select" || step.fieldKind === "radio") source.value = "fixed"; // p. ej. Tipo de consulta
  else source.value = "skip"; // texto sin dato en Cronos: no preguntar
  const extras = document.createElement("div");
  extras.className = "extras";
  extras.innerHTML = `<label class="check"><input data-upper type="checkbox" /> MAYÚSCULAS</label>
    <label data-date-wrap>Formato de fecha<select data-date><option value="">Tal cual</option><option value="DD/MM/YYYY">DD/MM/AAAA</option><option value="YYYY-MM-DD">AAAA-MM-DD</option></select></label>
    <fieldset data-sex-wrap><legend>Valor del portal para sexo (opcional: vacío = automático)</legend><input data-sex-female placeholder="Para mujer" /><input data-sex-male placeholder="Para hombre" /><input data-sex-other placeholder="Otro" /></fieldset>`;
  const sync = () => {
    const patient = source.value === "patient";
    key.hidden = !patient;
    extras.hidden = !patient;
    extras.querySelector<HTMLElement>("[data-date-wrap]")!.hidden = key.value !== "fechaNacimiento";
    extras.querySelector<HTMLElement>("[data-sex-wrap]")!.hidden = key.value !== "sexo";
  };
  source.addEventListener("change", sync);
  key.addEventListener("change", sync);
  sync();
  row.append(title, preview, source, key, extras);
  return row;
}

function clickRow(step: DraftRecipeStep, index: number): HTMLElement {
  const row = document.createElement("article");
  row.dataset.step = String(index);
  row.className = "click-row";
  const title = document.createElement("strong");
  title.textContent = `${step.action === "checkpoint" ? "⏸" : "▶"} ${step.label}`;
  const label = document.createElement("label");
  label.className = "check";
  const pause = document.createElement("input");
  pause.type = "checkbox";
  pause.dataset.pause = "";
  pause.checked = step.action === "checkpoint";
  pause.disabled = Boolean(step.forcedPause);
  label.append(pause, document.createTextNode(step.forcedPause ? " Pausa: lo pulsas tú (botón de guardar)" : " Pausa: lo pulsas tú"));
  row.append(title, label);
  return row;
}

function sourceFromRow(row: HTMLElement, step: DraftRecipeStep): ValueSource {
  const type = row.querySelector<HTMLSelectElement>("[data-source]")!.value;
  if (type === "patient") return { type, key: row.querySelector<HTMLSelectElement>("[data-key]")!.value as LearnableFieldKey };
  if (type === "fixed") return { type, value: step.recordedValue ?? "" };
  if (type === "skip") return { type: "skip" };
  return { type: "prompt" };
}

function transformsFromRow(row: HTMLElement): TransformSpec[] {
  if (row.querySelector<HTMLSelectElement>("[data-source]")!.value !== "patient") return [];
  const key = row.querySelector<HTMLSelectElement>("[data-key]")!.value;
  const transforms: TransformSpec[] = [];
  const date = row.querySelector<HTMLSelectElement>("[data-date]")!.value;
  if (key === "fechaNacimiento" && (date === "DD/MM/YYYY" || date === "YYYY-MM-DD")) transforms.push({ type: "date", format: date });
  if (key === "sexo") {
    const female = row.querySelector<HTMLInputElement>("[data-sex-female]")!.value.trim();
    const male = row.querySelector<HTMLInputElement>("[data-sex-male]")!.value.trim();
    const other = row.querySelector<HTMLInputElement>("[data-sex-other]")!.value.trim();
    if (female || male) transforms.push({ type: "sex-map", female, male, other: other || female });
  }
  if (row.querySelector<HTMLInputElement>("[data-upper]")!.checked) transforms.push({ type: "uppercase" });
  return transforms;
}

function suggestedKey(label: string): LearnableFieldKey | null {
  const normalized = label.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es-MX");
  const hints: Array<[RegExp, LearnableFieldKey]> = [
    [/curp/, "curp"], [/estado civil/, "estadoCivil"], [/ocupacion/, "ocupacion"], [/escolaridad/, "escolaridad"], [/nacimiento|f\.? ?nac/, "fechaNacimiento"], [/\bedad\b/, "edad"], [/sexo|genero/, "sexo"],
    [/telefono|celular|tel\b/, "telefono"], [/\bcie\b|cie-?10/, "cie"], [/diagnostico/, "diagnostico"],
    [/nota|evolucion|padecimiento|subjetivo|historia/, "notas"], [/resumen/, "resumen"],
    [/paterno/, "apellidoPaterno"], [/materno/, "apellidoMaterno"], [/apellido/, "apellidos"], [/nombre completo|paciente/, "nombreCompleto"], [/nombre/, "nombre"]
  ];
  return hints.find(([pattern]) => pattern.test(normalized))?.[1] ?? null;
}

function panel(): string {
  return `${styles()}<aside class="mini"><h1>Grabando recorrido</h1><p>Usa el paciente de prueba. Puedes guardar secciones y cambiar de página: la grabación continúa.</p><strong id="hekate-record-count">0 pasos</strong><p id="hekate-record-feedback" role="status"></p><div><button id="hekate-record-cancel" type="button">Cancelar</button><button id="hekate-record-stop" class="primary" type="button">Terminar y revisar</button></div></aside>`;
}

function reviewPanel(): string {
  return `${styles()}<aside class="review"><h1>Revisar recorrido</h1><p>Los valores visibles se descartan al guardar, salvo los marcados como fijos.</p><label>Escenario<input id="hekate-recipe-name" value="Escenario ${location.host}" /></label><label class="check"><input id="hekate-recipe-default" type="checkbox" checked /> Recorrido predeterminado para la pantalla inicial</label><label class="check"><input id="hekate-recipe-autosave" type="checkbox" /> Guardar automáticamente cada sección (3 s para detener)</label><h2>Campos</h2><section id="hekate-slots"></section><h2>Clics y pausas</h2><p>⏸ = HEKATE se detiene y tú pulsas ese botón. Los botones de guardar siempre son pausa.</p><section id="hekate-clicks"></section><p id="hekate-review-feedback" role="status"></p><div><button id="hekate-review-cancel" type="button">Descartar</button><button id="hekate-recipe-save" class="primary" type="button">Guardar recorrido</button></div></aside>`;
}

function styles(): string {
  return `<style>*{box-sizing:border-box}aside{width:min(460px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;margin:0;padding:14px;border:1px solid #9fc3c9;border-radius:10px;color:#13323a;background:#fff;box-shadow:0 12px 32px #0003;font:14px/1.4 system-ui,sans-serif}aside.mini{width:min(320px,calc(100vw - 24px))}aside.review{margin:12px}h1{margin:0 0 6px;font-size:17px}h2{margin:14px 0 4px;font-size:15px}p{margin:4px 0;color:#41606a}label{display:grid;gap:4px;margin:8px 0;font-weight:700}input,select,button{min-height:36px;padding:6px 8px;border:1px solid #9fb4b9;border-radius:6px;font:inherit}aside>div{display:flex;gap:8px}button{flex:1;cursor:pointer;font-weight:700;background:#f2f7f7}.primary{border-color:#0d5266;color:#fff;background:#0d5266}article{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:10px 0;border-top:1px solid #dde7e9}article strong,article code{overflow:hidden;text-overflow:ellipsis}.click-row{grid-template-columns:1fr}.extras{grid-column:1/-1;display:grid;gap:4px}.extras[hidden],[hidden]{display:none!important}fieldset{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;border:1px solid #dde7e9;border-radius:6px}legend{font-weight:700}.check{display:flex;align-items:center;gap:6px}.check input{min-height:auto;width:auto}</style>`;
}
