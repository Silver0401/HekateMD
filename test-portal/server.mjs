import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.PORT || 3000);
const types = { ".css": "text/css", ".html": "text/html", ".js": "text/javascript" };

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
