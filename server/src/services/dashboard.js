const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function getShanghaiDayStart(now) {
  const shanghaiTime = new Date(now.getTime() + SHANGHAI_OFFSET_MS);
  return Date.UTC(
    shanghaiTime.getUTCFullYear(),
    shanghaiTime.getUTCMonth(),
    shanghaiTime.getUTCDate()
  ) - SHANGHAI_OFFSET_MS;
}

function toIsoOrNull(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function getDashboardSummary(prisma, {
  range = "today",
  now = new Date()
} = {}) {
  const todayStart = getShanghaiDayStart(now);
  const start = new Date(todayStart - (range === "7d" ? 6 * DAY_MS : 0));
  const end = new Date(now);
  const analyzedAt = { gte: start, lt: end };

  const [totalHotItems, todayNewItems, urgentCount, enabledKeywordCount, latestRun] = await Promise.all([
    prisma.contentItem.count({
      where: { processingStatus: "hotspot" }
    }),
    prisma.contentItem.count({
      where: { processingStatus: "hotspot", analyzedAt }
    }),
    prisma.contentItem.count({
      where: { processingStatus: "hotspot", importance: "urgent", analyzedAt }
    }),
    prisma.keyword.count({
      where: { enabled: true, deletedAt: null }
    }),
    prisma.collectionRun.findFirst({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        status: true,
        startedAt: true,
        finishedAt: true,
        candidateCount: true,
        acceptedCount: true,
        filteredCount: true,
        errorSummary: true
      }
    })
  ]);

  return {
    totalHotItems,
    todayNewItems,
    urgentCount,
    enabledKeywordCount,
    latestRun: latestRun
      ? {
        id: latestRun.id,
        status: latestRun.status,
        startedAt: toIsoOrNull(latestRun.startedAt),
        finishedAt: toIsoOrNull(latestRun.finishedAt),
        candidateCount: latestRun.candidateCount,
        acceptedCount: latestRun.acceptedCount,
        filteredCount: latestRun.filteredCount,
        errorSummary: latestRun.errorSummary
      }
      : null
  };
}
