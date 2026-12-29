import assert from "node:assert/strict";
import test from "node:test";
import { decideSkipTo } from "./skip-to";

test("decide antecedentes, salto o espera y prioriza el paso propio", () => {
  assert.equal(decideSkipTo(true, false), "step");
  assert.equal(decideSkipTo(false, true), "skip");
  assert.equal(decideSkipTo(false, false), "wait");
  assert.equal(decideSkipTo(true, true), "step");
});
