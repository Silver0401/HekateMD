import "../ui.css";
import "./styles.css";
import { getCronosPatient, listCronosPatients, type HekatePatientDetail, type HekatePatientSummary } from "../cronos/client";
import { listLearnedConnectors, toPublicConnector, type PublicLearnedConnector } from "../connectors/learned-store";
import { listRecipes } from "../recipes/store";
import { SOM_FLOW_ID, getSomFlow } from "../recipes/som-flow";
import type { Recipe } from "../recipes/types";

const patientsElement = document.querySelector<HTMLUListElement>("#patients")!;
const detailElement = document.querySelector<HTMLElement>("#detail")!;
const statusElement = document.querySelector<HTMLParagraphElement>("#clinic-status")!;
const printArea = document.querySelector<HTMLElement>("#print-area")!;
let patients: HekatePatientSummary[] = [];
let detail: HekatePatientDetail | null = null;

void loadPatients();
document.querySelector("#refresh")!.addEventListener("click", () => void loadPatients());
document.querySelector("#open-options")!.addEventListener("click", () => chrome.runtime.openOptionsPage());
window.addEventListener("afterprint", clearPrint);
window.addEventListener("pagehide", clearClinicalMemory);

// El background pide aquí el payload en cada pantalla del portal: nunca se guarda en almacenamiento.
chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || typeof message !== "object" || message === null || (message as { type?: unknown }).type !== "clinic:payload") return false;
  if (!detail) return false;
  sendResponse({ ok: true, patientId: detail.patient.id, payload: patientPayload(detail) });
  return false;
});

async function loadPatients(): Promise<void> {
  statusElement.textContent = "Consultando Cronos…";
  patientsElement.replaceChildren();
  clearDetail();
  try {
    patients = await listCronosPatients();
    statusElement.textContent = patients.length ? `${patients.length} pacientes disponibles.` : "No hay pacientes recientes.";
    patientsElement.replaceChildren(...patients.map(patientButton));
  } catch (error) {
    statusElement.textContent = error instanceof Error ? error.message : "No fue posible consultar Cronos.";
  }
}

function patientButton(patient: HekatePatientSummary): HTMLLIElement {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  const name = document.createElement("strong");
  const meta = document.createElement("span");
  name.textContent = patient.fullName;
  meta.textContent = [patient.luid, patient.birthDate].filter(Boolean).join(" · ");
  button.append(name, meta);
  button.addEventListener("click", () => void loadDetail(patient.id, button));
  item.append(button);
  return item;
}

async function loadDetail(id: string, button: HTMLButtonElement): Promise<void> {
  document.querySelectorAll(".patient-list button").forEach((item) => item.removeAttribute("aria-current"));
  button.setAttribute("aria-current", "true");
  detailElement.innerHTML = '<div class="empty-clinic"><p>Cargando expediente…</p></div>';
  try {
    detail = await getCronosPatient(id);
    await renderDetail(detail);
  } catch (error) {
    clearDetail();
    detailElement.innerHTML = `<div class="empty-clinic"><h2>No disponible</h2><p>${escapeHtml(error instanceof Error ? error.message : "No fue posible abrir el expediente.")}</p></div>`;
  }
}

