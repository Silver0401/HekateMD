export const APP_IDS = ["cronos", "temis", "hermes"] as const;

export type AppId = (typeof APP_IDS)[number];

export interface AppRegistration {
  id: AppId;
  name: string;
  origin: `https://${string}`;
  auth: {
    strategy: "manual-token";
  };
}

export const APP_REGISTRY: Record<AppId, AppRegistration> = {
  cronos: {
    id: "cronos",
    name: "Cronos",
    origin: "https://cronos.example",
    auth: { strategy: "manual-token" }
  },
  temis: {
    id: "temis",
    name: "Temis",
    origin: "https://temis.example",
    auth: { strategy: "manual-token" }
  },
  hermes: {
    id: "hermes",
    name: "Hermes",
    origin: "https://hermes.example",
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
    return url.protocol === "https:" && url.origin === APP_REGISTRY[app].origin;
  } catch {
    return false;
  }
}
