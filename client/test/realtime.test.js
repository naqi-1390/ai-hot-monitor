import assert from "node:assert/strict";
import test from "node:test";
import { viewExistingCollectionRuns } from "../src/lib/collection-run-navigation.js";
import {
  bindRealtimeSocket,
  isEventForRun,
  shouldPollRunDetail,
  shouldPollRunList
} from "../src/lib/realtime.js";

class FakeSocket {
  connected = false;
  listeners = new Map();

  on(event, listener) {
    const listeners = this.listeners.get(event) ?? new Set();
    listeners.add(listener);
    this.listeners.set(event, listeners);
  }

  off(event, listener) {
    this.listeners.get(event)?.delete(listener);
  }

  trigger(event) {
    for (const listener of this.listeners.get(event) ?? []) {
      listener();
    }
  }
}

test("socket connection suspends polling, disconnect restores fallback, reconnect requests a resync", () => {
  const socket = new FakeSocket();
  const transitions = [];
  let resyncs = 0;
  const unbind = bindRealtimeSocket(socket, {
    onConnect: () => {
      transitions.push(true);
      resyncs += 1;
    },
    onDisconnect: () => transitions.push(false)
  });

  assert.equal(shouldPollRunList(false), true);
  assert.equal(shouldPollRunDetail(false, "running"), true);
  assert.equal(shouldPollRunDetail(false, "succeeded"), false);
  socket.connected = true;
  socket.trigger("connect");
  assert.equal(shouldPollRunList(true), false);
  assert.equal(shouldPollRunDetail(true, "running"), false);
  socket.connected = false;
  socket.trigger("disconnect");
  assert.equal(shouldPollRunList(false), true);
  socket.connected = true;
  socket.trigger("connect");

  assert.deepEqual(transitions, [true, false, true]);
  assert.equal(resyncs, 2);
  unbind();
  assert.equal(socket.listeners.get("connect").size, 0);
  assert.equal(socket.listeners.get("disconnect").size, 0);
});

test("run events are filtered by runId", () => {
  assert.equal(isEventForRun({ runId: "run-1" }, "run-1"), true);
  assert.equal(isEventForRun({ runId: "run-2" }, "run-1"), false);
});

test("viewing the active collection list closes the dialog and refreshes even on the same route", () => {
  const calls = [];
  viewExistingCollectionRuns({
    closeForm: () => calls.push("close"),
    refresh: () => calls.push("refresh"),
    navigate: (path) => calls.push(path)
  });
  assert.deepEqual(calls, ["close", "refresh", "#/collection-runs"]);
});
