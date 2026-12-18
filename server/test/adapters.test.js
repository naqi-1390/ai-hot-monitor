import assert from "node:assert/strict";
import test from "node:test";
import { createBaiduAdapter } from "../src/adapters/baidu.js";
import { createBilibiliAdapter } from "../src/adapters/bilibili.js";
import { createBingAdapter } from "../src/adapters/bing.js";
import { createHackerNewsAdapter } from "../src/adapters/hackernews.js";
import { SourceAdapterError } from "../src/adapters/contract.js";
import { createTwitterAdapter } from "../src/adapters/twitter.js";
import { createWeiboAdapter } from "../src/adapters/weibo.js";

function fakeResponse(body, headers = { "content-type": "application/json" }) {
  return new Response(body, {
    status: 200,
    headers
  });
}

test("Twitter skips without a key and does not call fetch", async () => {
  let fetchCalls = 0;
  const adapter = createTwitterAdapter({
    apiKey: "",
    fetchImpl: async () => {
      fetchCalls += 1;
      return fakeResponse("{}");
    }
  });

  await assert.rejects(
    adapter.fetch({ keywords: ["AI"], signal: new AbortController().signal }),
    (error) => error instanceof SourceAdapterError && error.status === "skipped"
  );
  assert.equal(fetchCalls, 0);
});

test("Twitter sends the documented search parameters and normalizes results", async () => {
  let requestUrl;
  let authHeader;
  const adapter = createTwitterAdapter({
    apiKey: "test-key",
    fetchImpl: async (url, options) => {
      requestUrl = new URL(url);
      authHeader = options.headers["X-API-Key"];
      return fakeResponse(JSON.stringify({
        tweets: [{
          id: "tweet-1",
          text: "A public post",
          url: "https://x.com/example/status/tweet-1",
          createdAt: "2026-12-18T10:00:00Z",
          author: { userName: "example" }
        }],
        has_more: false,
        next_cursor: ""
      }));
    }
  });

  const items = await adapter.fetch({ keywords: ["AI research"], signal: new AbortController().signal });
  assert.equal(requestUrl.pathname, "/twitter/tweet/advanced_search");
  assert.equal(requestUrl.searchParams.get("query"), "AI research");
  assert.equal(requestUrl.searchParams.get("queryType"), "Latest");
  assert.equal(authHeader, "test-key");
  assert.equal(items[0].externalId, "tweet-1");
  assert.equal(items[0].author, "example");
});

test("Bing parses RSS items and preserves source identity", async () => {
  const xml = `<rss><channel><item>
    <guid>bing-item-1</guid><title><![CDATA[AI &amp; news]]></title>
    <link>https://news.example/item</link><description>Summary text</description>
    <pubDate>Fri, 18 Dec 2026 10:00:00 GMT</pubDate>
  </item></channel></rss>`;
  const adapter = createBingAdapter({
    fetchImpl: async () => fakeResponse(xml, { "content-type": "application/rss+xml" })
  });

  const items = await adapter.fetch({ keywords: ["AI"], signal: new AbortController().signal });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "AI & news");
  assert.equal(items[0].externalId, "bing-item-1");
  assert.equal(items[0].url, "https://news.example/item");
});

test("Hacker News respects the configured story limit", async () => {
  const requests = [];
  const adapter = createHackerNewsAdapter({
    maxItems: 2,
    maxStories: 2,
    fetchImpl: async (url) => {
      const parsed = new URL(url);
      requests.push(parsed.pathname);
      if (parsed.pathname.endsWith("/newstories.json")) {
        return fakeResponse(JSON.stringify([1, 2, 3]));
      }
      const id = Number(parsed.pathname.match(/item\/(\d+)\.json/)[1]);
      return fakeResponse(JSON.stringify({
        id,
        type: "story",
        title: `Story ${id}`,
        time: 1797588000,
        by: "author"
      }));
    }
  });

  const items = await adapter.fetch({ keywords: ["AI"], signal: new AbortController().signal });
  assert.equal(items.length, 2);
  assert.equal(requests.length, 3);
  assert.equal(items[1].externalId, "2");
});

test("public-page adapters parse only supported public results", async () => {
  const responses = [
    `<html><title>百度</title><h3><a class="c-title-text" href="https://www.baidu.com/link?url=baidu-id">Baidu result</a></h3></html>`,
    `<html><title>哔哩哔哩</title><a href="https://www.bilibili.com/video/BV123" title="Bili result">watch</a></html>`,
    `<html><title>微博</title><a href="https://s.weibo.com/weibo?q=%23AI%23">AI trend</a></html>`
  ];
  let index = 0;
  const fetchImpl = async () => fakeResponse(responses[index++], { "content-type": "text/html" });
  const signal = new AbortController().signal;

  const baidu = await createBaiduAdapter({ fetchImpl }).fetch({ keywords: ["AI"], signal });
  const bilibili = await createBilibiliAdapter({ fetchImpl }).fetch({ keywords: ["AI"], signal });
  const weibo = await createWeiboAdapter({ fetchImpl }).fetch({ signal });

  assert.equal(baidu[0].source, "baidu");
  assert.equal(bilibili[0].externalId, "BV123");
  assert.equal(weibo[0].source, "weibo");
});
