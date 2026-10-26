import { isLearnableFieldKey, type LearnableFieldKey } from "./field-keys";
import type { SelectorRef } from "./selectors";

export type LearnedFieldType = "input" | "select" | "radio" | "checkbox" | "textarea" | "date";

export interface LearnedField {
  key: LearnableFieldKey;
  type: LearnedFieldType;
  selectors: SelectorRef[];
  frameSelectors?: SelectorRef[];
}

export interface LearnedConnector {
  id: string;
  name: string;
  host: string;
  path: string;
  fields: LearnedField[];
  createdAt: number;
  updatedAt: number;
}

export type PublicLearnedConnector = Pick<LearnedConnector, "id" | "name" | "host" | "path" | "updatedAt">;

const STORAGE_KEY = "learned-connectors";

export function connectorMatchesUrl(connector: Pick<LearnedConnector, "host" | "path">, url: URL): boolean {
  return connector.host === url.host && normalizePath(connector.path) === normalizePath(url.pathname);
}

export async function listLearnedConnectors(): Promise<LearnedConnector[]> {
  const value = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY];
  return Array.isArray(value) ? value.filter(isLearnedConnector) : [];
}

export async function getLearnedConnector(id: string): Promise<LearnedConnector | null> {
  return (await listLearnedConnectors()).find((connector) => connector.id === id) ?? null;
}

export async function saveLearnedConnector(connector: LearnedConnector): Promise<void> {
  if (!isLearnedConnector(connector)) throw new Error("El conector aprendido no es válido.");
  const connectors = await listLearnedConnectors();
  const next = connectors.filter((item) => item.id !== connector.id);
  next.push(connector);
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
}

export async function renameLearnedConnector(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("El nombre es obligatorio.");
  const connectors = await listLearnedConnectors();
  const connector = connectors.find((item) => item.id === id);
  if (!connector) throw new Error("No se encontró el conector.");
  connector.name = trimmed;
  connector.updatedAt = Date.now();
  await chrome.storage.local.set({ [STORAGE_KEY]: connectors });
}

export async function removeLearnedConnector(id: string): Promise<void> {
  const connectors = await listLearnedConnectors();
  await chrome.storage.local.set({ [STORAGE_KEY]: connectors.filter((connector) => connector.id !== id) });
}

export async function importLearnedConnectors(value: unknown): Promise<number> {
  if (!Array.isArray(value) || !value.every(isLearnedConnector)) throw new Error("El JSON no contiene conectores válidos.");
  const current = await listLearnedConnectors();
  const importedIds = new Set(value.map((connector) => connector.id));
  await chrome.storage.local.set({ [STORAGE_KEY]: [...current.filter((connector) => !importedIds.has(connector.id)), ...value] });
  return value.length;
}

export function toPublicConnector(connector: LearnedConnector): PublicLearnedConnector {
  const { id, name, host, path, updatedAt } = connector;
  return { id, name, host, path, updatedAt };
}

function normalizePath(path: string): string {
  if (path.length > 1 && path.endsWith("/")) return path.slice(0, -1);
  return path || "/";
}

function isLearnedConnector(value: unknown): value is LearnedConnector {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string" || typeof value.host !== "string" || typeof value.path !== "string") return false;
  if (typeof value.createdAt !== "number" || typeof value.updatedAt !== "number" || !Array.isArray(value.fields) || value.fields.length === 0) return false;
  return value.fields.every((field) => {
    if (!isRecord(field) || !isLearnableFieldKey(field.key) || !["input", "select", "radio", "checkbox", "textarea", "date"].includes(String(field.type))) return false;
    if (!isSelectorList(field.selectors)) return false;
    return field.frameSelectors === undefined || isSelectorList(field.frameSelectors);
  });
}

function isSelectorList(value: unknown): value is SelectorRef[] {
  return Array.isArray(value) && value.length > 0 && value.every((selector) => isRecord(selector) && ["id", "name", "aria-label", "label", "text", "css"].includes(String(selector.strategy)) && typeof selector.value === "string");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
