import "../ui.css";
import "./styles.css";
import { getCronosPatient, listCronosPatients, type EchoMDPatientDetail, type EchoMDPatientSummary } from "../cronos/client";
import { getCronosSession } from "../cronos/session-store";
import { sexGroup } from "../recipes/options";
import { phoneMx } from "../recipes/recipe";

const patientsElement = document.querySelector<HTMLUListElement>("#patients")!;
const detailElement = document.querySelector<HTMLElement>("#detail")!;
const statusElement = document.querySelector<HTMLParagraphElement>("#clinic-status")!;
const countElement = document.querySelector<HTMLSpanElement>("#patients-count")!;
const printArea = document.querySelector<HTMLElement>("#print-area")!;
let patients: EchoMDPatientSummary[] = [];
let detail: EchoMDPatientDetail | null = null;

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
  countElement.textContent = "";
  patientsElement.replaceChildren();
  clearDetail();
  if (!(await getCronosSession().catch(() => null))) {
    statusElement.textContent = "";
    showLinkPrompt();
    return;
  }
  try {
    patients = await listCronosPatients();
    statusElement.textContent = patients.length ? "" : "No hay pacientes recientes.";
    countElement.textContent = patients.length ? `${patients.length} pacientes` : "";
    patientsElement.replaceChildren(...patients.map(patientButton));
  } catch (error) {
    statusElement.textContent = error instanceof Error ? error.message : "No fue posible consultar Cronos.";
  }
}

/** Sin sesión de Cronos en esta PC: el único paso posible es vincular. */
function showLinkPrompt(): void {
  detailElement.innerHTML = `<div class="empty-clinic"><div><span class="badge"><svg class="icon" width="26" height="26"><use href="#i-link" /></svg></span><h2>Vincula EchoMD con Cronos</h2><p>Necesitas un código de Cronos › Mi cuenta. Solo se hace una vez en esta PC.</p><button id="go-link" class="primary" type="button">Vincular con Cronos</button></div></div>`;
  detailElement.querySelector("#go-link")!.addEventListener("click", () => chrome.runtime.openOptionsPage());
}

function patientButton(patient: EchoMDPatientSummary): HTMLLIElement {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  const name = document.createElement("strong");
  const meta = document.createElement("span");
  name.textContent = patient.fullName;
  meta.textContent = [displayDate(patient.birthDate), sexLabel(patient.sex)].filter(Boolean).join(" · ");
  button.append(name, meta);
  button.addEventListener("click", () => void loadDetail(patient.id, button));
  item.append(button);
  return item;
}

async function loadDetail(id: string, button: HTMLButtonElement): Promise<void> {
  document.querySelectorAll(".patient-list button").forEach((item) => item.removeAttribute("aria-current"));
  button.setAttribute("aria-current", "true");
  detailElement.innerHTML = '<div class="empty-clinic"><div><p>Cargando expediente…</p></div></div>';
  try {
    detail = await getCronosPatient(id);
    await renderDetail(detail);
  } catch (error) {
    clearDetail();
    detailElement.innerHTML = `<div class="empty-clinic"><div><h2>No disponible</h2><p>${escapeHtml(error instanceof Error ? error.message : "No fue posible abrir el expediente.")}</p></div></div>`;
  }
}

