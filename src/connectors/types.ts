export type FieldFillStatus = "filled" | "not-found" | "invalid-value";

export interface FieldFillResult {
  key: string;
  status: FieldFillStatus;
}

export interface ConnectorResult {
  fieldsFilled: number;
  fields: FieldFillResult[];
}

export interface Connector<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  name: string;
  selectors: Record<string, string>;
  matches(url: URL): boolean;
  validate(payload: Record<string, unknown>): payload is TPayload;
  mapFields(payload: TPayload): Record<string, string>;
  fill(payload: TPayload): ConnectorResult;
}

export interface ConnectorTarget {
  id: string;
  hostPatterns: string[];
}
