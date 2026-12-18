import assert from "node:assert/strict";
import test from "node:test";
import { expandRunKeywords, ruleExpandKeyword } from "../src/services/keyword-expansion.js";

function createFakePrisma(cachedVariants = []) {
  const stored = [];
  let cacheReads = 0;
  const prisma = {
    keywordVariant: {
      findMany: async () => {
        cacheReads += 1;
        return cachedVariants.map((variant) => ({ variant }));
      },
      upsert: async ({ create }) => {
        stored.push(create);
        return create;
      }
    }
  };
  return {
    prisma,
    stored,
    get cacheReads() {
      return cacheReads;
    }
  };
}

function createRunKeyword(overrides = {}) {
  return {
    keywordId: "keyword-1",
    termSnapshot: "AI 搜索",
    expansionEnabledSnapshot: true,
    expansionCacheTtlHoursSnapshot: 24,
    keyword: {
      term: "AI 搜索",
      expansionEnabled: true,
      expansionCacheTtlHours: 24
    },
    ...overrides
  };
}

function openRouterResponse(variants) {
  return new Response(JSON.stringify({
    choices: [{
      message: {
        content: JSON.stringify({ variants })
      }
    }]
  }), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

test("expansion cache is used without making a model request", async () => {
  const fake = createFakePrisma(["人工智能搜索"]);
  let fetchCalls = 0;
  const result = await expandRunKeywords(fake.prisma, [createRunKeyword()], {
    apiKey: "test-key",
    fetchImpl: async () => {
      fetchCalls += 1;
      return openRouterResponse([]);
    },
    logger: { warn() {} }
  });

  assert.deepEqual(result[0].terms, ["AI 搜索", "人工智能搜索"]);
  assert.equal(result[0].generatedBy, "cache");
  assert.equal(fake.cacheReads, 1);
  assert.equal(fetchCalls, 0);
});

test("a stale term snapshot bypasses the current keyword cache and never writes to it", async () => {
  const fake = createFakePrisma(["new term variant"]);
  let requestTerm;
  const result = await expandRunKeywords(fake.prisma, [
    createRunKeyword({
      termSnapshot: "old term",
      keyword: {
        term: "new term",
        expansionEnabled: false,
        expansionCacheTtlHours: 72
      }
    })
  ], {
    apiKey: "test-key",
    fetchImpl: async (_url, options) => {
      requestTerm = JSON.parse(options.body).messages[1].content;
      return openRouterResponse(["old term variant"]);
    },
    logger: { warn() {} }
  });

  assert.equal(requestTerm, JSON.stringify({ term: "old term" }));
  assert.deepEqual(result[0].terms, ["old term", "old term variant"]);
  assert.equal(fake.cacheReads, 0);
  assert.equal(fake.stored.length, 0);
});

test("legacy null snapshot fields fall back to current keyword settings including cache TTL", async () => {
  const fake = createFakePrisma();
  const now = new Date("2026-12-19T00:00:00.000Z");
  const result = await expandRunKeywords(fake.prisma, [
    createRunKeyword({
      expansionEnabledSnapshot: null,
      expansionCacheTtlHoursSnapshot: null,
      keyword: {
        term: "AI 搜索",
        expansionEnabled: true,
        expansionCacheTtlHours: 48
      }
    })
  ], {
    apiKey: "",
    now,
    logger: { warn() {} }
  });

  assert.equal(result[0].generatedBy, "rule");
  assert.equal(fake.cacheReads, 1);
  assert.ok(fake.stored.every(({ expiresAt }) => (
    expiresAt.getTime() === now.getTime() + 48 * 60 * 60 * 1000
  )));
});

test("unavailable OpenRouter falls back to rule variants and caches them as rule-generated", async () => {
  const fake = createFakePrisma();
  const result = await expandRunKeywords(fake.prisma, [createRunKeyword()], {
    apiKey: "",
    logger: { warn() {} }
  });

  assert.equal(result[0].generatedBy, "rule");
  assert.ok(result[0].terms.includes("AI"));
  assert.ok(fake.stored.length > 0);
  assert.ok(fake.stored.every(({ generatedBy }) => generatedBy === "rule"));
  assert.deepEqual(ruleExpandKeyword("AI 搜索"), ["AI", "搜索"]);
});

test("single-word rule fallback writes a cache marker without duplicating query terms", async () => {
  const fake = createFakePrisma();
  const result = await expandRunKeywords(fake.prisma, [
    createRunKeyword({
      termSnapshot: "OpenAI",
      keyword: { term: "OpenAI", expansionEnabled: true, expansionCacheTtlHours: 24 }
    })
  ], {
    apiKey: "",
    logger: { warn() {} }
  });

  assert.deepEqual(result[0].terms, ["OpenAI"]);
  assert.equal(fake.stored.length, 1);
  assert.equal(fake.stored[0].generatedBy, "rule");
});

test("generation errors inside a successful HTTP response also trigger rule fallback", async () => {
  const fake = createFakePrisma();
  const result = await expandRunKeywords(fake.prisma, [createRunKeyword()], {
    apiKey: "test-key",
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ error: { code: "provider_error", message: "provider unavailable" } }]
    }), { status: 200 }),
    logger: { warn() {} }
  });

  assert.equal(result[0].generatedBy, "rule");
});

test("non-success HTTP responses trigger rule fallback", async () => {
  const fake = createFakePrisma();
  const result = await expandRunKeywords(fake.prisma, [createRunKeyword()], {
    apiKey: "test-key",
    fetchImpl: async () => new Response(JSON.stringify({
      error: { code: 429, message: "rate limited" }
    }), { status: 429 }),
    logger: { warn() {} }
  });

  assert.equal(result[0].generatedBy, "rule");
});
