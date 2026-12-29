// EchoMDTester: imita SOM_Plus (ASP.NET WebForms) para probar EchoMD en local.
// Flujo real que copia:
//  El flujo entra directamente al buscador (Nombre, Apellidos,
//  Fecha con calendario año→mes→día, #imgBuscar, #MainContent_imgNuevo) → tarjetas de resultado.
//   · Tarjeta sin avisos (tiene monedero) → ConsultaMedica → sección Consulta.
//   · Paciente nuevo → modal «Consulta Médica» → datos básicos → aviso de privacidad (Imprimir
//     abre pestaña; Aceptar se habilita al cerrarla) → «Sí» → Datos de identificación
//     (Permitir sin Monedero → SMS) → antecedentes → Consulta.
// Sin base de datos: todo vive en memoria y se pierde al reiniciar el servidor.
import express from "express";
import os from "node:os";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { LIMITE_SIN_MDA, SECTIONS, SEED } from "./sections.js";

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || "0.0.0.0";
const DELAY = Number(process.env.DELAY_MS ?? 1200);
const NO_PRINT = process.env.NO_PRINT === "1";
const P = "ctl00$MainContent$";
const ID = "ctl00_MainContent_";
const BASE = "/SOM_Plus/Paginas";
const CONSULTA = SECTIONS.findIndex((section) => section.id === "consulta");
const APP = SECTIONS.findIndex((section) => section.id === "app");

let pacientes = [];
// Respuesta del Monedero del Ahorro al capturarlo en Identificación (panel /tester).
let respuestaMonedero = "valido";
// cliente = el modal sale sin recargar; postback = SOM recarga la página (AutoPostBack) y la pinta con el modal abierto.
let modoMonedero = process.env.MONEDERO_POSTBACK === "1" ? "postback" : "cliente";
let modoAntecedentes = "app";
// Si EchoMD pulsara el «Salir» del encabezado (cerrar sesión), queda registrado aquí.
let sesionCerrada = false;
const permitirTelefonos = [];
const monederoValido = (valor) => respuestaMonedero === "valido" && /^[0-9]{8,16}$/.test(String(valor ?? "").trim());
const MSG_MONEDERO = { ok: "Monedero válido", no: "El Monedero del Ahorro no corresponde a los datos del paciente." };
let siguienteId = 1;
/** progreso[pac] = índice de sección de la visita abierta; visitas[pac] = historial de lo recibido */
const progreso = {};
const visitas = {};
const altas = new Map();
const bitacora = [];

function sembrar() {
  pacientes = [];
  siguienteId = 1;
  for (const key of Object.keys(progreso)) delete progreso[key];
  for (const key of Object.keys(visitas)) delete visitas[key];
  altas.clear();
  bitacora.length = 0;
  permitirTelefonos.length = 0;
  for (const seed of SEED) crearPaciente({ ...seed, origen: "semilla" });
}

function crearPaciente({ nombre, apPaterno, apMaterno = "", fechaNac, estado = "monedero", origen = "tester" }) {
  const paciente = { id: String(siguienteId++), nombre: norm(nombre), apPaterno: norm(apPaterno), apMaterno: norm(apMaterno), fechaNac, estado, consultas: 0, origen };
  pacientes.push(paciente);
  return paciente;
}

sembrar();

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use("/SOM_Plus/Scripts", express.static(fileURLToPath(new URL("./public/", import.meta.url))));
const lento = (_req, _res, next) => setTimeout(next, DELAY); // servidor lento: se ven los "Cargando"

app.get("/", (_req, res) => res.redirect(`${BASE}/Inicio.aspx`));

app.get(`${BASE}/Inicio.aspx`, (_req, res) => {
  res.send(page("Inicio", `<p>Bienvenido a SOM Plus. Para atender a un paciente: <b>ORIENTACIÓN MEDICA → PACIENTE</b>.</p>`));
});

/* ---------- Buscador de pacientes ---------- */

app.get(`${BASE}/BuscarPaciente.aspx`, (_req, res) => res.send(buscador({})));

