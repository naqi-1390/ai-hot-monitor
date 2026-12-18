import { createHash } from "node:crypto";

const DAY_MS = 24 * 60 * 60 * 1000;
const TRACKING_PARAMETER = /^(utm_.+|gclid|fbclid|msclkid)$/i;

export function normalizeForMatch(value) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function compareStrings(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function termMatchesText(text, term) {
  const normalizedText = normalizeForMatch(text);
  const normalizedTerm = normalizeForMatch(term);
  if (!normalizedTerm) {
    return false;
  }
  const expression = escapeRegExp(normalizedTerm).replace(/\s+/g, "\\s+");
  const hasHan = /\p{Script=Han}/u.test(normalizedTerm);
  const startsWithAsciiWord = /^[A-Za-z0-9_]/.test(normalizedTerm);
  const endsWithAsciiWord = /[A-Za-z0-9_]$/.test(normalizedTerm);
  const leadingBoundary = !hasHan || startsWithAsciiWord
    ? "(^|[^A-Za-z0-9_])"
    : "";
  const trailingBoundary = !hasHan || endsWithAsciiWord
    ? "(?=$|[^A-Za-z0-9_])"
    : "";

  if (hasHan && !startsWithAsciiWord && !endsWithAsciiWord) {
    return normalizedText.includes(normalizedTerm);
  }
  return new RegExp(`${leadingBoundary}${expression}${trailingBoundary}`, "i").test(normalizedText);
}

export function matchKeywords(item, expandedKeywords) {
  const text = `${item.title}\n${item.content ?? ""}`;
  const matches = [];

  for (const keyword of expandedKeywords) {
    const terms = [
      keyword.termSnapshot,
      ...keyword.terms
        .filter((term) => term !== keyword.termSnapshot)
        .sort((left, right) => compareStrings(normalizeForMatch(left), normalizeForMatch(right)))
    ];
    const matchedTerm = terms.find((term) => termMatchesText(text, term));
    if (matchedTerm) {
      matches.push({
        keywordId: keyword.keywordId,
        matchedTerm
      });
    }
  }

  return matches;
}

export function canonicalizeUrl(value) {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }

  try {
    const url = new URL(value);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname) {
      return null;
    }

    url.hash = "";
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    const queryEntries = [...url.searchParams.entries()]
      .filter(([name]) => !TRACKING_PARAMETER.test(name))
      .sort(([leftName, leftValue], [rightName, rightValue]) => (
        compareStrings(leftName, rightName)
        || compareStrings(leftValue, rightValue)
      ));
    url.search = "";
    for (const [name, queryValue] of queryEntries) {
      url.searchParams.append(name, queryValue);
    }

    return url.toString();
  } catch {
    return null;
  }
}

export function createExactFingerprint(item) {
  const canonicalUrl = canonicalizeUrl(item.url);
  const identity = canonicalUrl
    ? `url:${canonicalUrl}`
    : `text:${normalizeForMatch(item.title)}\n${normalizeForMatch(item.content ?? "")}`;
  return createHash("sha256").update(identity).digest("hex");
}

export function tokenizeForSimHash(title) {
  const normalized = title.normalize("NFKC").toLowerCase();
  const tokens = [];
  const tokenPattern = /\p{Script=Han}+|[a-z0-9]+/gu;
  let match;

  while ((match = tokenPattern.exec(normalized)) !== null) {
    const token = match[0];
    if (/^\p{Script=Han}+$/u.test(token)) {
      const points = Array.from(token);
      for (let index = 0; index < points.length - 1; index += 1) {
        tokens.push(points[index] + points[index + 1]);
      }
    } else {
      tokens.push(token);
    }
  }

  return tokens;
}

