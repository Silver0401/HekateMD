import type { AppId } from "../apps/registry";
import type { RouterRequest } from "./protocol";
import type { DraftRecipeStep } from "../recipes/types";
import type { ReplayState } from "./session";

export type InternalMessage =
  | { type: "router:status" }
  | { type: "router:dispatch"; request: RouterRequest }
  | { type: "demo:run" }
  | { type: "fill:undo" }
  | { type: "replay:start"; recipeId: string; payload?: Record<string, unknown>; patientId?: string; tabId?: number }
  | { type: "replay:resume"; tabId: number }
  | { type: "replay:status"; tabId: number }
  | { type: "replay:progress"; next?: number; review?: ReplayState["review"]; fields?: ReplayState["fields"]; transactionId?: string }
  | { type: "replay:finish"; aborted?: boolean }
  | { type: "rec:start"; tabId: number }
  | { type: "rec:resume"; tabId: number }
  | { type: "rec:status"; tabId: number }
  | { type: "rec:upsert"; step: DraftRecipeStep }
  | { type: "rec:get" }
  | { type: "rec:clear" }
  | { type: "session:hello" }
  | { type: "portal:sync" }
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
