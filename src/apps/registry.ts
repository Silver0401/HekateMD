export const APP_IDS = ["cronos", "temis", "hermes"] as const;

export type AppId = (typeof APP_IDS)[number];

export interface AppRegistration {
  id: AppId;
  name: string;
  origins: readonly `${"http" | "https"}://${string}`[];
  placeholder?: boolean;
  auth: {
    strategy: "manual-token";
  };
}

export const APP_REGISTRY: Record<AppId, AppRegistration> = {
  cronos: {
    id: "cronos",
    name: "Cronos",
    origins: ["https://www.cronosmd.com", "https://cronos-frontend-three.vercel.app", "http://localhost:3000"],
    auth: { strategy: "manual-token" }
  },
  temis: {
    id: "temis",
    name: "Temis",
    origins: ["https://temis.example"],
    placeholder: true,
    auth: { strategy: "manual-token" }
  },
  hermes: {
    id: "hermes",
    name: "Hermes",
    origins: ["https://hermes.example"],
    placeholder: true,
    auth: { strategy: "manual-token" }
  }
};

export function isAppId(value: unknown): value is AppId {
  return typeof value === "string" && APP_IDS.includes(value as AppId);
}

export function isAllowedAppOrigin(app: AppId, senderUrl?: string): boolean {
  if (!senderUrl) return false;

  try {
    const url = new URL(senderUrl);
    return APP_REGISTRY[app].origins.includes(url.origin as `${"http" | "https"}://${string}`);
  } catch {
    return false;
  }
}