app.post(`${BASE}/BuscarPaciente.aspx`, lento, (req, res) => {
  const body = req.body;
  const valores = {
    nombre: body[`${P}txtNombre`] ?? "",
    apPaterno: body[`${P}txtApPaterno`] ?? "",
    apMaterno: body[`${P}txtApMaterno`] ?? "",
    fecha: body[`${P}txtFechaNac`] ?? ""
  };

  if (body.__EVENTTARGET === `${P}btnConsultaMedica`) {
    // «Permitir sin MDA» → modal de servicio → «Consulta Médica»: abre la consulta sin monedero.
    const paciente = pacientes.find((item) => item.id === body.__EVENTARGUMENT);
    if (!paciente || paciente.estado !== "permitir" || !permitirTelefonos.some((item) => item.pac === paciente.id)) return res.send(buscador({ valores, resultados: buscar(valores), error: "Es necesario registrar el Monedero del Ahorro para continuar." }));
    iniciarVisita(paciente.id, modoAntecedentes === "app" ? APP : CONSULTA);
    return res.redirect(303, `${BASE}/HistoriaClinica.aspx?pac=${paciente.id}`);
  }

  if (body.__EVENTTARGET === `${P}btnPermiteMDAEnviar`) {
    const paciente = pacientes.find((item) => item.id === body[`${P}hdnPermitirMDA`]);
    const telefono = String(body[`${P}txtPermiteMDATelefono`] ?? "").trim();
    const confirmar = String(body[`${P}txtPermiteMDATelefonoConfirmar`] ?? "").trim();
    if (!paciente || !telefono || telefono !== confirmar) {
      return res.send(buscador({ valores, resultados: buscar(valores), error: "Los teléfonos no coinciden o están vacíos.", permitirMda: { pacienteId: paciente?.id ?? "" } }));
    }
    permitirTelefonos.push({ at: new Date().toISOString(), pac: paciente.id, telefono });
    return res.send(buscador({ valores, resultados: buscar(valores), permitirMda: { pacienteId: paciente.id, enviado: true } }));
  }

  const consulta = Object.keys(body).map((key) => /^ctl00\$MainContent\$lvResultado\$ctrl(\d+)\$imgConsulta\.x$/.exec(key)).find(Boolean);
  if (consulta) {
    const paciente = pacientes.find((item) => item.id === body[`${P}lvResultado$ctrl${consulta[1]}$hdnId`]);
    if (!paciente) return res.send(buscador({ valores, mensaje: "El paciente ya no existe." }));
    if (paciente.estado !== "monedero" && !(paciente.estado === "permitir" && permitirTelefonos.some((item) => item.pac === paciente.id))) {
      return res.send(buscador({ valores, resultados: buscar(valores), error: "Es necesario registrar el Monedero del Ahorro para continuar." }));
    }
    iniciarVisita(paciente.id, modoAntecedentes === "app" ? APP : CONSULTA);
    return res.redirect(303, `${BASE}/HistoriaClinica.aspx?pac=${paciente.id}`);
  }

  if (`${P}btnAceptarAlta` in body) {
    const alta = {
      nombre: norm(body[`${P}txtAltaNombre`]),
      apPaterno: norm(body[`${P}txtAltaApPaterno`]),
      apMaterno: norm(body[`${P}txtAltaApMaterno`]),
      fechaNac: isoDe(body[`${P}txtAltaFechaNac`])
    };
    if (!alta.nombre || !alta.apPaterno || !alta.fechaNac) {
      return res.send(buscador({ valores, error: "Captura nombre, apellido paterno y fecha de nacimiento del paciente nuevo." }));
    }
    const duplicado = pacientes.find((item) => item.nombre === alta.nombre && item.apPaterno === alta.apPaterno && item.apMaterno === alta.apMaterno && item.fechaNac === alta.fechaNac);
    if (duplicado) {
      // SOM reconoce al paciente y regresa a exigir el monedero.
      return res.send(buscador({ valores, resultados: [duplicado], error: "El paciente ya se encuentra registrado. Es necesario registrar el Monedero del Ahorro." }));
    }
    const token = randomBytes(6).toString("hex");
    altas.set(token, alta);
    return res.send(buscador({ valores, alta: token }));
  }

  if (`${P}btnSiAlta` in body) {
    const alta = altas.get(body[`${P}hdnAlta`]);
    if (!alta) return res.send(buscador({ valores, error: "La captura del paciente nuevo expiró. Vuelve a empezar." }));
    altas.delete(body[`${P}hdnAlta`]);
    const paciente = crearPaciente({ ...alta, estado: "nuevo", origen: "alta" });
    bitacora.push({ at: new Date().toISOString(), evento: "alta", pac: paciente.id, fechaNac: paciente.fechaNac });
    console.info(`[alta] paciente ${paciente.id} · ${nombreCompleto(paciente)} · ${paciente.fechaNac}`);
    iniciarVisita(paciente.id, 0);
    return res.redirect(303, `${BASE}/HistoriaClinica.aspx?pac=${paciente.id}`);
  }

  if (![valores.nombre, valores.apPaterno, valores.apMaterno, valores.fecha].some((value) => String(value).trim())) {
    return res.send(buscador({ valores, error: "Captura al menos un dato para buscar." }));
  }
  res.send(buscador({ valores, resultados: buscar(valores) }));
});

