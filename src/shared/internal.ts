import type { AppId } from "../apps/registry";
import type { RouterRequest } from "./protocol";

export type InternalMessage =
  | { type: "router:status" }
  | { type: "router:dispatch"; request: RouterRequest }
  | { type: "demo:run" }
  | { type: "auth:list" }
  | { type: "auth:set"; app: AppId; token: string; expiresAt: number }
  | { type: "auth:remove"; app: AppId };

export interface AuthStatus {
  app: AppId;
  configured: boolean;
  expiresAt: number | null;
}
