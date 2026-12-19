import { hotItemsQuery } from "./query.js";

function splitHash(hash) {
  const route = (hash.startsWith("#") ? hash.slice(1) : hash) || "/dashboard";
  const separator = route.indexOf("?");
  const pathname = separator === -1 ? route : route.slice(0, separator);
  const query = separator === -1 ? "" : route.slice(separator + 1);
  return { pathname, params: new URLSearchParams(query) };
}

export function parseRoute(hash) {
  const { pathname, params } = splitHash(hash);

  if (pathname === "/dashboard") {
    return {
      page: "dashboard",
      range: params.get("range") === "7d" ? "7d" : "today"
    };
  }
  if (pathname === "/hot/items") {
    return { page: "hot-items", params };
  }
  const hotItemMatch = /^\/hot\/items\/([^/]+)$/.exec(pathname);
  if (hotItemMatch) {
    try {
      return {
        page: "hot-item-detail",
        id: decodeURIComponent(hotItemMatch[1]),
        returnTo: params.get("return")
      };
    } catch {
      return { page: "not-found" };
    }
  }
  if (pathname === "/keywords") {
    return { page: "keywords" };
  }
  if (pathname === "/collection-runs") {
    return { page: "collection-runs" };
  }
  const runMatch = /^\/collection-runs\/([^/]+)$/.exec(pathname);
  if (runMatch) {
    try {
      return { page: "collection-run-detail", id: decodeURIComponent(runMatch[1]) };
    } catch {
      return { page: "not-found" };
    }
  }

  return { page: "not-found" };
}

export function routeHash(pathname, values = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== null && value !== undefined && String(value) !== "") {
      query.set(key, String(value));
    }
  }
  const serialized = query.toString();
  return `#${pathname}${serialized ? `?${serialized}` : ""}`;
}

export function hotListHash(filters) {
  const query = hotItemsQuery(filters);
  return `#/hot/items${query ? `?${query}` : ""}`;
}

export function hotDetailHash(id, returnTo) {
  return routeHash(`/hot/items/${encodeURIComponent(id)}`, { return: returnTo });
}
