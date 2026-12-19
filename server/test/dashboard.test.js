import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createApp } from "../src/app.js";
import { getDashboardSummary } from "../src/services/dashboard.js";

function createDashboardPrisma({ latestRun = null } = {}) {
  const calls = { contentCounts: [], keywordCounts: [], latestRun: [] };
  const prisma = {
    contentItem: {
      count: async (args) => {
        calls.contentCounts.push(args);
        if (args.where.importance === "urgent") {
          return 2;
        }
        if (args.where.analyzedAt) {
          return 5;
        }
        return 12;
      }
    },
    keyword: {
      count: async (args) => {
        calls.keywordCounts.push(args);
        return 3;
      }
    },
    collectionRun: {
      findFirst: async (args) => {
        calls.latestRun.push(args);
        return latestRun;
      }
    }
  };
  return { prisma, calls };
}

async function withServer(prisma, callback) {
  const server = createServer(createApp(prisma));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    return await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("today 与 7d 按上海自然日使用 analyzedAt 半开区间", async () => {
  const { prisma, calls } = createDashboardPrisma();
  const now = new Date("2026-01-01T16:30:00.000Z");

  const today = await getDashboardSummary(prisma, { range: "today", now });
  const sevenDays = await getDashboardSummary(prisma, { range: "7d", now });

  assert.equal(today.totalHotItems, 12);
  assert.equal(today.todayNewItems, 5);
  assert.equal(today.urgentCount, 2);
  assert.equal(today.enabledKeywordCount, 3);
  assert.equal(today.latestRun, null);
  assert.equal(calls.contentCounts[1].where.analyzedAt.gte.toISOString(), "2026-01-01T16:00:00.000Z");
  assert.equal(calls.contentCounts[1].where.analyzedAt.lt.toISOString(), now.toISOString());
  assert.equal(calls.contentCounts[2].where.analyzedAt.gte.toISOString(), "2026-01-01T16:00:00.000Z");
  assert.equal(calls.contentCounts[4].where.analyzedAt.gte.toISOString(), "2025-12-26T16:00:00.000Z");
  assert.equal(calls.contentCounts[4].where.analyzedAt.lt.toISOString(), now.toISOString());
  assert.equal(calls.contentCounts[5].where.analyzedAt.gte.toISOString(), "2025-12-26T16:00:00.000Z");
  assert.equal(calls.contentCounts[5].where.importance, "urgent");
  assert.deepEqual(calls.keywordCounts[0].where, { enabled: true, deletedAt: null });
});

test("仪表盘返回最新任务字段和 ISO 时间", async () => {
  const latestRun = {
    id: "run-1",
    status: "partial",
    startedAt: new Date("2026-12-19T10:00:00.000Z"),
    finishedAt: new Date("2026-12-19T10:30:00.000Z"),
    candidateCount: 20,
    acceptedCount: 4,
    filteredCount: 12,
    errorSummary: "AI_TIMEOUT:2"
  };
  const { prisma, calls } = createDashboardPrisma({ latestRun });
  const result = await getDashboardSummary(prisma, { range: "7d" });

  assert.deepEqual(result.latestRun, {
    id: "run-1",
    status: "partial",
    startedAt: "2026-12-19T10:00:00.000Z",
    finishedAt: "2026-12-19T10:30:00.000Z",
    candidateCount: 20,
    acceptedCount: 4,
    filteredCount: 12,
    errorSummary: "AI_TIMEOUT:2"
  });
  assert.deepEqual(calls.latestRun[0].orderBy, [{ createdAt: "desc" }, { id: "desc" }]);
  assert.equal(calls.latestRun[0].select.analysisJson, undefined);
});

test("range 缺省为 today；非法、重复及未知查询参数返回 400", async () => {
  const { prisma, calls } = createDashboardPrisma();
  await withServer(prisma, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/dashboard/summary`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.latestRun, null);

    const sevenDayResponse = await fetch(`${baseUrl}/api/dashboard/summary?range=7d`);
    assert.equal(sevenDayResponse.status, 200);

    for (const [query, field] of [
      ["range=month", "range"],
      ["range=today&range=7d", "range"],
      ["unused=1", "unused"]
    ]) {
      const invalid = await fetch(`${baseUrl}/api/dashboard/summary?${query}`);
      const invalidBody = await invalid.json();
      assert.equal(invalid.status, 400, query);
      assert.equal(invalidBody.error.code, "VALIDATION_ERROR", query);
      assert.equal(invalidBody.error.details.field, field, query);
    }
  });

  assert.deepEqual(calls.contentCounts[0].where, { processingStatus: "hotspot" });
});
