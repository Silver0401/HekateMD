import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.PORT || 3000);
const types = { ".css": "text/css", ".html": "text/html", ".js": "text/javascript" };

const mockPatient = {
  id: "507f1f77bcf86cd799439011",
  luid: "MOCK-001",
  fullName: "Ada Prueba Local",
  names: "Ada",
  middleName: "Prueba",
  lastName: "Local",
  birthDate: "1990-01-01",
  sex: "Femenino",
  curp: "MOCK900101MNLCCC01",
  phone: "5550001122",
  hospitalIds: { cardId: "4000123456789", bedNum: "", fileId: "" }
};

const relayResponses = new Map();

function readBody(request) {
  return new Promise((resolve) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => resolve(body));
  });
}

async function relay(message) {
  const base = "http://127.0.0.1:3030";
  const target = message.action === "redeem"
    ? fetch(`${base}/hekate-devices`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "redeem", code: message.code, name: message.name })
    })
    : message.action === "list" || message.action === "detail"
      ? fetch(`${base}/hekate-data${message.action === "detail" ? `/${encodeURIComponent(message.id)}` : ""}`, {
        headers: { "x-hekate-token": message.token ?? "" }
      })
      : null;
  if (!target) return { ok: false, status: 400, message: "Acción no permitida." };
  const response = await target;
  const body = await response.json().catch(() => null);
  return response.ok
    ? { ok: true, status: response.status, data: body }
    : { ok: false, status: response.status, message: body?.message ?? "Cronos no respondió correctamente." };
}

const backend = createServer(async (request, response) => {
  const pathname = new URL(request.url ?? "/", `http://${request.headers.host}`).pathname;
  response.setHeader("Access-Control-Allow-Origin", request.headers.origin ?? "*");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type, x-hekate-token");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  if (request.method === "OPTIONS") return response.writeHead(204).end();

  // Relay ficticio con el contrato de Apps Script: POST /exec → 302 → GET de la respuesta.
  if (request.method === "POST" && /^\/macros\/s\/[\w-]+\/exec$/.test(pathname)) {
    const key = String(relayResponses.size + 1);
    relayResponses.set(key, await relay(JSON.parse(await readBody(request) || "{}")));
    return response.writeHead(302, { Location: `/macros/echo?key=${key}` }).end();
  }
  if (request.method === "GET" && pathname === "/macros/echo") {
    const key = new URL(request.url ?? "/", "http://localhost").searchParams.get("key");
    const envelope = relayResponses.get(key);
    relayResponses.delete(key);
    return response.end(JSON.stringify(envelope ?? { ok: false, status: 404, message: "Not found" }));
  }
  if (request.method === "POST" && pathname === "/hekate-devices") {
    let body = "";
    for await (const chunk of request) body += chunk;
    const data = JSON.parse(body || "{}");
    if (data.code !== "HEKATE01") return response.writeHead(401).end(JSON.stringify({ message: "El código es inválido o expiró" }));
    return response.end(JSON.stringify({ token: "mock-device-token", deviceId: "mock-device", expiresAt: Date.now() + 3_600_000 }));
  }
  if (request.headers["x-hekate-token"] !== "mock-device-token") {
    return response.writeHead(401).end(JSON.stringify({ message: "El dispositivo expiró o fue revocado" }));
  }
  if (request.method === "GET" && pathname === "/hekate-data") return response.end(JSON.stringify([mockPatient]));
  if (request.method === "GET" && pathname === `/hekate-data/${mockPatient.id}`) {
    return response.end(JSON.stringify({
      patient: mockPatient,
      doctor: { name: "Dra. Prueba", cedula: "12345678", institute: "Consultorio mock" },
      latestNote: {
        id: "507f1f77bcf86cd799439012",
        text: "Evolución ficticia para prueba local.",
        diagnoses: [{ name: "Seguimiento", cie: "Z09" }],
        authoredAt: "2026-10-21T12:00:00.000Z"
      },
      prescriptions: [{
        id: "507f1f77bcf86cd799439013",
        prescribedAt: "2026-10-21T12:00:00.000Z",
        medications: [{ name: "Medicamento ficticio", presentation: "Tableta", dosage: "Una cada 24 horas", course: "Por 3 días" }]
      }]
    }));
  }
  response.writeHead(404).end(JSON.stringify({ message: "Not found" }));
});


