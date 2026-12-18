/*
  Warnings:

  - Added the required column `termSnapshot` to the `CollectionRunKeyword` table without a default value. This is not possible if the table is not empty.
  - Added the required column `sourceItemKey` to the `ContentItem` table without a default value. This is not possible if the table is not empty.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_CollectionRunKeyword" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "keywordId" TEXT NOT NULL,
    "termSnapshot" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CollectionRunKeyword_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CollectionRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CollectionRunKeyword_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_CollectionRunKeyword" ("createdAt", "id", "keywordId", "runId") SELECT "createdAt", "id", "keywordId", "runId" FROM "CollectionRunKeyword";
DROP TABLE "CollectionRunKeyword";
ALTER TABLE "new_CollectionRunKeyword" RENAME TO "CollectionRunKeyword";
CREATE INDEX "CollectionRunKeyword_keywordId_idx" ON "CollectionRunKeyword"("keywordId");
CREATE UNIQUE INDEX "CollectionRunKeyword_runId_keywordId_key" ON "CollectionRunKeyword"("runId", "keywordId");
CREATE TABLE "new_ContentItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "sourceItemKey" TEXT NOT NULL,
    "externalId" TEXT,
    "title" TEXT NOT NULL,
    "content" TEXT,
    "url" TEXT,
    "author" TEXT,
    "publishedAt" DATETIME,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rawPayloadJson" TEXT,
    "exactFingerprint" TEXT,
    "simHash" TEXT,
    "duplicateOfId" TEXT,
    "processingStatus" TEXT NOT NULL DEFAULT 'raw',
    "freshnessStatus" TEXT NOT NULL DEFAULT 'unknown',
    "isAuthentic" BOOLEAN,
    "keywordMentioned" BOOLEAN NOT NULL DEFAULT false,
    "relevanceScore" INTEGER,
    "importance" TEXT,
    "summaryZh" TEXT,
    "analysisReason" TEXT,
    "analysisJson" TEXT,
    "analyzedAt" DATETIME,
    CONSTRAINT "ContentItem_duplicateOfId_fkey" FOREIGN KEY ("duplicateOfId") REFERENCES "ContentItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ContentItem" ("analysisJson", "analysisReason", "analyzedAt", "author", "content", "duplicateOfId", "exactFingerprint", "externalId", "fetchedAt", "freshnessStatus", "id", "importance", "isAuthentic", "keywordMentioned", "processingStatus", "publishedAt", "rawPayloadJson", "relevanceScore", "simHash", "source", "summaryZh", "title", "url") SELECT "analysisJson", "analysisReason", "analyzedAt", "author", "content", "duplicateOfId", "exactFingerprint", "externalId", "fetchedAt", "freshnessStatus", "id", "importance", "isAuthentic", "keywordMentioned", "processingStatus", "publishedAt", "rawPayloadJson", "relevanceScore", "simHash", "source", "summaryZh", "title", "url" FROM "ContentItem";
DROP TABLE "ContentItem";
ALTER TABLE "new_ContentItem" RENAME TO "ContentItem";
CREATE INDEX "ContentItem_source_publishedAt_idx" ON "ContentItem"("source", "publishedAt");
CREATE INDEX "ContentItem_processingStatus_importance_idx" ON "ContentItem"("processingStatus", "importance");
CREATE INDEX "ContentItem_exactFingerprint_idx" ON "ContentItem"("exactFingerprint");
CREATE UNIQUE INDEX "ContentItem_source_sourceItemKey_key" ON "ContentItem"("source", "sourceItemKey");
CREATE TABLE "new_SourceRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "fetchedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "matchedCount" INTEGER NOT NULL DEFAULT 0,
    "analyzedCount" INTEGER NOT NULL DEFAULT 0,
    "acceptedCount" INTEGER NOT NULL DEFAULT 0,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    CONSTRAINT "SourceRun_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CollectionRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_SourceRun" ("acceptedCount", "analyzedCount", "errorCode", "errorMessage", "fetchedCount", "finishedAt", "id", "matchedCount", "runId", "source", "startedAt", "status") SELECT "acceptedCount", "analyzedCount", "errorCode", "errorMessage", "fetchedCount", "finishedAt", "id", "matchedCount", "runId", "source", "startedAt", "status" FROM "SourceRun";
DROP TABLE "SourceRun";
ALTER TABLE "new_SourceRun" RENAME TO "SourceRun";
CREATE INDEX "SourceRun_runId_idx" ON "SourceRun"("runId");
CREATE UNIQUE INDEX "SourceRun_runId_source_key" ON "SourceRun"("runId", "source");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
