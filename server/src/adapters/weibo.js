import { normalizeRawItem, SourceAdapterError } from "./contract.js";
import {
  assertPublicPayloadAllowed,
  fetchPublicJson,
  publicJsonHeaders
} from "./public-json.js";

const endpoint = "https://weibo.com/ajax/side/hotSearch";
const referer = "https://weibo.com/";

export function createWeiboAdapter({ fetchImpl = globalThis.fetch, maxItems = 100 } = {}) {
  return {
    source: "weibo",
    async fetch({ signal }) {
      const payload = await fetchPublicJson("weibo", "微博", endpoint, {
        fetchImpl,
        signal,
        headers: publicJsonHeaders(referer, {
          "X-Requested-With": "XMLHttpRequest"
        })
      });
      assertPublicPayloadAllowed("weibo", "微博", payload);
      if (payload?.ok !== 1 || !Array.isArray(payload.data?.realtime)) {
        throw new SourceAdapterError("WEIBO_INVALID_RESPONSE", "微博热搜接口响应结构无效。");
      }

      return payload.data.realtime.slice(0, maxItems).map((item) => {
        if (!item || typeof item.word !== "string" || !item.word.trim()) {
          throw new SourceAdapterError("WEIBO_INVALID_RESPONSE", "微博热搜条目缺少关键词。");
        }
        const url = new URL("https://s.weibo.com/weibo");
        const searchTerm = typeof item.word_scheme === "string" && item.word_scheme.trim()
          ? item.word_scheme
          : item.word;
        url.searchParams.set("q", searchTerm);
        return normalizeRawItem("weibo", {
          externalId: item.word,
          title: typeof item.note === "string" && item.note.trim() ? item.note : item.word,
          url: url.toString(),
          rawPayload: item
        });
      });
    }
  };
}
