-- CreateTable
CREATE TABLE "Keyword" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "term" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "expansionEnabled" BOOLEAN NOT NULL DEFAULT true,
    "expansionCacheTtlHours" INTEGER NOT NULL DEFAULT 168,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME
);

-- CreateTable
CREATE TABLE "KeywordVariant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "keywordId" TEXT NOT NULL,
    "variant" TEXT NOT NULL,
    "normalizedVariant" TEXT NOT NULL,
    "generatedBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    CONSTRAINT "KeywordVariant_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CollectionRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "triggerType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    "keywordCount" INTEGER NOT NULL DEFAULT 0,
    "candidateCount" INTEGER NOT NULL DEFAULT 0,
    "acceptedCount" INTEGER NOT NULL DEFAULT 0,
    "filteredCount" INTEGER NOT NULL DEFAULT 0,
    "errorSummary" TEXT
);

-- CreateTable
CREATE TABLE "SourceRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "fetchedCount" INTEGER NOT NULL DEFAULT 0,
    "matchedCount" INTEGER NOT NULL DEFAULT 0,
    "analyzedCount" INTEGER NOT NULL DEFAULT 0,
    "acceptedCount" INTEGER NOT NULL DEFAULT 0,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    CONSTRAINT "SourceRun_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CollectionRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContentItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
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

-- CreateTable
CREATE TABLE "KeywordMatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "keywordId" TEXT NOT NULL,
    "contentItemId" TEXT NOT NULL,
    "matchedTerm" TEXT NOT NULL,
    "matchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KeywordMatch_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KeywordMatch_contentItemId_fkey" FOREIGN KEY ("contentItemId") REFERENCES "ContentItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SourceRunItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceRunId" TEXT NOT NULL,
    "contentItemId" TEXT NOT NULL,
    "observedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SourceRunItem_sourceRunId_fkey" FOREIGN KEY ("sourceRunId") REFERENCES "SourceRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SourceRunItem_contentItemId_fkey" FOREIGN KEY ("contentItemId") REFERENCES "ContentItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contentItemId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" DATETIME,
    CONSTRAINT "Notification_contentItemId_fkey" FOREIGN KEY ("contentItemId") REFERENCES "ContentItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "KeywordVariant_expiresAt_idx" ON "KeywordVariant"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "KeywordVariant_keywordId_normalizedVariant_key" ON "KeywordVariant"("keywordId", "normalizedVariant");

-- CreateIndex
CREATE INDEX "SourceRun_runId_idx" ON "SourceRun"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "SourceRun_runId_source_key" ON "SourceRun"("runId", "source");

-- CreateIndex
CREATE INDEX "ContentItem_source_publishedAt_idx" ON "ContentItem"("source", "publishedAt");

-- CreateIndex
CREATE INDEX "ContentItem_processingStatus_importance_idx" ON "ContentItem"("processingStatus", "importance");

-- CreateIndex
CREATE INDEX "ContentItem_exactFingerprint_idx" ON "ContentItem"("exactFingerprint");

-- CreateIndex
CREATE INDEX "KeywordMatch_contentItemId_idx" ON "KeywordMatch"("contentItemId");

-- CreateIndex
CREATE UNIQUE INDEX "KeywordMatch_keywordId_contentItemId_key" ON "KeywordMatch"("keywordId", "contentItemId");

-- CreateIndex
CREATE INDEX "SourceRunItem_contentItemId_idx" ON "SourceRunItem"("contentItemId");

-- CreateIndex
CREATE UNIQUE INDEX "SourceRunItem_sourceRunId_contentItemId_key" ON "SourceRunItem"("sourceRunId", "contentItemId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_contentItemId_key" ON "Notification"("contentItemId");
