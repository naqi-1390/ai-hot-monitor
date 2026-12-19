import assert from "node:assert/strict";
import test from "node:test";
import { analyzeMatchedContentItems } from "../src/services/ai-analysis.js";

const VALID_OUTPUT = {
  isAuthentic: true,
  relevanceScore: 80,
  importance: "high",
  summaryZh: "  AI 新闻摘要  ",
  reason: "  与关键词相关  "
};

function makeItem(overrides = {}) {
  return {
    id: "item-1",
    source: "hackernews",
    title: "OpenAI 发布新模型",
    content: "模型介绍",
    url: "https://example.test/article?utm_source=feed&id=1",
    publishedAt: new Date("2026-12-18T10:00:00Z"),
    fetchedAt: new Date("2026-12-18T11:00:00Z"),
    processingStatus: "matched",
    ...overrides
  };
}

function openRouterResponse(output, status = 200) {
  return new Response(JSON.stringify({
    choices: [{
      message: {
        content: typeof output === "string" ? output : JSON.stringify(output)
      }
    }]
  }), { status });
}

function createFakePrisma(initialItems, { notificationCreateError = null } = {}) {
  const items = new Map(initialItems.map((item) => [item.id, { ...item }]));
  const queries = [];
  const updates = [];
  const notifications = [];
  const prisma = {
    contentItem: {
      findMany: async (args) => {
        queries.push(args);
        return [...items.values()]
          .filter((item) => item.processingStatus === args.where.processingStatus)
          .sort((left, right) => (
            new Date(left.fetchedAt).getTime() - new Date(right.fetchedAt).getTime()
            || left.id.localeCompare(right.id)
          ))
          .slice(0, args.take)
          .map(({ id, source, title, content, url, publishedAt }) => ({
            id,
            source,
            title,
            content,
            url,
            publishedAt
          }));
      },
      count: async ({ where }) => [...items.values()]
        .filter((item) => item.processingStatus === where.processingStatus)
        .length,
      update: async ({ where, data }) => {
        updates.push({ where, data });
        const item = items.get(where.id);
        Object.assign(item, data);
        return item;
      }
    },
    notification: {
      create: async ({ data }) => {
        if (notificationCreateError) {
          throw notificationCreateError;
        }
        notifications.push(data);
        return {
          id: `notification-${notifications.length}`,
          contentItemId: data.contentItemId,
          createdAt: new Date("2026-12-19T12:00:00Z"),
          contentItem: items.get(data.contentItemId)
        };
      }
    }
  };
  return { prisma, items, queries, updates, notifications };
}

const keywords = [{ termSnapshot: "OpenAI" }];

test("strict schema success validates, trims, anchors the title, and stores only validated JSON", async () => {
  const { prisma, items, updates, notifications } = createFakePrisma([makeItem()]);
  let request;
  const result = await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    model: "deepseek/deepseek-v4.1-flash",
    keywords,
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return openRouterResponse(VALID_OUTPUT);
    }
  });

  const item = items.get("item-1");
  assert.equal(request.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(request.body.model, "deepseek/deepseek-v4.1-flash");
  assert.equal(request.body.temperature, 0.1);
  assert.equal(request.body.max_tokens, 1200);
  assert.equal(request.body.response_format.type, "json_schema");
  assert.equal(request.body.response_format.json_schema.strict, true);
  assert.equal(request.body.response_format.json_schema.schema.additionalProperties, false);
  assert.deepEqual(request.body.response_format.json_schema.schema.required, [
    "isAuthentic",
    "relevanceScore",
    "importance",
    "summaryZh",
    "reason"
  ]);
  assert.equal(request.options.headers.Authorization, "Bearer test-secret");
  assert.equal(item.processingStatus, "hotspot");
  assert.equal(item.summaryZh, "AI 新闻摘要");
  assert.equal(item.analysisReason, "与关键词相关");
  assert.equal(item.keywordMentioned, true);
  assert.ok(item.analyzedAt instanceof Date);
  assert.deepEqual(JSON.parse(item.analysisJson), {
    ...VALID_OUTPUT,
    summaryZh: "AI 新闻摘要",
    reason: "与关键词相关"
  });
  const writableFields = new Set([
    "isAuthentic",
    "relevanceScore",
    "importance",
    "summaryZh",
    "keywordMentioned",
    "analysisReason",
    "analysisJson",
    "analyzedAt",
    "processingStatus"
  ]);
  assert.equal(Object.hasOwn(updates[0].data, "reason"), false);
  assert.ok(Object.keys(updates[0].data).every((field) => writableFields.has(field)));
  assert.equal(result.acceptedCount, 1);
  assert.deepEqual(notifications, [{ contentItemId: "item-1" }]);
});

