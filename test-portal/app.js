const state = {};
const stateOutput = document.querySelector("#controlled-state");

document.addEventListener("input", updateState);
document.addEventListener("change", updateState);

function updateState(event) {
  const field = event.target;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
  state[field.name || field.id] = field.type === "checkbox" || field.type === "radio" ? field.checked : field.value;
  if (stateOutput) stateOutput.textContent = JSON.stringify(state, null, 2);
}

for (const button of document.querySelectorAll("[data-route]")) {
  button.addEventListener("click", () => {
    const route = button.dataset.route;
    history.pushState({}, "", route);
    renderRoute();
  });
}

window.addEventListener("popstate", renderRoute);
renderRoute();

function renderRoute() {
  const page = location.pathname.endsWith("/encounter") ? "encounter" : location.pathname.endsWith("/workflow") ? "workflow" : "patient";
  for (const section of document.querySelectorAll("[data-page]")) section.hidden = section.dataset.page !== page;
  if (page === "workflow") resetWorkflow();
}

function resetWorkflow() {
  const root = document.querySelector("#workflow-root");
  if (!root) return;
  root.innerHTML = '<section id="workflow-screen-1"><label>Nombre completo <input id="workflow-name" name="workflowName" autocomplete="off" /></label><button id="workflow-next" type="button">Siguiente</button></section>';
  root.querySelector("#workflow-next").addEventListener("click", showWorkflowScreen2);
}

function showWorkflowScreen2() {
  const root = document.querySelector("#workflow-root");
  root.innerHTML = '<section id="workflow-screen-2"><h2>Destino clínico</h2><label>Estado<select id="workflow-region" name="workflowRegion"><option value="">Selecciona</option><option value="norte">Norte</option><option value="sur">Sur</option></select></label><label>Unidad<select id="workflow-facility" name="workflowFacility" disabled><option value="">Esperando estado</option></select></label><button id="workflow-open-modal" type="button">Abrir datos adicionales</button><div id="workflow-modal-host"></div><button id="workflow-save" type="submit">Guardar expediente</button></section>';
  root.querySelector("#workflow-region").addEventListener("change", populateFacilities);
  root.querySelector("#workflow-open-modal").addEventListener("click", openDelayedModal);
}

function populateFacilities(event) {
  const select = document.querySelector("#workflow-facility");
  select.disabled = true;
  select.innerHTML = '<option value="">Cargando…</option>';
  const region = event.target.value;
  setTimeout(() => {
    const options = region === "norte" ? [["clinica-a", "Clínica A"], ["clinica-b", "Clínica B"]] : [["clinica-c", "Clínica C"]];
    select.innerHTML = '<option value="">Selecciona</option>' + options.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
    select.disabled = false;
  }, 250);
}

function openDelayedModal() {
  const host = document.querySelector("#workflow-modal-host");
  setTimeout(() => {
    host.innerHTML = '<div id="workflow-modal" role="dialog" aria-modal="true" aria-labelledby="workflow-modal-title"><h2 id="workflow-modal-title">Datos adicionales</h2><label>Referencia fija <input id="workflow-reference" name="workflowReference" /></label><iframe title="Detalle adicional del flujo" src="/workflow-iframe.html"></iframe><button id="workflow-close-modal" type="button">Cerrar modal</button></div>';
    host.querySelector("#workflow-close-modal").addEventListener("click", () => host.replaceChildren());
  }, 250);
}

document.querySelector("#clinical-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  window.__mockSubmitCount = (window.__mockSubmitCount || 0) + 1;
  document.querySelector("#submit-status").textContent = `${window.__mockSubmitCount} intento(s) interceptado(s)`;
});