app.get(`${BASE}/AvisoPrivacidad.aspx`, (_req, res) => {
  res.send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Aviso de privacidad</title></head><body style="font:14px Arial;padding:20px"><h1>Aviso de privacidad</h1><p>Documento para firma del paciente (tester).</p>${NO_PRINT ? "" : "<script>setTimeout(function(){ window.print(); }, 300);</script>"}</body></html>`);
});

/* ---------- Historia clínica (secciones con postback) ---------- */

app.get(`${BASE}/HistoriaClinica.aspx`, (req, res) => {
  const paciente = pacienteOr404(req, res);
  if (!paciente) return;
  const index = progreso[paciente.id];
  if (index === undefined) {
    return res.send(page("Historia clínica", `${resumen(paciente)}<p>Sin consulta abierta. Busca al paciente en <b>ORIENTACIÓN MEDICA → PACIENTE</b>.</p>`));
  }
  res.send(page(SECTIONS[index].title, seccion(paciente, SECTIONS[index], index)));
});

app.post(`${BASE}/HistoriaClinica.aspx`, lento, (req, res) => {
  const paciente = pacienteOr404(req, res);
  if (!paciente) return;
  const index = progreso[paciente.id];
  const section = SECTIONS[index];
  if (!section) return res.redirect(303, req.originalUrl);
  const fields = {};
  for (const [key, value] of Object.entries(req.body)) {
    if (key.startsWith(P)) fields[key.slice(P.length)] = value;
  }
  if (req.body.__EVENTTARGET === `${P}txtMonedero`) {
    // AutoPostBack del monedero: misma sección con lo capturado y el modal de respuesta abierto.
    return res.send(page(section.title, seccion(paciente, section, index, { posted: fields, ok: monederoValido(fields.txtMonedero) })));
  }
  if (section.kind === "identificacion") {
    const faltan = [];
    for (const field of section.fields.filter((item) => item.required)) if (!String(fields[field.name] ?? "").trim()) faltan.push(field.label);
    if (fields.hdnSinMonedero !== "1" && fields.hdnMonederoValido !== "1") faltan.push("Monedero del Ahorro (o «Permitir sin Monedero»)");
    if (!fields.chkDirecto && !fields.chkIndirecto) faltan.push("Interrogatorio (directo o indirecto)");
    if (faltan.length) {
      return res.status(400).send(page("Error", `<p class="error" id="MainContent_lblError">Faltan datos obligatorios: ${faltan.map(escape).join(", ")}.</p><p><a href="${req.originalUrl}">Volver</a></p>`));
    }
    paciente.estado = fields.hdnMonederoValido === "1" ? "monedero" : "permitir";
  }
  const visita = visitas[paciente.id].at(-1);
  visita.secciones[section.id] = fields;
  bitacora.push({ at: new Date().toISOString(), pac: paciente.id, seccion: section.id, campos: Object.keys(fields).length });
  console.info(`[guardado] paciente ${paciente.id} · ${section.title} · ${Object.keys(fields).length} campos`);
  if (index + 1 >= SECTIONS.length) {
    delete progreso[paciente.id];
    visita.terminada = new Date().toISOString();
    paciente.consultas += 1;
    if (paciente.estado === "permitir" && paciente.consultas >= LIMITE_SIN_MDA) paciente.estado = "forzado";
  } else {
    progreso[paciente.id] = index + 1;
  }
  res.redirect(303, req.originalUrl);
});

/* ---------- Panel del tester y API ---------- */

app.get("/tester", (_req, res) => res.send(panel()));
app.post("/tester/paciente", (req, res) => {
  const body = req.body;
  if (body.nombre && body.apPaterno && /^\d{4}-\d{2}-\d{2}$/.test(body.fechaNac ?? "")) crearPaciente({ ...body, origen: "tester" });
  res.redirect(303, "/tester");
});
app.post("/tester/estado", (req, res) => {
  const paciente = pacientes.find((item) => item.id === req.body.id);
  if (paciente && ["monedero", "permitir", "forzado"].includes(req.body.estado)) paciente.estado = req.body.estado;
  res.redirect(303, "/tester");
});
app.post("/tester/borrar", (req, res) => {
  pacientes = pacientes.filter((item) => item.id !== req.body.id);
  res.redirect(303, "/tester");
});
app.get(`${BASE}/Salir.aspx`, (_req, res) => {
  sesionCerrada = true;
  res.send(page("Sesión cerrada", "<p>Sesión cerrada.</p>"));
});
app.post("/tester/monedero", (req, res) => {
  if (["valido", "rechazado"].includes(req.body.respuesta)) respuestaMonedero = req.body.respuesta;
  if (["cliente", "postback"].includes(req.body.modo)) modoMonedero = req.body.modo;
  if (req.is("application/json") || req.query.json) return res.json({ ok: true, respuestaMonedero, modoMonedero });
  res.redirect(303, "/tester");
});
app.post("/tester/antecedentes", (req, res) => {
  if (["app", "consulta"].includes(req.body.modo)) modoAntecedentes = req.body.modo;
  if (req.is("application/json") || req.query.json) return res.json({ ok: true, modoAntecedentes });
  res.redirect(303, "/tester");
});
app.get("/api/estado", (_req, res) => res.json({ pacientes, progreso, visitas, bitacora, permitirTelefonos, respuestaMonedero, modoMonedero, modoAntecedentes, sesionCerrada }));
app.post("/api/pacientes", (req, res) => res.json(crearPaciente({ ...req.body, origen: "api" })));
app.post("/api/reiniciar", (req, res) => {
  sembrar();
  respuestaMonedero = "valido";
  modoAntecedentes = "app";
  sesionCerrada = false;
  if (req.is("application/json") || req.query.json) return res.json({ ok: true });
  res.redirect(303, "/tester");
});

app.listen(PORT, HOST, () => {
  const lan = Object.values(os.networkInterfaces()).flat().find((item) => item && item.family === "IPv4" && !item.internal)?.address;
  console.info(`EchoMDTester listo:\n  local: http://localhost:${PORT}${BASE}/Inicio.aspx`);
  const local = `${os.hostname().replace(/\.local$/, "")}.local`;
  console.info(`  Recomendada (no cambia entre redes, http no seguro como SOM_Plus): http://${local}:${PORT}${BASE}/Inicio.aspx`);
  if (lan) console.info(`  LAN (cambia con la red): http://${lan}:${PORT}${BASE}/Inicio.aspx`);
  console.info(`  Panel del tester (pacientes y estados): http://${local}:${PORT}/tester`);
});

/* ---------- Lógica ---------- */

function buscar(valores) {
  const fecha = isoDe(valores.fecha);
  return pacientes.filter((paciente) =>
    (!norm(valores.nombre) || paciente.nombre.startsWith(norm(valores.nombre))) &&
    (!norm(valores.apPaterno) || paciente.apPaterno.startsWith(norm(valores.apPaterno))) &&
    (!norm(valores.apMaterno) || paciente.apMaterno.startsWith(norm(valores.apMaterno))) &&
    (!fecha || paciente.fechaNac === fecha));
}

function iniciarVisita(pac, index) {
  progreso[pac] = index;
  visitas[pac] ??= [];
  visitas[pac].push({ inicio: new Date().toISOString(), desde: SECTIONS[index].id, secciones: {} });
}

function pacienteOr404(req, res) {
  const paciente = pacientes.find((item) => item.id === String(req.query.pac ?? ""));
  if (!paciente) res.status(404).send(page("Error", `<p class="error">Paciente no encontrado.</p>`));
  return paciente;
}

/* ---------- Render: buscador ---------- */

const ICONO = {
  lupa: svg('<circle cx="10" cy="10" r="6" fill="none" stroke="#1f4e79" stroke-width="3"/><path d="M15 15l6 6" stroke="#1f4e79" stroke-width="3"/>'),
  nuevo: svg('<circle cx="12" cy="12" r="10" fill="#2e7d32"/><path d="M12 6v12M6 12h12" stroke="#fff" stroke-width="3"/>'),
  calendario: svg('<rect x="3" y="5" width="18" height="16" rx="2" fill="#fff" stroke="#1f4e79" stroke-width="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke="#1f4e79" stroke-width="2"/>'),
  consulta: svg('<rect x="3" y="3" width="18" height="18" rx="3" fill="#1f4e79"/><path d="M12 7v10M7 12h10" stroke="#fff" stroke-width="3"/>')
};

