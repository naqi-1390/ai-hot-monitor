import { SourceAdapterError, normalizeRawItem } from "./contract.js";
import { fetchJson, mapWithConcurrency } from "./http-client.js";

const baseUrl = "https://hacker-news.firebaseio.com/v0";

export function createHackerNewsAdapter({
  fetchImpl = globalThis.fetch,
  maxItems = 100,
  maxStories = 100
} = {}) {
  return {
    source: "hackernews",
    async fetch({ signal }) {
      const storyIds = await fetchJson(`${baseUrl}/newstories.json`, { fetchImpl, signal });
      if (!Array.isArray(storyIds)) {
        throw new SourceAdapterError("INVALID_RESPONSE", "Hacker News returned an invalid story list.");
      }

      const ids = storyIds.slice(0, Math.min(maxItems, maxStories));
      const stories = await mapWithConcurrency(ids, 8, async (id) => {
        try {
          return await fetchJson(`${baseUrl}/item/${encodeURIComponent(id)}.json`, {
            fetchImpl,
            signal
          });
        } catch (error) {
          if (error.code === "HTTP_404") {
            return null;
          }
          throw error;
        }
      });

      return stories
        .filter((story) => story && story.type === "story" && typeof story.title === "string")
        .slice(0, maxItems)
        .map((story) => normalizeRawItem("hackernews", {
          externalId: String(story.id),
          title: story.title,
          content: story.text ?? null,
          url: story.url ?? `https://news.ycombinator.com/item?id=${story.id}`,
          author: story.by ?? null,
          publishedAt: Number.isFinite(story.time) ? new Date(story.time * 1000) : null,
          rawPayload: story
        }));
    }
  };
}
