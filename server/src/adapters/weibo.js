import { normalizeRawItem } from "./contract.js";
import { fetchText } from "./http-client.js";
import { assertPublicPage, extractAnchors } from "./html.js";

const endpoint = "https://s.weibo.com/top/summary";

export function createWeiboAdapter({ fetchImpl = globalThis.fetch, maxItems = 100 } = {}) {
  return {
    source: "weibo",
    async fetch({ signal }) {
      const html = await fetchText(endpoint, {
        fetchImpl,
        signal,
        headers: { Accept: "text/html,application/xhtml+xml" }
      });
      assertPublicPage(html, "微博");

      return extractAnchors(html, endpoint, ({ url }) => (
        url.hostname === "s.weibo.com"
        && url.pathname === "/weibo"
        && url.searchParams.has("q")
      ))
        .slice(0, maxItems)
        .map((result) => normalizeRawItem("weibo", {
          externalId: new URL(result.url).searchParams.get("q"),
          title: result.text,
          url: result.url,
          rawPayload: {
            title: result.text,
            url: result.url,
            page: "public-hot-search"
          }
        }));
    }
  };
}
