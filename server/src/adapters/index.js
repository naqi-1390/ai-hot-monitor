import { env } from "../config/env.js";
import { createBaiduAdapter } from "./baidu.js";
import { createBilibiliAdapter } from "./bilibili.js";
import { createBingAdapter } from "./bing.js";
import { createHackerNewsAdapter } from "./hackernews.js";
import { createTwitterAdapter } from "./twitter.js";
import { createWeiboAdapter } from "./weibo.js";

export function createAdapters({
  fetchImpl = globalThis.fetch,
  config = env
} = {}) {
  return [
    createTwitterAdapter({
      fetchImpl,
      apiKey: config.twitterApiIoKey,
      maxItems: config.sourceMaxItems
    }),
    createBingAdapter({
      fetchImpl,
      maxItems: config.sourceMaxItems
    }),
    createHackerNewsAdapter({
      fetchImpl,
      maxItems: config.sourceMaxItems,
      maxStories: config.hnMaxStories
    }),
    createBaiduAdapter({
      fetchImpl,
      maxItems: config.sourceMaxItems
    }),
    createBilibiliAdapter({
      fetchImpl,
      maxItems: config.sourceMaxItems
    }),
    createWeiboAdapter({
      fetchImpl,
      maxItems: config.sourceMaxItems
    })
  ];
}
