import assert from "node:assert/strict";
import { test } from "node:test";
import { ReplayAborted, ReplayCoordinator, replayRunControl } from "./run-control";

test("abortar hace fallar assertRunning y abortar dos veces es seguro", () => {
  replayRunControl.start();
  replayRunControl.abort();
  replayRunControl.abort();
  assert.throws(() => replayRunControl.assertRunning(), ReplayAborted);
});

test("una ejecución nueva limpia el aborto anterior", () => {
  replayRunControl.start();
  replayRunControl.abort();
  replayRunControl.start();
  assert.doesNotThrow(() => replayRunControl.assertRunning());
});

test("la suscripción se dispara al abortar", () => {
  replayRunControl.start();
  let called = 0;
  replayRunControl.subscribe(() => { called += 1; });
  replayRunControl.abort();
  assert.equal(called, 1);
});

test("dos llamadas concurrentes ejecutan la tarea una sola vez", async () => {
  const coordinator = new ReplayCoordinator<number>();
  let calls = 0;
  const task = async () => { calls += 1; return 7; };
  const first = coordinator.run(task, 0);
  const second = coordinator.run(task, 0);
  assert.strictEqual(first, second);
  assert.equal(await Promise.all([first, second]).then(([a]) => a), 7);
  assert.equal(calls, 1);
});

test("tras abortar, la nueva tarea espera a que termine la anterior", async () => {
  const coordinator = new ReplayCoordinator<number>();
  let release!: () => void;
  let calls = 0;
  const first = coordinator.run(() => new Promise<number>((resolve) => { calls += 1; release = () => resolve(1); }), 0);
  coordinator.abort();
  const second = coordinator.run(async () => { calls += 1; return 2; }, 0);
  let settled = false;
  void second.then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);
  release();
  assert.equal(await first, 1);
  assert.equal(await second, 2);
  assert.equal(calls, 2);
});

test("abortar mientras espera impide arrancar la nueva tarea", async () => {
  const coordinator = new ReplayCoordinator<number>();
  let release!: () => void;
  let calls = 0;
  coordinator.run(() => new Promise<number>((resolve) => { calls += 1; release = () => resolve(1); }), 0);
  coordinator.abort();
  const second = coordinator.run(async () => { calls += 1; return 2; }, 0);
  coordinator.abort();
  release();
  assert.equal(await second, 0);
  assert.equal(calls, 1);
});

test("una suscripción posterior a un aborto también se dispara", async () => {
  replayRunControl.start();
  replayRunControl.abort();
  let called = 0;
  replayRunControl.subscribe(() => { called += 1; });
  await Promise.resolve();
  assert.equal(called, 1);
});
