import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

function readFixture(name) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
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

test("Bing parses the synthetic RSS contract and preserves source identity", async () => {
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

test("Bing reports redirected HTML as BING_NON_RSS_RESPONSE without scraping it", async () => {
  const fixture = readFixture("bing-homepage.json");
  let requestUrl;
  const adapter = createBingAdapter({
    fetchImpl: async (url) => {
      requestUrl = new URL(url);
      return fakeResponse(fixture.body, { "content-type": fixture._capture.contentType });
    }
  });

  await assert.rejects(
    adapter.fetch({ keywords: ["OpenAI"], signal: new AbortController().signal }),
    (error) => error instanceof SourceAdapterError
      && error.code === "BING_NON_RSS_RESPONSE"
      && error.status === "failed"
  );
  assert.equal(requestUrl.searchParams.get("format"), "RSS");
  assert.equal(requestUrl.searchParams.get("q"), "OpenAI");
});

test("Bing distinguishes a visitor wall from malformed RSS and valid empty RSS", async (t) => {
  const signal = new AbortController().signal;
  const visitorAdapter = createBingAdapter({
    fetchImpl: async () => fakeResponse(
      "<!doctype html><html><title>Sina Visitor System</title></html>",
      { "content-type": "text/html" }
    )
  });
  await t.test("visitor wall is skipped", async () => {
    await assert.rejects(
      visitorAdapter.fetch({ keywords: ["AI"], signal }),
      (error) => error instanceof SourceAdapterError
        && error.status === "skipped"
        && error.code === "BING_ACCESS_RESTRICTED"
    );
  });

  const malformedAdapter = createBingAdapter({
    fetchImpl: async () => fakeResponse("<rss><channel>")
  });
  await t.test("malformed RSS fails", async () => {
    await assert.rejects(
      malformedAdapter.fetch({ keywords: ["AI"], signal }),
      (error) => error instanceof SourceAdapterError
        && error.status === "failed"
        && error.code === "BING_INVALID_RSS_RESPONSE"
    );
  });

  const emptyAdapter = createBingAdapter({
    fetchImpl: async () => fakeResponse("<rss><channel></channel></rss>")
  });
  await t.test("valid empty RSS is empty", async () => {
    assert.deepEqual(await emptyAdapter.fetch({ keywords: ["AI"], signal }), []);
  });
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

test("Baidu fetches the public hot board once and maps the real JSON fixture", async () => {
  const fixture = readFixture("baidu-hotboard.json");
  const calls = [];
  const adapter = createBaiduAdapter({
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(url), headers: options.headers });
      return fakeResponse(JSON.stringify(fixture.response));
    }
  });

  const items = await adapter.fetch({
    keywords: ["AI", "人工智能"],
    signal: new AbortController().signal
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.href, "https://top.baidu.com/api/board?platform=wise&tab=realtime");
  assert.deepEqual(Object.keys(calls[0].headers).sort(), ["Accept", "Referer", "User-Agent"]);
  assert.equal(Object.hasOwn(calls[0].headers, "Cookie"), false);
  assert.equal(items.length, 1);
  assert.equal(items[0].source, "baidu");
  assert.equal(items[0].title, "习近平再次同这些领导人握手交流");
  assert.match(items[0].url, /^https:\/\/m\.baidu\.com\//);
});

test("Bilibili fetches the public popular list once and maps source fields", async () => {
  const fixture = readFixture("bilibili-popular.json");
  const calls = [];
  const adapter = createBilibiliAdapter({
    maxItems: 20,
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(url), headers: options.headers });
      return fakeResponse(JSON.stringify(fixture.response));
    }
  });
  const signal = new AbortController().signal;

  const items = await adapter.fetch({ keywords: ["AI", "人工智能"], signal });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.pathname, "/x/web-interface/popular");
  assert.equal(calls[0].url.searchParams.get("ps"), "20");
  assert.equal(calls[0].url.searchParams.get("pn"), "1");
  assert.deepEqual(Object.keys(calls[0].headers).sort(), ["Accept", "Referer", "User-Agent"]);
  assert.equal(items.length, 1);
  assert.equal(items[0].externalId, "BV1V1U4zTEuS");
  assert.equal(items[0].title, "在这个世界上，满10岁时，你会被锁在门外【AI全民制作人】");
  assert.equal(items[0].content, null);
  assert.equal(items[0].author, "CZKP");
  assert.equal(items[0].url, "https://b23.tv/BV1V1U4zTEuS");
  assert.equal(items[0].publishedAt.toISOString(), "2026-12-17T17:11:54.000Z");
});

