import assert from "node:assert/strict";
import test from "node:test";
import { request, ApiRequestError } from "../src/api/request.js";
import { formatDateTime, safeExternalUrl, sourceLabel, statusLabel } from "../src/lib/presentation.js";
import { hotItemsQuery, parseHotFilters, serializeQuery } from "../src/lib/query.js";
import { hasActiveRuns, isRunActive, POLL_INTERVAL_MS, shouldRetryPolling } from "../src/lib/polling.js";
import { hotDetailHash, parseRoute } from "../src/lib/router.js";

test("query serialization omits empty values and preserves false and zero", () => {
  assert.equal(
    serializeQuery({ q: "  AI  ", source: "", absent: undefined, disabled: false, page: 0 }),
    "q=AI&disabled=false&page=0"
  );
});

test("hot-list filters round-trip through hash query state", () => {
  const filters = parseHotFilters(new URLSearchParams(
    "page=3&pageSize=50&q=OpenAI&source=bing&importance=urgent&sort=importance&direction=asc"
  ));
  assert.deepEqual(filters, {
    page: 3,
    pageSize: 50,
    q: "OpenAI",
    source: "bing",
    importance: "urgent",
    sort: "importance",
    direction: "asc"
  });
  assert.equal(hotItemsQuery(filters), "page=3&pageSize=50&q=OpenAI&source=bing&importance=urgent&sort=importance&direction=asc");
});

test("hot detail route retains list query for the return action", () => {
  const returnTo = "/hot/items?page=2&pageSize=10&q=AI";
  const route = parseRoute(hotDetailHash("item 1", returnTo));
  assert.equal(route.page, "hot-item-detail");
  assert.equal(route.id, "item 1");
  assert.equal(route.returnTo, returnTo);
});

test("presentation helpers map labels, reject unsafe links, and format in Shanghai time", () => {
  assert.equal(sourceLabel("bilibili"), "哔哩哔哩");
  assert.equal(statusLabel("partial"), "部分完成");
  assert.equal(safeExternalUrl("javascript:alert(1)"), null);
  assert.equal(safeExternalUrl("https://example.test/a"), "https://example.test/a");
  assert.equal(safeExternalUrl("mailto:a@example.test"), null);
  assert.match(formatDateTime("2026-12-19T00:00:00.000Z"), /2026/);
});

test("run polling is limited to active states and three consecutive failures", () => {
  assert.equal(POLL_INTERVAL_MS, 5000);
  assert.equal(isRunActive("queued"), true);
  assert.equal(isRunActive("running"), true);
  assert.equal(isRunActive("succeeded"), false);
  assert.equal(hasActiveRuns([{ status: "failed" }, { status: "running" }]), true);
  assert.equal(shouldRetryPolling(2), true);
  assert.equal(shouldRetryPolling(3), false);
});

test("request preserves list metadata and sends JSON without exposing environment values", async () => {
  let observed;
  const result = await request("/api/example", {
    method: "POST",
    body: { term: "AI" },
    fetchImpl: async (path, options) => {
      observed = { path, options };
      return new Response(JSON.stringify({ data: [{ id: "one" }], meta: { total: 1 } }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
  });
  assert.equal(observed.path, "/api/example");
  assert.equal(observed.options.body, "{\"term\":\"AI\"}");
  assert.equal(observed.options.headers["Content-Type"], "application/json");
  assert.equal(Object.hasOwn(observed.options, "credentials"), false);
  assert.deepEqual(result, { data: [{ id: "one" }], meta: { total: 1 } });
});

test("request exposes field validation and active-run conflict details", async (t) => {
  await t.test("400 field details", async () => {
    await assert.rejects(
      request("/api/keywords", {
        fetchImpl: async () => new Response(JSON.stringify({
          error: { code: "VALIDATION_ERROR", message: "term is required." }
        }), { status: 400 })
      }),
      (error) => error instanceof ApiRequestError
        && error.status === 400
        && error.details.field === "term"
        && error.message.includes("关键词")
    );
  });
  await t.test("409 active run", async () => {
    await assert.rejects(
      request("/api/collection-runs", {
        fetchImpl: async () => new Response(JSON.stringify({
          error: { code: "RUN_ALREADY_ACTIVE", message: "A run is already active." }
        }), { status: 409 })
      }),
      (error) => error.code === "RUN_ALREADY_ACTIVE" && error.status === 409
    );
  });
});

test("request turns connection failures into a safe network error", async () => {
  await assert.rejects(
    request("/api/health", {
      fetchImpl: async () => {
        throw new TypeError("private connection detail");
      }
    }),
    (error) => error.code === "NETWORK_ERROR"
      && !error.message.includes("private connection detail")
  );
});
