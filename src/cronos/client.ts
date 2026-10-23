import {
  BACKEND_URLS,
  clearCronosSession,
  getCronosSession,
  saveCronosSession,
  type CronosDeviceSession,
  type CronosEnvironment
} from "./session-store";

export interface HekatePatientSummary {
  id: string;
  luid: string;
  fullName: string;
  names: string;
  middleName: string;
  lastName: string;
  birthDate: string;
  sex: string;
  curp?: string;
  phone?: string;
}

export interface HekatePatientDetail {
  patient: HekatePatientSummary;
  doctor: { name: string; cedula?: string; institute?: string };
  latestNote: null | {
    id: string;
    text: string;
    diagnoses: Array<{ name: string; cie?: string }>;
    authoredAt?: string;
  };
  prescriptions: Array<{
    id: string;
    prescribedAt?: string;
    recordId?: string;
    diagnosisId?: string;
    medications: Array<{
      name: string;
      commercialName?: string;
      presentation: string;
      dosage: string;
      course: string;
    }>;
  }>;
}

async function readJson(response: Response): Promise<any> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message ?? "Cronos no respondió correctamente.");
  return body;
}

export async function redeemCronosCode(
  code: string,
  name: string,
  environment: CronosEnvironment
): Promise<CronosDeviceSession> {
  const response = await fetch(`${BACKEND_URLS[environment]}/hekate-devices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "redeem", code: code.trim().toUpperCase(), name: name.trim() })
  });
  const result = await readJson(response);
  const session = { token: result.token, expiresAt: result.expiresAt, deviceId: result.deviceId, environment };
  await saveCronosSession(session);
  return session;
}

async function cronosRequest(path: string): Promise<any> {
  const session = await getCronosSession();
  if (!session) throw new Error("Vincula Hekate con Cronos para continuar.");
  const response = await fetch(`${BACKEND_URLS[session.environment]}${path}`, {
    headers: { "x-hekate-token": session.token }
  });
  if (response.status === 401) await clearCronosSession();
  return readJson(response);
}

export const listCronosPatients = (): Promise<HekatePatientSummary[]> => cronosRequest("/hekate-data");
export const getCronosPatient = (id: string): Promise<HekatePatientDetail> =>
  cronosRequest(`/hekate-data/${encodeURIComponent(id)}`);