test("Bilibili pagination is capped at five pages and never exceeds maxItems", async () => {
  const requests = [];
  const adapter = createBilibiliAdapter({
    maxItems: 137,
    fetchImpl: async (url) => {
      const parsed = new URL(url);
      requests.push(parsed.searchParams.get("pn"));
      const page = Number(parsed.searchParams.get("pn"));
      const list = Array.from({ length: 20 }, (_value, index) => {
        const id = (page - 1) * 20 + index + 1;
        return {
          bvid: `BV${id}`,
          title: `Video ${id}`,
          pubdate: 1797527514,
          owner: { name: "author" }
        };
      });
      return fakeResponse(JSON.stringify({ code: 0, data: { list, no_more: false } }));
    }
  });

  const items = await adapter.fetch({ signal: new AbortController().signal });

  assert.equal(requests.length, 5);
  assert.deepEqual(requests, ["1", "2", "3", "4", "5"]);
  assert.equal(items.length, 100);
});

test("Bilibili pagination stops at maxItems even when the final page is full", async () => {
  let calls = 0;
  const adapter = createBilibiliAdapter({
    maxItems: 43,
    fetchImpl: async (url) => {
      calls += 1;
      const page = Number(new URL(url).searchParams.get("pn"));
      const list = Array.from({ length: 20 }, (_value, index) => ({
        bvid: `BV${(page - 1) * 20 + index + 1}`,
        title: `Video ${(page - 1) * 20 + index + 1}`
      }));
      return fakeResponse(JSON.stringify({ code: 0, data: { list, no_more: false } }));
    }
  });

  const items = await adapter.fetch({ signal: new AbortController().signal });
  assert.equal(calls, 3);
  assert.equal(items.length, 43);
});

test("Bilibili uses aid as the fallback source identifier", async () => {
  const adapter = createBilibiliAdapter({
    maxItems: 1,
    fetchImpl: async () => fakeResponse(JSON.stringify({
      code: 0,
      data: {
        list: [{
          aid: 12345,
          title: "Video with aid only",
          owner: { name: "author" }
        }]
      }
    }))
  });

  const items = await adapter.fetch({ signal: new AbortController().signal });
  assert.equal(items[0].externalId, "12345");
  assert.equal(items[0].url, "https://www.bilibili.com/video/av12345");
});

test("Weibo fetches hot search once and sends only the allowed public headers", async () => {
  const fixture = readFixture("weibo-hotsearch.json");
  let requestUrl;
  let requestHeaders;
  const adapter = createWeiboAdapter({
    fetchImpl: async (url, options) => {
      requestUrl = new URL(url);
      requestHeaders = options.headers;
      return fakeResponse(JSON.stringify(fixture.response));
    }
  });

  const items = await adapter.fetch({
    keywords: ["AI", "人工智能"],
    signal: new AbortController().signal
  });

  assert.equal(requestUrl.href, "https://weibo.com/ajax/side/hotSearch");
  assert.deepEqual(Object.keys(requestHeaders).sort(), [
    "Accept", "Referer", "User-Agent", "X-Requested-With"
  ]);
  assert.equal(Object.hasOwn(requestHeaders, "Cookie"), false);
  assert.equal(items.length, 1);
  assert.equal(items[0].externalId, "日本上空出现大量乌鸦宛如末日景象");
  assert.equal(items[0].title, "日本上空出现大量乌鸦宛如末日景象");
  assert.equal(items[0].url, "https://s.weibo.com/weibo?q=%23%E6%97%A5%E6%9C%AC%E4%B8%8A%E7%A9%BA%E5%87%BA%E7%8E%B0%E5%A4%A7%E9%87%8F%E4%B9%8C%E9%B8%A6%E5%AE%9B%E5%A6%82%E6%9C%AB%E6%97%A5%E6%99%AF%E8%B1%A1%23");
});

