import type { Connector, ConnectorResult } from "./types";

interface DemoPayload extends Record<string, unknown> {
  patient: {
    fullName: string;
    curp: string;
    birthDate: string;
    sex: "female" | "male" | "other";
  };
  encounter: {
    reason: string;
  };
}

const selectors = {
  fullName: "#patient-name",
  curp: "#patient-curp",
  birthDate: "#patient-birth-date",
  sex: "#patient-sex",
  reason: "#encounter-reason"
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function setField(selector: string, value: string): void {
  const field = document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(selector);
  if (!field) throw new Error(`No se encontró el campo ${selector}.`);
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

export const demoConnector: Connector<DemoPayload> = {
  id: "demo-patient-form",
  name: "Formulario demo de expediente",
  selectors,
  matches(url) {
    return (
      (url.protocol === "chrome-extension:" && url.pathname.endsWith("/demo/form.html")) ||
      (url.protocol === "https:" && url.hostname === "expediente-local.example")
    );
  },
  validate(payload): payload is DemoPayload {
    if (!isObject(payload.patient) || !isObject(payload.encounter)) return false;
    return (
      typeof payload.patient.fullName === "string" &&
      typeof payload.patient.curp === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(String(payload.patient.birthDate)) &&
      ["female", "male", "other"].includes(String(payload.patient.sex)) &&
      typeof payload.encounter.reason === "string"
    );
  },
  mapFields(payload) {
    return {
      fullName: payload.patient.fullName,
      curp: payload.patient.curp.toUpperCase(),
      birthDate: payload.patient.birthDate,
      sex: payload.patient.sex,
      reason: payload.encounter.reason
    };
  },
  fill(payload): ConnectorResult {
    const fields = this.mapFields(payload);
    for (const [field, value] of Object.entries(fields)) {
      const selector = this.selectors[field];
      if (!selector) throw new Error(`No existe selector para ${field}.`);
      setField(selector, value);
    }
    return { fieldsFilled: Object.keys(fields).length, fields: Object.keys(fields).map((key) => ({ key, status: "filled" })) };
  }
};
