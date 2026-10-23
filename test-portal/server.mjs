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
  phone: "5550001122"
};

const backend = createServer(async (request, response) => {
  const pathname = new URL(request.url ?? "/", `http://${request.headers.host}`).pathname;
  response.setHeader("Access-Control-Allow-Origin", request.headers.origin ?? "*");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type, x-hekate-token");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  if (request.method === "OPTIONS") return response.writeHead(204).end();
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

createServer(async (request, response) => {
  const pathname = new URL(request.url ?? "/", `http://${request.headers.host}`).pathname;
  const relative = pathname === "/iframe.html" || pathname === "/app.js" || pathname === "/styles.css"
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
}).listen(port, "127.0.0.1", () => {
  console.info(`Portal mock disponible en http://localhost:${port}/portal/patient`);
});

backend.listen(3030, "127.0.0.1", () => {
  console.info("Backend Cronos ficticio disponible en http://localhost:3030");
});