test("notification write failure leaves an analyzed hotspot accepted and logs without emitting", async () => {
  const { prisma, items } = createFakePrisma([makeItem()], {
    notificationCreateError: new Error("database unavailable")
  });
  const errors = [];
  const events = [];
  const result = await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    keywords,
    emit: (...args) => events.push(args),
    logger: { error: (...args) => errors.push(args) },
    fetchImpl: async () => openRouterResponse(VALID_OUTPUT)
  });

  assert.equal(items.get("item-1").processingStatus, "hotspot");
  assert.equal(result.acceptedCount, 1);
  assert.deepEqual(result.errorCounts, {});
  assert.equal(errors.length, 1);
  assert.deepEqual(events, []);
});

test("model input has bounded Unicode text and includes source, canonical URL, and publication time", async () => {
  const { prisma } = createFakePrisma([makeItem({
    title: "界".repeat(501),
    content: "正文".repeat(2100)
  })]);
  let userInput;
  await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    keywords,
    fetchImpl: async (_url, options) => {
      userInput = JSON.parse(JSON.parse(options.body).messages[1].content);
      return openRouterResponse(VALID_OUTPUT);
    }
  });

  assert.equal(Array.from(userInput.title).length, 500);
  assert.equal(Array.from(userInput.content).length, 4000);
  assert.equal(userInput.source, "hackernews");
  assert.equal(userInput.url, "https://example.test/article?id=1");
  assert.equal(userInput.publishedAt, "2026-12-18T10:00:00.000Z");
  assert.deepEqual(userInput.keywords, ["OpenAI"]);
});

test("explicit json_schema capability errors in provider metadata retry once as json_object", async () => {
  const { prisma, items } = createFakePrisma([makeItem()]);
  const formats = [];
  const result = await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    keywords,
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      formats.push(body.response_format.type);
      if (formats.length === 1) {
        return new Response(JSON.stringify({
          error: {
            message: "Invalid request",
            metadata: { provider_name: "provider", raw: "model does not support json_schema response_format" }
          }
        }), { status: 422 });
      }
      return openRouterResponse(VALID_OUTPUT);
    }
  });

  assert.deepEqual(formats, ["json_schema", "json_object"]);
  assert.equal(items.get("item-1").processingStatus, "hotspot");
  assert.equal(result.acceptedCount, 1);
});

test("a failed json_object request after schema fallback preserves matched", async () => {
  const { prisma, items } = createFakePrisma([makeItem()]);
  let calls = 0;
  const result = await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({
          error: { message: "json_schema is not supported" }
        }), { status: 400 });
      }
      return new Response("{}", { status: 503 });
    }
  });

  assert.equal(calls, 2);
  assert.equal(items.get("item-1").processingStatus, "matched");
  assert.equal(items.get("item-1").analysisJson, undefined);
  assert.equal(items.get("item-1").analyzedAt, undefined);
  assert.deepEqual(result.errorCounts, { AI_PROVIDER_ERROR: 1 });
});

test("unsupported schema followed by invalid JSON marks failed with a sanitized snapshot", async () => {
  const { prisma, items } = createFakePrisma([makeItem()]);
  let calls = 0;
  const result = await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({
          error: { message: "json_schema is not supported by this model" }
        }), { status: 400 });
      }
      return openRouterResponse("not-json");
    }
  });

  const item = items.get("item-1");
  const snapshot = JSON.parse(item.analysisJson);
  assert.equal(calls, 2);
  assert.equal(item.processingStatus, "failed");
  assert.equal(snapshot.errorCode, "AI_FAILED");
  assert.equal(snapshot.failureKind, "AI_INVALID_JSON");
  assert.ok(snapshot.message.length <= 200);
  assert.ok(item.analyzedAt instanceof Date);
  assert.equal(JSON.stringify(item).includes("test-secret"), false);
  assert.equal(result.bySource.hackernews.analyzedCount, 1);
});

