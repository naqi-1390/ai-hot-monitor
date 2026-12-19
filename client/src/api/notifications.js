import { serializeQuery } from "../lib/query.js";
import { request } from "./request.js";

export async function getNotifications({
  page = 1,
  pageSize = 10,
  unreadOnly = false
} = {}, options) {
  const query = serializeQuery({ page, pageSize, unreadOnly });
  const result = await request(`/api/notifications?${query}`, options);
  return { data: result.data, meta: result.meta };
}

export async function markNotificationRead(id, read, options) {
  const { data } = await request(`/api/notifications/${encodeURIComponent(id)}`, {
    ...options,
    method: "PATCH",
    body: { read }
  });
  return data;
}

export async function markAllNotificationsRead(options) {
  const { data } = await request("/api/notifications/read-all", {
    ...options,
    method: "PATCH",
    body: {}
  });
  return data;
}
