import assert from "node:assert/strict";
import test from "node:test";
import { SOURCE_NAMES } from "../src/adapters/contract.js";
import {
  collectSourceResults,
  executeQueuedCollectionRun,
  summarizeRunStatus
} from "../src/services/source-runner.js";
import { analyzeMatchedContentItems } from "../src/services/ai-analysis.js";

function uniqueError(code = "P2002") {
  const error = new Error("Unique constraint failed.");
  error.code = code;
  return error;
}

function applyData(target, data) {
  for (const [field, value] of Object.entries(data)) {
    if (value && typeof value === "object" && Number.isInteger(value.increment)) {
      target[field] = (target[field] ?? 0) + value.increment;
    } else {
      target[field] = value;
    }
  }
  return target;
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
      update: async ({ data }) => applyData(run, data)
    },
    sourceRun: {
      update: async ({ where, data }) => {
        const sourceRun = sourceRuns.find((item) => item.id === where.id);
        return applyData(sourceRun, data);
      }
    },
    contentItem: {
      create: async ({ data }) => {
        const key = `${data.source}:${data.sourceItemKey}`;
        if (items.has(key)) {
          throw uniqueError();
        }
        const item = {
          id: `item-${items.size + 1}`,
          processingStatus: "raw",
          fetchedAt: new Date(),
          ...data
        };
        items.set(key, item);
        if (data.runItems?.create?.sourceRun?.connect?.id) {
          relations.add(`${data.runItems.create.sourceRun.connect.id}:${item.id}`);
        }
        return item;
      },
      findUnique: async ({ where }) => items.get(
        `${where.source_sourceItemKey.source}:${where.source_sourceItemKey.sourceItemKey}`
      ),
      findMany: async ({ where, orderBy, take }) => [...items.values()]
        .filter((item) => item.processingStatus === where.processingStatus)
        .sort((left, right) => (
          new Date(left.fetchedAt).getTime() - new Date(right.fetchedAt).getTime()
          || left.id.localeCompare(right.id)
        ))
        .slice(0, take)
        .map(({ id, source, title, content, url, publishedAt }) => ({
          id,
          source,
          title,
          content,
          url,
          publishedAt
        })),
      count: async ({ where }) => [...items.values()]
        .filter((item) => item.processingStatus === where.processingStatus)
        .length,
      update: async ({ where, data }) => {
        const item = [...items.values()].find((candidate) => candidate.id === where.id);
        return applyData(item, data);
      }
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
  assert.equal(summarizeRunStatus(["succeeded", "empty"], { aiErrorCount: 1 }), "partial");
  assert.equal(summarizeRunStatus(["succeeded"], { remainingCount: 1 }), "partial");
  assert.equal(summarizeRunStatus(["failed", "failed", "skipped"], { aiErrorCount: 3 }), "failed");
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

test("AI failures preserve source status and write only error codes and counts to the run", async () => {
  const { prisma, run, sourceRuns, items } = createFakePrisma();
  const adapters = SOURCE_NAMES.map((source) => ({
    source,
    fetch: async () => source === "twitter"
      ? [{ title: "OpenAI headline", externalId: "ai-item" }]
      : []
  }));
  const result = await executeQueuedCollectionRun(prisma, run.id, {
    adapters,
    expandKeywords: async (_database, runKeywords) => runKeywords.map((keyword) => ({
      keywordId: keyword.keywordId,
      termSnapshot: keyword.termSnapshot,
      terms: [keyword.termSnapshot]
    })),
    processItems: async (database, newItems) => {
      for (const item of newItems) {
        await database.contentItem.update({
          where: { id: item.id },
          data: { processingStatus: "matched" }
        });
      }
      return { matchedCount: newItems.length, duplicateCount: 0, filteredCount: 0 };
    },
    analyzeItems: async () => ({
      bySource: {},
      acceptedCount: 0,
      filteredCount: 0,
      errorCounts: { AI_INSUFFICIENT_CREDITS: 1 },
      remainingCount: 2
    })
  });

  const item = [...items.values()][0];
  assert.equal(result.status, "partial");
  assert.equal(run.errorSummary, "AI_INSUFFICIENT_CREDITS:1; AI_RUN_LIMIT:2");
  assert.equal(sourceRuns.find(({ source }) => source === "twitter").status, "succeeded");
  assert.equal(item.processingStatus, "matched");
  assert.equal(run.errorSummary.includes("secret"), false);
});

test("hotspot AI counts update analyzed and accepted counters without changing source status", async () => {
  const { prisma, run, sourceRuns, items } = createFakePrisma();
  const adapters = SOURCE_NAMES.map((source) => ({
    source,
    fetch: async () => source === "twitter" ? [{ title: "OpenAI headline" }] : []
  }));
  const result = await executeQueuedCollectionRun(prisma, run.id, {
    adapters,
    expandKeywords: async (_database, runKeywords) => runKeywords.map((keyword) => ({
      keywordId: keyword.keywordId,
      termSnapshot: keyword.termSnapshot,
      terms: [keyword.termSnapshot]
    })),
    processItems: async (database, newItems) => {
      for (const item of newItems) {
        await database.contentItem.update({
          where: { id: item.id },
          data: { processingStatus: "matched" }
        });
      }
      return { matchedCount: newItems.length, duplicateCount: 0, filteredCount: 0 };
    },
    analyzeItems: async () => {
      const item = [...items.values()][0];
      item.processingStatus = "hotspot";
      return {
        bySource: { twitter: { analyzedCount: 1, acceptedCount: 1 } },
        acceptedCount: 1,
        filteredCount: 0,
        errorCounts: {},
        remainingCount: 0
      };
    }
  });

  const twitter = sourceRuns.find(({ source }) => source === "twitter");
  assert.equal(result.status, "succeeded");
  assert.equal(run.acceptedCount, 1);
  assert.equal(twitter.status, "succeeded");
  assert.equal(twitter.analyzedCount, 1);
  assert.equal(twitter.acceptedCount, 1);
});

test("notification persistence failure does not alter hotspot or collection terminal status", async () => {
  const { prisma, run, sourceRuns, items } = createFakePrisma();
  const adapters = SOURCE_NAMES.map((source) => ({
    source,
    fetch: async () => source === "twitter" ? [{ title: "OpenAI headline" }] : []
  }));
  const errors = [];
  prisma.notification = {
    create: async () => {
      throw new Error("notification table unavailable");
    }
  };

  const result = await executeQueuedCollectionRun(prisma, run.id, {
    adapters,
    expandKeywords: async (_database, runKeywords) => runKeywords.map((keyword) => ({
      keywordId: keyword.keywordId,
      termSnapshot: keyword.termSnapshot,
      terms: [keyword.termSnapshot]
    })),
    processItems: async (database, newItems) => {
      for (const item of newItems) {
        await database.contentItem.update({
          where: { id: item.id },
          data: { processingStatus: "matched" }
        });
      }
      return { matchedCount: newItems.length, duplicateCount: 0, filteredCount: 0 };
    },
    analyzeItems: (database, options) => analyzeMatchedContentItems(database, {
      ...options,
      apiKey: "test-secret",
      fetchImpl: async () => new Response(JSON.stringify({
        choices: [{
          message: {
            content: JSON.stringify({
              isAuthentic: true,
              relevanceScore: 80,
              importance: "high",
              summaryZh: "摘要",
              reason: "相关"
            })
          }
        }]
      }), { status: 200 }),
      logger: { error: (...args) => errors.push(args) }
    })
  });

  const item = [...items.values()][0];
  assert.equal(item.processingStatus, "hotspot");
  assert.equal(result.acceptedCount, 1);
  assert.equal(result.status, "succeeded");
  assert.equal(run.status, "succeeded");
  assert.equal(sourceRuns.find(({ source }) => source === "twitter").acceptedCount, 1);
  assert.equal(errors.length, 1);
});

test("run and source realtime events follow their persisted state transitions", async () => {
  const { prisma, run, sourceRuns } = createFakePrisma();
  const events = [];
  const adapters = SOURCE_NAMES.map((source) => ({
    source,
    fetch: async () => []
  }));

  await executeQueuedCollectionRun(prisma, run.id, {
    adapters,
    expandKeywords: async (_database, runKeywords) => runKeywords.map((keyword) => ({
      keywordId: keyword.keywordId,
      termSnapshot: keyword.termSnapshot,
      terms: [keyword.termSnapshot]
    })),
    emit: (event, payload) => {
      if (event === "collection:started") {
        assert.equal(run.status, "running");
      }
      if (event === "collection:source-updated") {
        const source = sourceRuns.find((entry) => entry.source === payload.source);
        assert.equal(source.status, payload.status);
      }
      if (event === "collection:completed") {
        assert.equal(run.status, payload.status);
      }
      events.push({ event, payload });
    }
  });

  assert.equal(events[0].event, "collection:started");
  assert.equal(events.filter(({ event }) => event === "collection:source-updated").length, SOURCE_NAMES.length * 2);
  assert.equal(events.at(-1).event, "collection:completed");
  assert.equal(events.at(-1).payload.status, "succeeded");
});