async function renderDetail(value: EchoMDPatientDetail): Promise<void> {
  const patient = value.patient;
  const female = sexGroup(patient.sex) === "female";
  const facts = [
    ageFrom(patient.birthDate) ? `${ageFrom(patient.birthDate)} años` : "",
    sexLabel(patient.sex),
    displayDate(patient.birthDate),
    patient.estadoCivil ?? "",
    patient.phone ? `Tel. ${patient.phone}` : "Sin teléfono"
  ].filter(Boolean);
  const diagnoses = value.latestNote?.diagnoses.map((diagnosis) =>
    diagnosis.cie ? `${diagnosis.name} (${diagnosis.cie})` : diagnosis.name
  ).join(", ") || "Sin diagnósticos en la última nota";
  detailElement.innerHTML = `
    <div class="detail-inner">
      <header class="patient-heading">
        <span class="eyebrow">Paciente</span>
        <h2>${escapeHtml(patient.fullName)}</h2>
        <div class="facts">${facts.map((fact) => `<span>${escapeHtml(fact)}</span>`).join("")}</div>
      </header>
      <button id="auto-register" class="auto-register" type="button">
        <span class="title"><svg class="icon" width="24" height="24"><use href="#i-bolt" /></svg>Registro Automático</span>
        <span class="sub">Busca en el SOM y ${female ? "la registra como paciente nueva" : "lo registra como paciente nuevo"} o subsecuente</span>
      </button>
      <p id="fill-feedback" class="feedback" role="status" aria-live="polite"></p>
      <p class="tip"><svg class="icon" width="16" height="16"><use href="#i-info" /></svg>Ten el SOM abierto en el buscador de pacientes en otra pestaña y deja esta abierta. EchoMD se detiene en «Agregar medicamento».</p>
      <div class="note-box">
        <button id="note-toggle" class="note-toggle" type="button" aria-expanded="false" aria-controls="note-panel">
          <span class="left"><svg class="icon accent" width="20" height="20"><use href="#i-doc" /></svg><span><strong id="note-toggle-label">Ver nota</strong><small>Nota, medicamentos y solicitudes de estudio de la última consulta</small></span></span>
          <svg class="icon chev" width="18" height="18"><use href="#i-down" /></svg>
        </button>
        <div id="note-panel" hidden>
          <section class="note-body clinical-card">
            <span class="eyebrow">Nota${value.latestNote?.authoredAt ? ` · ${escapeHtml(formatDate(value.latestNote.authoredAt))}` : ""}</span>
            <h3>${escapeHtml(diagnoses)}</h3>
            <p class="note-text">${escapeHtml(value.latestNote?.text || "No hay nota de evolución disponible.")}</p>
          </section>
          <section class="meds prescriptions" aria-labelledby="prescriptions-title">
            <h3 id="prescriptions-title">Medicamentos</h3>
            <div id="prescription-list"></div>
          </section>
          <section class="meds study-requests" aria-labelledby="study-requests-title">
             <h3 id="study-requests-title">Solicitudes de estudio</h3>
             <div id="study-request-list"></div>
          </section>
        </div>
      </div>
    </div>`;

  detailElement.querySelector("#auto-register")!.addEventListener("click", () => void autoRegister());
  const toggle = detailElement.querySelector<HTMLButtonElement>("#note-toggle")!;
  toggle.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    detailElement.querySelector<HTMLElement>("#note-panel")!.hidden = !open;
    detailElement.querySelector("#note-toggle-label")!.textContent = open ? "Ocultar nota" : "Ver nota";
  });
  const list = detailElement.querySelector<HTMLDivElement>("#prescription-list")!;
  if (!value.prescriptions.length) {
    list.innerHTML = '<p class="empty-state">No hay recetas registradas.</p>';
  } else {
    list.replaceChildren(...value.prescriptions.map((prescription, index) => {
      const article = document.createElement("article");
      article.className = "prescription-card";
      article.innerHTML = `
        <div class="prescription-head"><div><strong>Receta ${index + 1}</strong><time>${formatDate(prescription.prescribedAt)}</time></div><button class="text-button accent" type="button">Imprimir receta</button></div>
        <ol>${prescription.medications.map((drug) => `<li><strong>${escapeHtml(drug.name)}${drug.commercialName ? ` · ${escapeHtml(drug.commercialName)}` : ""}</strong><span>${escapeHtml([drug.presentation, drug.dosage, drug.course].filter(Boolean).join(" · "))}</span></li>`).join("")}</ol>`;
      article.querySelector("button")!.addEventListener("click", () => printPrescription(value, prescription.id));
      return article;
    }));
  }
  const studies = detailElement.querySelector<HTMLDivElement>("#study-request-list")!;
  if (value.studyRequests === undefined) {
    studies.innerHTML = '<p class="empty-state">Cronos aún no envía las solicitudes de estudio.</p>';
  } else if (!value.studyRequests.length) {
    studies.innerHTML = '<p class="empty-state">No hay solicitudes de estudio registradas.</p>';
  } else {
    studies.replaceChildren(...value.studyRequests.map((request, index) => {
      const article = document.createElement("article");
      article.className = "prescription-card";
      article.innerHTML = `<div class="prescription-head"><div><strong>Solicitud ${index + 1}</strong><time>${escapeHtml(formatDate(request.requestedAt))}</time></div></div><ol>${request.studies.map((study) => `<li><strong>${escapeHtml(study.name)}</strong><span>${escapeHtml(study.observations)}</span></li>`).join("")}</ol>`;
      return article;
    }));
  }
}