export function computeSimHash(title) {
  const weights = Array(64).fill(0);
  const tokens = tokenizeForSimHash(title);
  if (tokens.length === 0) {
    return null;
  }

  const frequencies = new Map();
  for (const token of tokens) {
    frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  }

  for (const [token, frequency] of frequencies) {
    const digest = createHash("sha256").update(token).digest();
    const value = digest.readBigUInt64BE(0);
    for (let bit = 0; bit < 64; bit += 1) {
      const mask = 1n << BigInt(bit);
      weights[bit] += (value & mask) === 0n ? -frequency : frequency;
    }
  }

  let result = 0n;
  for (let bit = 0; bit < 64; bit += 1) {
    if (weights[bit] > 0) {
      result |= 1n << BigInt(bit);
    }
  }
  return result.toString(16).padStart(16, "0");
}

export function simHashHammingDistance(left, right) {
  if (!/^[\da-f]{16}$/i.test(left) || !/^[\da-f]{16}$/i.test(right)) {
    throw new Error("SimHash values must be 64-bit hexadecimal strings.");
  }

  let differentBits = BigInt(`0x${left}`) ^ BigInt(`0x${right}`);
  let distance = 0;
  while (differentBits > 0n) {
    distance += Number(differentBits & 1n);
    differentBits >>= 1n;
  }
  return distance;
}

export function getFreshnessStatus(publishedAt, runStartedAt) {
  if (publishedAt === null || publishedAt === undefined || publishedAt === "") {
    return "unknown";
  }
  const publishedDate = publishedAt instanceof Date ? publishedAt : new Date(publishedAt);
  const startedDate = runStartedAt instanceof Date ? runStartedAt : new Date(runStartedAt);
  if (Number.isNaN(publishedDate.getTime()) || Number.isNaN(startedDate.getTime())) {
    return "unknown";
  }

  return startedDate.getTime() - publishedDate.getTime() > 7 * DAY_MS
    ? "outdated"
    : "within_window";
}

export async function createContentProcessingContext(prisma, runStartedAt) {
  const cutoff = new Date(new Date(runStartedAt).getTime() - 7 * DAY_MS);
  const candidates = await prisma.contentItem.findMany({
    where: {
      simHash: { not: null },
      duplicateOfId: null,
      fetchedAt: { gte: cutoff }
    },
    select: {
      id: true,
      simHash: true,
      fetchedAt: true
    }
  });

  return { simHashCandidates: candidates };
}

