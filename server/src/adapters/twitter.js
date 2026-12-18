import { SourceAdapterError, normalizeRawItem } from "./contract.js";
import { fetchJson } from "./http-client.js";

const endpoint = "https://api.twitterapi.io/twitter/tweet/advanced_search";

export function createTwitterAdapter({ fetchImpl = globalThis.fetch, apiKey = "", maxItems = 100 } = {}) {
  return {
    source: "twitter",
    async fetch({ keywords, signal }) {
      if (!apiKey) {
        throw new SourceAdapterError(
          "MISSING_API_KEY",
          "twitterapi.io API key is not configured.",
          "skipped"
        );
      }

      const items = [];
      for (const keyword of keywords) {
        if (keyword.length > 512) {
          throw new SourceAdapterError("QUERY_TOO_LONG", "Twitter search query exceeds 512 characters.");
        }
        let cursor = "";
        do {
          const url = new URL(endpoint);
          url.searchParams.set("query", keyword);
          url.searchParams.set("queryType", "Latest");
          if (cursor) {
            url.searchParams.set("cursor", cursor);
          }

          const payload = await fetchJson(url, {
            fetchImpl,
            signal,
            headers: {
              "X-API-Key": apiKey,
              Accept: "application/json"
            }
          });
          if (!payload || !Array.isArray(payload.tweets)) {
            throw new SourceAdapterError("INVALID_RESPONSE", "twitterapi.io response is missing tweets.");
          }

          for (const tweet of payload.tweets) {
            const id = tweet.id === undefined || tweet.id === null ? null : String(tweet.id);
            const author = tweet.author;
            items.push(normalizeRawItem("twitter", {
              externalId: id,
              title: tweet.text,
              content: tweet.text,
              url: tweet.url ?? (id ? `https://x.com/i/status/${id}` : null),
              author: typeof author === "string" ? author : author?.userName ?? author?.name ?? null,
              publishedAt: tweet.createdAt ?? null,
              rawPayload: tweet
            }));
            if (items.length >= maxItems) {
              return items.slice(0, maxItems);
            }
          }

          const nextCursor = typeof payload.next_cursor === "string" ? payload.next_cursor : "";
          const hasMore = payload.has_more === true;
          if (!hasMore || !nextCursor || nextCursor === cursor) {
            break;
          }
          cursor = nextCursor;
        } while (items.length < maxItems);
      }

      return items;
    }
  };
}
