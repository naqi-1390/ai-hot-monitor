import { request } from "./request.js";

export async function getKeywords(options) {
  const result = await request("/api/keywords?includeDisabled=true", options);
  return result.data;
}

export async function createKeyword(keyword, options) {
  const result = await request("/api/keywords", {
    ...options,
    method: "POST",
    body: keyword
  });
  return result.data;
}

export async function updateKeyword(id, changes, options) {
  const result = await request(`/api/keywords/${encodeURIComponent(id)}`, {
    ...options,
    method: "PATCH",
    body: changes
  });
  return result.data;
}

export async function deleteKeyword(id, options) {
  const result = await request(`/api/keywords/${encodeURIComponent(id)}`, {
    ...options,
    method: "DELETE"
  });
  return result.data;
}
