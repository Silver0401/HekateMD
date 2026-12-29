import { dispatchEvents, setNativeValue } from "../connectors/learned-fill";
import { ReplayAborted, assertReplayRunning } from "./run-control";

/**
 * Opera el calendario de un campo de fecha que no acepta teclado (SOM_Plus):
 * clic en el campo → año → mes → día, buscando por texto solo entre los
 * elementos que aparecieron al abrir el calendario. Si el calendario no
 * coopera, escribe la fecha directo en el formato grabado como respaldo.
 */
export async function fillDatePicker(input: HTMLInputElement, isoDate: string, format: "DD/MM/YYYY" | "YYYY-MM-DD" = "DD/MM/YYYY"): Promise<"calendario" | "directo"> {
  assertReplayRunning();
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  const doc = input.ownerDocument;

  // SOM: el botón imagen abre el selector nativo de un input type=date junto al campo; su script
  // copia la fecha al texto de solo lectura. El selector nativo no es DOM: se fija la fecha en ese input.
  const native = nativeDateFor(input);
  if (native) {
    setNativeValue(native, isoDate);
    dispatchEvents(native);
    await sleep(300);
    if (sameDate(input.value, year, month, day)) return "calendario";
  }

  const before = new Set(visibleElements(doc));
  press(input);
  input.focus();
  await sleep(350);
  if (!fresh(doc, before, input).length) {
    const opener = openerFor(input);
    if (opener) {
      press(opener);
      await sleep(350);
    }
  }

  try {
    await pickYear(doc, before, input, year);
    await pickFirst(doc, before, input, monthNames(month), 1_500, false, true);
    await pickFirst(doc, before, input, [String(day), String(day).padStart(2, "0")], 2_000, true, false);
  } catch (error) {
    if (error instanceof ReplayAborted) throw error;
    // Respaldo abajo.
  }
  await sleep(300);
  if (sameDate(input.value, year, month, day)) return "calendario";

  doc.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  const text = format === "YYYY-MM-DD" ? isoDate : `${pad(day)}/${pad(month)}/${year}`;
  setNativeValue(input, text);
  dispatchEvents(input);
  if (sameDate(input.value, year, month, day)) return "directo";
  throw new Error("No pude elegir la fecha en el calendario del portal. Elígela tú y pulsa «Saltar».");
}

/** input type=date (aunque esté oculto) en el mismo bloque que el campo de texto. */
export function nativeDateFor(input: HTMLInputElement): HTMLInputElement | null {
  if (input.type === "date") return null;
  let container: Element | null = input.parentElement;
  for (let level = 0; container && level < 3; level += 1, container = container.parentElement) {
    const found = Array.from(container.querySelectorAll<HTMLInputElement>("input[type=date]")).find((item) => item !== input);
    if (found) return found;
    if (container.querySelectorAll("input[type=text], input:not([type])").length > 1) break; // ya es otra fila con más campos
  }
  return null;
}

/** Botón (imagen, botón o enlace) junto al campo que abre el calendario. */
function openerFor(input: HTMLInputElement): HTMLElement | null {
  const container = input.parentElement;
  if (!container) return null;
  return Array.from(container.querySelectorAll<HTMLElement>("input[type=image], input[type=button], button, a, img"))
    .find((element) => element !== input && element.getClientRects().length > 0) ?? null;
}

async function pickYear(doc: Document, before: Set<Element>, input: HTMLInputElement, year: number): Promise<void> {
  let zoomOuts = 0;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    assertReplayRunning();
    const cell = findText(doc, before, input, [String(year)], false);
    if (cell) {
      press(cell);
      await sleep(300);
      return;
    }
    const select = freshSelects(doc, before).find((item) => Array.from(item.options).some((option) => option.text.trim() === String(year) || option.value === String(year)));
    if (select) {
      const option = Array.from(select.options).find((item) => item.text.trim() === String(year) || item.value === String(year))!;
      setNativeValue(select, option.value);
      dispatchEvents(select);
      await sleep(300);
      return;
    }
    const years = fresh(doc, before, input).filter((element) => !element.children.length).map((element) => /^(19|20)\d{2}$/.test(ownText(element)) ? Number(ownText(element)) : NaN).filter(Number.isFinite);
    if (!years.length && zoomOuts < 2) {
      // Calendario abierto en días: el título («Marzo 2026») suele cambiar a la vista de años.
      const title = fresh(doc, before, input).find((element) => !element.children.length && /\b(19|20)\d{2}\b/.test(ownText(element)) && /[a-z]/i.test(ownText(element)));
      if (title) {
        zoomOuts += 1;
        press(title);
        await sleep(300);
        continue;
      }
    }
    const nav = findNav(doc, before, input, years.length && Math.min(...years) > year ? "prev" : "next");
    if (!nav) throw new Error("Sin año ni flechas en el calendario.");
    press(nav);
    await sleep(250);
  }
  throw new Error("No apareció el año en el calendario.");
}

