import { request } from "./request.js";
import { serializeQuery } from "../lib/query.js";

export function getCollectionRuns(filters, options) {
  const query = serializeQuery(filters);
  return request(`/api/collection-runs${query ? `?${query}` : ""}`, options);
}

export async function createCollectionRun(keywordIds, options) {
  const result = await request("/api/collection-runs", {
    ...options,
    method: "POST",
    ...(keywordIds === undefined ? {} : { body: { keywordIds } })
  });
  return result.data;
}

export async function getCollectionRun(id, options) {
  const result = await request(`/api/collection-runs/${encodeURIComponent(id)}`, options);
  return result.data;
}
