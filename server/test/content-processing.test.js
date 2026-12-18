import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalizeUrl,
  computeSimHash,
  createContentProcessingContext,
  createExactFingerprint,
  getFreshnessStatus,
  matchKeywords,
  processNewContentItems,
  simHashHammingDistance,
  termMatchesText,
  tokenizeForSimHash
} from "../src/services/content-processing.js";

test("ASCII keywords use word boundaries while Han keywords use substring matching", () => {
  assert.equal(termMatchesText("AI news today", "AI"), true);
  assert.equal(termMatchesText("email service", "AI"), false);
  assert.equal(termMatchesText("he said nothing", "AI"), false);
  assert.equal(termMatchesText("人工智能技术更新", "人工智能"), true);
  assert.equal(termMatchesText("XAI人工智能", "AI人工智能"), false);
  assert.equal(termMatchesText("AI人工智能", "AI人工智能"), true);

  const matches = matchKeywords({
    title: "OpenAI 发布新产品",
    content: "Contact support@example.com"
  }, [{
    keywordId: "keyword-1",
    termSnapshot: "AI",
    terms: ["AI"]
  }]);
  assert.deepEqual(matches, []);
});

test("URL canonicalization drops trackers and sorts but preserves meaningful query parameters", () => {
  const left = canonicalizeUrl("HTTPS://News.Example:443/article/?b=2&utm_source=feed&a=1#section");
  const right = canonicalizeUrl("https://news.example/article?a=1&b=2");
  assert.equal(left, right);
  assert.equal(canonicalizeUrl("https://news.example/article?ref=home"), "https://news.example/article?ref=home");

  assert.equal(
    createExactFingerprint({ title: "first", content: null, url: left }),
    createExactFingerprint({ title: "different", content: null, url: right })
  );
  assert.equal(
    createExactFingerprint({ title: "  AI   News ", content: "Some  text", url: null }),
    createExactFingerprint({ title: "ai news", content: "Some text", url: null })
  );
});

test("SimHash tokenization uses Han bigrams and lowercase English words", () => {
  assert.deepEqual(
    tokenizeForSimHash("人工智能 AI-News!"),
    ["人工", "工智", "智能", "ai", "news"]
  );
  assert.match(computeSimHash("人工智能热点新闻和AI technology update"), /^[\da-f]{16}$/);
  assert.equal(simHashHammingDistance("0000000000000000", "0000000000000007"), 3);
  assert.equal(simHashHammingDistance("0000000000000000", "000000000000000f"), 4);
});

test("SimHash duplicate threshold accepts distance three and rejects distance four", async () => {
  const title = "人工智能产业链发展观察与行业应用趋势研究";
  const baseHash = BigInt(`0x${computeSimHash(title)}`);
  const changedBy = (distance) => (baseHash ^ ((1n << BigInt(distance)) - 1n))
    .toString(16)
    .padStart(16, "0");

  async function processWithCandidate(candidateHash) {
    const updates = [];
    const prisma = {
      contentItem: {
        findMany: async ({ where }) => (
          where.simHash
            ? [{
              id: "candidate",
              simHash: candidateHash,
              fetchedAt: new Date("2026-12-18T00:00:00Z")
            }]
            : []
        ),
        update: async ({ where, data }) => {
          updates.push({ id: where.id, data });
          return { id: where.id, ...data };
        }
      },
      keywordMatch: { create: async () => ({}) }
    };
    const runStartedAt = new Date("2026-12-19T00:00:00Z");
    const context = await createContentProcessingContext(prisma, runStartedAt);
    await processNewContentItems(prisma, [{
      id: "new-item",
      title,
      content: null,
      url: null,
      publishedAt: null,
      fetchedAt: runStartedAt
    }], [{
      keywordId: "k1",
      termSnapshot: "人工智能",
      terms: ["人工智能"]
    }], context, runStartedAt);
    return updates[0].data;
  }

  assert.equal((await processWithCandidate(changedBy(3))).duplicateOfId, "candidate");
  assert.equal((await processWithCandidate(changedBy(4))).processingStatus, "matched");
});

test("SimHash is generated at exactly 20 Unicode code points, not at 19", async () => {
  async function processTitle(title) {
    const updates = [];
    const prisma = {
      contentItem: {
        findMany: async () => [],
        update: async ({ data }) => {
          updates.push(data);
          return data;
        }
      },
      keywordMatch: { create: async () => ({}) }
    };
    const runStartedAt = new Date("2026-12-19T00:00:00Z");
    const context = await createContentProcessingContext(prisma, runStartedAt);
    await processNewContentItems(prisma, [{
      id: "item",
      title,
      content: null,
      url: null,
      publishedAt: null,
      fetchedAt: runStartedAt
    }], [{
      keywordId: "k1",
      termSnapshot: "人工",
      terms: ["人工"]
    }], context, runStartedAt);
    return updates[0].simHash;
  }

  assert.equal(await processTitle("人工智能".repeat(4) + "人智工"), null);
  assert.match(await processTitle("人工智能".repeat(5)), /^[\da-f]{16}$/);
});