function svg(body) {
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`)}`;
}

function buscador({ valores = {}, resultados, error, mensaje, alta, permitirMda }) {
  const campo = (name, label, value, extra = "") => `<tr><td class="lbl">${label}:</td><td><input type="text" name="${P}${name}" id="MainContent_${name}" value="${escape(value ?? "")}" size="30" ${extra}></td></tr>`;
  const tarjetas = resultados === undefined ? "" : resultados.length
    ? resultados.map(tarjeta).join("")
    : `<span id="MainContent_lblMensaje" class="mensaje">No se encontraron pacientes con los datos proporcionados.</span>`;
  return page("Búsqueda de paciente", `
    <form method="post" action="${BASE}/BuscarPaciente.aspx" id="aspnetForm">
      <input type="hidden" name="__VIEWSTATE" value="mock"><input type="hidden" name="__EVENTTARGET" value=""><input type="hidden" name="__EVENTARGUMENT" value="">
      <fieldset><legend>Búsqueda de paciente</legend>
        <table>
          ${campo("txtNombre", "Nombre", valores.nombre)}
          ${campo("txtApPaterno", "Apellido Paterno", valores.apPaterno)}
          ${campo("txtApMaterno", "Apellido Materno", valores.apMaterno)}
          ${campoFecha("txtFechaNac", "Fecha de Nacimiento", valores.fecha)}
        </table>
        <p class="acciones">
          <input type="image" name="imgBuscar" id="imgBuscar" src="${ICONO.lupa}" alt="Buscar" title="Buscar">
          <input type="image" name="${P}imgNuevo" id="MainContent_imgNuevo" src="${ICONO.nuevo}" alt="Nuevo" title="Registrar paciente nuevo" onclick="document.getElementById('MainContent_hdnPermitir').value=''; hkShow('mdlServicio'); return false;">
        </p>
      </fieldset>
      ${error ? `<p class="error" id="MainContent_lblError">${escape(error)}</p>` : ""}
      ${mensaje ? `<p class="mensaje">${escape(mensaje)}</p>` : ""}
      <div id="MainContent_pnlResultados">${tarjetas}</div>

      <div class="overlay" id="mdlServicio" hidden><div class="modal"><h3>Seleccione el servicio</h3>
        <input type="hidden" name="${P}hdnPermitir" id="MainContent_hdnPermitir" value="">
        <p><input type="button" id="MainContent_btnConsultaMedica" value="Consulta Médica" onclick="hkServicio()">
        <input type="button" id="MainContent_btnSignos" value="Toma de signos" disabled>
        <input type="button" id="MainContent_btnCancelarServicio" value="Cancelar" onclick="hkCerrar('mdlServicio')"></p></div></div>

      <div class="overlay" id="mdlPermitirMDA" ${permitirMda ? "" : "hidden"}><div class="modal"><h3>Permitir sin MDA</h3>
        <p>Confirma el teléfono del paciente para enviar el mensaje.</p>
        <input type="hidden" name="${P}hdnPermitirMDA" value="${escape(permitirMda?.pacienteId ?? "")}">
        <table><tr><td class="lbl">Teléfono:</td><td><input type="text" name="${P}txtPermiteMDATelefono" id="MainContent_txtPermiteMDATelefono"></td></tr>
          <tr><td class="lbl">Confirmar:</td><td><input type="text" name="${P}txtPermiteMDATelefonoConfirmar" id="MainContent_txtPermiteMDATelefonoConfirmar"></td></tr></table>
        <p class="error" id="permiteMDAError">${permitirMda && !permitirMda.enviado ? escape(error ?? "") : ""}</p>
        <p class="ok">${permitirMda?.enviado ? "Mensaje enviado satisfactoriamente" : ""}</p>
        <p><input type="button" id="btnPermiteMDAEnviar" value="Enviar" onclick="hkPermiteMDAEnviar()">
          <input type="button" id="MainContent_btnCerrarModalAlertaPermiteMDA" value="Cerrar" ${permitirMda?.enviado ? "" : "disabled"} onclick="hkCerrar('mdlPermitirMDA')"></p></div></div>

      <div class="overlay" id="mdlDatosBasicos" hidden><div class="modal"><h3>Paciente nuevo</h3>
        <table>
          ${campo("txtAltaNombre", "Nombre")}
          ${campo("txtAltaApPaterno", "Apellido Paterno")}
          ${campo("txtAltaApMaterno", "Apellido Materno")}
          ${campoFecha("txtAltaFechaNac", "Fecha de Nacimiento", "")}
        </table>
        <p><input type="submit" name="${P}btnAceptarAlta" id="MainContent_btnAceptarAlta" value="Aceptar"> <input type="button" id="MainContent_btnCancelarAlta" value="Cancelar" onclick="hkCerrar('mdlDatosBasicos')"></p></div></div>

      <div class="overlay" id="mdlAviso" ${alta ? "" : "hidden"}><div class="modal"><h3>Aviso de privacidad</h3>
        <p>Imprima el aviso de privacidad para firma del paciente. Después podrá aceptar.</p>
        <p><input type="button" id="MainContent_btnImprimirAviso" value="Imprimir" onclick="hkImprimir()">
        <input type="button" id="MainContent_btnAceptarAviso" value="Aceptar" disabled onclick="hkCerrar('mdlAviso'); hkShow('mdlConfirmarAlta')"></p></div></div>

      <div class="overlay" id="mdlConfirmarAlta" hidden><div class="modal"><h3>Confirmación</h3><p>¿Desea continuar con el registro del paciente?</p>
        <input type="hidden" name="${P}hdnAlta" value="${escape(alta ?? "")}">
        <p><input type="submit" name="${P}btnSiAlta" id="MainContent_btnSiAlta" value="Sí"> <input type="button" id="MainContent_btnNoAlta" value="No" onclick="hkCerrar('mdlConfirmarAlta')"></p></div></div>
    </form>
    <script src="/SOM_Plus/Scripts/calendario.js"></script>
    <script>
      function __doPostBack(target, argument) { var f = document.getElementById('aspnetForm'); f.__EVENTTARGET.value = target; f.__EVENTARGUMENT.value = argument; f.submit(); }
      function hkPermitir(id) { document.querySelector('[name="${P}hdnPermitirMDA"]').value = id; hkShow('mdlPermitirMDA'); }
      function hkPermiteMDAEnviar() {
        var a = document.getElementById('MainContent_txtPermiteMDATelefono').value.trim();
        var b = document.getElementById('MainContent_txtPermiteMDATelefonoConfirmar').value.trim();
        if (!a || a !== b) { document.getElementById('permiteMDAError').textContent = 'Los teléfonos no coinciden o están vacíos.'; return; }
        document.getElementById('aspnetForm').__EVENTTARGET.value = '${P}btnPermiteMDAEnviar';
        document.getElementById('aspnetForm').submit();
      }
      function hkServicio() {
        var permitir = document.getElementById('MainContent_hdnPermitir').value;
        hkCerrar('mdlServicio');
        if (permitir) __doPostBack('${P}btnConsultaMedica', permitir); else hkShow('mdlDatosBasicos');
      }
      function hkImprimir() {
        var ventana = window.open('${BASE}/AvisoPrivacidad.aspx?alta=${escape(alta ?? "")}', '_blank');
        var habilitar = function () { document.getElementById('MainContent_btnAceptarAviso').disabled = false; };
        if (!ventana) return setTimeout(habilitar, 400); // ventana bloqueada: se habilita igual
        var vigilar = setInterval(function () { if (ventana.closed) { clearInterval(vigilar); habilitar(); } }, 300);
      }
    </script>`);
}

