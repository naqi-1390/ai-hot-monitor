import { request } from "./request.js";
import { hotItemsQuery } from "../lib/query.js";

export function getHotItems(filters, options) {
  const query = hotItemsQuery(filters);
  return request(`/api/hot-items${query ? `?${query}` : ""}`, options);
}

export async function getHotItem(id, options) {
  const result = await request(`/api/hot-items/${encodeURIComponent(id)}`, options);
  return result.data;
}