test("freshness treats exactly seven days as current and seven days plus one second as outdated", () => {
  const startedAt = new Date("2026-12-19T00:00:00.000Z");
  assert.equal(
    getFreshnessStatus(new Date(startedAt.getTime() - 7 * 24 * 60 * 60 * 1000), startedAt),
    "within_window"
  );
  assert.equal(
    getFreshnessStatus(new Date(startedAt.getTime() - 7 * 24 * 60 * 60 * 1000 - 1000), startedAt),
    "outdated"
  );
  assert.equal(getFreshnessStatus(null, startedAt), "unknown");
});

test("SimHash candidate rows are loaded once with the required filter and projection", async () => {
  let callCount = 0;
  let query;
  const context = await createContentProcessingContext({
    contentItem: {
      findMany: async (args) => {
        callCount += 1;
        query = args;
        return [];
      }
    }
  }, new Date("2026-12-19T00:00:00.000Z"));

  assert.equal(callCount, 1);
  assert.deepEqual(query.select, { id: true, simHash: true, fetchedAt: true });
  assert.deepEqual(query.where.simHash, { not: null });
  assert.equal(query.where.duplicateOfId, null);
  assert.equal(query.where.fetchedAt.gte.toISOString(), "2026-12-12T00:00:00.000Z");
  assert.deepEqual(context.simHashCandidates, []);
});

test("exact duplicate references are flattened to the root and never form a chain", async () => {
  const rows = new Map([
    ["root", { id: "root", fetchedAt: new Date("2026-12-18T00:00:00Z"), duplicateOfId: null }],
    ["root-later", { id: "root-later", fetchedAt: new Date("2026-12-18T00:03:00Z"), duplicateOfId: null }],
    ["middle", { id: "middle", fetchedAt: new Date("2026-12-18T00:01:00Z"), duplicateOfId: "root" }],
    ["leaf", { id: "leaf", fetchedAt: new Date("2026-12-18T00:02:00Z"), duplicateOfId: "middle" }],
    ["new", {
      id: "new",
      title: "人工智能产业观察",
      content: null,
      url: "https://news.example/item",
      publishedAt: null,
      fetchedAt: new Date("2026-12-19T00:00:00Z"),
      duplicateOfId: null
    }]
  ]);
  const fingerprint = createExactFingerprint(rows.get("new"));
  const keywordMatches = [];
  const prisma = {
    contentItem: {
      findMany: async ({ where }) => {
        if (where.exactFingerprint === fingerprint) {
          return ["root", "root-later", "middle", "leaf"].map((id) => ({
            ...rows.get(id),
            exactFingerprint: fingerprint
          }));
        }
        return [];
      },
      findUnique: async ({ where }) => rows.get(where.id) ?? null,
      update: async ({ where, data }) => {
        Object.assign(rows.get(where.id), data);
        return rows.get(where.id);
      }
    },
    keywordMatch: {
      create: async ({ data }) => {
        keywordMatches.push(data);
        return data;
      }
    }
  };

  const result = await processNewContentItems(
    prisma,
    [rows.get("new")],
    [{ keywordId: "k1", termSnapshot: "人工智能", terms: ["人工智能"] }],
    { simHashCandidates: [] },
    new Date("2026-12-19T00:00:00Z")
  );

  assert.equal(result.duplicateCount, 1);
  assert.equal(rows.get("new").duplicateOfId, "root");
  assert.equal(rows.get("root-later").duplicateOfId, "root");
  assert.equal(rows.get("middle").duplicateOfId, "root");
  assert.equal(rows.get("leaf").duplicateOfId, "root");
  assert.equal(rows.get("new").processingStatus, "duplicate");
  assert.equal(keywordMatches.length, 1);
});

test("a short title does not get SimHash and a matching item is stored as matched", async () => {
  const updates = [];
  const prisma = {
    contentItem: {
      findMany: async () => [],
      update: async ({ where, data }) => {
        updates.push({ id: where.id, data });
        return { id: where.id, ...data };
      }
    },
    keywordMatch: {
      create: async () => ({})
    }
  };
  const context = await createContentProcessingContext(prisma, new Date("2026-12-19T00:00:00Z"));
  const result = await processNewContentItems(prisma, [{
    id: "item-1",
    title: "AI update",
    content: null,
    url: null,
    publishedAt: null,
    fetchedAt: new Date("2026-12-19T00:00:00Z")
  }], [{
    keywordId: "k1",
    termSnapshot: "AI",
    terms: ["AI"]
  }], context, new Date("2026-12-19T00:00:00Z"));

  assert.equal(result.matchedCount, 1);
  assert.equal(result.filteredCount, 0);
  assert.equal(updates[0].data.simHash, null);
  assert.equal(updates[0].data.processingStatus, "matched");
  assert.equal(updates[0].data.freshnessStatus, "unknown");
});
