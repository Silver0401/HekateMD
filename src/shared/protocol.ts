import { isAppId, type AppId } from "../apps/registry";

export const PROTOCOL_VERSION = 1 as const;
export const ROUTER_ACTIONS = ["fill-form"] as const;

export type RouterAction = (typeof ROUTER_ACTIONS)[number];

export interface RouterRequest {
  version: typeof PROTOCOL_VERSION;
  requestId: string;
  app: AppId;
  action: RouterAction;
  target: string;
  payload: Record<string, unknown>;
  auth?: {
    token: string;
  };
}

export type RouterErrorCode =
  | "INVALID_MESSAGE"
  | "ORIGIN_NOT_ALLOWED"
  | "AUTH_REQUIRED"
  | "AUTH_EXPIRED"
  | "TARGET_NOT_FOUND"
  | "CONNECTOR_ERROR"
  | "INTERNAL_ERROR";

export type RouterResponse =
  | { ok: true; requestId: string; data: { target: string; fieldsFilled: number } }
  | { ok: false; requestId: string; error: { code: RouterErrorCode; message: string } };

type ParseResult =
  | { ok: true; value: RouterRequest }
  | { ok: false; requestId: string; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseRouterRequest(input: unknown): ParseResult {
  const requestId = isRecord(input) && typeof input.requestId === "string" ? input.requestId : "desconocida";

  if (!isRecord(input)) return { ok: false, requestId, message: "El mensaje debe ser un objeto." };
  if (input.version !== PROTOCOL_VERSION) return { ok: false, requestId, message: "Versión de protocolo no compatible." };
  if (typeof input.requestId !== "string" || input.requestId.length < 8 || input.requestId.length > 128) {
    return { ok: false, requestId, message: "requestId no es válido." };
  }
  if (!isAppId(input.app)) return { ok: false, requestId, message: "La aplicación no está registrada." };
  if (typeof input.action !== "string" || !ROUTER_ACTIONS.includes(input.action as RouterAction)) {
    return { ok: false, requestId, message: "La acción no está soportada." };
  }
  if (typeof input.target !== "string" || input.target.length === 0) {
    return { ok: false, requestId, message: "El destino es obligatorio." };
  }
  if (!isRecord(input.payload)) return { ok: false, requestId, message: "El payload debe ser un objeto." };

  let auth: RouterRequest["auth"];
  if (input.auth !== undefined) {
    if (!isRecord(input.auth) || typeof input.auth.token !== "string" || input.auth.token.length < 16) {
      return { ok: false, requestId, message: "La credencial no es válida." };
    }
    auth = { token: input.auth.token };
  }

  const value: RouterRequest = {
    version: PROTOCOL_VERSION,
    requestId: input.requestId,
    app: input.app,
    action: input.action as RouterAction,
    target: input.target,
    payload: input.payload
  };

  if (auth) value.auth = auth;
  return { ok: true, value };
}
