import type { AppId } from "../apps/registry";
import type { RouterRequest } from "./protocol";

export type InternalMessage =
  | { type: "router:status" }
  | { type: "router:dispatch"; request: RouterRequest }
  | { type: "demo:run" }
  | { type: "fill:undo" }
  | { type: "recipe:replay"; recipeId: string; payload: Record<string, unknown> }
  | { type: "recipe:arm"; payload: Record<string, unknown> }
  | { type: "recipe:clear-payload" }
  | { type: "auth:list" }
  | { type: "auth:set"; app: AppId; token: string; expiresAt: number }
  | { type: "auth:remove"; app: AppId };

export interface AuthStatus {
  app: AppId;
  configured: boolean;
  expiresAt: number | null;
}

export interface LastFillResult {
  tabId: number;
  target: string;
  transactionId: string | null;
  fields: import("../connectors/types").FieldFillResult[];
}
