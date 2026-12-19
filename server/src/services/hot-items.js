import { Prisma } from "@prisma/client";
import { notFound } from "../lib/api-error.js";

const CONTENT_PREVIEW_CODE_POINTS = 500;
const DEFAULT_SORT = "publishedAt";
const DEFAULT_DIRECTION = "desc";

function nullableIsoString(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function previewContent(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const codePoints = Array.from(value);
  if (codePoints.length <= CONTENT_PREVIEW_CODE_POINTS) {
    return value;
  }
  return `${codePoints.slice(0, CONTENT_PREVIEW_CODE_POINTS - 1).join("")}…`;
}

function mapMatchedKeywords(matches = []) {
  const seen = new Set();
  const output = [];

  for (const match of matches) {
    const matchedTerm = typeof match.matchedTerm === "string" ? match.matchedTerm.trim() : "";
    const normalized = matchedTerm.normalize("NFKC").toLowerCase();
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    output.push(matchedTerm);
  }

  return output;
}

export function mapHotItem(item, { detail = false } = {}) {
  const result = {
    id: item.id,
    source: item.source,
    title: item.title,
    content: detail ? item.content : previewContent(item.content),
    url: item.url,
    author: item.author,
    publishedAt: nullableIsoString(item.publishedAt),
    fetchedAt: nullableIsoString(item.fetchedAt),
    freshnessStatus: item.freshnessStatus,
    matchedKeywords: mapMatchedKeywords(item.matches),
    isAuthentic: item.isAuthentic,
    keywordMentioned: item.keywordMentioned,
    relevanceScore: item.relevanceScore,
    importance: item.importance,
    summaryZh: item.summaryZh,
    analysisReason: item.analysisReason
  };

  if (detail) {
    result.analyzedAt = nullableIsoString(item.analyzedAt);
    result.matchedAt = nullableIsoString(item.matches?.[0]?.matchedAt);
  }

  return result;
}

function buildWhere(filters) {
  const clauses = [Prisma.sql`ci."processingStatus" = 'hotspot'`];

  if (filters.keywordId) {
    clauses.push(Prisma.sql`
      EXISTS (
        SELECT 1
        FROM "KeywordMatch" km
        WHERE km."contentItemId" = ci."id"
          AND km."keywordId" = ${filters.keywordId}
      )
    `);
  }
  if (filters.source) {
    clauses.push(Prisma.sql`ci."source" = ${filters.source}`);
  }
  if (filters.importance) {
    clauses.push(Prisma.sql`ci."importance" = ${filters.importance}`);
  }
  if (filters.from) {
    clauses.push(Prisma.sql`ci."publishedAt" >= ${filters.from}`);
  }
  if (filters.to) {
    clauses.push(Prisma.sql`ci."publishedAt" <= ${filters.to}`);
  }
  if (filters.q) {
    const escaped = filters.q.replace(/[\\%_]/g, (character) => `\\${character}`);
    const pattern = `%${escaped}%`;
    clauses.push(Prisma.sql`
      (
        ci."title" LIKE ${pattern} ESCAPE '\\'
        OR ci."summaryZh" LIKE ${pattern} ESCAPE '\\'
      )
    `);
  }

  return Prisma.join(clauses, " AND ");
}

function nullsLast(column) {
  return Prisma.sql`CASE WHEN ${column} IS NULL THEN 1 ELSE 0 END ASC`;
}

function buildOrderBy(sort = DEFAULT_SORT, direction = DEFAULT_DIRECTION) {
  const order = direction === "asc" ? Prisma.raw("ASC") : Prisma.raw("DESC");
  const idTieBreaker = Prisma.sql`ci."id" ASC`;

  if (sort === "importance") {
    return Prisma.sql`
      CASE
        WHEN ci."importance" IN ('urgent', 'high', 'medium', 'low') THEN 0
        ELSE 1
      END ASC,
      CASE ci."importance"
        WHEN 'urgent' THEN 0
        WHEN 'high' THEN 1
        WHEN 'medium' THEN 2
        WHEN 'low' THEN 3
        ELSE NULL
      END ${order},
      ${nullsLast(Prisma.sql`ci."publishedAt"`)},
      ci."publishedAt" DESC,
      ${nullsLast(Prisma.sql`ci."fetchedAt"`)},
      ci."fetchedAt" DESC,
      ${idTieBreaker}
    `;
  }

  const columns = {
    publishedAt: Prisma.sql`ci."publishedAt"`,
    relevanceScore: Prisma.sql`ci."relevanceScore"`,
    fetchedAt: Prisma.sql`ci."fetchedAt"`
  };
  const primary = columns[sort] ?? columns[DEFAULT_SORT];
  const secondary = sort === "publishedAt"
    ? Prisma.sql`ci."fetchedAt"`
    : Prisma.sql`ci."publishedAt"`;

  return Prisma.sql`
    ${nullsLast(primary)},
    ${primary} ${order},
    ${nullsLast(secondary)},
    ${secondary} DESC,
    ${idTieBreaker}
  `;
}

function itemSelect({ detail = false } = {}) {
  return {
    id: true,
    source: true,
    title: true,
    content: true,
    url: true,
    author: true,
    publishedAt: true,
    fetchedAt: true,
    freshnessStatus: true,
    isAuthentic: true,
    keywordMentioned: true,
    relevanceScore: true,
    importance: true,
    summaryZh: true,
    analysisReason: true,
    ...(detail ? { analyzedAt: true } : {}),
    matches: {
      select: {
        matchedTerm: true,
        matchedAt: true
      },
      orderBy: [{ matchedAt: "asc" }, { id: "asc" }]
    }
  };
}

export async function listHotItems(prisma, filters) {
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 20;
  const offset = (page - 1) * pageSize;
  const where = buildWhere(filters);
  const orderBy = buildOrderBy(filters.sort, filters.direction);

  const result = await prisma.$transaction(async (transaction) => {
    const [countRows, idRows] = await Promise.all([
      transaction.$queryRaw(Prisma.sql`
        SELECT COUNT(*) AS "total"
        FROM "ContentItem" ci
        WHERE ${where}
      `),
      transaction.$queryRaw(Prisma.sql`
        SELECT ci."id" AS "id"
        FROM "ContentItem" ci
        WHERE ${where}
        ORDER BY ${orderBy}
        LIMIT ${pageSize} OFFSET ${offset}
      `)
    ]);

    const ids = idRows.map((row) => row.id);
    const items = ids.length === 0
      ? []
      : await transaction.contentItem.findMany({
        where: {
          id: { in: ids },
          processingStatus: "hotspot"
        },
        select: itemSelect()
      });
    const itemById = new Map(items.map((item) => [item.id, item]));

    return {
      data: ids.map((id) => itemById.get(id)).filter(Boolean).map((item) => mapHotItem(item)),
      total: Number(countRows[0]?.total ?? 0)
    };
  });

  return {
    data: result.data,
    meta: { page, pageSize, total: result.total }
  };
}

export async function getHotItem(prisma, id) {
  const item = await prisma.contentItem.findFirst({
    where: { id, processingStatus: "hotspot" },
    select: itemSelect({ detail: true })
  });

  if (!item) {
    throw notFound("Hot item");
  }

  return mapHotItem(item, { detail: true });
}
