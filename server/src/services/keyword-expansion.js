import { env } from "../config/env.js";

const endpoint = "https://openrouter.ai/api/v1/chat/completions";
const MAX_VARIANTS = 12;

function normalizeVariant(value) {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function ruleExpandKeyword(term) {
  const source = term.normalize("NFKC");
  const parts = source.match(/[\p{Script=Han}]+|[A-Za-z0-9]+/gu) ?? [];
  const variants = [];

  for (const part of parts) {
    if (/^\p{Script=Han}+$/u.test(part)) {
      variants.push(part);
      const points = Array.from(part);
      for (let index = 0; index < points.length - 1; index += 1) {
        variants.push(points[index] + points[index + 1]);
      }
    } else {
      variants.push(part);
    }
  }

  const original = normalizeVariant(term);
  const seen = new Set([original]);
  const result = variants
    .map((variant) => variant.trim())
    .filter((variant) => {
      const normalized = normalizeVariant(variant);
      if (!normalized || seen.has(normalized)) {
        return false;
      }
      seen.add(normalized);
      return true;
    })
    .slice(0, MAX_VARIANTS);
  return result.length > 0 ? result : [term.trim()];
}

function validateVariants(value, term) {
  if (!Array.isArray(value)) {
    throw new Error("OpenRouter response must contain a variants array.");
  }

  const original = normalizeVariant(term);
  const seen = new Set([original]);
  const variants = [];
  for (const variant of value) {
    if (typeof variant !== "string") {
      throw new Error("OpenRouter returned a non-string keyword variant.");
    }
    const trimmed = variant.trim();
    const normalized = normalizeVariant(trimmed);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    variants.push(trimmed);
    if (variants.length >= MAX_VARIANTS) {
      break;
    }
  }

  if (variants.length === 0) {
    throw new Error("OpenRouter returned no usable keyword variants.");
  }
  return variants;
}

async function requestVariants({
  term,
  fetchImpl,
  apiKey,
  model,
  timeoutMs
}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("The runtime does not provide a fetch implementation.");
  }

  const controller = new AbortController();
  let timeoutHandle;
  const timeout = new Promise((_resolve, reject) => {
    timeoutHandle = setTimeout(() => {
      controller.abort();
      reject(new Error("OpenRouter keyword expansion timed out."));
    }, timeoutMs);
  });

  const request = Promise.resolve().then(async () => {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: "Return only a JSON object with a variants array of concise search terms related to the input. Do not include the original term."
          },
          {
            role: "user",
            content: JSON.stringify({ term })
          }
        ],
        response_format: { type: "json_object" },
        temperature: 0.2
      })
    });

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error("OpenRouter returned invalid JSON.");
    }

    const generationError = payload?.error ?? payload?.choices?.[0]?.error;
    if (!response.ok || generationError) {
      const status = response.status ? `HTTP ${response.status}` : "request failed";
      const reason = typeof generationError?.message === "string"
        ? generationError.message
        : status;
      throw new Error(`OpenRouter keyword expansion failed: ${reason}`);
    }

    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new Error("OpenRouter response is missing message content.");
    }

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error("OpenRouter returned invalid keyword JSON.");
    }
    return validateVariants(parsed.variants, term);
  });

  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function readCachedVariants(prisma, keywordId, now) {
  const cached = await prisma.keywordVariant.findMany({
    where: {
      keywordId,
      expiresAt: { gt: now }
    },
    orderBy: { normalizedVariant: "asc" },
    select: { variant: true }
  });
  return cached.map(({ variant }) => variant);
}

async function storeVariants(prisma, keywordId, variants, generatedBy, now, ttlHours) {
  const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000);
  for (const variant of variants) {
    const normalizedVariant = normalizeVariant(variant);
    await prisma.keywordVariant.upsert({
      where: {
        keywordId_normalizedVariant: {
          keywordId,
          normalizedVariant
        }
      },
      update: {
        variant,
        generatedBy,
        createdAt: now,
        expiresAt
      },
      create: {
        keywordId,
        variant,
        normalizedVariant,
        generatedBy,
        createdAt: now,
        expiresAt
      }
    });
  }
}

export async function expandRunKeywords(prisma, runKeywords, {
  fetchImpl = globalThis.fetch,
  apiKey = env.openRouterApiKey,
  model = env.openRouterModel,
  timeoutMs = env.sourceTimeoutMs,
  now = new Date(),
  logger = console
} = {}) {
  const expanded = [];

  for (const runKeyword of runKeywords) {
    const term = runKeyword.termSnapshot;
    if (typeof term !== "string" || !term.trim()) {
      throw new Error("Collection run contains an invalid keyword snapshot.");
    }

    const enabled = runKeyword.expansionEnabledSnapshot
      ?? runKeyword.keyword?.expansionEnabled
      ?? true;
    const ttlHours = runKeyword.expansionCacheTtlHoursSnapshot
      ?? runKeyword.keyword?.expansionCacheTtlHours
      ?? 168;
    if (!enabled) {
      expanded.push({
        keywordId: runKeyword.keywordId,
        termSnapshot: term,
        terms: [term],
        generatedBy: "disabled"
      });
      continue;
    }

    const cacheMatchesSnapshot = runKeyword.keyword?.term === term;
    let variants = [];
    if (cacheMatchesSnapshot) {
      variants = await readCachedVariants(prisma, runKeyword.keywordId, now);
    }

    let generatedBy = "cache";
    if (variants.length === 0) {
      try {
        if (!apiKey) {
          throw new Error("OPENROUTER_API_KEY is not configured.");
        }
        variants = await requestVariants({
          term,
          fetchImpl,
          apiKey,
          model,
          timeoutMs
        });
        generatedBy = "ai";
      } catch (error) {
        logger.warn(`Keyword expansion fell back to rules: ${error.message}`);
        variants = ruleExpandKeyword(term);
        generatedBy = "rule";
      }

      if (cacheMatchesSnapshot && variants.length > 0) {
        await storeVariants(prisma, runKeyword.keywordId, variants, generatedBy, now, ttlHours);
      }
    }

    expanded.push({
      keywordId: runKeyword.keywordId,
      termSnapshot: term,
      terms: [...new Map(
        [term, ...variants].map((variant) => [normalizeVariant(variant), variant])
      ).values()],
      generatedBy
    });
  }

  return expanded;
}
