import { createCollectionRun, launchCollectionRun } from "./collection-runs.js";
import { collectionCreatedPayload } from "./realtime.js";

function log(logger, level, message, error) {
  if (typeof logger[level] === "function") {
    logger[level](message, ...(error ? [error] : []));
  }
}

export async function runScheduledCollection({
  prisma,
  createRun = createCollectionRun,
  launch = launchCollectionRun,
  emit = () => {},
  logger = console
}) {
  try {
    const run = await createRun(prisma, undefined, { triggerType: "cron" });
    try {
      emit("collection:created", collectionCreatedPayload(run));
    } catch (error) {
      log(logger, "error", "Could not emit cron collection-created event.", error);
    }
    launch(prisma, run.id, { emit });
    return { status: "started", runId: run.id };
  } catch (error) {
    if (error?.code === "RUN_ALREADY_ACTIVE") {
      log(logger, "info", "CRON_RUN_SKIPPED:RUN_ALREADY_ACTIVE");
      return { status: "skipped", reason: "RUN_ALREADY_ACTIVE" };
    }
    log(logger, "error", "CRON_RUN_FAILED", error);
    return { status: "failed" };
  }
}

export function registerCollectionCron({
  cron,
  enabled,
  expression,
  prisma,
  createRun,
  launch,
  emit,
  logger = console
}) {
  if (!enabled) {
    return null;
  }
  if (!cron.validate(expression)) {
    throw new Error("CRON_EXPRESSION is not a valid cron expression.");
  }

  return cron.schedule(expression, () => runScheduledCollection({
    prisma,
    createRun,
    launch,
    emit,
    logger
  }));
}
