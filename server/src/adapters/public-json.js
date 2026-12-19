import { SourceAdapterError } from "./contract.js";
import { fetchText } from "./http-client.js";

const ACCESS_RESTRICTED_HTTP_STATUSES = new Set([401, 403, 412, 429]);
const VISITOR_WALL_PATTERN = /sina visitor system|访问过于频繁|系统检测到异常访问|请完成安全验证|请输入验证码|访问验证/i;
const RESTRICTED_MESSAGE_PATTERN = /访问受限|访问异常|请求频繁|访问过于频繁|安全验证|请输入验证码|需要登录|请先登录|被禁止访问|access denied|rate limit|forbidden|captcha required/i;

export const PUBLIC_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function publicJsonHeaders(referer, additionalHeaders = {}) {
  return {
    Accept: "application/json, text/plain, */*",
    Referer: referer,
    "User-Agent": PUBLIC_USER_AGENT,
    ...additionalHeaders
  };
}

function restrictedError(source, label, detail) {
  return new SourceAdapterError(
    `${source.toUpperCase()}_ACCESS_RESTRICTED`,
    `${label} public endpoint access was restricted${detail ? ` (${detail})` : ""}.`,
    "skipped"
  );
}

export function isVisitorWall(text) {
  return /^\s*(?:<!doctype html|<html|<head|<body)\b/i.test(text)
    && VISITOR_WALL_PATTERN.test(text.slice(0, 20_000));
}

export async function fetchPublicJson(source, label, url, {
  fetchImpl,
  signal,
  headers
}) {
  let text;
  try {
    text = await fetchText(url, { fetchImpl, signal, headers });
  } catch (error) {
    const status = /^HTTP_(\d{3})$/.exec(error?.code)?.[1];
    if (status && ACCESS_RESTRICTED_HTTP_STATUSES.has(Number(status))) {
      throw restrictedError(source, label, `HTTP ${status}`);
    }
    throw error;
  }

  if (isVisitorWall(text)) {
    throw restrictedError(source, label, "visitor or verification page");
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new SourceAdapterError(
      `${source.toUpperCase()}_INVALID_RESPONSE`,
      `${label} did not return valid JSON.`
    );
  }
}

export function assertPublicPayloadAllowed(source, label, payload) {
  const messages = [
    payload?.message,
    payload?.msg,
    payload?.error,
    payload?.data?.message,
    payload?.data?.msg
  ];
  const text = messages
    .filter((value) => typeof value === "string")
    .join(" ");

  if (RESTRICTED_MESSAGE_PATTERN.test(text)) {
    throw restrictedError(source, label, "access restriction reported by endpoint");
  }
}
