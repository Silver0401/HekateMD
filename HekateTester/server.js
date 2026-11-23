// HekateTester: imita SOM_Plus (ASP.NET WebForms) para probar HEKATE en local.
// - Misma URL HistoriaClinica.aspx para todas las secciones (postback + recarga completa).
// - Guardar → modales (teléfono obligatorio, confirmación, "Cargando") → POST → 303 → sección siguiente.
// - Sin base de datos: todo vive en memoria y se pierde al reiniciar el servidor.
import express from "express";
import os from "node:os";
import { PATIENTS, SECTIONS } from "./sections.js";

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || "0.0.0.0";
const P = "ctl00$MainContent$";
const ID = "ctl00_MainContent_";
const BASE = "/SOM_Plus/Paginas";

/** progreso[pac] = índice de sección; datos[pac][seccion] = campos recibidos */
const progreso = {};
const datos = {};
const bitacora = [];

const app = express();
app.use(express.urlencoded({ extended: false }));

app.get("/", (_req, res) => res.redirect(`${BASE}/Inicio.aspx`));

app.get(`${BASE}/Inicio.aspx`, (_req, res) => {
  const rows = PATIENTS.map((p) => `<tr><td>${p.id}</td><td>${p.label}</td><td>${sectionName(p.id)}</td><td><a id="${ID}lnkAbrir${p.id}" href="${BASE}/HistoriaClinica.aspx?pac=${p.id}">Abrir historia clínica</a> · <form method="post" action="/api/reiniciar?pac=${p.id}" style="display:inline"><button type="submit">Reiniciar</button></form></td></tr>`).join("");
  res.send(page("SOM Plus · Inicio", `<h2>Pacientes de prueba</h2><table class="grid"><tr><th>#</th><th>Paciente</th><th>Sección actual</th><th></th></tr>${rows}</table><p><a href="/api/estado" target="_blank">Ver datos recibidos (JSON)</a></p>`));
});

app.get(`${BASE}/HistoriaClinica.aspx`, (req, res) => {
  const pac = patientOr404(req, res);
  if (!pac) return;
  const index = progreso[pac] ?? 0;
  if (index >= SECTIONS.length) return res.send(page("SOM Plus · Historia clínica completa", summary(pac)));
  res.send(page(`SOM Plus · ${SECTIONS[index].title}`, sectionForm(pac, SECTIONS[index], index)));
});

app.post(`${BASE}/HistoriaClinica.aspx`, async (req, res) => {
  await new Promise((resolve) => setTimeout(resolve, Number(process.env.DELAY_MS || 1200))); // servidor lento: el modal "Cargando" se ve
  const pac = patientOr404(req, res);
  if (!pac) return;
  const index = progreso[pac] ?? 0;
  const section = SECTIONS[index];
  if (!section) return res.redirect(303, req.originalUrl);
  const fields = {};
  for (const [key, value] of Object.entries(req.body)) {
    if (key.startsWith(P)) fields[key.slice(P.length)] = value;
  }
  if (section.phoneModal && !String(fields.txtTelefono ?? "").trim()) {
    return res.status(400).send(page("SOM Plus · Error", `<p class="error">Falta el teléfono de contacto.</p><p><a href="${req.originalUrl}">Volver</a></p>`));
  }
  datos[pac] ??= {};
  datos[pac][section.id] = fields;
  progreso[pac] = index + 1;
  bitacora.push({ at: new Date().toISOString(), pac, seccion: section.id, campos: Object.keys(fields).length });
  console.info(`[guardado] paciente ${pac} · ${section.title} · ${Object.keys(fields).length} campos`);
  res.redirect(303, req.originalUrl);
});

app.get("/api/estado", (_req, res) => res.json({ progreso, datos, bitacora }));
app.post("/api/reiniciar", (req, res) => {
  const pac = String(req.query.pac ?? "");
  if (pac) { delete progreso[pac]; delete datos[pac]; } else { for (const key of Object.keys(progreso)) delete progreso[key]; for (const key of Object.keys(datos)) delete datos[key]; bitacora.length = 0; }
  res.redirect(303, `${BASE}/Inicio.aspx`);
});