function comparePrimaryCandidates(left, right) {
  const timeDifference = new Date(left.fetchedAt).getTime() - new Date(right.fetchedAt).getTime();
  if (timeDifference !== 0) {
    return timeDifference;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

async function resolveRoot(prisma, candidate) {
  let current = candidate;
  const visited = new Set([candidate.id]);
  const chain = [];

  while (current.duplicateOfId) {
    if (visited.has(current.duplicateOfId)) {
      throw new Error(`Duplicate relation cycle detected for content item ${candidate.id}.`);
    }
    visited.add(current.duplicateOfId);
    chain.push(current.id);

    const parent = await prisma.contentItem.findUnique({
      where: { id: current.duplicateOfId },
      select: {
        id: true,
        duplicateOfId: true,
        fetchedAt: true
      }
    });
    if (!parent) {
      throw new Error(`Duplicate root ${current.duplicateOfId} could not be loaded.`);
    }
    current = parent;
  }

  for (const id of chain) {
    await prisma.contentItem.update({
      where: { id },
      data: { duplicateOfId: current.id }
    });
  }

  return current;
}

async function findExactDuplicateRoot(prisma, fingerprint, itemId) {
  const matches = await prisma.contentItem.findMany({
    where: {
      exactFingerprint: fingerprint,
      id: { not: itemId }
    },
    orderBy: [
      { fetchedAt: "asc" },
      { id: "asc" }
    ],
    select: {
      id: true,
      duplicateOfId: true,
      fetchedAt: true
    }
  });
  if (matches.length === 0) {
    return null;
  }

  const resolvedMatches = [];
  for (const candidate of matches) {
    resolvedMatches.push({
      candidate,
      root: await resolveRoot(prisma, candidate)
    });
  }
  const roots = [...new Map(
    resolvedMatches.map(({ root }) => [root.id, root])
  ).values()].sort(comparePrimaryCandidates);
  const primary = roots[0];

  for (const { candidate, root } of resolvedMatches) {
    if (candidate.id !== primary.id && candidate.duplicateOfId !== primary.id) {
      await prisma.contentItem.update({
        where: { id: candidate.id },
        data: { duplicateOfId: primary.id }
      });
    } else if (root.id !== primary.id && root.duplicateOfId !== primary.id) {
      await prisma.contentItem.update({
        where: { id: root.id },
        data: { duplicateOfId: primary.id }
      });
    }
  }

  return primary;
}

function findSimilarCandidate(simHash, candidates) {
  const matches = candidates
    .map((candidate) => ({
      candidate,
      distance: simHashHammingDistance(simHash, candidate.simHash)
    }))
    .filter(({ distance }) => distance <= 3)
    .sort((left, right) => (
      left.distance - right.distance
      || comparePrimaryCandidates(left.candidate, right.candidate)
    ));
  return matches[0]?.candidate ?? null;
}

async function saveKeywordMatches(prisma, itemId, matches) {
  for (const match of matches) {
    try {
      await prisma.keywordMatch.create({
        data: {
          keywordId: match.keywordId,
          contentItemId: itemId,
          matchedTerm: match.matchedTerm
        }
      });
    } catch (error) {
      if (error?.code !== "P2002") {
        throw error;
      }
    }
  }
}

export async function processNewContentItems(prisma, items, expandedKeywords, context, runStartedAt) {
  let matchedCount = 0;
  let duplicateCount = 0;
  let filteredCount = 0;

  for (const item of items) {
    const freshnessStatus = getFreshnessStatus(item.publishedAt, runStartedAt);
    const matches = matchKeywords(item, expandedKeywords);

    if (matches.length === 0) {
      await prisma.contentItem.update({
        where: { id: item.id },
        data: {
          processingStatus: "rejected",
          freshnessStatus
        }
      });
      filteredCount += 1;
      continue;
    }

    matchedCount += 1;
    await saveKeywordMatches(prisma, item.id, matches);

    const exactFingerprint = createExactFingerprint(item);
    const exactRoot = await findExactDuplicateRoot(prisma, exactFingerprint, item.id);
    if (exactRoot) {
      await prisma.contentItem.update({
        where: { id: item.id },
        data: {
          exactFingerprint,
          duplicateOfId: exactRoot.id,
          processingStatus: "duplicate",
          freshnessStatus
        }
      });
      duplicateCount += 1;
      continue;
    }

    const titleCodePoints = Array.from(item.title).length;
    const simHash = titleCodePoints >= 20 ? computeSimHash(item.title) : null;
    const similarRoot = simHash
      ? findSimilarCandidate(simHash, context.simHashCandidates)
      : null;

    if (similarRoot) {
      await prisma.contentItem.update({
        where: { id: item.id },
        data: {
          exactFingerprint,
          simHash,
          duplicateOfId: similarRoot.id,
          processingStatus: "duplicate",
          freshnessStatus
        }
      });
      duplicateCount += 1;
      continue;
    }

    const outdated = freshnessStatus === "outdated";
    await prisma.contentItem.update({
      where: { id: item.id },
      data: {
        exactFingerprint,
        simHash,
        duplicateOfId: null,
        processingStatus: outdated ? "rejected" : "matched",
        freshnessStatus
      }
    });

    if (outdated) {
      filteredCount += 1;
    }
    if (simHash) {
      context.simHashCandidates.push({
        id: item.id,
        simHash,
        fetchedAt: item.fetchedAt
      });
    }
  }

  return { matchedCount, duplicateCount, filteredCount };
}
