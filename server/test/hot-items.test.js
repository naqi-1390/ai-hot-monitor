import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { listHotItems } from "../src/services/hot-items.js";
import { createApp } from "../src/app.js";

function makeItem(overrides = {}) {
  return {
    id: "hot-1",
    source: "hackernews",
    title: "OpenAI 发布新模型",
    content: "正文",
    url: "https://example.test/article",
    author: "author",
    publishedAt: new Date("2026-12-19T10:00:00.000Z"),
    fetchedAt: new Date("2026-12-19T11:00:00.000Z"),
    freshnessStatus: "within_window",
    isAuthentic: true,
    keywordMentioned: true,
    relevanceScore: 80,
    importance: "high",
    summaryZh: "摘要",
    analysisReason: "原因",
    processingStatus: "hotspot",
    analyzedAt: new Date("2026-12-19T11:30:00.000Z"),
    analysisJson: "{\"secret\":\"must not leak\"}",
    rawPayloadJson: "{\"raw\":\"must not leak\"}",
    matches: [
      { matchedTerm: "ＡＩ", matchedAt: new Date("2026-12-19T11:01:00.000Z") },
      { matchedTerm: "AI", matchedAt: new Date("2026-12-19T11:02:00.000Z") },
      { matchedTerm: "人工智能", matchedAt: new Date("2026-12-19T11:03:00.000Z") }
    ],
    ...overrides
  };
}