app.listen(PORT, HOST, () => {
  const lan = Object.values(os.networkInterfaces()).flat().find((item) => item && item.family === "IPv4" && !item.internal)?.address;
  console.info(`HekateTester listo:\n  local: http://localhost:${PORT}${BASE}/Inicio.aspx`);
  const local = `${os.hostname().replace(/\.local$/, "")}.local`;
  console.info(`  Recomendada (no cambia entre redes, http no seguro como SOM_Plus): http://${local}:${PORT}${BASE}/Inicio.aspx`);
  if (lan) console.info(`  LAN (cambia con la red): http://${lan}:${PORT}${BASE}/Inicio.aspx`);
});

/* ---------- Render ---------- */

function patientOr404(req, res) {
  const pac = String(req.query.pac ?? "");
  if (!PATIENTS.some((p) => p.id === pac)) {
    res.status(404).send(page("SOM Plus · Error", `<p class="error">Paciente no encontrado.</p>`));
    return null;
  }
  return pac;
}

function sectionName(pac) {
  const index = progreso[pac] ?? 0;
  return index >= SECTIONS.length ? "Completa" : `${index + 1}/${SECTIONS.length} · ${SECTIONS[index].title}`;
}

function sectionForm(pac, section, index) {
  const patient = PATIENTS.find((p) => p.id === pac);
  let body = "";
  if (section.kind === "fields") body = `<table>${section.fields.map(fieldRow).join("")}</table><input type="hidden" name="${P}txtTelefono" id="${ID}hdnTelefono" value="">`;
  if (section.kind === "checks") body = checksBlock(section.checks, true) + notesRow(section.notes);
  if (section.kind === "consulta") {
    body = `<table>${section.texts.map((t) => fieldRow({ ...t, multiline: true })).join("")}</table>
      <h3>Signos vitales</h3><table><tr>${section.vitals.map((v) => `<td>${v.label}</td><td><input type="text" size="6" name="${P}${v.name}" id="${ID}${v.name}"></td>`).join("")}</tr></table>
      ${section.groups.map((g) => `<h3>${g.title}</h3>${checksBlock(g.checks, false)}`).join("")}
      <h3>Diagnóstico y plan</h3><table>${section.closing.map(fieldRow).join("")}</table>`;
  }
  return `<p class="patient">Paciente: <b>${patient.label}</b> · Sección ${index + 1} de ${SECTIONS.length}</p>
    <form method="post" action="${BASE}/HistoriaClinica.aspx?pac=${pac}" id="aspnetForm">
      <input type="hidden" name="__VIEWSTATE" value="mock-${index}"><input type="hidden" name="__EVENTTARGET" value="">
      <fieldset><legend>${section.title}</legend>${body}
        <p><input type="submit" name="${P}btnGuardar" id="${ID}btnGuardar" value="Guardar" onclick="return hkGuardar(event)"></p>
      </fieldset>
    </form>
    ${modals(section)}`;
}

function fieldRow(field) {
  const name = `${P}${field.name}`;
  const id = `${ID}${field.name}`;
  let control = `<input type="text" name="${name}" id="${id}" size="40">`;
  if (field.type === "select") control = `<select name="${name}" id="${id}">${field.options.map(([value, text]) => `<option value="${value}">${text}</option>`).join("")}</select>`;
  if (field.multiline) control = `<textarea name="${name}" id="${id}" rows="3" cols="70"></textarea>`;
  // Como en WebForms: la etiqueta va en la celda anterior, sin <label for>.
  return `<tr><td class="lbl">${field.label}:</td><td>${control}</td></tr>`;
}

function checksBlock(items, withNoData) {
  const noData = withNoData ? `<p class="nodata"><input type="checkbox" name="${P}chkNoDatos" id="${ID}chkNoDatos" onclick="hkNoDatos(this)"><label for="${ID}chkNoDatos">No se proporcionan datos</label></p>` : "";
  return `${noData}<table class="checks">${items.map((c) => `<tr><td><input type="checkbox" class="hk-check" name="${P}${c.name}" id="${ID}${c.name}"><label for="${ID}${c.name}">${c.label}</label></td></tr>`).join("")}</table>`;
}

function notesRow(label) {
  return label ? `<table>${fieldRow({ name: "txtObservaciones", label, multiline: true })}</table>` : "";
}

