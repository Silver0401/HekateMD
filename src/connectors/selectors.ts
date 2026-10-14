export type SelectorStrategy = "id" | "name" | "aria-label" | "label" | "css";

export interface SelectorRef {
  strategy: SelectorStrategy;
  value: string;
}

export interface SelectorMetadata {
  id?: string | undefined;
  name?: string | undefined;
  ariaLabel?: string | undefined;
  label?: string | undefined;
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

function stableCssSelector(element: Element): string {
  const parts: string[] = [];
  let current: Element | null = element;

  while (current && current !== document.documentElement) {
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

export function resolveSelector(selectors: SelectorRef[]): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  for (const selector of selectors) {
    const field = selector.strategy === "label" ? fieldByLabel(selector.value) : fieldBySelector(selector);
    if (field) return field;
  }
  return null;
}

function fieldBySelector(selector: SelectorRef): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  const css = selector.strategy === "aria-label" ? `[aria-label="${escapeAttribute(selector.value)}"]` : selector.value;
  try {
    return document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(css);
  } catch {
    return null;
  }
}

function fieldByLabel(text: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  const label = Array.from(document.querySelectorAll("label")).find((item) => item.textContent?.trim() === text);
  if (!label) return null;
  if (label.htmlFor) return document.getElementById(label.htmlFor) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
  return label.querySelector("input, select, textarea");
}
