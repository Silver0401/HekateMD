import assert from "node:assert/strict";
import test from "node:test";
import { parseRouterRequest } from "./protocol";

test("acepta el contrato mínimo y rechaza versiones desconocidas", () => {
  const request = {
    version: 1,
    requestId: "prueba-123456",
    app: "temis",
    action: "fill-form",
    target: "demo-patient-form",
    payload: {}
  };

  assert.equal(parseRouterRequest(request).ok, true);
  assert.equal(parseRouterRequest({ ...request, version: 2 }).ok, false);
});
