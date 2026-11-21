export type SelectorStrategy = "id" | "name" | "aria-label" | "label" | "text" | "css";

export interface SelectorRef {
  strategy: SelectorStrategy;
  value: string;
}

export interface SelectorMetadata {
  id?: string | undefined;
  name?: string | undefined;
  ariaLabel?: string | undefined;
  label?: string | undefined;
  text?: string | undefined;
  css?: string | undefined;
}

const escapeAttribute = (value: string) => value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
const escapeIdentifier = (value: string) => value.replace(/(^-?\d)|[^a-zA-Z0-9_-]/g, (match) => `\\${match.codePointAt(0)!.toString(16)} `);

export function selectorCandidates(metadata: SelectorMetadata): SelectorRef[] {
  const candidates: SelectorRef[] = [];
  if (metadata.id) candidates.push({ strategy: "id", value: `#${escapeIdentifier(metadata.id)}` });
  if (metadata.name) candidates.push({ strategy: "name", value: `[name="${escapeAttribute(metadata.name)}"]` });
  if (metadata.ariaLabel) candidates.push({ strategy: "aria-label", value: metadata.ariaLabel.trim() });
  if (metadata.label) candidates.push({ strategy: "label", value: metadata.label.trim() });
  if (metadata.text) candidates.push({ strategy: "text", value: metadata.text.trim() });
  if (metadata.css) candidates.push({ strategy: "css", value: metadata.css });
  return candidates.filter((candidate, index) => candidate.value && candidates.findIndex((item) => item.strategy === candidate.strategy && item.value === candidate.value) === index);
}

export function selectorsForElement(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): SelectorRef[] {
  return selectorCandidates({
    id: element.id,
    name: element.getAttribute("name") ?? undefined,
    ariaLabel: element.getAttribute("aria-label") ?? undefined,
    label: element.labels?.[0]?.textContent?.trim() || undefined,
    css: stableCssSelector(element)
  });
}

export function selectorsForTarget(element: HTMLElement): SelectorRef[] {
  if (["INPUT", "SELECT", "TEXTAREA"].includes(element.tagName)) return selectorsForElement(element as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement);
  return selectorCandidates({
    id: element.id,
    name: element.getAttribute("name") ?? undefined,
    ariaLabel: element.getAttribute("aria-label") ?? undefined,
    text: visibleText(element),
    css: stableCssSelector(element)
  });
}

function stableCssSelector(element: Element): string {
  const parts: string[] = [];
  let current: Element | null = element;

  while (current && current !== element.ownerDocument.documentElement) {
    if (current.id) {
      parts.unshift(`#${escapeIdentifier(current.id)}`);
      break;
    }
    const tag = current.tagName.toLowerCase();
    const siblings = current.parentElement ? Array.from(current.parentElement.children).filter((child) => child.tagName === current!.tagName) : [];
    const position = siblings.length > 1 ? `:nth-of-type(${siblings.indexOf(current) + 1})` : "";
    parts.unshift(`${tag}${position}`);
    current = current.parentElement;
    if (parts.length === 5) break;
  }
  return parts.join(" > ");
}

export function resolveSelector(selectors: SelectorRef[], root: Document = document): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  for (const selector of selectors) {
    const field = selector.strategy === "label" ? fieldByLabel(selector.value, root) : fieldBySelector(selector, root);
    if (field) return field;
  }
  return null;
}

export function resolveFrame(selectors: SelectorRef[], root: Document = document): HTMLIFrameElement | HTMLFrameElement | null {
  for (const selector of selectors) {
    if (selector.strategy === "label") continue;
    const css = selector.strategy === "aria-label" ? `[aria-label="${escapeAttribute(selector.value)}"]` : selector.value;
    try {
      const frame = root.querySelector(css);
      if (frame instanceof HTMLIFrameElement || frame instanceof HTMLFrameElement) return frame;
    } catch {
      // Try the next learned selector.
    }
  }
  return null;
}

export function resolveTarget(selectors: SelectorRef[], root: Document = document): HTMLElement | null {
  for (const selector of selectors) {
    if (selector.strategy === "label") {
      const field = fieldByLabel(selector.value, root);
      if (field) return field;
      continue;
    }
    if (selector.strategy === "text") {
      const target = Array.from(root.querySelectorAll<HTMLElement>("button, a, [role=button], [role=tab]")).find((item) => visibleText(item) === selector.value);
      if (target) return target;
      continue;
    }
    const css = selector.strategy === "aria-label" ? `[aria-label="${escapeAttribute(selector.value)}"]` : selector.value;
    try {
      const target = root.querySelector(css);
      if (target && "style" in target) return target as HTMLElement;
    } catch {
      // Try the next selector.
    }
  }
  return null;
}

export function selectorsForFrame(frame: HTMLIFrameElement | HTMLFrameElement): SelectorRef[] {
  return selectorCandidates({
    id: frame.id,
    name: frame.getAttribute("name") ?? undefined,
    ariaLabel: frame.getAttribute("aria-label") ?? (frame.getAttribute("title") || undefined),
    css: stableCssSelector(frame)
  });
}

function fieldBySelector(selector: SelectorRef, root: Document): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  const css = selector.strategy === "aria-label" ? `[aria-label="${escapeAttribute(selector.value)}"]` : selector.value;
  try {
    const field = root.querySelector(css);
    return isFormField(field) ? field : null;
  } catch {
    return null;
  }
}

function fieldByLabel(text: string, root: Document): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  const label = Array.from(root.querySelectorAll("label")).find((item) => item.textContent?.trim() === text);
  if (!label) return null;
  if (label.htmlFor) {
    const field = root.getElementById(label.htmlFor);
    return isFormField(field) ? field : null;
  }
  const field = label.querySelector("input, select, textarea");
  return isFormField(field) ? field : null;
}

function isFormField(value: Element | null): value is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  return value !== null && ["INPUT", "SELECT", "TEXTAREA"].includes(value.tagName.toUpperCase());
}

export function visibleText(element: Element): string {
  return (element.getAttribute("aria-label") || element.textContent || "").trim().replace(/\s+/g, " ").slice(0, 160);
}
