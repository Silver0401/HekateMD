import assert from "node:assert/strict";
import test from "node:test";
import { connectorMatchesUrl } from "./learned-store";

test("hace matching por host y ruta normalizada", () => {
  const connector = { host: "10.0.0.8:8080", path: "/expediente/nuevo/" };
  assert.equal(connectorMatchesUrl(connector, new URL("http://10.0.0.8:8080/expediente/nuevo")), true);
  assert.equal(connectorMatchesUrl(connector, new URL("http://10.0.0.9:8080/expediente/nuevo")), false);
  assert.equal(connectorMatchesUrl(connector, new URL("http://10.0.0.8:8080/expediente/editar")), false);
});
