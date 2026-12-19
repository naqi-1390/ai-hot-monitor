import "dotenv/config";

function readBoolean(name, fallback) {
  const value = process.env[name];
  if (value === undefined) {
    return fallback;
  }

  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }

  throw new Error(`${name} must be "true" or "false".`);
}

function readInteger(name, fallback, min, max) {
  const rawValue = process.env[name];
  if (rawValue === undefined) {
    return fallback;
  }

  if (!/^\d+$/.test(rawValue)) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }

  const value = Number(rawValue);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

export const env = Object.freeze({
  port,
  clientUrl: process.env.CLIENT_URL ?? "http://localhost:5173",
  databaseUrl: process.env.DATABASE_URL ?? "file:./dev.db",
  cronEnabled: readBoolean("CRON_ENABLED", true),
  cronExpression: process.env.CRON_EXPRESSION ?? "0 */30 * * * *",
  sourceTimeoutMs: readInteger("SOURCE_TIMEOUT_MS", 10000, 100, 120000),
  sourceMaxItems: readInteger("SOURCE_MAX_ITEMS", 100, 1, 500),
  hnMaxStories: readInteger("HN_MAX_STORIES", 100, 1, 500),
  aiMaxItemsPerRun: readInteger("AI_MAX_ITEMS_PER_RUN", 100, 1, 500),
  aiConcurrency: readInteger("AI_CONCURRENCY", 5, 1, 20),
  aiRequestTimeoutMs: readInteger("AI_REQUEST_TIMEOUT_MS", 30000, 100, 120000),
  openRouterApiKey: process.env.OPENROUTER_API_KEY ?? "",
  openRouterModel: process.env.OPENROUTER_MODEL ?? "deepseek/deepseek-v4.1-flash",
  twitterApiIoKey: process.env.TWITTERAPI_IO_KEY ?? ""
});
