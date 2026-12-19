import assert from "node:assert/strict";
import test from "node:test";
import { runScheduledCollection, registerCollectionCron } from "../src/services/collection-cron.js";

function runError(code) {
  return Object.assign(new Error(code), { code });
}

test("disabled cron does not validate or register a schedule", () => {
  let called = false;
  const task = registerCollectionCron({
    cron: {
      validate: () => { called = true; return false; },
      schedule: () => { called = true; }
    },
    enabled: false,
    expression: "invalid"
  });
  assert.equal(task, null);
  assert.equal(called, false);
});

test("enabled cron validates and schedules the configured expression", async () => {
  let scheduled;
  const task = { stop() {} };
  const logger = { info() {}, error() {} };
  registerCollectionCron({
    cron: {
      validate: (expression) => expression === "0 */30 * * * *",
      schedule: (expression, callback) => {
        scheduled = { expression, callback };
        return task;
      }
    },
    enabled: true,
    expression: "0 */30 * * * *",
    prisma: {},
    createRun: async () => ({
      id: "run-cron",
      status: "queued",
      triggerType: "cron",
      createdAt: new Date("2026-12-19T10:00:00Z")
    }),
    launch() {},
    logger
  });
  assert.equal(scheduled.expression, "0 */30 * * * *");
  assert.deepEqual(await scheduled.callback(), { status: "started", runId: "run-cron" });
});

test("active manual or scheduled run is skipped and logged without throwing", async () => {
  const messages = [];
  const result = await runScheduledCollection({
    prisma: {},
    createRun: async () => { throw runError("RUN_ALREADY_ACTIVE"); },
    launch: () => assert.fail("must not launch"),
    logger: { info: (message) => messages.push(message), error: assert.fail }
  });
  assert.deepEqual(result, { status: "skipped", reason: "RUN_ALREADY_ACTIVE" });
  assert.deepEqual(messages, ["CRON_RUN_SKIPPED:RUN_ALREADY_ACTIVE"]);
});

test("other cron errors are logged and converted to a result, not rethrown", async () => {
  const errors = [];
  const result = await runScheduledCollection({
    prisma: {},
    createRun: async () => { throw new Error("database down"); },
    logger: { info: assert.fail, error: (...args) => errors.push(args) }
  });
  assert.deepEqual(result, { status: "failed" });
  assert.equal(errors.length, 1);
  assert.equal(errors[0][0], "CRON_RUN_FAILED");
});

test("cron uses triggerType cron and emits only after create succeeds", async () => {
  const order = [];
  const run = {
    id: "cron-1",
    status: "queued",
    triggerType: "cron",
    createdAt: new Date("2026-12-19T10:00:00Z")
  };
  const result = await runScheduledCollection({
    prisma: {},
    createRun: async (_prisma, keywordIds, options) => {
      order.push("create");
      assert.equal(keywordIds, undefined);
      assert.deepEqual(options, { triggerType: "cron" });
      return run;
    },
    emit: (event, payload) => {
      order.push("emit");
      assert.equal(event, "collection:created");
      assert.equal(payload.triggerType, "cron");
    },
    launch: (_prisma, runId, options) => {
      order.push("launch");
      assert.equal(runId, "cron-1");
      assert.equal(typeof options.emit, "function");
    }
  });
  assert.deepEqual(result, { status: "started", runId: "cron-1" });
  assert.deepEqual(order, ["create", "emit", "launch"]);
});

test("cron database failure never emits or launches", async () => {
  let emitted = false;
  const result = await runScheduledCollection({
    prisma: {},
    createRun: async () => { throw new Error("write failed"); },
    emit: () => { emitted = true; },
    launch: () => { emitted = true; },
    logger: { info() {}, error() {} }
  });
  assert.deepEqual(result, { status: "failed" });
  assert.equal(emitted, false);
});
