import { createHash } from "node:crypto";

export const SOURCE_NAMES = Object.freeze([
  "twitter",
  "bing",
  "hackernews",
  "baidu",
  "bilibili",
  "weibo"
]);

export class SourceAdapterError extends Error {
  constructor(code, message, status = "failed") {
    super(message);
    this.name = "SourceAdapterError";
    this.code = code;
    this.status = status;
  }
}

export function normalizeRawItem(source, item) {
  if (!SOURCE_NAMES.includes(source)) {
    throw new SourceAdapterError("INVALID_SOURCE", "Adapter returned an unsupported source.");
  }
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new SourceAdapterError("INVALID_ITEM", "Adapter returned a malformed item.");
  }

  const title = typeof item.title === "string" ? item.title.trim() : "";
  if (!title) {
    throw new SourceAdapterError("INVALID_ITEM", "Adapter item is missing a title.");
  }

  const optionalString = (value, field) => {
    if (value === undefined || value === null || value === "") {
      return null;
    }
    if (typeof value !== "string") {
      throw new SourceAdapterError("INVALID_ITEM", `${field} must be a string or null.`);
    }
    return value.trim() || null;
  };

  let publishedAt = null;
  if (item.publishedAt !== undefined && item.publishedAt !== null && item.publishedAt !== "") {
    const date = new Date(item.publishedAt);
    if (!Number.isNaN(date.getTime())) {
      publishedAt = date;
    }
  }

  const rawPayload = item.rawPayload ?? item;
  if (!rawPayload || typeof rawPayload !== "object") {
    throw new SourceAdapterError("INVALID_ITEM", "rawPayload must be an object.");
  }

  return {
    source,
    externalId: optionalString(item.externalId, "externalId"),
    title,
    content: optionalString(item.content, "content"),
    url: optionalString(item.url, "url"),
    author: optionalString(item.author, "author"),
    publishedAt,
    rawPayload
  };
}

export function createSourceItemKey(item) {
  let identity;

  if (item.externalId) {
    identity = `id:${item.externalId}`;
  } else if (item.url) {
    identity = `url:${item.url}`;
  } else {
    identity = `text:${item.title.trim().replace(/\s+/g, " ")}\n${(item.content ?? "").trim().replace(/\s+/g, " ")}`;
  }

  return createHash("sha256").update(identity).digest("hex");
}
