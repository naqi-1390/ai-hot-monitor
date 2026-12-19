import { normalizeRawItem, SourceAdapterError } from "./contract.js";
import {
  assertPublicPayloadAllowed,
  fetchPublicJson,
  publicJsonHeaders
} from "./public-json.js";

const endpoint = "https://api.bilibili.com/x/web-interface/popular";
const referer = "https://www.bilibili.com/v/popular/all";
const PAGE_SIZE = 20;
const MAX_PAGES = 5;

function assertPayloadStatus(payload) {
  if (payload?.code === -352 || payload?.code === -412) {
    throw new SourceAdapterError(
      "BILIBILI_ACCESS_RESTRICTED",
      `哔哩哔哩热门接口返回访问限制代码 ${payload.code}。`,
      "skipped"
    );
  }
  if (payload?.code !== 0 || !Array.isArray(payload.data?.list)) {
    assertPublicPayloadAllowed("bilibili", "哔哩哔哩", payload);
    throw new SourceAdapterError("BILIBILI_INVALID_RESPONSE", "哔哩哔哩热门接口响应结构无效。");
  }
  assertPublicPayloadAllowed("bilibili", "哔哩哔哩", payload);
}

function toRawItem(item) {
  if (!item || typeof item.title !== "string" || !item.title.trim()) {
    throw new SourceAdapterError("BILIBILI_INVALID_RESPONSE", "哔哩哔哩热门条目缺少标题。");
  }

  const bvid = typeof item.bvid === "string" && item.bvid ? item.bvid : null;
  const aid = typeof item.aid === "string"
    ? item.aid
    : (Number.isSafeInteger(item.aid) ? String(item.aid) : null);
  const externalId = bvid ?? aid;
  const fallbackUrl = bvid
    ? `https://www.bilibili.com/video/${encodeURIComponent(bvid)}`
    : (aid ? `https://www.bilibili.com/video/av${encodeURIComponent(aid)}` : null);
  const description = typeof item.desc === "string" ? item.desc.trim() : "";
  const publishedAt = Number.isFinite(Number(item.pubdate)) && Number(item.pubdate) > 0
    ? new Date(Number(item.pubdate) * 1000)
    : null;

  return {
    externalId,
    title: item.title,
    content: description && description !== "-" ? item.desc : null,
    url: typeof item.short_link_v2 === "string" && item.short_link_v2
      ? item.short_link_v2
      : fallbackUrl,
    author: typeof item.owner?.name === "string" ? item.owner.name : null,
    publishedAt,
    rawPayload: item
  };
}

export function createBilibiliAdapter({ fetchImpl = globalThis.fetch, maxItems = 100 } = {}) {
  return {
    source: "bilibili",
    async fetch({ signal }) {
      const itemLimit = Math.max(0, Math.min(100, Math.trunc(maxItems)));
      if (itemLimit === 0) {
        return [];
      }

      const pageSize = Math.min(PAGE_SIZE, itemLimit);
      const pageLimit = Math.min(MAX_PAGES, Math.ceil(itemLimit / pageSize));
      const items = [];
      const seenIds = new Set();

      for (let page = 1; page <= pageLimit && items.length < itemLimit; page += 1) {
        const url = new URL(endpoint);
        url.searchParams.set("ps", String(pageSize));
        url.searchParams.set("pn", String(page));

        const payload = await fetchPublicJson("bilibili", "哔哩哔哩", url, {
          fetchImpl,
          signal,
          headers: publicJsonHeaders(referer)
        });
        assertPayloadStatus(payload);

        const rows = payload.data.list;
        for (const row of rows) {
          const normalized = normalizeRawItem("bilibili", toRawItem(row));
          const identity = normalized.externalId ?? normalized.url;
          if (identity && seenIds.has(identity)) {
            continue;
          }
          if (identity) {
            seenIds.add(identity);
          }
          items.push(normalized);
          if (items.length >= itemLimit) {
            break;
          }
        }

        if (rows.length === 0 || rows.length < pageSize || payload.data.no_more === true) {
          break;
        }
      }

      return items.slice(0, itemLimit);
    }
  };
}