test("Weibo title always uses word while note remains in the raw payload", async () => {
  const adapter = createWeiboAdapter({
    fetchImpl: async () => fakeResponse(JSON.stringify({
      ok: 1,
      data: {
        realtime: [{
          word: "topic word",
          note: "display note",
          word_scheme: "#topic word#"
        }]
      }
    }))
  });

  const items = await adapter.fetch({ signal: new AbortController().signal });

  assert.equal(items[0].title, "topic word");
  assert.equal(items[0].rawPayload.note, "display note");
});

test("Bilibili dash and whitespace descriptions normalize to null content", async (t) => {
  for (const [description, name] of [["-", "dash"], ["   ", "whitespace"]]) {
    await t.test(name, async () => {
      const adapter = createBilibiliAdapter({
        maxItems: 1,
        fetchImpl: async () => fakeResponse(JSON.stringify({
          code: 0,
          data: {
            list: [{
              bvid: "BV123",
              title: "Video title",
              desc: description
            }]
          }
        }))
      });

      const items = await adapter.fetch({ signal: new AbortController().signal });
      assert.equal(items[0].content, null);
    });
  }
});

test("valid empty public lists return empty arrays while malformed JSON structures fail", async (t) => {
  const cases = [
    ["Baidu", createBaiduAdapter, { success: true, data: { cards: [] } }, "BAIDU_INVALID_RESPONSE"],
    ["Bilibili", createBilibiliAdapter, { code: 0, data: { list: [] } }, "BILIBILI_INVALID_RESPONSE"],
    ["Weibo", createWeiboAdapter, { ok: 1, data: { realtime: [] } }, "WEIBO_INVALID_RESPONSE"]
  ];

  for (const [name, createAdapter, emptyPayload, invalidCode] of cases) {
    await t.test(name, async () => {
      const adapter = createAdapter({
        maxItems: 20,
        fetchImpl: async () => fakeResponse(JSON.stringify(emptyPayload))
      });
      assert.deepEqual(await adapter.fetch({ signal: new AbortController().signal }), []);

      const malformedAdapter = createAdapter({
        fetchImpl: async () => fakeResponse(JSON.stringify({ success: true, code: 0, ok: 1 }))
      });
      await assert.rejects(
        malformedAdapter.fetch({ signal: new AbortController().signal }),
        (error) => error instanceof SourceAdapterError
          && error.status === "failed"
          && error.code === invalidCode
      );
    });
  }
});

test("public adapters mark explicit access restrictions as skipped", async (t) => {
  await t.test("HTTP 403", async () => {
    const adapter = createBaiduAdapter({
      fetchImpl: async () => new Response("denied", { status: 403 })
    });
    await assert.rejects(
      adapter.fetch({ signal: new AbortController().signal }),
      (error) => error instanceof SourceAdapterError
        && error.status === "skipped"
        && error.code === "BAIDU_ACCESS_RESTRICTED"
    );
  });

  for (const code of [-352, -412]) {
    await t.test(`Bilibili code ${code}`, async () => {
      const adapter = createBilibiliAdapter({
        fetchImpl: async () => fakeResponse(JSON.stringify({ code, message: "request blocked" }))
      });
      await assert.rejects(
        adapter.fetch({ signal: new AbortController().signal }),
        (error) => error instanceof SourceAdapterError
          && error.status === "skipped"
          && error.code === "BILIBILI_ACCESS_RESTRICTED"
      );
    });
  }

  await t.test("visitor wall", async () => {
    const adapter = createWeiboAdapter({
      fetchImpl: async () => fakeResponse(
        "<!doctype html><html><title>Sina Visitor System</title></html>",
        { "content-type": "text/html" }
      )
    });
    await assert.rejects(
      adapter.fetch({ signal: new AbortController().signal }),
      (error) => error instanceof SourceAdapterError
        && error.status === "skipped"
        && error.code === "WEIBO_ACCESS_RESTRICTED"
    );
  });

  await t.test("endpoint-reported access restriction", async () => {
    const adapter = createWeiboAdapter({
      fetchImpl: async () => fakeResponse(JSON.stringify({
        ok: 0,
        msg: "访问过于频繁"
      }))
    });
    await assert.rejects(
      adapter.fetch({ signal: new AbortController().signal }),
      (error) => error instanceof SourceAdapterError
        && error.status === "skipped"
        && error.code === "WEIBO_ACCESS_RESTRICTED"
    );
  });
});
