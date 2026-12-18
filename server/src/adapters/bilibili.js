import { normalizeRawItem } from "./contract.js";
import { fetchText, mapWithConcurrency } from "./http-client.js";
import { assertPublicPage, extractAnchors } from "./html.js";

const endpoint = "https://search.bilibili.com/all";

export function createBilibiliAdapter({ fetchImpl = globalThis.fetch, maxItems = 100 } = {}) {
  return {
    source: "bilibili",
    async fetch({ keywords, signal }) {
      const pages = await mapWithConcurrency(keywords, 3, async (keyword) => {
        const url = new URL(endpoint);
        url.searchParams.set("keyword", keyword);

        const html = await fetchText(url, {
          fetchImpl,
          signal,
          headers: { Accept: "text/html,application/xhtml+xml" }
        });
        assertPublicPage(html, "哔哩哔哩");
        return extractAnchors(html, url, ({ attributes, url: resultUrl }) => (
          resultUrl.hostname.endsWith("bilibili.com")
          && /\/video\/(?:BV|av)/i.test(resultUrl.pathname)
          && Boolean(attributes.title)
        ));
      });

      const items = [];
      for (const page of pages) {
        for (const result of page) {
          const title = result.attributes.title || result.text;
          if (!title) {
            continue;
          }
          const videoId = /\/video\/(BV[\w]+|av\d+)/i.exec(new URL(result.url).pathname)?.[1] ?? null;
          items.push(normalizeRawItem("bilibili", {
            externalId: videoId,
            title,
            url: result.url,
            rawPayload: {
              title,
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
