export type CronosEnvironment = "production" | "development" | "local";

export interface CronosDeviceSession {
  token: string;
  expiresAt: number;
  deviceId: string;
  environment: CronosEnvironment;
}

const STORAGE_KEY = "cronos-device-session";

export const BACKEND_URLS: Record<CronosEnvironment, string> = {
  production: "https://cronos-backend-production.up.railway.app",
  development: "https://cronos-backend-development.up.railway.app",
  local: "http://localhost:3030"
};

function isSession(value: unknown): value is CronosDeviceSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<CronosDeviceSession>;
  return typeof session.token === "string"
    && typeof session.expiresAt === "number"
    && typeof session.deviceId === "string"
    && typeof session.environment === "string" && session.environment in BACKEND_URLS;
}

export async function getCronosSession(): Promise<CronosDeviceSession | null> {
  const value = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY];
  if (!isSession(value)) return null;
  if (value.expiresAt <= Date.now()) {
    await clearCronosSession();
    return null;
  }
  return value;
}

export async function saveCronosSession(session: CronosDeviceSession): Promise<void> {
  if (!isSession(session) || session.expiresAt <= Date.now()) throw new Error("La sesión de Cronos no es válida.");
  await chrome.storage.local.set({ [STORAGE_KEY]: session });
}

export async function clearCronosSession(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEY);
}
