import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createApp } from "../src/app.js";
import { ApiError } from "../src/lib/api-error.js";
import {
  attachRealtimeRooms,
  collectionCreatedPayload,
  emitRealtime
} from "../src/services/realtime.js";

async function withServer(app, callback) {
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    return await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("socket clients join only the global run and notification rooms", () => {
  let connectionHandler;
  const io = {
    on: (event, handler) => {
      assert.equal(event, "connection");
      connectionHandler = handler;
    }
  };
  const rooms = [];
  attachRealtimeRooms(io);
  connectionHandler({
    id: "socket-1",
    join: (room) => rooms.push(room)
  });
  assert.deepEqual(rooms, ["runs", "notifications"]);
});

test("hotspot event targets runs and notifications; run events target runs", () => {
  const emitted = [];
  const io = {
    to: (rooms) => ({
      emit: (event, payload) => emitted.push({ rooms, event, payload })
    })
  };
  assert.equal(emitRealtime(io, "hotspot:new", { notificationId: "n1", item: { id: "i1" } }), true);
  assert.equal(emitRealtime(io, "collection:started", { runId: "r1" }), true);
  assert.deepEqual(emitted, [
    { rooms: ["runs", "notifications"], event: "hotspot:new", payload: { notificationId: "n1", item: { id: "i1" } } },
    { rooms: ["runs"], event: "collection:started", payload: { runId: "r1" } }
  ]);
  assert.equal(emitRealtime(io, "notification:new", {}), false);
});

test("manual run creation emits only after persistence and rejects triggerType in the request", async () => {
  const order = [];
  const run = {
    id: "run-1",
    status: "queued",
    triggerType: "manual",
    createdAt: new Date("2026-12-19T10:00:00Z")
  };
  let createdPayload;
  const app = createApp({}, {
    createRun: async (_prisma, keywordIds) => {
      order.push("persist");
      assert.equal(keywordIds, undefined);
      return run;
    },
    emit: (event, payload) => {
      order.push("emit");
      assert.equal(event, "collection:created");
      assert.equal(payload.triggerType, "manual");
      createdPayload = payload;
    },
    launch: () => order.push("launch")
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/collection-runs`, { method: "POST" });
    assert.equal(response.status, 202);
    assert.deepEqual(order, ["persist", "emit", "launch"]);
    assert.deepEqual(createdPayload, collectionCreatedPayload(run));

    const rejected = await fetch(`${baseUrl}/api/collection-runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ triggerType: "cron" })
    });
    assert.equal(rejected.status, 400);
    assert.equal(order.length, 3);
  });
});

test("manual run creation failures do not broadcast", async () => {
  let emissions = 0;
  const app = createApp({}, {
    createRun: async () => {
      throw new ApiError(400, "NO_ENABLED_KEYWORDS", "No enabled keyword.");
    },
    emit: () => { emissions += 1; },
    launch: () => { emissions += 1; }
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/collection-runs`, { method: "POST" });
    assert.equal(response.status, 400);
    assert.equal(emissions, 0);
  });
});
