import { normalizeRawItem } from "./contract.js";
import { fetchText, mapWithConcurrency } from "./http-client.js";
import { assertPublicPage, extractAnchors } from "./html.js";

const endpoint = "https://www.baidu.com/s";

export function createBaiduAdapter({ fetchImpl = globalThis.fetch, maxItems = 100 } = {}) {
  return {
    source: "baidu",
    async fetch({ keywords, signal }) {
      const pages = await mapWithConcurrency(keywords, 3, async (keyword) => {
        const url = new URL(endpoint);
        url.searchParams.set("wd", keyword);
        url.searchParams.set("rn", String(Math.min(maxItems, 50)));

        const html = await fetchText(url, {
          fetchImpl,
          signal,
          headers: { Accept: "text/html,application/xhtml+xml" }
        });
        assertPublicPage(html, "百度");
        return extractAnchors(html, url, ({ attributes, url: resultUrl }) => (
          attributes.class?.includes("c-title-text") === true
          || (resultUrl.hostname.endsWith("baidu.com")
            && resultUrl.pathname.includes("/link")
            && resultUrl.searchParams.has("url"))
        ));
      });

      const items = [];
      for (const page of pages) {
        for (const result of page) {
          items.push(normalizeRawItem("baidu", {
            externalId: new URL(result.url).searchParams.get("url") ?? result.url,
            title: result.text,
            url: result.url,
            rawPayload: {
              title: result.text,
              url: result.url,
              page: "public-search"
            }
          }));
          if (items.length >= maxItems) {
            return items.slice(0, maxItems);
          }
        }
      }
      return items;
    }
  };
}
