import { env } from "../config/env.js";
import { createAdapters } from "../adapters/index.js";
import {
  createSourceItemKey,
  normalizeRawItem,
  SourceAdapterError
} from "../adapters/contract.js";
import {
  createContentProcessingContext,
  normalizeForMatch,
  processNewContentItems
} from "./content-processing.js";
import { expandRunKeywords } from "./keyword-expansion.js";

function errorSummary(error) {
  const message = typeof error?.message === "string" ? error.message : "Source processing failed.";
  return message.slice(0, 500);
}

function toSourceFailure(source, error) {
  const skipped = error?.status === "skipped";
  return {
    source,
    status: skipped ? "skipped" : "failed",
    items: [],
    fetchedCount: 0,
    duplicateCount: 0,
    errorCode: String(error?.code ?? (skipped ? "SOURCE_SKIPPED" : "SOURCE_FAILED")).slice(0, 100),
    errorMessage: errorSummary(error)
  };
}

export async function collectSourceResults({
  adapters,
  keywords,
  timeoutMs = env.sourceTimeoutMs,
  maxItems = env.sourceMaxItems
}) {
  return Promise.all(adapters.map(async (adapter) => {
    const controller = new AbortController();
    let timeoutHandle;

    try {
      const timeout = new Promise((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          controller.abort();
          reject(new SourceAdapterError("SOURCE_TIMEOUT", `Source exceeded ${timeoutMs} ms.`));
        }, timeoutMs);
      });
      const pendingItems = Promise.resolve().then(() => adapter.fetch({
        keywords,
        signal: controller.signal
      }));
      const rawItems = await Promise.race([pendingItems, timeout]);

      if (!Array.isArray(rawItems)) {
        throw new SourceAdapterError("INVALID_RESULT", "Adapter must return an array of RawItem records.");
      }

      const items = rawItems
        .slice(0, maxItems)
        .map((item) => normalizeRawItem(adapter.source, item));

      return {
        source: adapter.source,
        status: items.length === 0 ? "empty" : "succeeded",
        items,
        fetchedCount: rawItems.length,
        duplicateCount: 0,
        errorCode: null,
        errorMessage: null
      };
    } catch (error) {
      controller.abort();
      return toSourceFailure(adapter.source, error);
    } finally {
      clearTimeout(timeoutHandle);
    }
  }));
}

async function persistItem(prisma, sourceRunId, item) {
  const sourceItemKey = createSourceItemKey(item);
  try {
    const created = await prisma.contentItem.create({
      data: {
        source: item.source,
        sourceItemKey,
        externalId: item.externalId,
        title: item.title,
        content: item.content,
        url: item.url,
        author: item.author,
        publishedAt: item.publishedAt,
        rawPayloadJson: JSON.stringify(item.rawPayload),
        runItems: {
          create: {
            sourceRun: {
              connect: { id: sourceRunId }
            }
          }
        }
      }
    });
    return {
      inserted: true,
      duplicate: false,
      item: { ...created, sourceRunId }
    };
  } catch (error) {
    if (error?.code !== "P2002") {
      throw error;
    }

    const existing = await prisma.contentItem.findUnique({
      where: {
        source_sourceItemKey: {
          source: item.source,
          sourceItemKey
        }
      },
      select: { id: true }
    });
    if (!existing) {
      throw error;
    }

    try {
      await prisma.sourceRunItem.create({
        data: {
          sourceRunId,
          contentItemId: existing.id
        }
      });
    } catch (relationError) {
      if (relationError?.code !== "P2002") {
        throw relationError;
      }
    }

    return { inserted: false, duplicate: true, item: null };
  }
}

async function saveSourceResult(prisma, sourceRunId, result) {
  if (result.status === "failed" || result.status === "skipped") {
    return { ...result, insertedCount: 0, duplicateCount: 0, newItems: [] };
  }

  let duplicateCount = 0;
  let insertedCount = 0;
  const newItems = [];
  try {
    for (const item of result.items) {
      const persisted = await persistItem(prisma, sourceRunId, item);
      insertedCount += persisted.inserted ? 1 : 0;
      duplicateCount += persisted.duplicate ? 1 : 0;
      if (persisted.item) {
        newItems.push(persisted.item);
      }
    }
  } catch (error) {
    const message = errorSummary(error);
    return {
      ...result,
      status: "failed",
      errorCode: String(error?.code ?? "PERSISTENCE_ERROR"),
      errorMessage: message,
      duplicateCount,
      insertedCount,
      newItems
    };
  }

  return { ...result, duplicateCount, insertedCount, newItems };
}

export function summarizeRunStatus(statuses) {
  const terminalStatuses = new Set(["succeeded", "empty", "failed", "skipped"]);
  if (!Array.isArray(statuses) || statuses.length === 0 || statuses.some((status) => !terminalStatuses.has(status))) {
    throw new Error("Collection run cannot be summarized without terminal source statuses.");
  }

  const attempted = statuses.filter((status) => status !== "skipped");
  const failures = attempted.filter((status) => status === "failed").length;

  if (attempted.length > 0 && failures === attempted.length) {
    return "failed";
  }
  if (failures > 0) {
    return "partial";
  }
  return "succeeded";
}

