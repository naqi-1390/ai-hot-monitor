export function decodeHtml(value) {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_match, code) => {
      const number = code[0].toLowerCase() === "x"
        ? Number.parseInt(code.slice(1), 16)
        : Number.parseInt(code, 10);
      return Number.isInteger(number) && number >= 0 && number <= 0x10ffff
        ? String.fromCodePoint(number)
        : "";
    });
}

export function stripHtml(value) {
  return decodeHtml(value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim());
}

function readAttributes(source) {
  const attributes = {};
  const pattern = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;

  while ((match = pattern.exec(source)) !== null) {
    attributes[match[1].toLowerCase()] = decodeHtml(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attributes;
}

export function extractAnchors(html, baseUrl, predicate = () => true) {
  const anchors = [];
  const pattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = pattern.exec(html)) !== null) {
    const attributes = readAttributes(match[1]);
    const text = stripHtml(match[2]);
    if (!attributes.href || !text) {
      continue;
    }

    let url;
    try {
      url = new URL(attributes.href, baseUrl);
    } catch {
      continue;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      continue;
    }
    if (predicate({ attributes, text, url })) {
      anchors.push({ attributes, text, url: url.toString() });
    }
  }

  return anchors;
}

export function assertPublicPage(html, expectedMarker) {
  if (/(captcha|verify you are human|安全验证|请输入验证码|访问过于频繁|<title[^>]*>[^<]*(?:登录|login))/i.test(html)) {
    const error = new Error("The source requires a challenge or is rate limited.");
    error.code = "ACCESS_RESTRICTED";
    error.status = "skipped";
    throw error;
  }
  if (!html.toLowerCase().includes(expectedMarker.toLowerCase())) {
    const error = new Error("The source response did not match the expected public page.");
    error.code = "UNSUPPORTED_RESPONSE";
    throw error;
  }
}
