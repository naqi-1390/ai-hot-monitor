import { ApiError, notFound } from "../lib/api-error.js";
import { SOURCE_NAMES } from "../adapters/contract.js";
import { executeQueuedCollectionRun } from "./source-runner.js";

export const SOURCES = SOURCE_NAMES;

let createQueue = Promise.resolve();

async function withCreateLock(operation) {
  const previous = createQueue;
  let release;
  createQueue = new Promise((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}

export async function createCollectionRun(prisma, keywordIds, { triggerType = "manual" } = {}) {
  if (triggerType !== "manual" && triggerType !== "cron") {
    throw new TypeError("triggerType must be manual or cron.");
  }

  return withCreateLock(() => prisma.$transaction(async (transaction) => {
    const selectedKeywords = await transaction.keyword.findMany({
      where: {
        enabled: true,
        deletedAt: null,
        ...(keywordIds ? { id: { in: keywordIds } } : {})
      },
      select: {
        id: true,
        term: true,
        expansionEnabled: true,
        expansionCacheTtlHours: true
      }
    });

    if (keywordIds && selectedKeywords.length !== keywordIds.length) {
      throw new ApiError(400, "INVALID_KEYWORDS", "All keywordIds must refer to enabled, non-deleted keywords.");
    }

    if (selectedKeywords.length === 0) {
      throw new ApiError(400, "NO_ENABLED_KEYWORDS", "No enabled keywords are available for this run.");
    }

    const activeRun = await transaction.collectionRun.findFirst({
      where: {
        status: {
          in: ["queued", "running"]
        }
      },
      select: { id: true }
    });

    if (activeRun) {
      throw new ApiError(409, "RUN_ALREADY_ACTIVE", "A collection run is already queued or running.");
    }

    return transaction.collectionRun.create({
      data: {
        triggerType,
        status: "queued",
        keywordCount: selectedKeywords.length,
        sources: {
          create: SOURCES.map((source) => ({ source, status: "pending" }))
        },
        keywords: {
          create: selectedKeywords.map((keyword) => ({
            termSnapshot: keyword.term,
            expansionEnabledSnapshot: keyword.expansionEnabled,
            expansionCacheTtlHoursSnapshot: keyword.expansionCacheTtlHours,
            keyword: {
              connect: { id: keyword.id }
            }
          }))
        }
      },
      include: {
        sources: true,
        keywords: {
          select: {
            keywordId: true,
            termSnapshot: true,
            expansionEnabledSnapshot: true,
            expansionCacheTtlHoursSnapshot: true
          }
        }
      }
    });
  }));
}

export async function listCollectionRuns(prisma, { page, pageSize, status }) {
  const where = status ? { status } : {};
  const [runs, total] = await prisma.$transaction([
    prisma.collectionRun.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize
    }),
    prisma.collectionRun.count({ where })
  ]);

  return {
    data: runs,
    meta: { page, pageSize, total }
  };
}

export async function getCollectionRun(prisma, id) {
  const run = await prisma.collectionRun.findUnique({
    where: { id },
    include: {
      sources: {
        orderBy: { source: "asc" }
      },
      keywords: {
        select: {
          keywordId: true,
          termSnapshot: true,
          expansionEnabledSnapshot: true,
          expansionCacheTtlHoursSnapshot: true
        }
      }
    }
  });

  if (!run) {
    throw notFound("Collection run");
  }

  return {
    ...run,
    keywords: run.keywords.map(({ keywordId, termSnapshot }) => ({
      id: keywordId,
      term: termSnapshot
    }))
  };
}

export function launchCollectionRun(prisma, runId, { emit = () => {} } = {}) {
  setImmediate(() => {
    executeQueuedCollectionRun(prisma, runId, { emit }).catch((error) => {
      console.error(`Collection run ${runId} failed:`, error);
    });
  });
}

export async function recoverInterruptedCollectionRuns(prisma) {
  const interruptedAt = new Date();
  return prisma.$transaction(async (transaction) => {
    const runningRuns = await transaction.collectionRun.findMany({
      where: { status: "running" },
      select: { id: true }
    });
    const runIds = runningRuns.map(({ id }) => id);
    if (runIds.length === 0) {
      return 0;
    }

    await transaction.sourceRun.updateMany({
      where: {
        runId: { in: runIds },
        status: { in: ["pending", "running"] }
      },
      data: {
        status: "failed",
        finishedAt: interruptedAt,
        errorCode: "RUN_INTERRUPTED",
        errorMessage: "Server restarted before this source run reached a terminal state."
      }
    });

    await transaction.collectionRun.updateMany({
      where: {
        id: { in: runIds },
        status: "running"
      },
      data: {
        status: "failed",
        finishedAt: interruptedAt,
        errorSummary: "RUN_INTERRUPTED:1"
      }
    });

    return runIds.length;
  });
}

export async function resumeQueuedCollectionRuns(prisma, { launch = launchCollectionRun } = {}) {
  await recoverInterruptedCollectionRuns(prisma);
  const queuedRuns = await prisma.collectionRun.findMany({
    where: { status: "queued" },
    select: { id: true },
    orderBy: { createdAt: "asc" }
  });

  for (const run of queuedRuns) {
    launch(prisma, run.id);
  }
}