/** «Registro Automático»: el background elige la pestaña (SOM, recorrido grabado o formulario aprendido). */
async function autoRegister(): Promise<void> {
  if (!detail) return;
  const feedback = detailElement.querySelector<HTMLParagraphElement>("#fill-feedback")!;
  const button = detailElement.querySelector<HTMLButtonElement>("#auto-register")!;
  button.disabled = true;
  feedback.dataset.state = "";
  feedback.textContent = "Buscando la pestaña del portal…";
  try {
    const response = await chrome.runtime.sendMessage({ type: "auto:start", payload: patientPayload(detail), patientId: detail.patient.id }) as AutoResponse;
    feedback.dataset.state = response?.ok ? "success" : "error";
    feedback.textContent = autoMessage(response);
  } catch {
    feedback.dataset.state = "error";
    feedback.textContent = "No fue posible iniciar el registro.";
  } finally {
    button.disabled = false;
  }
}

interface AutoResponse { ok?: boolean; kind?: "flow" | "recipe" | "form"; message?: string; data?: { status?: string; fieldsFilled?: number } }

function autoMessage(response: AutoResponse | undefined): string {
  if (!response?.ok) return response?.message ?? "No fue posible iniciar el registro.";
  if (response.kind === "flow") return "Registro en marcha en el SOM. Sigue el avance en el ícono de EchoMD y deja esta pestaña abierta.";
  if (response.kind === "form") return `${response.data?.fieldsFilled ?? 0} campos rellenados. Revisa el portal antes de guardar.`;
  return response.data?.status === "checkpoint" || response.data?.status === "navigating"
    ? "EchoMD sigue sola en el portal, pantalla por pantalla. Deja esta pestaña abierta."
    : `${response.data?.fieldsFilled ?? 0} campos llenados; EchoMD terminó el recorrido. Revisa el portal.`;
}

function sexLabel(value: string): string {
  const group = sexGroup(value);
  return group === "female" ? "Femenino" : group === "male" ? "Masculino" : value;
}

function displayDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value || "";
}

function patientPayload(value: EchoMDPatientDetail): Record<string, unknown> {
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
    telefono: phoneMx(value.patient.phone),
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

function printPrescription(value: EchoMDPatientDetail, prescriptionId: string): void {
  const prescription = value.prescriptions.find((item) => item.id === prescriptionId);
  if (!prescription) return;
  printArea.innerHTML = `
    <article class="prescription-print">
      <header><div><p>RECETA MÉDICA</p><h1>${escapeHtml(value.doctor.name)}</h1><span>${value.doctor.cedula ? `Cédula ${escapeHtml(value.doctor.cedula)}` : ""}</span><span>${escapeHtml(value.doctor.institute ?? "")}</span></div><strong>ECHOMD / CRONOS</strong></header>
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
  detailElement.innerHTML = `<div class="empty-clinic"><div><span class="badge"><svg class="icon" width="26" height="26"><use href="#i-user" /></svg></span><h2>Elige un paciente</h2><p>Después pulsa «Registro Automático» y EchoMD lo registra en el SOM.</p></div></div>`;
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
