import { normalizeRawItem, SourceAdapterError } from "./contract.js";
import { fetchText, mapWithConcurrency } from "./http-client.js";
import { stripHtml } from "./html.js";
import { isVisitorWall, PUBLIC_USER_AGENT } from "./public-json.js";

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
  }));
}

export function createBingAdapter({ fetchImpl = globalThis.fetch, maxItems = 100 } = {}) {
  return {
    source: "bing",
    async fetch({ keywords, signal }) {
      const pages = await mapWithConcurrency(keywords, 3, async (keyword) => {
        const url = new URL(endpoint);
        url.searchParams.set("q", keyword);
        url.searchParams.set("format", "RSS");

        let xml;
        try {
          xml = await fetchText(url, {
            fetchImpl,
            signal,
            headers: {
              Accept: "application/rss+xml, application/xml;q=0.9",
              Referer: "https://www.bing.com/",
              "User-Agent": PUBLIC_USER_AGENT
            }
          });
        } catch (error) {
          if (/^HTTP_(401|403|412|429)$/.test(error?.code ?? "")) {
            throw new SourceAdapterError(
              "BING_ACCESS_RESTRICTED",
              `Bing News RSS access was restricted (${error.code.slice(5)}).`,
              "skipped"
            );
          }
          throw error;
        }
        if (isVisitorWall(xml)) {
          throw new SourceAdapterError(
            "BING_ACCESS_RESTRICTED",
            "Bing News returned a visitor or verification page.",
            "skipped"
          );
        }
        if (!/<rss\b/i.test(xml)) {
          throw new SourceAdapterError(
            "BING_NON_RSS_RESPONSE",
            "Bing News did not return an RSS feed; HTML scraping fallback is disabled."
          );
        }
        if (
          !/<channel\b/i.test(xml)
          || !/<\/channel\s*>/i.test(xml)
          || !/<\/rss\s*>/i.test(xml)
        ) {
          throw new SourceAdapterError("BING_INVALID_RSS_RESPONSE", "Bing News returned malformed RSS.");
        }
        const items = parseRssItems(xml);
        if (
          items.some((item) => !item.title)
          || (/<item(?:\s[^>]*)?>/i.test(xml) && items.length === 0)
        ) {
          throw new SourceAdapterError("BING_INVALID_RSS_RESPONSE", "Bing News RSS contains a malformed item.");
        }
        return items;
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