/** Como SOM: texto de solo lectura + botón imagen que abre el calendario nativo (input type=date oculto). */
function campoFecha(name, label, value) {
  return `<tr><td class="lbl">${label}:</td><td><input type="text" name="${P}${name}" id="MainContent_${name}" value="${escape(value ?? "")}" size="12" class="fecha" readonly placeholder="dd/mm/aaaa">
    <input type="image" name="${P}img${name}" id="MainContent_img${name}" src="${ICONO.calendario}" alt="Calendario" title="Calendario" onclick="return hkCalendario('MainContent_${name}')">
    <input type="date" id="MainContent_${name}_cal" class="cal-nativo" tabindex="-1" onchange="hkFechaElegida('MainContent_${name}', this.value)"></td></tr>`;
}

function tarjeta(paciente, index) {
  // Como SOM real: div del ListView con una tabla; textos y avisos arriba, opciones (tbody) abajo.
  const ctl = `${P}lvResultado$ctrl${index}$`;
  const sinMonedero = paciente.estado !== "monedero";
  const permitir = paciente.estado === "permitir";
  return `<div class="tarjeta" id="MainContent_lvResultado_ctrl${index}_pnlData_${index}"><table>
    <tbody>
      <tr><td class="tj-nombre"><span id="MainContent_lvResultado_ctrl${index}_lblNombre_${index}">${escape(nombreCompleto(paciente))}</span></td></tr>
      <tr><td>Fecha de nacimiento: ${fechaMx(paciente.fechaNac)} · Edad: ${edad(paciente.fechaNac)} años</td></tr>
      ${sinMonedero ? `<tr><td><span class="mda" id="MainContent_lvResultado_ctrl${index}_lblMonedero_${index}">Es necesario registrar un Monedero del Ahorro</span>
        ${permitir ? ` <a id="MainContent_lvResultado_ctrl${index}_lnkPermitir_${index}" href="javascript:hkPermitir('${paciente.id}')">Permitir sin MDA</a>` : ""}</td></tr>` : ""}
    </tbody>
    <tbody class="tj-opciones"><tr>
      <td><input type="image" name="${ctl}imgConsulta" id="MainContent_lvResultado_ctrl${index}_imgConsulta_${index}" src="${ICONO.consulta}" alt="ConsultaMedica" title="ConsultaMedica"> ConsultaMedica</td>
      <td><input type="image" name="${ctl}imgHistorial" id="MainContent_lvResultado_ctrl${index}_imgHistorial_${index}" src="${ICONO.lupa}" alt="Historial" title="Historial"> Historial</td>
      <td><input type="hidden" name="${ctl}hdnId" value="${paciente.id}"></td>
    </tr></tbody>
  </table></div>`;
}

/* ---------- Render: historia clínica ---------- */

