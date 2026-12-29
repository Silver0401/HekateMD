import {
  BACKEND_URLS,
  clearCronosSession,
  getCronosSession,
  normalizeRelayUrl,
  saveCronosSession,
  type CronosDeviceSession,
  type CronosEnvironment
} from "./session-store";

export interface EchoMDPatientSummary {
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
  /** Requieren backend Cronos con estos campos en /hekate-data/:id (si faltan llegan vacíos). */
  estadoCivil?: string;
  ocupacion?: string;
  escolaridad?: string;
  /** cardId = Monedero del Ahorro (SOM_Plus). */
  hospitalIds?: { cardId?: string; bedNum?: string; fileId?: string };
}

export interface EchoMDPatientDetail {
  patient: EchoMDPatientSummary;
  doctor: { name: string; cedula?: string; institute?: string };
  latestNote: null | {
    id: string;
    /** Texto clínico completo (ClinicalHistory desde backend 1.2.5.3; antes Entry.text). */
    text: string;
    summary?: string;
    type?: string;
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
  studyRequests?: Array<{
    id: string;
    requestedAt?: string;
    recordId?: string;
    diagnosisId?: string;
    studies: Array<{ name: string; observations: string }>;
  }>;
}

interface RelayEnvelope {
  ok: boolean;
  status: number;
  data?: unknown;
  message?: string;
}

type RelayRequest =
  | { action: "redeem"; code: string; name: string }
  | { action: "list"; token: string }
  | { action: "detail"; token: string; id: string };

export class CronosRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function describeCronosLinkError(
  error: unknown,
  environment: CronosEnvironment,
  viaRelay: boolean
): CronosRequestError {
  if (!(error instanceof CronosRequestError)) {
    return new CronosRequestError("No se pudo conectar con Cronos. Revisa la conexión e inténtalo de nuevo.", 0);
  }

  const source = viaRelay
    ? "el backend configurado en Apps Script"
    : `Cronos ${environment === "production" ? "producción" : environment === "development" ? "desarrollo" : "local"}`;
  if (error.status === 404) {
    return new CronosRequestError(
      `${source} no tiene disponible la vinculación de EchoMD (HTTP 404). Usa el mismo entorno donde generaste el código o despliega las rutas de EchoMD.`,
      error.status
    );
  }
  return new CronosRequestError(`Cronos rechazó la vinculación (HTTP ${error.status}): ${error.message}`, error.status);
}

async function readJson(response: Response): Promise<any> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new CronosRequestError(body.message ?? "Cronos no respondió correctamente.", response.status);
  return body;
}

export function unwrapRelayEnvelope(envelope: unknown): any {
  if (!envelope || typeof envelope !== "object" || typeof (envelope as RelayEnvelope).ok !== "boolean") {
    throw new CronosRequestError("El Apps Script no respondió con el formato esperado.", 502);
  }
  const { ok, status, data, message } = envelope as RelayEnvelope;
  if (!ok) throw new CronosRequestError(message ?? "Cronos no respondió correctamente.", typeof status === "number" ? status : 502);
  return data;
}

async function relayRequest(relayUrl: string, request: RelayRequest): Promise<any> {
  // text/plain evita preflight; Apps Script responde con 302 a googleusercontent y fetch lo sigue con GET.
  const response = await fetch(relayUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(request),
    redirect: "follow",
    credentials: "omit"
  });
  if (!response.ok) throw new CronosRequestError("El Apps Script no está disponible.", response.status);
  return unwrapRelayEnvelope(await response.json().catch(() => null));
}

export async function redeemCronosCode(
  code: string,
  name: string,
  environment: CronosEnvironment,
  relayUrl?: string
): Promise<CronosDeviceSession> {
  const payload = { code: code.trim().toUpperCase(), name: name.trim() };
  const relay = relayUrl ? normalizeRelayUrl(relayUrl) : undefined;
  let result: any;
  try {
    result = relay
      ? await relayRequest(relay, { action: "redeem", ...payload })
      : await readJson(await fetch(`${BACKEND_URLS[environment]}/hekate-devices`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "redeem", ...payload })
      }));
  } catch (error) {
    throw describeCronosLinkError(error, environment, Boolean(relay));
  }
  const session: CronosDeviceSession = { token: result.token, expiresAt: result.expiresAt, deviceId: result.deviceId, environment };
  if (relay) session.relayUrl = relay;
  await saveCronosSession(session);
  return session;
}

async function cronosRequest(request: { action: "list" } | { action: "detail"; id: string }): Promise<any> {
  const session = await getCronosSession();
  if (!session) throw new Error("Vincula EchoMD con Cronos para continuar.");
  try {
    if (session.relayUrl) return await relayRequest(session.relayUrl, { ...request, token: session.token });
    const path = request.action === "list" ? "/hekate-data" : `/hekate-data/${encodeURIComponent(request.id)}`;
    return await readJson(await fetch(`${BACKEND_URLS[session.environment]}${path}`, {
      headers: { "x-hekate-token": session.token }
    }));
  } catch (error) {
    if (error instanceof CronosRequestError && error.status === 401) await clearCronosSession();
    throw error;
  }
}

export const listCronosPatients = (): Promise<EchoMDPatientSummary[]> => cronosRequest({ action: "list" });
export const getCronosPatient = (id: string): Promise<EchoMDPatientDetail> => cronosRequest({ action: "detail", id });