test("invalid fields fail locally without storing model output", async (t) => {
  const cases = [
    ["out-of-range score", { relevanceScore: 101 }, "AI_INVALID_OUTPUT"],
    ["invalid importance", { importance: "critical" }, "AI_INVALID_OUTPUT"],
    ["empty summary", { summaryZh: "   " }, "AI_INVALID_OUTPUT"],
    ["empty reason", { reason: "   " }, "AI_INVALID_OUTPUT"],
    ["non-boolean authenticity", { isAuthentic: "true" }, "AI_INVALID_OUTPUT"],
    ["additional field", { keywordMentioned: true }, "AI_INVALID_OUTPUT"],
    ["invalid JSON", "not-json", "AI_INVALID_JSON"]
  ];

  for (const [name, override, failureKind] of cases) {
    await t.test(name, async () => {
      const { prisma, items } = createFakePrisma([makeItem()]);
      const output = typeof override === "string"
        ? override
        : { ...VALID_OUTPUT, ...override };
      const result = await analyzeMatchedContentItems(prisma, {
        apiKey: "test-secret",
        fetchImpl: async () => openRouterResponse(output)
      });

      const item = items.get("item-1");
      assert.equal(item.processingStatus, "failed");
      assert.equal(JSON.parse(item.analysisJson).errorCode, "AI_FAILED");
      assert.equal(JSON.parse(item.analysisJson).failureKind, failureKind);
      assert.ok(item.analyzedAt instanceof Date);
      assert.equal(result.bySource.hackernews.analyzedCount, 1);
    });
  }
});

test("hotspot threshold is inclusive at 50 and excludes false authenticity", async () => {
  const sourceItems = [
    makeItem({ id: "threshold-50", title: "AI exactly fifty" }),
    makeItem({ id: "threshold-49", title: "AI forty nine" }),
    makeItem({ id: "inauthentic", title: "AI inauthentic" })
  ];
  const { prisma, items } = createFakePrisma(sourceItems);
  const result = await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    keywords,
    concurrency: 1,
    fetchImpl: async (_url, request) => {
      const { title } = JSON.parse(JSON.parse(request.body).messages[1].content);
      if (title === "AI exactly fifty") {
        return openRouterResponse({ ...VALID_OUTPUT, relevanceScore: 50 });
      }
      if (title === "AI forty nine") {
        return openRouterResponse({ ...VALID_OUTPUT, relevanceScore: 49 });
      }
      if (title === "AI inauthentic") {
        return openRouterResponse({ ...VALID_OUTPUT, isAuthentic: false, relevanceScore: 100 });
      }
      return openRouterResponse(VALID_OUTPUT);
    }
  });

  assert.equal(items.get("threshold-50").processingStatus, "hotspot");
  assert.equal(items.get("threshold-49").processingStatus, "filtered");
  assert.equal(items.get("inauthentic").processingStatus, "filtered");
  assert.equal(result.acceptedCount, 1);
  assert.equal(result.filteredCount, 2);
  assert.equal(result.bySource.hackernews.analyzedCount, 3);
});

test("keyword anchor uses title only and never trusts a model field", async () => {
  const { prisma, items } = createFakePrisma([
    makeItem({ id: "title-hit", title: "OpenAI 发布消息", content: "正文" }),
    makeItem({ id: "body-hit", title: "行业新消息", content: "OpenAI 发布消息" })
  ]);
  let index = 0;
  await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    keywords,
    fetchImpl: async () => {
      index += 1;
      return openRouterResponse(VALID_OUTPUT);
    }
  });

  assert.equal(index, 2);
  assert.equal(items.get("title-hit").keywordMentioned, true);
  assert.equal(items.get("body-hit").keywordMentioned, false);
  assert.equal(Object.hasOwn(JSON.parse(items.get("title-hit").analysisJson), "keywordMentioned"), false);
});

test("missing key makes no request and preserves matched records without analysis fields", async () => {
  const { prisma, items } = createFakePrisma([makeItem()]);
  let fetchCalls = 0;
  const result = await analyzeMatchedContentItems(prisma, {
    apiKey: "",
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error("must not be called");
    }
  });

  const item = items.get("item-1");
  assert.equal(fetchCalls, 0);
  assert.equal(item.processingStatus, "matched");
  assert.equal(item.analysisJson, undefined);
  assert.equal(item.analyzedAt, undefined);
  assert.deepEqual(result.errorCounts, { AI_API_KEY_MISSING: 1 });
});

