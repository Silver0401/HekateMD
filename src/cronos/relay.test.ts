import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { CronosRequestError, describeCronosLinkError, unwrapRelayEnvelope } from "./client";
import { normalizeRelayUrl } from "./session-store";

const code = readFileSync(new URL("../../apps-script/Code.gs", import.meta.url), "utf8");

function loadRelay(backendUrl: string | null, reply: { status: number; body: string }) {
  const calls: Array<{ url: string; options: any }> = [];
  const logs: unknown[] = [];
  const context: any = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => backendUrl }) },
    UrlFetchApp: {
      fetch: (url: string, options: any) => {
        calls.push({ url, options });
        return { getResponseCode: () => reply.status, getContentText: () => reply.body };
      }
    },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (text: string) => ({ setMimeType: () => JSON.parse(text) })
    },
    Logger: { log: (...args: unknown[]) => logs.push(args) },
    console: { log: (...args: unknown[]) => logs.push(args), error: (...args: unknown[]) => logs.push(args) }
  };
  runInNewContext(code, context);
  const post = (body: unknown) => context.doPost({ postData: { contents: JSON.stringify(body) } });
  return { post, calls, logs };
}

test("el relay reenvía solo acciones permitidas a rutas fijas de Cronos", () => {
  const relay = loadRelay("https://cronos.example/", { status: 200, body: "[]" });
  assert.deepEqual(relay.post({ action: "list", token: "tok" }), { ok: true, status: 200, data: [] });
  relay.post({ action: "detail", token: "tok", id: "507f1f77bcf86cd799439011" });
  relay.post({ action: "redeem", code: "echomd01", name: "PC" });
  assert.deepEqual(relay.calls.map((call) => [call.options.method, call.url]), [
    ["get", "https://cronos.example/hekate-data"],
    ["get", "https://cronos.example/hekate-data/507f1f77bcf86cd799439011"],
    ["post", "https://cronos.example/hekate-devices"]
  ]);
  assert.equal(relay.calls[0]!.options.headers["x-hekate-token"], "tok");
  assert.equal(relay.calls[2]!.options.headers["x-hekate-token"], undefined);
  assert.deepEqual(JSON.parse(relay.calls[2]!.options.payload), { action: "redeem", code: "ECHOMD01", name: "PC" });

  assert.equal(relay.post({ action: "detail", token: "tok", id: "../users" }).status, 400);
  assert.equal(relay.post({ action: "remove", token: "tok" }).status, 400);
  assert.equal(relay.post({ action: "list" }).status, 401);
  assert.equal(relay.calls.length, 3);
  assert.equal(relay.logs.length, 0);
});

test("el relay traduce errores de Cronos y exige backend https", () => {
  const denied = loadRelay("https://cronos.example", { status: 401, body: '{"message":"Token vencido"}' });
  assert.deepEqual(denied.post({ action: "list", token: "tok" }), { ok: false, status: 401, message: "Token vencido" });
  const insecure = loadRelay("http://cronos.example", { status: 200, body: "[]" });
  assert.equal(insecure.post({ action: "list", token: "tok" }).status, 500);
  assert.equal(insecure.calls.length, 0);
});

test("la extensión valida la URL del relay y desenvuelve su respuesta", () => {
  assert.equal(normalizeRelayUrl(" https://script.google.com/macros/s/AKfy-cb_1/exec "), "https://script.google.com/macros/s/AKfy-cb_1/exec");
  assert.throws(() => normalizeRelayUrl("https://evil.example/macros/s/x/exec"));
  assert.throws(() => normalizeRelayUrl("https://script.google.com/macros/s/x/dev"));
  assert.deepEqual(unwrapRelayEnvelope({ ok: true, status: 200, data: [1] }), [1]);
  assert.throws(() => unwrapRelayEnvelope({ ok: false, status: 401, message: "No" }), (error: unknown) =>
    error instanceof CronosRequestError && error.status === 401 && error.message === "No");
  assert.throws(() => unwrapRelayEnvelope("<html>"), CronosRequestError);
});

test("la extensión explica si el backend no tiene las rutas de vinculación", () => {
  const error = describeCronosLinkError(new CronosRequestError("Path not found", 404), "production", false);
  assert.equal(error.status, 404);
  assert.match(error.message, /Cronos producción/);
  assert.match(error.message, /mismo entorno donde generaste el código/);

  const unavailable = describeCronosLinkError(new TypeError("Failed to fetch"), "development", true);
  assert.equal(unavailable.status, 0);
  assert.match(unavailable.message, /No se pudo conectar/);
});