function seccion(paciente, section, index, postback) {
  let body = "";
  if (section.kind === "identificacion") {
    const fijos = section.fixed.map((field) => `<tr><td class="lbl">${field.label}:</td><td><input type="text" readonly class="solo-lectura" name="${P}${field.name}" id="${ID}${field.name}" value="${escape(field.key === "fechaNac" ? fechaMx(paciente.fechaNac) : paciente[field.key])}" size="40"></td></tr>`).join("");
    body = `<table>${fijos}${section.fields.map(fieldRow).join("")}
        <tr><td class="lbl">Monedero del Ahorro:</td><td><input type="text" name="${P}txtMonedero" id="${ID}txtMonedero" size="16" onchange="hkMonedero(this)"> <span id="MainContent_lblMonedero">Sin monedero</span> · <a href="javascript:hkShow('mdlSms')" id="MainContent_lnkPermitirSinMonedero">Permitir sin Monedero</a><input type="hidden" name="${P}hdnSinMonedero" id="${ID}hdnSinMonedero" value=""><input type="hidden" name="${P}hdnMonederoValido" id="${ID}hdnMonederoValido" value=""></td></tr>
      </table>
      <div class="relleno">Domicilio, contacto de emergencia y demás datos opcionales…</div>
      <h3>Interrogatorio</h3>
      <p><input type="checkbox" name="${P}chkDirecto" id="${ID}chkDirecto"><label for="${ID}chkDirecto">Directo</label>
      <input type="checkbox" name="${P}chkIndirecto" id="${ID}chkIndirecto"><label for="${ID}chkIndirecto">Indirecto</label></p>`;
  }
  if (section.kind === "checks") body = checksBlock(section.checks, true) + notesRow(section.notes);
  if (section.kind === "consulta") {
    body = `<table>${fieldRow(section.tipo)}${section.texts.map((t) => fieldRow({ ...t, multiline: true })).join("")}</table>
      <h3>Signos vitales</h3><table><tr>${section.vitals.map((v) => `<td>${v.label}</td><td><input type="text" size="6" name="${P}${v.name}" id="${ID}${v.name}"></td>`).join("")}</tr></table>
      ${section.groups.map((g) => `<h3>${g.title}</h3>${checksBlock(g.checks, false)}`).join("")}
      <h3>Diagnóstico y plan</h3><table>${section.closing.map(fieldRow).join("")}</table>`;
  }
  return `<p class="patient">Paciente: <b>${escape(nombreCompleto(paciente))}</b> · ${fechaMx(paciente.fechaNac)} · Sección ${index + 1} de ${SECTIONS.length}</p>
    <form method="post" action="${BASE}/HistoriaClinica.aspx?pac=${paciente.id}" id="aspnetForm">
      <input type="hidden" name="__VIEWSTATE" value="mock-${index}"><input type="hidden" name="__EVENTTARGET" value="">
      <fieldset><legend>${section.title}</legend>${body}
        <p><input type="submit" name="${P}btnGuardar" id="${ID}btnGuardar" value="Guardar" onclick="return hkGuardar(event)"></p>
      </fieldset>
    </form>
    ${modals(section)}
    ${postback ? `<script>window.addEventListener('DOMContentLoaded', function(){
      var v = ${JSON.stringify(postback.posted).replace(/</g, "\\u003c")};
      Object.keys(v).forEach(function(k){ var el = document.getElementsByName('${P}' + k)[0]; if (!el) return; if (el.type === 'checkbox') el.checked = true; else el.value = v[k]; });
      document.getElementById('MainContent_lblRespuestaMonedero').textContent = ${JSON.stringify(postback.ok ? MSG_MONEDERO.ok : MSG_MONEDERO.no)};
      document.getElementById('${ID}hdnMonederoValido').value = '${postback.ok ? "1" : ""}';
      ${postback.ok ? "document.getElementById('MainContent_lblMonedero').textContent = 'Monedero registrado';" : ""}
      hkShow('mdlMonedero');
    });</script>` : ""}`;
}

