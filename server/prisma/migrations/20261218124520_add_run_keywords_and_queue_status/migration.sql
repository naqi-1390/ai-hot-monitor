-- CreateTable
CREATE TABLE "CollectionRunKeyword" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "keywordId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CollectionRunKeyword_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CollectionRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CollectionRunKeyword_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_CollectionRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "triggerType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "keywordCount" INTEGER NOT NULL DEFAULT 0,
    "candidateCount" INTEGER NOT NULL DEFAULT 0,
    "acceptedCount" INTEGER NOT NULL DEFAULT 0,
    "filteredCount" INTEGER NOT NULL DEFAULT 0,
    "errorSummary" TEXT
);
INSERT INTO "new_CollectionRun" ("acceptedCount", "candidateCount", "errorSummary", "filteredCount", "finishedAt", "id", "keywordCount", "startedAt", "status", "triggerType") SELECT "acceptedCount", "candidateCount", "errorSummary", "filteredCount", "finishedAt", "id", "keywordCount", "startedAt", "status", "triggerType" FROM "CollectionRun";
DROP TABLE "CollectionRun";
ALTER TABLE "new_CollectionRun" RENAME TO "CollectionRun";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "CollectionRunKeyword_keywordId_idx" ON "CollectionRunKeyword"("keywordId");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionRunKeyword_runId_keywordId_key" ON "CollectionRunKeyword"("runId", "keywordId");