function modals(section) {
  return `
  <div class="overlay" id="mdlTelefono" hidden><div class="modal"><h3>Teléfono de contacto</h3><p>Captura un teléfono para continuar.</p>
    <input type="text" id="${ID}txtTelefonoModal" name="txtTelefonoModal" oninput="document.getElementById('${ID}btnContinuar').disabled=!this.value.trim()">
    <p><input type="button" id="${ID}btnContinuar" value="Continuar" disabled onclick="hkTelefonoListo()"></p></div></div>
  <div class="overlay" id="mdlConfirmar" hidden><div class="modal"><h3>Confirmación</h3><p>¿Desea guardar la consulta?</p>
    <p><input type="button" id="${ID}btnAceptar" value="Aceptar" onclick="hkCargar()"> <input type="button" id="${ID}btnCancelar" value="Cancelar" onclick="hkCerrar('mdlConfirmar')"></p></div></div>
  <div class="overlay" id="mdlAviso" hidden><div class="modal"><h3>Aviso</h3><p>Paciente con alergia registrada a penicilina.</p>
    <p><input type="button" id="${ID}btnEnterado" value="Enterado" onclick="hkCerrar('mdlAviso')"></p></div></div>
  <div class="overlay" id="mdlCargando" hidden><div class="modal"><h3>Cargando…</h3><p>Guardando información, espere.</p></div></div>
  <script>
    var HK = { phone: ${Boolean(section.phoneModal)}, confirm: ${Boolean(section.confirmModal)}, alert: ${Boolean(section.alertModal)} };
    function hkShow(id){ document.getElementById(id).hidden = false; }
    function hkCerrar(id){ document.getElementById(id).hidden = true; }
    function hkNoDatos(box){ document.querySelectorAll('.hk-check').forEach(function(c){ c.disabled = box.checked; if (box.checked) c.checked = false; }); }
    function hkGuardar(e){ e.preventDefault(); if (HK.phone) hkShow('mdlTelefono'); else if (HK.confirm) hkShow('mdlConfirmar'); else hkCargar(); return false; }
    function hkTelefonoListo(){ document.getElementById('${ID}hdnTelefono').value = document.getElementById('${ID}txtTelefonoModal').value; hkCerrar('mdlTelefono'); hkCargar(); }
    function hkCargar(){ hkCerrar('mdlConfirmar'); hkShow('mdlCargando'); setTimeout(function(){ document.getElementById('aspnetForm').submit(); }, 30); }
    if (HK.alert) setTimeout(function(){ hkShow('mdlAviso'); }, 800);
  </script>`;
}

function summary(pac) {
  const blocks = SECTIONS.map((section) => {
    const fields = datos[pac]?.[section.id] ?? {};
    const rows = Object.entries(fields).map(([key, value]) => `<tr><td>${escape(key)}</td><td>${escape(value)}</td></tr>`).join("") || "<tr><td colspan=2>(sin datos)</td></tr>";
    return `<h3>${section.title}</h3><table class="grid">${rows}</table>`;
  }).join("");
  return `<p class="ok" id="hcCompleta">Historia clínica completa. Estos son los datos que recibió el portal:</p>${blocks}<p><a href="${BASE}/Inicio.aspx">Volver al inicio</a></p>`;
}

function page(title, body) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${title}</title><style>
    body{font:13px Arial,sans-serif;margin:0;background:#eef1f4;color:#222}
    .top{background:#1f4e79;color:#fff;padding:6px 12px}.top a{color:#fff}
    main{padding:12px 16px;max-width:980px}
    fieldset{background:#fff;border:1px solid #9aa;padding:10px}legend{font-weight:bold;font-size:15px}
    td{padding:3px 6px;vertical-align:top}.lbl{text-align:right;white-space:nowrap}
    .grid{border-collapse:collapse;background:#fff}.grid td,.grid th{border:1px solid #bbb}
    .checks td{padding:1px 6px}.nodata{font-weight:bold}
    .overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center}
    .overlay[hidden]{display:none}.modal{background:#fff;padding:14px 18px;border:1px solid #666;min-width:300px}
    .error{color:#a00}.ok{color:#060;font-weight:bold}.patient{margin:0 0 8px}
  </style></head><body><div class="top">SOM Plus (HekateTester · datos en memoria) · <a href="${BASE}/Inicio.aspx">Inicio</a></div><main><h1 style="font-size:17px">${title}</h1>${body}</main></body></html>`;
}

function escape(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
