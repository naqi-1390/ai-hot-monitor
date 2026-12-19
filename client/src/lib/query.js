export const SOURCE_VALUES = Object.freeze([
  "twitter",
  "bing",
  "hackernews",
  "baidu",
  "bilibili",
  "weibo"
]);

export const IMPORTANCE_VALUES = Object.freeze(["urgent", "high", "medium", "low"]);
export const SORT_VALUES = Object.freeze(["publishedAt", "relevanceScore", "importance", "fetchedAt"]);
export const PAGE_SIZE_VALUES = Object.freeze([10, 20, 50, 100]);

export function serializeQuery(values = {}) {
  const search = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(values)) {
    if (rawValue === null || rawValue === undefined) {
      continue;
    }
    const value = typeof rawValue === "string" ? rawValue.trim() : String(rawValue);
    if (value === "") {
      continue;
    }
    search.set(key, value);
  }
  return search.toString();
}

function validChoice(value, choices, fallback) {
  return choices.includes(value) ? value : fallback;
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function parseHotFilters(searchParams) {
  const pageSize = positiveInteger(searchParams.get("pageSize"), 20);
  return {
    page: positiveInteger(searchParams.get("page"), 1),
    pageSize: PAGE_SIZE_VALUES.includes(pageSize) ? pageSize : 20,
    q: searchParams.get("q")?.trim() ?? "",
    source: validChoice(searchParams.get("source"), SOURCE_VALUES, ""),
    importance: validChoice(searchParams.get("importance"), IMPORTANCE_VALUES, ""),
    sort: validChoice(searchParams.get("sort"), SORT_VALUES, "publishedAt"),
    direction: validChoice(searchParams.get("direction"), ["asc", "desc"], "desc")
  };
}

export function hotItemsQuery(filters) {
  return serializeQuery({
    page: filters.page,
    pageSize: filters.pageSize,
    q: filters.q,
    source: filters.source,
    importance: filters.importance,
    sort: filters.sort,
    direction: filters.direction
  });
}