test("402, 401, 429, 5xx, network errors, and timeouts preserve matched records", async (t) => {
  const cases = [
    ["402", async () => new Response("{}", { status: 402 }), "AI_INSUFFICIENT_CREDITS"],
    ["401", async () => new Response("{}", { status: 401 }), "AI_UNAUTHORIZED"],
    ["429", async () => new Response("{}", { status: 429 }), "AI_RATE_LIMITED"],
    ["5xx", async () => new Response("{}", { status: 503 }), "AI_PROVIDER_ERROR"],
    ["network", async () => { throw new Error("test-secret network detail"); }, "AI_NETWORK_ERROR"],
    ["timeout", (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }), "AI_TIMEOUT"]
  ];

  for (const [name, fetchImpl, failureKind] of cases) {
    await t.test(name, async () => {
      const { prisma, items, updates } = createFakePrisma([makeItem()]);
      let calls = 0;
      const result = await analyzeMatchedContentItems(prisma, {
        apiKey: "test-secret",
        timeoutMs: 5,
        fetchImpl: (...args) => {
          calls += 1;
          return fetchImpl(...args);
        }
      });
      const item = items.get("item-1");

      assert.equal(calls, 1);
      assert.equal(item.processingStatus, "matched");
      assert.equal(item.analysisJson, undefined);
      assert.equal(item.analyzedAt, undefined);
      assert.equal(updates.length, 0);
      assert.deepEqual(result.errorCounts, { [failureKind]: 1 });
      assert.equal(JSON.stringify(result).includes("test-secret"), false);
    });
  }
});

test("non-capability 400 errors do not fall back", async () => {
  const { prisma, items } = createFakePrisma([makeItem()]);
  let calls = 0;
  const result = await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    fetchImpl: async () => {
      calls += 1;
      return new Response(JSON.stringify({
        error: { message: "Invalid schema property value" }
      }), { status: 400 });
    }
  });

  assert.equal(calls, 1);
  assert.equal(items.get("item-1").processingStatus, "matched");
  assert.deepEqual(result.errorCounts, { AI_PROVIDER_ERROR: 1 });
});

test("successful output is sanitized before it is stored", async () => {
  const { prisma, items } = createFakePrisma([makeItem()]);
  await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    fetchImpl: async () => openRouterResponse({
      ...VALID_OUTPUT,
      summaryZh: "test-secret is not content"
    })
  });

  const itemJson = JSON.stringify(items.get("item-1"));
  assert.equal(itemJson.includes("test-secret"), false);
  assert.ok(Buffer.byteLength(items.get("item-1").analysisJson, "utf8") <= 16 * 1024);
});

test("global candidates use deterministic ordering and continue on the next run", async () => {
  const sourceItems = [
    makeItem({ id: "item-c", title: "OpenAI C", fetchedAt: new Date("2026-12-19T03:00:00Z") }),
    makeItem({ id: "item-a", title: "OpenAI A", fetchedAt: new Date("2026-12-19T01:00:00Z") }),
    makeItem({ id: "item-b", title: "OpenAI B", fetchedAt: new Date("2026-12-19T02:00:00Z") })
  ];
  const { prisma, items, queries } = createFakePrisma(sourceItems);
  const selectedTitles = [];
  const options = {
    apiKey: "test-secret",
    maxItems: 2,
    fetchImpl: async (_url, request) => {
      selectedTitles.push(JSON.parse(JSON.parse(request.body).messages[1].content).title);
      return openRouterResponse(VALID_OUTPUT);
    }
  };

  const firstRun = await analyzeMatchedContentItems(prisma, options);
  const secondRun = await analyzeMatchedContentItems(prisma, options);

  assert.equal(queries[0].where.processingStatus, "matched");
  assert.deepEqual(queries[0].orderBy, [{ fetchedAt: "asc" }, { id: "asc" }]);
  assert.equal(queries[0].take, 2);
  assert.deepEqual(selectedTitles, ["OpenAI A", "OpenAI B", "OpenAI C"]);
  assert.equal(firstRun.remainingCount, 1);
  assert.equal(firstRun.acceptedCount, 2);
  assert.equal(secondRun.remainingCount, 0);
  assert.equal(items.get("item-c").processingStatus, "hotspot");
});

test("analysis requests never exceed the configured concurrency", async () => {
  const sourceItems = Array.from({ length: 6 }, (_value, index) => makeItem({
    id: `concurrent-${index}`,
    title: `OpenAI item ${index}`
  }));
  const { prisma } = createFakePrisma(sourceItems);
  let activeRequests = 0;
  let maxActiveRequests = 0;

  await analyzeMatchedContentItems(prisma, {
    apiKey: "test-secret",
    concurrency: 2,
    fetchImpl: async () => {
      activeRequests += 1;
      maxActiveRequests = Math.max(maxActiveRequests, activeRequests);
      await new Promise((resolve) => setTimeout(resolve, 2));
      activeRequests -= 1;
      return openRouterResponse(VALID_OUTPUT);
    }
  });

  assert.equal(maxActiveRequests, 2);
});