// Portal estilo ASP.NET WebForms (SOM_Plus): tablas, postback real y Guardar por sección.
const legacyState = { saves: 0, datos: null, nota: null };
const legacyShell = (title, body) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${title}</title><script>function __doPostBack(t){document.getElementById("__EVENTTARGET").value=t;document.forms[0].submit();}</script></head><body><table width="100%"><tr><td><h1>${title}</h1></td></tr><tr><td>${body}</td></tr></table></body></html>`;
const legacyPages = {
  "/legacy/datos.aspx": () => legacyShell("SOM Plus · Datos del paciente", `<form method="post" action="/legacy/datos.aspx" id="aspnetForm"><input type="hidden" name="__EVENTTARGET" id="__EVENTTARGET" value=""><input type="hidden" name="__VIEWSTATE" value="mock"><table><tbody><tr><td>Nombre del paciente:</td><td><input type="text" name="ctl00$txtNombre" id="ctl00_txtNombre"></td></tr><tr><td>Sexo:</td><td><select name="ctl00$ddlSexo" id="ctl00_ddlSexo"><option value="">--</option><option value="F">Femenino</option><option value="M">Masculino</option></select></td></tr><tr><td>Fecha de nacimiento:</td><td><input type="text" name="ctl00$txtFechaNac" id="ctl00_txtFechaNac"></td></tr><tr><td colspan="2"><input type="image" name="ctl00$imgGuardar" id="ctl00_btnGuardar" alt="Guardar" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='72' height='24'%3E%3Crect width='72' height='24' rx='4' fill='%230d5266'/%3E%3C/svg%3E"></td></tr></tbody></table></form>`),
  "/legacy/nota.aspx": () => legacyShell("SOM Plus · Nota médica", `<form method="post" action="/legacy/nota.aspx" id="aspnetForm"><input type="hidden" name="__EVENTTARGET" id="__EVENTTARGET" value=""><table><tbody><tr><td>Nota de evolución:</td><td><textarea name="ctl00$txtNota" id="ctl00_txtNota" rows="6" cols="60"></textarea></td></tr><tr><td>CIE-10:</td><td><input type="text" name="ctl00$txtCie" id="ctl00_txtCie"></td></tr><tr><td colspan="2"><a id="ctl00_lnkGuardar" href="javascript:__doPostBack('ctl00$lnkGuardar')"><img alt="Guardar nota" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='72' height='24'%3E%3Crect width='72' height='24' rx='4' fill='%230d5266'/%3E%3C/svg%3E"></a></td></tr></tbody></table></form>`),
  "/legacy/fin.aspx": () => legacyShell("SOM Plus · Consulta registrada", "<p id=\"legacy-done\">Consulta registrada.</p>")
};

async function legacy(request, response, pathname) {
  if (pathname === "/legacy/state") {
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify(legacyState));
    return true;
  }
  if (pathname === "/legacy/reset" && request.method === "POST") {
    Object.assign(legacyState, { saves: 0, datos: null, nota: null });
    response.writeHead(204).end();
    return true;
  }
  if (request.method === "POST" && (pathname === "/legacy/datos.aspx" || pathname === "/legacy/nota.aspx")) {
    const fields = Object.fromEntries(new URLSearchParams(await readBody(request)));
    legacyState.saves += 1;
    if (pathname === "/legacy/datos.aspx") legacyState.datos = fields;
    else legacyState.nota = fields;
    response.writeHead(303, { Location: pathname === "/legacy/datos.aspx" ? "/legacy/nota.aspx" : "/legacy/fin.aspx" }).end();
    return true;
  }
  const page = legacyPages[pathname];
  if (!page) return false;
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  response.end(page());
  return true;
}

createServer(async (request, response) => {
  const pathname = new URL(request.url ?? "/", `http://${request.headers.host}`).pathname;
  if (pathname.startsWith("/legacy/") && await legacy(request, response, pathname)) return;
  const relative = pathname === "/iframe.html" || pathname === "/workflow-iframe.html" || pathname === "/app.js" || pathname === "/styles.css"
    ? pathname.slice(1)
    : pathname === "/emitter"
      ? "emitter.html"
      : "index.html";
  const file = join(root, relative);

  try {
    await stat(file);
    response.writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Type": `${types[extname(file)] ?? "application/octet-stream"}; charset=utf-8`
    });
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end("Not found");
  }
}).listen(port, process.env.HOST || "127.0.0.1", () => {
  console.info(`Portal mock disponible en http://localhost:${port}/portal/patient`);
});

backend.listen(3030, "127.0.0.1", () => {
  console.info("Backend Cronos ficticio disponible en http://localhost:3030");
});
