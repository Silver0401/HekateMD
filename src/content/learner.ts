import { randomId } from "../shared/random-id";
import { LEARNABLE_FIELDS, type LearnableFieldKey } from "../connectors/field-keys";
import { saveLearnedConnector, type LearnedField, type LearnedFieldType } from "../connectors/learned-store";
import { selectorsForElement, selectorsForFrame } from "../connectors/selectors";

declare global {
  interface Window {
    __echomdLearnerOpen?: boolean;
  }
}

export function startLearning(): { ok: boolean; message: string } {
  if (window.__echomdLearnerOpen) return { ok: false, message: "El modo aprender ya está abierto." };
  window.__echomdLearnerOpen = true;

  const mappings = new Map<LearnableFieldKey, LearnedField>();
  const marked = new Map<HTMLElement, string>();
  const host = document.createElement("div");
  host.id = "echomd-learner";
  host.style.position = "fixed";
  host.style.inset = "0 auto auto 0";
  host.style.zIndex = "2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = panelMarkup();
  document.documentElement.append(host);

  const nameInput = shadow.querySelector<HTMLInputElement>("#echomd-name")!;
  const keySelect = shadow.querySelector<HTMLSelectElement>("#echomd-key")!;
  const list = shadow.querySelector<HTMLUListElement>("#echomd-list")!;
  const feedback = shadow.querySelector<HTMLParagraphElement>("#echomd-feedback")!;
  nameInput.value = `Formulario ${location.host}`;

  const listeningDocuments = new Set<Document>();
  const onClick = (event: MouseEvent) => {
    const target = event.target as Element | null;
    if (!target || !["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const key = keySelect.value as LearnableFieldKey;
    const field = target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    const frame = frameForDocument(field.ownerDocument);
    const type = fieldType(field);
    mappings.set(key, { key, type, selectors: selectorsForElement(field), ...(frame ? { frameSelectors: selectorsForFrame(frame) } : {}) });
    if (!marked.has(field)) marked.set(field, field.style.outline);
    field.style.outline = "3px solid #718327";
    renderMappings(list, mappings);
    feedback.textContent = `${LEARNABLE_FIELDS.find((field) => field.key === key)?.label} asignado.`;
  };

  attachDocument(document);
  shadow.querySelector("#echomd-cancel")!.addEventListener("click", () => close());
  shadow.querySelector("#echomd-save")!.addEventListener("click", () => void save());

  async function save(): Promise<void> {
    if (!nameInput.value.trim() || mappings.size === 0) {
      feedback.textContent = "Escribe un nombre y asigna al menos un campo.";
      return;
    }
    const now = Date.now();
    await saveLearnedConnector({
      id: `learned-${randomId()}`,
      name: nameInput.value.trim(),
      host: location.host,
      path: location.pathname || "/",
      fields: [...mappings.values()],
      createdAt: now,
      updatedAt: now
    });
    close();
  }

  function close(): void {
    for (const listeningDocument of listeningDocuments) listeningDocument.removeEventListener("click", onClick, true);
    for (const [element, outline] of marked) element.style.outline = outline;
    host.remove();
    window.__echomdLearnerOpen = false;
  }

  function attachDocument(currentDocument: Document): void {
    if (listeningDocuments.has(currentDocument)) return;
    listeningDocuments.add(currentDocument);
    currentDocument.addEventListener("click", onClick, true);
    for (const frame of Array.from(currentDocument.querySelectorAll("iframe"))) {
      try {
        if (frame.contentDocument) attachDocument(frame.contentDocument);
        frame.addEventListener("load", () => {
          if (frame.contentDocument) attachDocument(frame.contentDocument);
        }, { once: true });
      } catch {
        // Cross-origin frames require their own explicit host access.
      }
    }
  }

  return { ok: true, message: "Modo aprender activo." };
}

function fieldType(field: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): LearnedFieldType {
  if (field.tagName === "SELECT") return "select";
  if (field.tagName === "TEXTAREA") return "textarea";
  if (field.type === "radio") return "radio";
  if (field.type === "checkbox") return "checkbox";
  if (field.type === "date") return "date";
  return "input";
}

function frameForDocument(currentDocument: Document): HTMLIFrameElement | null {
  return currentDocument === document ? null : currentDocument.defaultView?.frameElement as HTMLIFrameElement | null;
}

function renderMappings(list: HTMLUListElement, mappings: Map<LearnableFieldKey, LearnedField>): void {
  list.replaceChildren(...[...mappings.keys()].map((key) => {
    const item = document.createElement("li");
    item.textContent = LEARNABLE_FIELDS.find((field) => field.key === key)?.label ?? key;
    return item;
  }));
}

function panelMarkup(): string {
  const options = LEARNABLE_FIELDS.map((field) => `<option value="${field.key}">${field.label}</option>`).join("");
  return `
    <style>
      * { box-sizing: border-box; }
      aside { width: min(360px, calc(100vw - 24px)); margin: 12px; padding: 16px; border: 1px solid #c7cbb5; border-radius: 10px; color: #25291d; background: #fff; box-shadow: 0 12px 32px #0003; font: 14px/1.4 system-ui, sans-serif; }
      h1 { margin: 0 0 6px; font-size: 17px; }
      p { margin: 0 0 12px; color: #596044; }
      label { display: grid; gap: 5px; margin-top: 10px; font-weight: 700; }
      input, select, button { min-height: 38px; padding: 7px 9px; border: 1px solid #aeb39b; border-radius: 6px; font: inherit; }
      ul { max-height: 112px; margin: 10px 0; padding-left: 22px; overflow: auto; }
      .actions { display: flex; gap: 8px; }
      button { flex: 1; cursor: pointer; font-weight: 700; background: #f4f5ef; }
      #echomd-save { border-color: #718327; color: #fff; background: #718327; }
      #echomd-feedback { min-height: 20px; margin: 8px 0; }
    </style>
    <aside aria-label="Aprender formulario">
      <h1>Aprender formulario</h1>
      <p>Elige una clave y haz clic en su campo. EchoMD nunca enviará el formulario.</p>
      <label>Nombre del conector<input id="echomd-name" /></label>
      <label>Clave del payload<select id="echomd-key">${options}</select></label>
      <ul id="echomd-list" aria-label="Campos asignados"></ul>
      <p id="echomd-feedback" role="status"></p>
      <div class="actions"><button id="echomd-cancel" type="button">Cancelar</button><button id="echomd-save" type="button">Guardar</button></div>
    </aside>`;
}