function fieldRow(field) {
  const name = `${P}${field.name}`;
  const id = `${ID}${field.name}`;
  let control = `<input type="text" name="${name}" id="${id}" size="40">`;
  if (field.type === "select") control = `<select name="${name}" id="${id}">${field.options.map(([value, text]) => `<option value="${value}">${text}</option>`).join("")}</select>`;
  if (field.multiline) control = `<textarea name="${name}" id="${id}" rows="3" cols="70"></textarea>`;
  // Como en WebForms: la etiqueta va en la celda anterior, sin <label for>.
  return `<tr><td class="lbl">${field.label}${field.required ? " *" : ""}:</td><td>${control}</td></tr>`;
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
  <div class="overlay" id="mdlMonedero" hidden><div class="modal"><h3>Monedero del Ahorro</h3><p id="MainContent_lblRespuestaMonedero"></p>
    <p><input type="button" id="MainContent_btnSalirMonedero" value="Salir" onclick="hkCerrar('mdlMonedero')"></p></div></div>
  <div class="overlay" id="mdlSms" hidden><div class="modal"><h3>Permitir sin Monedero</h3><p>Se enviará un mensaje de confirmación al paciente.</p>
    <table><tr><td class="lbl">Teléfono celular:</td><td><input type="text" id="MainContent_txtCelular"></td></tr>
    <tr><td class="lbl">Confirmar teléfono:</td><td><input type="text" id="MainContent_txtConfirmaCelular"></td></tr></table>
    <p class="error" id="smsError"></p><p id="smsCargando" hidden>Enviando mensaje…</p><p id="smsOk" class="ok" hidden>Mensaje enviado satisfactoriamente</p>
    <p><input type="button" id="MainContent_btnEnviarSms" value="Enviar" onclick="hkSms()"> <input type="button" id="MainContent_btnSalirSms" value="Salir" hidden onclick="hkCerrar('mdlSms')"></p></div></div>
  <div class="overlay" id="mdlConfirmar" hidden><div class="modal"><h3>Confirmación</h3><p>¿Desea guardar la consulta?</p>
    <p><input type="button" id="${ID}btnAceptar" value="Aceptar" onclick="hkCargar()"> <input type="button" id="${ID}btnCancelar" value="Cancelar" onclick="hkCerrar('mdlConfirmar')"></p></div></div>
  <div class="overlay" id="mdlCargando" hidden><div class="modal"><h3>Cargando…</h3><p>Guardando información, espere.</p></div></div>
  <script>
    var HK = { confirm: ${Boolean(section.confirmModal)} };
    function hkNoDatos(box){ document.querySelectorAll('.hk-check').forEach(function(c){ c.disabled = box.checked; if (box.checked) c.checked = false; }); }
    function hkGuardar(e){ e.preventDefault(); if (HK.confirm) hkShow('mdlConfirmar'); else hkCargar(); return false; }
    function hkCargar(){ hkCerrar('mdlConfirmar'); hkShow('mdlCargando'); setTimeout(function(){ document.getElementById('aspnetForm').submit(); }, 30); }
    // Como SOM: al capturar el monedero sale un modal «válido» u otro mensaje; se cierra con «Salir».
    function hkMonedero(input){
      var valor = input.value.trim(); if (!valor) return;
      if ('${modoMonedero}' === 'postback') { var f = document.getElementById('aspnetForm'); f.__EVENTTARGET.value = '${P}txtMonedero'; f.submit(); return; }
      setTimeout(function(){
        var ok = '${respuestaMonedero}' === 'valido' && /^[0-9]{8,16}$/.test(valor);
        document.getElementById('MainContent_lblRespuestaMonedero').textContent = ok ? ${JSON.stringify(MSG_MONEDERO.ok)} : ${JSON.stringify(MSG_MONEDERO.no)};
        document.getElementById('${ID}hdnMonederoValido').value = ok ? '1' : '';
        if (ok) document.getElementById('MainContent_lblMonedero').textContent = 'Monedero registrado';
        hkShow('mdlMonedero');
      }, 800);
    }
    function hkSms(){
      var a = document.getElementById('MainContent_txtCelular').value.trim(), b = document.getElementById('MainContent_txtConfirmaCelular').value.trim();
      var err = document.getElementById('smsError');
      if (!a || a !== b) { err.textContent = 'Los teléfonos no coinciden.'; return; }
      err.textContent = ''; document.getElementById('smsCargando').hidden = false; document.getElementById('MainContent_btnEnviarSms').disabled = true;
      setTimeout(function(){
        document.getElementById('smsCargando').hidden = true; document.getElementById('smsOk').hidden = false; document.getElementById('MainContent_btnSalirSms').hidden = false;
        document.getElementById('${ID}hdnSinMonedero').value = '1'; document.getElementById('MainContent_lblMonedero').textContent = 'Permitido sin monedero';
      }, 2000);
    }
  </script>`;
}

function resumen(paciente) {
  const visita = visitas[paciente.id]?.at(-1);
  if (!visita) return "";
  const blocks = SECTIONS.filter((section) => visita.secciones[section.id]).map((section) => {
    const rows = Object.entries(visita.secciones[section.id]).map(([key, value]) => `<tr><td>${escape(key)}</td><td>${escape(value)}</td></tr>`).join("") || "<tr><td colspan=2>(sin datos)</td></tr>";
    return `<h3>${section.title}</h3><table class="grid">${rows}</table>`;
  }).join("");
  return `<p class="ok" id="hcCompleta">${visita.terminada ? "Consulta guardada." : "Consulta en curso."} Datos que recibió el portal:</p>${blocks}`;
}

/* ---------- Render: panel del tester ---------- */

function panel() {
  const filas = pacientes.map((p) => `<tr><td>${p.id}</td><td>${escape(nombreCompleto(p))}</td><td>${fechaMx(p.fechaNac)}</td><td>${p.origen}</td><td>${p.consultas}</td>
    <td><form method="post" action="/tester/estado" class="inline"><input type="hidden" name="id" value="${p.id}"><select name="estado" onchange="this.form.submit()">${["monedero", "permitir", "forzado", "nuevo"].map((estado) => `<option ${estado === p.estado ? "selected" : ""}>${estado}</option>`).join("")}</select></form></td>
    <td>${progreso[p.id] !== undefined ? `${SECTIONS[progreso[p.id]].title} · ` : ""}<a href="${BASE}/HistoriaClinica.aspx?pac=${p.id}">historia</a>
    <form method="post" action="/tester/borrar" class="inline"><input type="hidden" name="id" value="${p.id}"><button>Borrar</button></form></td></tr>`).join("");
  return page("Panel del tester", `
    <p>Pacientes que «existen» en SOM. Agrega aquí a tu paciente de prueba de Cronos con el mismo nombre y fecha para probar cada rama.</p>
    <ul><li><b>monedero</b>: tarjeta sin avisos → ConsultaMedica directo.</li><li><b>permitir</b>: «Es necesario registrar…» + «Permitir sin MDA».</li><li><b>forzado</b>: solo «Es necesario registrar…».</li><li>Paciente que no esté en esta lista = paciente nuevo.</li></ul>
    <table class="grid"><tr><th>#</th><th>Paciente</th><th>Nacimiento</th><th>Origen</th><th>Consultas</th><th>Estado</th><th></th></tr>${filas}</table>
    <h3>Monedero del Ahorro</h3>
    <form method="post" action="/tester/monedero" class="inline">Al capturar un monedero en Identificación, SOM responde:
      <select name="respuesta" onchange="this.form.submit()">${["valido", "rechazado"].map((r) => `<option value="${r}" ${r === respuestaMonedero ? "selected" : ""}>${r === "valido" ? "Monedero válido" : "Rechazado (no corresponde al paciente)"}</option>`).join("")}</select></form>
    <form method="post" action="/tester/monedero" class="inline"> · Validación:
      <select name="modo" onchange="this.form.submit()">${["cliente", "postback"].map((m) => `<option value="${m}" ${m === modoMonedero ? "selected" : ""}>${m === "cliente" ? "modal sin recargar" : "postback (recarga la página)"}</option>`).join("")}</select></form>
    <h3>Antecedentes</h3>
    <form method="post" action="/tester/antecedentes">Al abrir una consulta existente, comenzar en:
      <select name="modo" onchange="this.form.submit()"><option value="app" ${modoAntecedentes === "app" ? "selected" : ""}>Antecedentes</option><option value="consulta" ${modoAntecedentes === "consulta" ? "selected" : ""}>Consulta</option></select></form>
    <h3>Agregar paciente</h3>
    <form method="post" action="/tester/paciente"><input name="nombre" placeholder="Nombre(s)" required> <input name="apPaterno" placeholder="Apellido paterno" required> <input name="apMaterno" placeholder="Apellido materno"> <input name="fechaNac" type="date" required>
      <select name="estado"><option>monedero</option><option>permitir</option><option>forzado</option></select> <button>Agregar</button></form>
    <p><form method="post" action="/api/reiniciar" class="inline"><button>Reiniciar todo</button></form> · <a href="/api/estado" target="_blank">Ver datos recibidos (JSON)</a></p>`);
}

function page(title, body) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>SOM Plus · ${title}</title><style>
    body{font:13px Arial,sans-serif;margin:0;background:#eef1f4;color:#222}
    .top{background:#1f4e79;color:#fff;padding:0 12px;display:flex;align-items:center;gap:6px}.top .logo{font-weight:bold;margin-right:12px}.top .tester{margin-left:auto;color:#cde;font-size:11px}
    .dropdown{position:relative;display:inline-block}
    .dropbtn{background:#1f4e79;color:#fff;padding:10px 12px;border:none;font:bold 12px Arial;cursor:pointer}.dropbtn:hover{background:#163a5c}
    .dropdown-content{display:none;position:absolute;background:#fff;min-width:180px;box-shadow:0 8px 16px rgba(0,0,0,.25);z-index:5}
    .dropdown-content a{color:#1f4e79;padding:9px 12px;text-decoration:none;display:block;font-weight:bold}.dropdown-content a:hover{background:#e6eef6}.show{display:block}
    main{padding:12px 16px;max-width:980px}
    fieldset{background:#fff;border:1px solid #9aa;padding:10px}legend{font-weight:bold;font-size:15px}
    td{padding:3px 6px;vertical-align:top}.lbl{text-align:right;white-space:nowrap}
    .grid{border-collapse:collapse;background:#fff}.grid td,.grid th{border:1px solid #bbb}
    .checks td{padding:1px 6px}.nodata{font-weight:bold}.solo-lectura{background:#eee}.relleno{height:420px;color:#888;padding:8px}
    .acciones input{margin-right:10px}
    .tarjeta{background:#fff;border:1px solid #9ab;margin:8px 0;padding:6px 8px}.tj-nombre{font-weight:bold}.tj-opciones td{padding-right:18px}
    .mda{color:#b00;font-weight:bold}
    .overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:10}
    .overlay[hidden]{display:none}.modal{background:#fff;padding:14px 18px;border:1px solid #666;min-width:300px}
    .cal-nativo{width:1px;height:1px;border:0;padding:0;opacity:0}.fecha+input{vertical-align:middle;margin-left:4px}
    .calendario{position:absolute;z-index:100;background:#fff;border:1px solid #1f4e79;padding:4px;font:12px Arial;box-shadow:0 4px 12px rgba(0,0,0,.3)}
    .cal-encabezado{display:flex;justify-content:space-between;font-weight:bold;padding:3px}.cal-nav{cursor:pointer;padding:0 8px}
    .calendario td{text-align:center;cursor:pointer;padding:4px 6px}.calendario td:hover{background:#dde8f3}.cal-otro{color:#bbb}.cal-semana{word-spacing:12px;color:#666;padding-left:6px}
    .error{color:#a00;font-weight:bold}.ok{color:#060;font-weight:bold}.patient{margin:0 0 8px}.mensaje{display:block;margin:10px 0;color:#555}
    form.inline{display:inline}
  </style></head><body>
  <div class="top"><span class="logo">SOM Plus</span>
    <div class="dropdown"><input type="button" class="dropbtn" value="ORIENTACIÓN MEDICA" onclick="hkMenu('mnuOrientacion', event)">
      <div class="dropdown-content" id="mnuOrientacion"><a href="${BASE}/BuscarPaciente.aspx" id="lnkPaciente">PACIENTE</a><a href="#">AGENDA</a><a href="#">REPORTES</a></div></div>
    <div class="dropdown"><input type="button" class="dropbtn" value="FARMACIA" onclick="hkMenu('mnuFarmacia', event)">
      <div class="dropdown-content" id="mnuFarmacia"><a href="#">RECETAS</a><a href="#">INVENTARIO</a></div></div>
    <a class="tester" href="/tester">Panel del tester</a> <a class="tester" style="margin-left:12px" href="${BASE}/Salir.aspx" id="lnkSalir">Salir</a></div>
  <main><h1 style="font-size:17px">${title}</h1>${body}</main>
  <script>
    function hkShow(id){ document.getElementById(id).hidden = false; }
    function hkCerrar(id){ document.getElementById(id).hidden = true; }
    function hkMenu(id, e){ e.stopPropagation(); document.querySelectorAll('.dropdown-content.show').forEach(function(m){ if (m.id !== id) m.classList.remove('show'); }); document.getElementById(id).classList.toggle('show'); }
    window.addEventListener('click', function(e){ if (!e.target.matches('.dropbtn')) document.querySelectorAll('.dropdown-content.show').forEach(function(m){ m.classList.remove('show'); }); });
  </script></body></html>`;
}

/* ---------- Utilidades ---------- */

function norm(value) {
  return String(value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toUpperCase().replace(/\s+/g, " ").trim();
}

function nombreCompleto(paciente) {
  return [paciente.nombre, paciente.apPaterno, paciente.apMaterno].filter(Boolean).join(" ");
}

function fechaMx(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

function isoDe(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value ?? "").trim());
  return match ? `${match[3]}-${match[2]}-${match[1]}` : "";
}

function edad(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const hoy = new Date();
  let anios = hoy.getFullYear() - y;
  if (hoy.getMonth() + 1 < m || (hoy.getMonth() + 1 === m && hoy.getDate() < d)) anios -= 1;
  return anios;
}

function escape(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
