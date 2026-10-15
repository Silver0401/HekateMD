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
  const page = location.pathname.endsWith("/encounter") ? "encounter" : "patient";
  for (const section of document.querySelectorAll("[data-page]")) section.hidden = section.dataset.page !== page;
}

document.querySelector("#clinical-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  window.__mockSubmitCount = (window.__mockSubmitCount || 0) + 1;
  document.querySelector("#submit-status").textContent = `${window.__mockSubmitCount} intento(s) interceptado(s)`;
});
