import { demoConnector } from "./demo";
import type { Connector, ConnectorTarget } from "./types";

export const CONNECTOR_TARGETS: ConnectorTarget[] = [
  {
    id: "demo-patient-form",
    hostPatterns: ["https://expediente-local.example/*"]
  }
];

const connectors: Connector[] = [demoConnector];

export function getConnector(id: string, url: URL): Connector | null {
  return connectors.find((connector) => connector.id === id && connector.matches(url)) ?? null;
}

export function getConnectorTarget(id: string): ConnectorTarget | null {
  return CONNECTOR_TARGETS.find((target) => target.id === id) ?? null;
}
