import { normalizeRawItem } from "./contract.js";
import { fetchText, mapWithConcurrency } from "./http-client.js";
import { stripHtml } from "./html.js";

const endpoint = "https://www.bing.com/news/search";

function readXmlTag(block, tag) {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const match = pattern.exec(block);
  if (!match) {
    return null;
  }

  const value = match[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1");
  return stripHtml(value);
}

function parseRssItems(xml) {
  const matches = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) ?? [];
  return matches.map((block) => ({
    externalId: readXmlTag(block, "guid"),
    title: readXmlTag(block, "title"),
    content: readXmlTag(block, "description"),
    url: readXmlTag(block, "link"),
    author: readXmlTag(block, "source"),
    publishedAt: readXmlTag(block, "pubDate"),
    rawPayload: { xml: block }
  })).filter((item) => item.title);
}

export function createBingAdapter({ fetchImpl = globalThis.fetch, maxItems = 100 } = {}) {
  return {
    source: "bing",
    async fetch({ keywords, signal }) {
      const pages = await mapWithConcurrency(keywords, 3, async (keyword) => {
        const url = new URL(endpoint);
        url.searchParams.set("q", keyword);
        url.searchParams.set("format", "RSS");

        const xml = await fetchText(url, {
          fetchImpl,
          signal,
          headers: {
            Accept: "application/rss+xml, application/xml;q=0.9"
          }
        });
        if (!/<rss\b/i.test(xml) || !/<channel\b/i.test(xml)) {
          throw new Error("Bing News response is not a valid RSS feed.");
        }
        return parseRssItems(xml);
      });

      const items = [];
      for (const page of pages) {
        for (const item of page) {
          items.push(normalizeRawItem("bing", item));
          if (items.length >= maxItems) {
            return items.slice(0, maxItems);
          }
        }
      }
      return items;
    }
  };
}
