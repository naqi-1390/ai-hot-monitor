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

export async function createCollectionRun(prisma, keywordIds) {
  return withCreateLock(() => prisma.$transaction(async (transaction) => {
    const selectedKeywords = await transaction.keyword.findMany({
      where: {
        enabled: true,
        deletedAt: null,
        ...(keywordIds ? { id: { in: keywordIds } } : {})
      },
      select: {
        id: true,
        term: true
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
        triggerType: "manual",
        status: "queued",
        keywordCount: selectedKeywords.length,
        sources: {
          create: SOURCES.map((source) => ({ source, status: "pending" }))
        },
        keywords: {
          create: selectedKeywords.map((keyword) => ({
            termSnapshot: keyword.term,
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
            termSnapshot: true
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
          termSnapshot: true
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

export function launchCollectionRun(prisma, runId) {
  setImmediate(() => {
    executeQueuedCollectionRun(prisma, runId).catch((error) => {
      console.error(`Collection run ${runId} failed:`, error);
    });
  });
}

export async function resumeQueuedCollectionRuns(prisma) {
  const queuedRuns = await prisma.collectionRun.findMany({
    where: { status: "queued" },
    select: { id: true },
    orderBy: { createdAt: "asc" }
  });

  for (const run of queuedRuns) {
    launchCollectionRun(prisma, run.id);
  }
}
