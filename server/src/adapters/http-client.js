import { SourceAdapterError } from "./contract.js";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export async function fetchText(url, {
  fetchImpl = globalThis.fetch,
  signal,
  headers = {},
  maxResponseBytes = MAX_RESPONSE_BYTES
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new SourceAdapterError("FETCH_UNAVAILABLE", "The runtime does not provide a fetch implementation.");
  }

  let response;
  try {
    response = await fetchImpl(url, {
      headers,
      signal,
      redirect: "follow"
    });
  } catch (error) {
    if (signal?.aborted || error?.name === "AbortError" || error?.name === "TimeoutError") {
      throw new SourceAdapterError("SOURCE_TIMEOUT", "The source request timed out.");
    }
    throw new SourceAdapterError("NETWORK_ERROR", "The source request failed.");
  }

  if (!response || typeof response.text !== "function") {
    throw new SourceAdapterError("INVALID_RESPONSE", "The source returned an invalid HTTP response.");
  }
  if (!response.ok) {
    throw new SourceAdapterError(`HTTP_${response.status}`, `The source returned HTTP ${response.status}.`);
  }

  const declaredLength = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
    await response.body?.cancel?.();
    throw new SourceAdapterError("RESPONSE_TOO_LARGE", "The source response exceeded the size limit.");
  }

  let text;
  try {
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      const chunks = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        totalBytes += value.byteLength;
        if (totalBytes > maxResponseBytes) {
          await reader.cancel();
          throw new SourceAdapterError("RESPONSE_TOO_LARGE", "The source response exceeded the size limit.");
        }
        chunks.push(Buffer.from(value));
      }
      text = Buffer.concat(chunks).toString("utf8");
    } else {
      text = await response.text();
      if (Buffer.byteLength(text, "utf8") > maxResponseBytes) {
        throw new SourceAdapterError("RESPONSE_TOO_LARGE", "The source response exceeded the size limit.");
      }
    }
  } catch (error) {
    if (error instanceof SourceAdapterError) {
      throw error;
    }
    if (signal?.aborted || error?.name === "AbortError" || error?.name === "TimeoutError") {
      throw new SourceAdapterError("SOURCE_TIMEOUT", "The source response timed out.");
    }
    throw new SourceAdapterError("INVALID_RESPONSE", "The source response body could not be read.");
  }

  return text;
}

export async function fetchJson(url, options) {
  const text = await fetchText(url, options);
  try {
    return JSON.parse(text);
  } catch {
    throw new SourceAdapterError("INVALID_JSON", "The source returned invalid JSON.");
  }
}

export async function mapWithConcurrency(values, limit, mapper) {
  const results = new Array(values.length);
  let nextIndex = 0;

  async function worker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= values.length) {
        return;
      }
      results[index] = await mapper(values[index], index);
    }
  }

  const workerCount = Math.min(values.length, limit);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
