import type { AppId } from "../apps/registry";
import type { AuthStatus } from "../shared/internal";

interface StoredToken {
  token: string;
  expiresAt: number;
}

const keyFor = (app: AppId) => `auth:${app}`;

function isStoredToken(value: unknown): value is StoredToken {
  if (typeof value !== "object" || value === null) return false;
  const token = value as Partial<StoredToken>;
  return typeof token.token === "string" && typeof token.expiresAt === "number";
}

async function getToken(app: AppId): Promise<StoredToken | null> {
  const key = keyFor(app);
  const result = await chrome.storage.local.get(key);
  const stored = result[key];

  if (!isStoredToken(stored)) return null;
  if (stored.expiresAt <= Date.now()) {
    await chrome.storage.local.remove(key);
    return null;
  }
  return stored;
}

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

export async function verifyToken(app: AppId, candidate?: string): Promise<"valid" | "missing" | "expired"> {
  const key = keyFor(app);
  const raw = (await chrome.storage.local.get(key))[key];
  if (!isStoredToken(raw)) return "missing";
  if (raw.expiresAt <= Date.now()) {
    await chrome.storage.local.remove(key);
    return "expired";
  }
  if (!candidate) return "missing";

  const [expected, received] = await Promise.all([digest(raw.token), digest(candidate)]);
  let difference = expected.length ^ received.length;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected[index]! ^ (received[index] ?? 0);
  }
  return difference === 0 ? "valid" : "missing";
}

export async function setToken(app: AppId, token: string, expiresAt: number): Promise<void> {
  if (token.length < 16) throw new Error("El token debe tener al menos 16 caracteres.");
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw new Error("El vencimiento debe estar en el futuro.");
  await chrome.storage.local.set({ [keyFor(app)]: { token, expiresAt } satisfies StoredToken });
}

export async function removeToken(app: AppId): Promise<void> {
  await chrome.storage.local.remove(keyFor(app));
}

export async function getAuthStatus(app: AppId): Promise<AuthStatus> {
  const token = await getToken(app);
  return { app, configured: token !== null, expiresAt: token?.expiresAt ?? null };
}
