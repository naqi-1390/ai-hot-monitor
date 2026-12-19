import { request } from "./request.js";

export async function getDashboardSummary(range, options) {
  const result = await request(`/api/dashboard/summary?range=${encodeURIComponent(range)}`, options);
  return result.data;
}
