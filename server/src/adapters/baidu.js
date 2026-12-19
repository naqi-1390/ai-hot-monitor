import { normalizeRawItem, SourceAdapterError } from "./contract.js";
import {
  assertPublicPayloadAllowed,
  fetchPublicJson,
  publicJsonHeaders
} from "./public-json.js";

const endpoint = "https://top.baidu.com/api/board";
const referer = "https://top.baidu.com/board?tab=realtime";

function readHotItems(payload) {
  if (payload?.success !== true || !Array.isArray(payload.data?.cards)) {
    throw new SourceAdapterError("BAIDU_INVALID_RESPONSE", "百度热榜响应结构无效。");
  }

  const items = [];
  for (const card of payload.data.cards) {
    if (!card || !Array.isArray(card.content)) {
      throw new SourceAdapterError("BAIDU_INVALID_RESPONSE", "百度热榜卡片结构无效。");
    }
    for (const section of card.content) {
      if (!section || !Array.isArray(section.content)) {
        throw new SourceAdapterError("BAIDU_INVALID_RESPONSE", "百度热榜内容分组结构无效。");
      }
      for (const row of section.content) {
        if (!row || typeof row.word !== "string" || !row.word.trim()) {
          throw new SourceAdapterError("BAIDU_INVALID_RESPONSE", "百度热榜条目结构无效。");
        }
        items.push(row);
      }
    }
  }
  return items;
}

export function createBaiduAdapter({ fetchImpl = globalThis.fetch, maxItems = 100 } = {}) {
  return {
    source: "baidu",
    async fetch({ signal }) {
      const url = new URL(endpoint);
      url.searchParams.set("platform", "wise");
      url.searchParams.set("tab", "realtime");

      const payload = await fetchPublicJson("baidu", "百度", url, {
        fetchImpl,
        signal,
        headers: publicJsonHeaders(referer)
      });
      assertPublicPayloadAllowed("baidu", "百度", payload);

      const rawItems = readHotItems(payload);

      return rawItems.slice(0, maxItems).map((item) => normalizeRawItem("baidu", {
        externalId: typeof item.url === "string" && item.url ? item.url : item.word,
        title: item.word,
        content: typeof item.desc === "string" ? item.desc : null,
        url: typeof item.url === "string" ? item.url : null,
        rawPayload: item
      }));
    }
  };
}
