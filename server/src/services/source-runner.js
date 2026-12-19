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
import { analyzeMatchedContentItems } from "./ai-analysis.js";
import { expandRunKeywords } from "./keyword-expansion.js";

function errorSummary(error) {
  const message = typeof error?.message === "string" ? error.message : "Source processing failed.";
  return message.slice(0, 500);
}

function errorCode(error, fallback) {
  return typeof error?.code === "string" && /^[A-Z0-9_]{1,100}$/.test(error.code)
    ? error.code
    : fallback;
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

export function summarizeRunStatus(statuses, {
  aiErrorCount = 0,
  remainingCount = 0
} = {}) {
  const terminalStatuses = new Set(["succeeded", "empty", "partial", "failed", "skipped"]);
  if (!Array.isArray(statuses) || statuses.length === 0 || statuses.some((status) => !terminalStatuses.has(status))) {
    throw new Error("Collection run cannot be summarized without terminal source statuses.");
  }

  const attempted = statuses.filter((status) => status !== "skipped");
  if (attempted.length > 0 && attempted.every((status) => status === "failed")) {
    return "failed";
  }
  if (
    statuses.includes("partial")
    || attempted.some((status) => status === "failed")
    || aiErrorCount > 0
    || remainingCount > 0
  ) {
    return "partial";
  }
  return "succeeded";
}

function summarizeErrors(sourceResults, aiAnalysis) {
  const counts = new Map();
  for (const result of sourceResults) {
    if (result.status === "failed") {
      const code = typeof result.errorCode === "string" && /^[A-Z0-9_]{1,100}$/.test(result.errorCode)
        ? result.errorCode
        : "SOURCE_FAILED";
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
  }
  for (const [code, count] of Object.entries(aiAnalysis.errorCounts)) {
    const safeCode = /^[A-Z0-9_]{1,100}$/.test(code) ? code : "AI_FAILED";
    counts.set(safeCode, (counts.get(safeCode) ?? 0) + count);
  }
  if (aiAnalysis.remainingCount > 0) {
    counts.set("AI_RUN_LIMIT", aiAnalysis.remainingCount);
  }

  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([code, count]) => `${code}:${count}`)
    .join("; ") || null;
}

function publish(emit, event, payload) {
  try {
    emit(event, payload);
  } catch (error) {
    console.error(`Realtime event ${event} could not be emitted.`, error);
  }
}

function publishSourceUpdate(emit, runId, sourceRun, overrides = {}) {
  const current = { ...sourceRun, ...overrides };
  const errorCode = typeof current.errorCode === "string" && /^[A-Z0-9_]{1,100}$/.test(current.errorCode)
    ? current.errorCode
    : current.errorCode
      ? "SOURCE_FAILED"
      : null;
  publish(emit, "collection:source-updated", {
    runId,
    source: current.source,
    status: current.status,
    fetchedCount: current.fetchedCount ?? 0,
    duplicateCount: current.duplicateCount ?? 0,
    matchedCount: current.matchedCount ?? 0,
    analyzedCount: current.analyzedCount ?? 0,
    acceptedCount: current.acceptedCount ?? 0,
    errorCode
  });
}

export async function executeQueuedCollectionRun(prisma, runId, {
  adapters = createAdapters(),
  timeoutMs = env.sourceTimeoutMs,
  maxItems = env.sourceMaxItems,
  expandKeywords = expandRunKeywords,
  createProcessingContext = createContentProcessingContext,
  processItems = processNewContentItems,
  analyzeItems = analyzeMatchedContentItems,
  aiMaxItemsPerRun = env.aiMaxItemsPerRun,
  aiConcurrency = env.aiConcurrency,
  aiRequestTimeoutMs = env.aiRequestTimeoutMs,
  emit = () => {}
} = {}) {
  const startedAt = new Date();
  const claimed = await prisma.collectionRun.updateMany({
    where: {
      id: runId,
      status: "queued"
    },
    data: {
      status: "running",
      startedAt
    }
  });
  if (claimed.count === 0) {
    return null;
  }
  publish(emit, "collection:started", {
    runId,
    status: "running",
    startedAt: startedAt.toISOString()
  });

  let run;
  const sourceStates = new Map();
  let candidateCount = 0;
  let acceptedCount = 0;
  let filteredCount = 0;
  try {
    run = await prisma.collectionRun.findUnique({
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
      sourceStates.set(sourceRun.source, {
        ...sourceRun,
        status: "running",
        startedAt: new Date(),
        finishedAt: null,
        errorCode: null
      });
      publishSourceUpdate(emit, runId, sourceStates.get(sourceRun.source));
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
        analyzedCount: 0,
        acceptedCount: 0,
        duplicateCount,
        insertedCount: saved.insertedCount,
        newItems: undefined
      };

      const updatedSourceRun = await prisma.sourceRun.update({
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
      const sourceState = {
        ...sourceRun,
        ...updatedSourceRun,
        status,
        fetchedCount: saved.fetchedCount,
        duplicateCount,
        matchedCount,
        errorCode,
        errorMessage
      };
      sourceStates.set(sourceRun.source, sourceState);
      publishSourceUpdate(emit, runId, sourceState);
      finalResults.push(finalResult);
    }

    const aiAnalysis = await analyzeItems(prisma, {
      apiKey: env.openRouterApiKey,
      model: env.openRouterModel,
      maxItems: aiMaxItemsPerRun,
      concurrency: aiConcurrency,
      timeoutMs: aiRequestTimeoutMs,
      keywords: run.keywords,
      emit
    });

    for (const [source, counts] of Object.entries(aiAnalysis.bySource)) {
      const sourceRun = run.sources.find((item) => item.source === source);
      if (!sourceRun) {
        throw new Error(`Collection run is missing its ${source} status row.`);
      }
      if (counts.analyzedCount > 0 || counts.acceptedCount > 0) {
        const updatedSourceRun = await prisma.sourceRun.update({
          where: { id: sourceRun.id },
          data: {
            analyzedCount: { increment: counts.analyzedCount },
            acceptedCount: { increment: counts.acceptedCount }
          }
        });
        const previous = sourceStates.get(source);
        const sourceState = {
          ...previous,
          ...updatedSourceRun,
          analyzedCount: (previous?.analyzedCount ?? 0) + counts.analyzedCount,
          acceptedCount: (previous?.acceptedCount ?? 0) + counts.acceptedCount
        };
        sourceStates.set(source, sourceState);
        publishSourceUpdate(emit, runId, sourceState);
      }
      const result = finalResults.find((item) => item.source === source);
      if (result) {
        result.analyzedCount = counts.analyzedCount;
        result.acceptedCount = counts.acceptedCount;
      }
    }

    const aiErrorCount = Object.values(aiAnalysis.errorCounts)
      .reduce((total, count) => total + count, 0);
    const status = summarizeRunStatus(
      finalResults.map((result) => result.status),
      { aiErrorCount, remainingCount: aiAnalysis.remainingCount }
    );
    acceptedCount = aiAnalysis.acceptedCount;
    filteredCount += aiAnalysis.filteredCount;
    const finishedAt = new Date();
    const completedRun = await prisma.collectionRun.update({
      where: { id: runId },
      data: {
        status,
        finishedAt,
        candidateCount,
        acceptedCount: { increment: aiAnalysis.acceptedCount },
        filteredCount,
        errorSummary: summarizeErrors(finalResults, aiAnalysis)
      }
    });
    publish(emit, "collection:completed", {
      runId,
      status,
      candidateCount: completedRun.candidateCount ?? candidateCount,
      acceptedCount: completedRun.acceptedCount ?? acceptedCount,
      filteredCount: completedRun.filteredCount ?? filteredCount,
      finishedAt: finishedAt.toISOString()
    });

    return {
      id: runId,
      status,
      candidateCount,
      acceptedCount: aiAnalysis.acceptedCount,
      filteredCount: filteredCount + aiAnalysis.filteredCount,
      aiAnalysis,
      sources: finalResults
    };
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
      for (const sourceRun of run?.sources ?? []) {
        const previous = sourceStates.get(sourceRun.source) ?? sourceRun;
        if (previous.status === "pending" || previous.status === "running") {
          const failedState = {
            ...previous,
            status: "failed",
            finishedAt: new Date(),
            errorCode: String(error?.code ?? "RUNNER_ERROR").slice(0, 100)
          };
          sourceStates.set(sourceRun.source, failedState);
          publishSourceUpdate(emit, runId, failedState);
        }
      }
    } catch (statusError) {
      console.error(`Could not finalize source statuses for run ${runId}:`, statusError);
    }

    const finishedAt = new Date();
    const failedRun = await prisma.collectionRun.update({
      where: { id: runId },
      data: {
        status: "failed",
        finishedAt,
        errorSummary: `${errorCode(error, "RUNNER_ERROR")}:1`
      }
    });
    publish(emit, "collection:completed", {
      runId,
      status: "failed",
      candidateCount: failedRun.candidateCount ?? candidateCount,
      acceptedCount: failedRun.acceptedCount ?? acceptedCount,
      filteredCount: failedRun.filteredCount ?? filteredCount,
      finishedAt: finishedAt.toISOString()
    });
    throw error;
  }
}