export async function executeQueuedCollectionRun(prisma, runId, {
  adapters = createAdapters(),
  timeoutMs = env.sourceTimeoutMs,
  maxItems = env.sourceMaxItems,
  expandKeywords = expandRunKeywords,
  createProcessingContext = createContentProcessingContext,
  processItems = processNewContentItems
} = {}) {
  const claimed = await prisma.collectionRun.updateMany({
    where: {
      id: runId,
      status: "queued"
    },
    data: {
      status: "running",
      startedAt: new Date()
    }
  });
  if (claimed.count === 0) {
    return null;
  }

  try {
    const run = await prisma.collectionRun.findUnique({
      where: { id: runId },
      include: {
        keywords: {
          select: {
            keywordId: true,
            termSnapshot: true,
            expansionEnabledSnapshot: true,
            expansionCacheTtlHoursSnapshot: true,
            keyword: {
              select: {
                term: true,
                expansionEnabled: true,
                expansionCacheTtlHours: true
              }
            }
          }
        },
        sources: true
      }
    });
    if (!run) {
      throw new Error("Claimed collection run could not be loaded.");
    }

    for (const sourceRun of run.sources) {
      await prisma.sourceRun.update({
        where: { id: sourceRun.id },
        data: {
          status: "running",
          startedAt: new Date(),
          finishedAt: null,
          errorCode: null,
          errorMessage: null
        }
      });
    }

    const expandedKeywords = await expandKeywords(prisma, run.keywords);
    const keywords = [...new Map(
      expandedKeywords.flatMap(({ terms }) => terms)
        .map((term) => [normalizeForMatch(term), term])
    ).values()];
    const results = await collectSourceResults({
      adapters,
      keywords,
      timeoutMs,
      maxItems
    });
    const processingContext = await createProcessingContext(prisma, run.startedAt);
    let candidateCount = 0;
    let filteredCount = 0;
    const finalResults = [];

    for (const result of results) {
      const sourceRun = run.sources.find((source) => source.source === result.source);
      if (!sourceRun) {
        throw new Error(`Collection run is missing its ${result.source} status row.`);
      }
      const saved = await saveSourceResult(prisma, sourceRun.id, result);
      candidateCount += saved.insertedCount;
      let status = saved.status;
      let errorCode = saved.errorCode;
      let errorMessage = saved.errorMessage;
      let matchedCount = 0;
      let contentDuplicateCount = 0;
      let sourceFilteredCount = 0;

      if (saved.newItems.length > 0) {
        try {
          const processed = await processItems(
            prisma,
            saved.newItems,
            expandedKeywords,
            processingContext,
            run.startedAt
          );
          matchedCount = processed.matchedCount;
          contentDuplicateCount = processed.duplicateCount;
          sourceFilteredCount = processed.filteredCount;
        } catch (error) {
          status = "failed";
          errorCode = String(error?.code ?? "PROCESSING_ERROR").slice(0, 100);
          errorMessage = errorSummary(error);
        }
      }

      const duplicateCount = saved.duplicateCount + contentDuplicateCount;
      filteredCount += sourceFilteredCount;
      const finalResult = {
        ...saved,
        status,
        errorCode,
        errorMessage,
        matchedCount,
        duplicateCount,
        insertedCount: saved.insertedCount,
        newItems: undefined
      };

      await prisma.sourceRun.update({
        where: { id: sourceRun.id },
        data: {
          status,
          fetchedCount: saved.fetchedCount,
          duplicateCount,
          matchedCount,
          finishedAt: new Date(),
          errorCode,
          errorMessage
        }
      });
      finalResults.push(finalResult);
    }

    const status = summarizeRunStatus(finalResults.map((result) => result.status));
    await prisma.collectionRun.update({
      where: { id: runId },
      data: {
        status,
        finishedAt: new Date(),
        candidateCount,
        filteredCount,
        errorSummary: finalResults
          .filter((result) => result.status === "failed")
          .map((result) => `${result.source}: ${result.errorMessage}`)
          .join("; ") || null
      }
    });

    return { id: runId, status, candidateCount, sources: finalResults };
  } catch (error) {
    try {
      await prisma.sourceRun.updateMany({
        where: {
          runId,
          status: { in: ["pending", "running"] }
        },
        data: {
          status: "failed",
          finishedAt: new Date(),
          errorCode: String(error?.code ?? "RUNNER_ERROR").slice(0, 100),
          errorMessage: errorSummary(error)
        }
      });
    } catch (statusError) {
      console.error(`Could not finalize source statuses for run ${runId}:`, statusError);
    }

    await prisma.collectionRun.update({
      where: { id: runId },
      data: {
        status: "failed",
        finishedAt: new Date(),
        errorSummary: errorSummary(error)
      }
    });
    throw error;
  }
}
