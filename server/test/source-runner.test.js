import assert from "node:assert/strict";
import test from "node:test";
import { SOURCE_NAMES } from "../src/adapters/contract.js";
import {
  collectSourceResults,
  executeQueuedCollectionRun,
  summarizeRunStatus
} from "../src/services/source-runner.js";

function uniqueError(code = "P2002") {
  const error = new Error("Unique constraint failed.");
  error.code = code;
  return error;
}

function createFakePrisma() {
  const items = new Map();
  const relations = new Set();
  const sourceRuns = SOURCE_NAMES.map((source) => ({
    id: `${source}-run`,
    runId: "run-1",
    source,
    status: "pending"
  }));
  const run = {
    id: "run-1",
    status: "queued",
    startedAt: new Date("2026-12-19T00:00:00Z"),
    keywords: [{
      keywordId: "keyword-1",
      termSnapshot: "snapshot keyword",
      expansionEnabledSnapshot: false,
      expansionCacheTtlHoursSnapshot: 168,
      keyword: {
        term: "snapshot keyword",
        expansionEnabled: false,
        expansionCacheTtlHours: 168
      }
    }],
    sources: sourceRuns
  };
  const prisma = {
    collectionRun: {
      updateMany: async ({ where, data }) => {
        if (run.id !== where.id || run.status !== where.status) {
          return { count: 0 };
        }
        Object.assign(run, data);
        return { count: 1 };
      },
      findUnique: async () => run,
      update: async ({ data }) => Object.assign(run, data)
    },
    sourceRun: {
      update: async ({ where, data }) => {
        const sourceRun = sourceRuns.find((item) => item.id === where.id);
        Object.assign(sourceRun, data);
        return sourceRun;
      }
    },
    contentItem: {
      create: async ({ data }) => {
        const key = `${data.source}:${data.sourceItemKey}`;
        if (items.has(key)) {
          throw uniqueError();
        }
        const item = { id: `item-${items.size + 1}`, ...data };
        items.set(key, item);
        if (data.runItems?.create?.sourceRun?.connect?.id) {
          relations.add(`${data.runItems.create.sourceRun.connect.id}:${item.id}`);
        }
        return item;
      },
      findUnique: async ({ where }) => items.get(
        `${where.source_sourceItemKey.source}:${where.source_sourceItemKey.sourceItemKey}`
      )
    },
    sourceRunItem: {
      create: async ({ data }) => {
        const key = `${data.sourceRunId}:${data.contentItemId}`;
        if (relations.has(key)) {
          throw uniqueError();
        }
        relations.add(key);
        return data;
      }
    }
  };

  return { prisma, run, sourceRuns, items };
}

test("source results run independently and enforce the item limit", async () => {
  const results = await collectSourceResults({
    keywords: ["snapshot keyword"],
    timeoutMs: 100,
    maxItems: 1,
    adapters: [
      { source: "twitter", fetch: async ({ keywords }) => {
        assert.deepEqual(keywords, ["snapshot keyword"]);
        return [{ title: "first" }, { title: "truncated" }];
      } },
      { source: "bing", fetch: async () => [] },
      { source: "hackernews", fetch: async () => { throw Object.assign(new Error("blocked"), { status: "skipped" }); } },
      { source: "baidu", fetch: async () => { throw new Error("unavailable"); } }
    ]
  });

  assert.deepEqual(results.map(({ status }) => status), ["succeeded", "empty", "skipped", "failed"]);
  assert.equal(results[0].items.length, 1);
  assert.equal(results[0].fetchedCount, 2);
});

test("source timeout is isolated as a failed source", async () => {
  const results = await collectSourceResults({
    keywords: [],
    timeoutMs: 5,
    maxItems: 10,
    adapters: [{
      source: "bing",
      fetch: ({ signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      })
    }]
  });

  assert.equal(results[0].status, "failed");
  assert.equal(results[0].errorCode, "SOURCE_TIMEOUT");
});

test("run status excludes skipped sources when calculating failures", () => {
  assert.equal(summarizeRunStatus(["failed", "failed", "skipped"]), "failed");
  assert.equal(summarizeRunStatus(["failed", "empty", "skipped"]), "partial");
  assert.equal(summarizeRunStatus(["succeeded", "empty", "skipped"]), "succeeded");
  assert.equal(summarizeRunStatus(["skipped", "skipped"]), "succeeded");
  assert.throws(() => summarizeRunStatus([]), /terminal source statuses/);
  assert.throws(() => summarizeRunStatus(["running"]), /terminal source statuses/);
});

test("queued execution uses the keyword snapshot and counts idempotent conflicts", async () => {
  const { prisma, run, sourceRuns, items } = createFakePrisma();
  const adapters = SOURCE_NAMES.map((source) => ({
    source,
    fetch: async ({ keywords }) => {
      assert.deepEqual(keywords, ["snapshot keyword", "expanded snapshot keyword"]);
      if (source === "twitter") {
        return [
          { title: "same item", externalId: "same-id" },
          { title: "same item duplicate", externalId: "same-id" }
        ];
      }
      if (source === "bing") {
        throw Object.assign(new Error("no credentials"), { status: "skipped", code: "MISSING_API_KEY" });
      }
      if (source === "hackernews") {
        throw new Error("upstream unavailable");
      }
      return [];
    }
  }));
  let processingContextLoads = 0;

  const result = await executeQueuedCollectionRun(prisma, run.id, {
    adapters,
    timeoutMs: 100,
    maxItems: 10,
    expandKeywords: async (_database, runKeywords) => runKeywords.map((keyword) => ({
      keywordId: keyword.keywordId,
      termSnapshot: keyword.termSnapshot,
      terms: [keyword.termSnapshot, "expanded snapshot keyword"]
    })),
    createProcessingContext: async () => {
      processingContextLoads += 1;
      return { simHashCandidates: [] };
    },
    processItems: async () => ({
      matchedCount: 0,
      duplicateCount: 0,
      filteredCount: 0
    })
  });

  assert.equal(result.status, "partial");
  assert.equal(result.candidateCount, 1);
  assert.equal(items.size, 1);
  assert.equal(run.status, "partial");
  assert.equal(sourceRuns.find(({ source }) => source === "twitter").duplicateCount, 1);
  assert.equal(sourceRuns.find(({ source }) => source === "bing").status, "skipped");
  assert.equal(sourceRuns.find(({ source }) => source === "hackernews").status, "failed");
  assert.equal(processingContextLoads, 1);
});
