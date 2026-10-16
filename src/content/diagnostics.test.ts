import assert from "node:assert/strict";
import test from "node:test";
import { captureFormStructure } from "./diagnostics";

test("el diagnóstico conserva solo la estructura de los campos", () => {
  const input = { tagName: "INPUT", id: "patient-name", getAttribute: (name: string) => name === "name" ? "givenName" : null } as unknown as Element;
  const document = { querySelectorAll: (selector: string) => selector === "input, select, textarea" ? [input] : [] } as unknown as Document;

  assert.deepEqual(captureFormStructure(document, "https://portal.example/form").fields, [
    { tag: "input", type: "text", id: "patient-name", name: "givenName", frame: null }
  ]);
});