function createHotPrisma({
  ids = ["hot-1"],
  items = [makeItem()],
  total = ids.length,
  detailItem = null
} = {}) {
  const calls = { queries: [], findMany: [], findFirst: [] };
  const itemById = new Map(items.map((item) => [item.id, item]));
  const transaction = {
    $queryRaw: async (query) => {
      calls.queries.push(query);
      if (query.sql.includes("COUNT(*)")) {
        return [{ total }];
      }
      return ids.map((id) => ({ id }));
    },
    contentItem: {
      findMany: async (args) => {
        calls.findMany.push(args);
        return args.where.id.in
          .map((id) => itemById.get(id))
          .filter((item) => item && item.processingStatus !== "rejected");
      }
    }
  };
  const prisma = {
    $transaction: (callback) => callback(transaction),
    contentItem: {
      findFirst: async (args) => {
        calls.findFirst.push(args);
        if (detailItem?.id === args.where.id && detailItem.processingStatus === "hotspot") {
          return detailItem;
        }
        return null;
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

test("默认分页只返回热点，列表内容截断且不泄漏原始字段", async () => {
  const longContent = "中".repeat(501);
  const item = makeItem({ content: longContent });
  const { prisma, calls } = createHotPrisma({ items: [item] });

  await withServer(prisma, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/hot-items`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body.meta, { page: 1, pageSize: 20, total: 1 });
    assert.equal(body.data[0].content, `${"中".repeat(499)}…`);
    assert.deepEqual(body.data[0].matchedKeywords, ["ＡＩ", "人工智能"]);
    assert.equal(body.data[0].publishedAt, "2026-12-19T10:00:00.000Z");
    assert.equal(Object.hasOwn(body.data[0], "analysisJson"), false);
    assert.equal(Object.hasOwn(body.data[0], "rawPayloadJson"), false);
    assert.equal(Object.hasOwn(body.data[0], "analyzedAt"), false);
    assert.deepEqual(calls.queries[0].values, []);
    assert.deepEqual(calls.findMany[0].where, {
      id: { in: ["hot-1"] },
      processingStatus: "hotspot"
    });
    assert.equal(calls.findMany[0].select.analysisJson, undefined);
    assert.equal(calls.findMany[0].select.rawPayloadJson, undefined);
  });
});

test("匹配关键词按 NFKC 和大小写去重并保留首个原始写法", async () => {
  const item = makeItem({
    matches: [
      { matchedTerm: "AI" },
      { matchedTerm: "ai" }
    ]
  });
  const { prisma } = createHotPrisma({ items: [item] });

  const result = await listHotItems(prisma, {});

  assert.deepEqual(result.data[0].matchedKeywords, ["AI"]);
});

test("列表筛选组合为 AND，q 的通配符按字面量转义并参数化", async () => {
  const { prisma, calls } = createHotPrisma();
  await withServer(prisma, async (baseUrl) => {
    const query = new URLSearchParams({
      keywordId: "kw-1",
      source: "bing",
      importance: "urgent",
      from: "2026-12-19T00:00:00Z",
      to: "2026-12-20T00:00:00+08:00",
      q: " %_\\ ",
      page: "3",
      pageSize: "5"
    });
    const response = await fetch(`${baseUrl}/api/hot-items?${query}`);
    assert.equal(response.status, 200);

    const listQuery = calls.queries.find((entry) => entry.sql.includes('SELECT ci."id"'));
    assert.match(listQuery.sql, /ci\."processingStatus" = 'hotspot'/);
    assert.match(listQuery.sql, /EXISTS\s*\(\s*SELECT 1\s+FROM "KeywordMatch"/);
    assert.match(listQuery.sql, /ci\."source" = \?/);
    assert.match(listQuery.sql, /ci\."importance" = \?/);
    assert.match(listQuery.sql, /ci\."publishedAt" >= \?/);
    assert.match(listQuery.sql, /ci\."publishedAt" <= \?/);
    assert.match(listQuery.sql, /ci\."title" LIKE \? ESCAPE '\\'/);
    assert.match(listQuery.sql, /ci\."summaryZh" LIKE \? ESCAPE '\\'/);
    assert.equal(listQuery.values.filter((value) => value === "%\\%\\_\\\\%").length, 2);
    assert.equal(listQuery.values.at(-2), 5);
    assert.equal(listQuery.values.at(-1), 10);
  });
});

test("重要性排序使用固定 CASE 等级、NULL 末尾和稳定次级排序", async () => {
  const { prisma, calls } = createHotPrisma();
  const result = await listHotItems(prisma, {
    page: 2,
    pageSize: 2,
    sort: "importance",
    direction: "asc"
  });
  const listQuery = calls.queries.find((entry) => entry.sql.includes('SELECT ci."id"'));

  assert.deepEqual(result.meta, { page: 2, pageSize: 2, total: 1 });
  assert.match(listQuery.sql, /WHEN 'urgent' THEN 0\s+WHEN 'high' THEN 1\s+WHEN 'medium' THEN 2\s+WHEN 'low' THEN 3/);
  assert.match(listQuery.sql, /ELSE NULL\s+END ASC/);
  assert.match(listQuery.sql, /ci\."publishedAt" DESC/);
  assert.match(listQuery.sql, /ci\."fetchedAt" DESC/);
  assert.match(listQuery.sql, /ci\."id" ASC/);
  assert.match(listQuery.sql, /LIMIT \? OFFSET \?/);
  assert.equal(listQuery.values.at(-2), 2);
  assert.equal(listQuery.values.at(-1), 2);
});

test("非法筛选、日期、分页、排序和重复参数返回字段级 400", async () => {
  const { prisma } = createHotPrisma();
  const invalidQueries = [
    ["source=unknown", "source"],
    ["importance=critical", "importance"],
    ["from=2026-02-30T00%3A00%3A00Z", "from"],
    ["from=2026-12-20T00%3A00%3A00Z&to=2026-12-19T00%3A00%3A00Z", "from"],
    [`q=${"a".repeat(101)}`, "q"],
    ["sort=title", "sort"],
    ["direction=up", "direction"],
    ["pageSize=101", "pageSize"],
    ["page=0", "page"],
    ["source=bing&source=twitter", "source"],
    ["unexpected=1", "unexpected"]
  ];

  await withServer(prisma, async (baseUrl) => {
    for (const [query, field] of invalidQueries) {
      const response = await fetch(`${baseUrl}/api/hot-items?${query}`);
      const body = await response.json();
      assert.equal(response.status, 400, query);
      assert.equal(body.error.code, "VALIDATION_ERROR", query);
      assert.equal(body.error.details.field, field, query);
    }
  });
});

test("详情仅允许热点，匹配关键词按 matchedAt 排序且不返回 analysisJson", async () => {
  const item = makeItem();
  const { prisma, calls } = createHotPrisma({ detailItem: item });
  await withServer(prisma, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/hot-items/hot-1`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.content, "正文");
    assert.equal(body.data.matchedAt, "2026-12-19T11:01:00.000Z");
    assert.equal(body.data.analyzedAt, "2026-12-19T11:30:00.000Z");
    assert.deepEqual(body.data.matchedKeywords, ["ＡＩ", "人工智能"]);
    assert.equal(Object.hasOwn(body.data, "analysisJson"), false);
    assert.equal(Object.hasOwn(body.data, "rawPayloadJson"), false);
    assert.deepEqual(calls.findFirst[0].where, {
      id: "hot-1",
      processingStatus: "hotspot"
    });
  });
});

test("不存在或非热点详情统一返回 404 NOT_FOUND", async () => {
  const { prisma } = createHotPrisma();
  await withServer(prisma, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/hot-items/not-hot`);
    const body = await response.json();
    assert.equal(response.status, 404);
    assert.equal(body.error.code, "NOT_FOUND");
  });
});