async function renderDetail(value: HekatePatientDetail): Promise<void> {
  const connectors = (await listLearnedConnectors()).map(toPublicConnector);
  const recipes = await listRecipes();
  const flow = await getSomFlow();
  const diagnoses = value.latestNote?.diagnoses.map((diagnosis) =>
    diagnosis.cie ? `${diagnosis.name} (${diagnosis.cie})` : diagnosis.name
  ).join(", ") ?? "Sin diagnósticos en la última nota";
  detailElement.innerHTML = `
    <header class="patient-heading">
      <div><p>Paciente</p><h2>${escapeHtml(value.patient.fullName)}</h2><span>${escapeHtml(value.patient.luid)}</span></div>
      <div><span>${escapeHtml(value.patient.birthDate || "Sin fecha")}</span><span>${escapeHtml(value.patient.sex || "Sin sexo")}</span></div>
    </header>
    <section class="clinical-card">
      <div class="section-heading"><div><p>Última evolución</p><h3>${escapeHtml(diagnoses)}</h3></div>${fillControls(connectors, recipes, Boolean(flow))}</div>
      <p class="note-text">${escapeHtml(value.latestNote?.text || "No hay nota de evolución disponible.")}</p>
      <p id="fill-feedback" class="feedback" role="status" aria-live="polite"></p>
    </section>
    <section class="prescriptions" aria-labelledby="prescriptions-title">
      <div><p>Tratamiento</p><h3 id="prescriptions-title">Recetas</h3></div>
      <div id="prescription-list"></div>
    </section>`;

  const select = detailElement.querySelector<HTMLSelectElement>("#connector-select");
  const fillButton = detailElement.querySelector<HTMLButtonElement>("#fill-form");
  fillButton?.addEventListener("click", () => void fillPortal(select?.value ?? ""));
  const recipeSelect = detailElement.querySelector<HTMLSelectElement>("#recipe-select");
  detailElement.querySelector<HTMLButtonElement>("#replay-recipe")?.addEventListener("click", () => void replayPortal(recipeSelect?.value ?? ""));
  const list = detailElement.querySelector<HTMLDivElement>("#prescription-list")!;
  if (!value.prescriptions.length) {
    list.innerHTML = '<p class="empty-state">No hay recetas registradas.</p>';
    return;
  }
  list.replaceChildren(...value.prescriptions.map((prescription, index) => {
    const article = document.createElement("article");
    article.className = "prescription-card";
    article.innerHTML = `
      <div class="prescription-head"><div><strong>Receta ${index + 1}</strong><time>${formatDate(prescription.prescribedAt)}</time></div><button class="secondary" type="button">Imprimir</button></div>
      <ol>${prescription.medications.map((drug) => `<li><strong>${escapeHtml(drug.name)}</strong>${drug.commercialName ? ` · ${escapeHtml(drug.commercialName)}` : ""}<span>${escapeHtml([drug.presentation, drug.dosage, drug.course].filter(Boolean).join(" · "))}</span></li>`).join("")}</ol>`;
    article.querySelector("button")!.addEventListener("click", () => printPrescription(value, prescription.id));
    return article;
  }));
}

function fillControls(connectors: PublicLearnedConnector[], recipes: Recipe[], flow: boolean): string {
  if (!connectors.length && !recipes.length) return '<span class="no-connectors">Aprende o graba un formulario desde el popup</span>';
  return `<div class="fill-controls">${connectors.length ? `<label>Formulario<select id="connector-select">${connectors.map((connector) => `<option value="${escapeHtml(connector.id)}">${escapeHtml(connector.name)} · ${escapeHtml(connector.host)}</option>`).join("")}</select></label><button id="fill-form" class="primary" type="button">Rellenar</button>` : ""}${recipes.length ? `<label>Portal y escenario<select id="recipe-select">${flow ? `<option value="${SOM_FLOW_ID}">Flujo SOM completo (buscar → nuevo o subsecuente)</option>` : ""}${recipes.map((recipe) => `<option value="${escapeHtml(recipe.id)}">${escapeHtml(new URL(recipe.portal.origin).host)} · ${escapeHtml(recipe.name)}</option>`).join("")}</select></label><button id="replay-recipe" class="primary" type="button">Reproducir</button>` : ""}</div>`;
}

async function fillPortal(target: string): Promise<void> {
  if (!detail || !target) return;
  const feedback = detailElement.querySelector<HTMLParagraphElement>("#fill-feedback")!;
  feedback.textContent = "Rellenando portal…";
  const response = await chrome.runtime.sendMessage({
    type: "router:dispatch",
    request: {
      app: "cronos",
      action: "fill",
      target,
      payload: patientPayload(detail)
    }
  });
  feedback.textContent = response.ok
    ? `${response.data.fieldsFilled} campos rellenados. Revisa el portal antes de guardar.`
    : response.error?.message ?? "No fue posible rellenar el portal.";
}

async function replayPortal(recipeId: string): Promise<void> {
  if (!detail || !recipeId) return;
  const feedback = detailElement.querySelector<HTMLParagraphElement>("#fill-feedback")!;
  feedback.textContent = "Reproduciendo recorrido en el portal…";
  const response = recipeId === SOM_FLOW_ID
    ? await chrome.runtime.sendMessage({ type: "flow:start", payload: patientPayload(detail), patientId: detail.patient.id })
    : await chrome.runtime.sendMessage({ type: "replay:start", recipeId, payload: patientPayload(detail), patientId: detail.patient.id });
  if (!response.ok) {
    feedback.textContent = response.message ?? "No fue posible reproducir el recorrido.";
    return;
  }
  feedback.textContent = recipeId === SOM_FLOW_ID
    ? "Flujo SOM en marcha en el portal. Deja esta pestaña abierta."
    : response.data.status === "checkpoint"
    ? `${response.data.fieldsFilled} campos listos. Ve al portal, revisa la sección y pulsa Guardar tú; HEKATE sigue en la pantalla siguiente. Deja esta pestaña abierta.`
    : `${response.data.fieldsFilled} campos preparados. Revisa el portal y guarda manualmente.`;
}

