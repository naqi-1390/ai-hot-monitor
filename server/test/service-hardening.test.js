import assert from "node:assert/strict";
import test from "node:test";
import {
  createCollectionRun,
  resumeQueuedCollectionRuns
} from "../src/services/collection-runs.js";
import { createKeyword, updateKeyword } from "../src/services/keywords.js";

function createKeywordPrisma() {
  const keywords = [];
  let nextId = 1;
  const prisma = {
    $transaction: async (operation) => operation(prisma),
    keyword: {
      findMany: async ({ where }) => keywords.filter((keyword) => (
        where.deletedAt === null ? keyword.deletedAt === null : true
      )),
      findFirst: async ({ where }) => keywords.find((keyword) => (
        keyword.id === where.id && keyword.deletedAt === null
      )) ?? null,
      create: async ({ data }) => {
        const keyword = {
          id: `keyword-${nextId++}`,
          deletedAt: null,
          ...data
        };
        keywords.push(keyword);
        return keyword;
      },
      update: async ({ where, data }) => {
        const keyword = keywords.find((candidate) => candidate.id === where.id);
        Object.assign(keyword, data);
        return keyword;
      }
    },
    keywordVariant: {
      deleteMany: async () => ({ count: 0 })
    }
  };
  return { prisma, keywords };
}

test("keyword create and rename reject ASCII-case-insensitive duplicates after trimming", async () => {
  const { prisma } = createKeywordPrisma();
  const first = await createKeyword(prisma, { term: "  AI  " });
  const second = await createKeyword(prisma, { term: "Machine Learning" });

  await assert.rejects(
    createKeyword(prisma, { term: "ai" }),
    (error) => error.status === 409 && error.code === "KEYWORD_EXISTS"
  );
  await assert.rejects(
    updateKeyword(prisma, second.id, { term: " AI " }),
    (error) => error.status === 409 && error.code === "KEYWORD_EXISTS"
  );

  const renamed = await updateKeyword(prisma, first.id, { term: "ai" });
  assert.equal(renamed.term, "ai");
});

test("concurrent duplicate keyword creates are serialized", async () => {
  const { prisma, keywords } = createKeywordPrisma();
  const results = await Promise.allSettled([
    createKeyword(prisma, { term: "OpenAI" }),
    createKeyword(prisma, { term: "openai" })
  ]);

  assert.equal(keywords.length, 1);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  const rejected = results.find(({ status }) => status === "rejected");
  assert.equal(rejected.reason.code, "KEYWORD_EXISTS");
});

test("a soft-deleted keyword does not block reuse of its normalized term", async () => {
  const { prisma, keywords } = createKeywordPrisma();
  const existing = await createKeyword(prisma, { term: "AI" });
  keywords.find(({ id }) => id === existing.id).deletedAt = new Date();

  const replacement = await createKeyword(prisma, { term: " ai " });
  assert.equal(replacement.term, "ai");
});

test("new collection runs snapshot keyword expansion settings", async () => {
  let createdData;
  const transaction = {
    keyword: {
      findMany: async () => [{
        id: "keyword-1",
        term: "AI",
        expansionEnabled: false,
        expansionCacheTtlHours: 36
      }]
    },
    collectionRun: {
      findFirst: async () => null,
      create: async ({ data }) => {
        createdData = data;
        return data;
      }
    }
  };
  const prisma = {
    $transaction: async (operation) => operation(transaction)
  };

  await createCollectionRun(prisma);

  assert.equal(createdData.triggerType, "manual");
  assert.deepEqual(createdData.keywords.create, [{
    termSnapshot: "AI",
    expansionEnabledSnapshot: false,
    expansionCacheTtlHoursSnapshot: 36,
    keyword: { connect: { id: "keyword-1" } }
  }]);

  await createCollectionRun(prisma, undefined, { triggerType: "cron" });
  assert.equal(createdData.triggerType, "cron");
});

test("startup marks interrupted runs and unfinished sources failed before resuming queued runs", async () => {
  const eventOrder = [];
  const runs = [
    { id: "interrupted", status: "running" },
    { id: "queued", status: "queued" }
  ];
  const sourceRuns = [
    { runId: "interrupted", status: "succeeded" },
    { runId: "interrupted", status: "running" },
    { runId: "interrupted", status: "pending" },
    { runId: "queued", status: "pending" }
  ];
  const prisma = {
    $transaction: async (operation) => operation({
      collectionRun: {
        findMany: async ({ where }) => runs.filter((run) => run.status === where.status),
        updateMany: async ({ where, data }) => {
          eventOrder.push("mark-runs-failed");
          let count = 0;
          for (const run of runs) {
            if (where.id.in.includes(run.id) && run.status === where.status) {
              Object.assign(run, data);
              count += 1;
            }
          }
          return { count };
        }
      },
      sourceRun: {
        updateMany: async ({ where, data }) => {
          eventOrder.push("mark-sources-failed");
          let count = 0;
          for (const sourceRun of sourceRuns) {
            if (
              where.runId.in.includes(sourceRun.runId)
              && where.status.in.includes(sourceRun.status)
            ) {
              Object.assign(sourceRun, data);
              count += 1;
            }
          }
          return { count };
        }
      }
    }),
    collectionRun: {
      findMany: async ({ where }) => {
        eventOrder.push("load-queued-runs");
        return runs.filter((run) => run.status === where.status);
      }
    }
  };
  const launched = [];
  await resumeQueuedCollectionRuns(prisma, {
    launch: async (_database, runId) => {
      eventOrder.push("launch-queued");
      launched.push(runId);
    }
  });

  assert.equal(runs[0].status, "failed");
  assert.equal(runs[0].errorSummary, "RUN_INTERRUPTED:1");
  assert.equal(sourceRuns[0].status, "succeeded");
  assert.equal(sourceRuns[1].status, "failed");
  assert.equal(sourceRuns[2].status, "failed");
  assert.equal(sourceRuns[3].status, "pending");
  assert.equal(sourceRuns[1].errorCode, "RUN_INTERRUPTED");
  assert.deepEqual(launched, ["queued"]);
  assert.deepEqual(eventOrder, [
    "mark-sources-failed",
    "mark-runs-failed",
    "load-queued-runs",
    "launch-queued"
  ]);
});