async function pickFirst(doc: Document, before: Set<Element>, input: HTMLInputElement, candidates: string[], timeoutMs: number, isDay: boolean, optional: boolean): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    assertReplayRunning();
    const cell = findText(doc, before, input, candidates, isDay);
    if (cell) {
      press(cell);
      await sleep(300);
      return;
    }
    if (!isDay) {
      const select = freshSelects(doc, before).find((item) => Array.from(item.options).some((option) => candidates.includes(normalize(option.text))));
      if (select) {
        const option = Array.from(select.options).find((item) => candidates.includes(normalize(item.text)))!;
        setNativeValue(select, option.value);
        dispatchEvents(select);
        await sleep(300);
        return;
      }
    }
    await sleep(150);
  }
  if (!optional) throw new Error("No apareció el día en el calendario.");
}

function findText(doc: Document, before: Set<Element>, input: HTMLInputElement, candidates: string[], isDay: boolean): HTMLElement | null {
  const wanted = new Set(candidates.map(normalize));
  const matches = fresh(doc, before, input).filter((element) => {
    if (!wanted.has(normalize(ownText(element)))) return false;
    if (Array.from(element.children).some((child) => wanted.has(normalize(ownText(child))))) return false; // el más interno
    if (isDay && /other|otro|disabled|off\b|old\b|new\b|outside|inactive|prev|next/i.test(`${element.className} ${element.parentElement?.className ?? ""}`)) return false;
    return true;
  });
  return matches[0] ?? null;
}

function findNav(doc: Document, before: Set<Element>, input: HTMLInputElement, direction: "prev" | "next"): HTMLElement | null {
  const symbols = direction === "prev" ? ["‹", "«", "<", "<<", "◄", "←", "prev", "anterior", "previous"] : ["›", "»", ">", ">>", "►", "→", "next", "siguiente"];
  const pattern = direction === "prev" ? /prev|anterior|atras/i : /next|siguiente|adelante/i;
  return fresh(doc, before, input).find((element) =>
    symbols.includes(normalize(ownText(element))) ||
    (!ownText(element) && pattern.test(`${element.className} ${element.getAttribute("title") ?? ""} ${element.getAttribute("aria-label") ?? ""}`))
  ) ?? null;
}

/** Elementos visibles que no lo eran antes de abrir el calendario. */
function fresh(doc: Document, before: Set<Element>, input: HTMLInputElement): HTMLElement[] {
  return visibleElements(doc).filter((element) => !before.has(element) && element !== input && !element.closest("[id^=echomd-]")) as HTMLElement[];
}

function freshSelects(doc: Document, before: Set<Element>): HTMLSelectElement[] {
  return visibleElements(doc).filter((element): element is HTMLSelectElement => element.tagName === "SELECT" && !before.has(element));
}

function visibleElements(doc: Document): Element[] {
  return Array.from(doc.body?.querySelectorAll("*") ?? []).filter((element) => {
    const html = element as HTMLElement;
    if (typeof html.checkVisibility === "function") return html.checkVisibility();
    return html.getClientRects().length > 0;
  });
}

function monthNames(month: number): string[] {
  const es = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][month - 1]!;
  const en = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"][month - 1]!;
  const names = [es, es.slice(0, 3), en, en.slice(0, 3), String(month), pad(month)];
  if (month === 9) names.push("sept", "set");
  return names;
}

function sameDate(value: string, year: number, month: number, day: number): boolean {
  const numbers = (value.match(/\d+/g) ?? []).map(Number);
  if (numbers.length < 3) return false;
  const [a, b, c] = numbers as [number, number, number];
  return (a === day && b === month && c === year) || (a === year && b === month && c === day);
}

function ownText(element: Element): string {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es-MX").replace(/\.$/, "").trim();
}

function press(element: Element): void {
  assertReplayRunning();
  const view = element.ownerDocument.defaultView!;
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
    element.dispatchEvent(type.startsWith("pointer")
      ? new view.PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true })
      : new view.MouseEvent(type, { bubbles: true, button: 0 }));
  }
  (element as HTMLElement).click();
}

const pad = (value: number) => String(value).padStart(2, "0");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