function patientPayload(value: HekatePatientDetail): Record<string, unknown> {
  return {
    nombre: value.patient.names,
    apellidos: [value.patient.middleName, value.patient.lastName].filter(Boolean).join(" "),
    apellidoPaterno: value.patient.middleName ?? "",
    apellidoMaterno: value.patient.lastName ?? "",
    nombreCompleto: value.patient.fullName,
    fechaNacimiento: value.patient.birthDate,
    sexo: value.patient.sex,
    curp: value.patient.curp ?? "",
    estadoCivil: value.patient.estadoCivil ?? "",
    ocupacion: value.patient.ocupacion ?? "",
    escolaridad: value.patient.escolaridad ?? "",
    telefono: value.patient.phone ?? "",
    monedero: value.patient.hospitalIds?.cardId?.trim() ?? "",
    edad: ageFrom(value.patient.birthDate),
    diagnostico: value.latestNote?.diagnoses.map((item) => item.name).join(", ") ?? "",
    cie: value.latestNote?.diagnoses.map((item) => item.cie).filter(Boolean).join(", ") ?? "",
    notas: value.latestNote?.text ?? "",
    resumen: value.latestNote?.summary ?? ""
  };
}

function ageFrom(birthDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate ?? "");
  if (!match) return "";
  const today = new Date();
  let age = today.getFullYear() - Number(match[1]);
  const beforeBirthday = today.getMonth() + 1 < Number(match[2]) || (today.getMonth() + 1 === Number(match[2]) && today.getDate() < Number(match[3]));
  if (beforeBirthday) age -= 1;
  return age >= 0 && age < 130 ? String(age) : "";
}

function printPrescription(value: HekatePatientDetail, prescriptionId: string): void {
  const prescription = value.prescriptions.find((item) => item.id === prescriptionId);
  if (!prescription) return;
  printArea.innerHTML = `
    <article class="prescription-print">
      <header><div><p>RECETA MÉDICA</p><h1>${escapeHtml(value.doctor.name)}</h1><span>${value.doctor.cedula ? `Cédula ${escapeHtml(value.doctor.cedula)}` : ""}</span><span>${escapeHtml(value.doctor.institute ?? "")}</span></div><strong>HEKATE / CRONOS</strong></header>
      <section><p>Paciente</p><h2>${escapeHtml(value.patient.fullName)}</h2><span>${escapeHtml(value.patient.birthDate)}</span><time>${formatDate(prescription.prescribedAt)}</time></section>
      <ol>${prescription.medications.map((drug) => `<li><h3>${escapeHtml(drug.name)}${drug.commercialName ? ` · ${escapeHtml(drug.commercialName)}` : ""}</h3><p>${escapeHtml(drug.presentation)}</p><p>${escapeHtml(drug.dosage)}</p><p>${escapeHtml(drug.course)}</p></li>`).join("")}</ol>
      <footer><div>Firma del médico</div><p>Documento clínico confidencial. Verifique indicaciones y datos antes de usarlo.</p></footer>
    </article>`;
  document.body.classList.add("is-printing");
  window.print();
}

function clearPrint(): void {
  document.body.classList.remove("is-printing");
  printArea.replaceChildren();
}

function clearDetail(): void {
  detail = null;
  detailElement.innerHTML = '<div class="empty-clinic"><h2>Selecciona un paciente</h2><p>Los datos se consultan al momento y no se guardan en la extensión.</p></div>';
}

function clearClinicalMemory(): void {
  patients = [];
  detail = null;
  patientsElement.replaceChildren();
  detailElement.replaceChildren();
  printArea.replaceChildren();
}

function formatDate(value?: string): string {
  if (!value) return "Fecha no disponible";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("es-MX", { dateStyle: "long" });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]!);
}
