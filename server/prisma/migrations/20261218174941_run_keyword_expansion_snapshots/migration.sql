-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_CollectionRunKeyword" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "keywordId" TEXT NOT NULL,
    "termSnapshot" TEXT NOT NULL,
    "expansionEnabledSnapshot" BOOLEAN NOT NULL DEFAULT true,
    "expansionCacheTtlHoursSnapshot" INTEGER NOT NULL DEFAULT 168,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CollectionRunKeyword_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CollectionRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CollectionRunKeyword_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_CollectionRunKeyword" ("createdAt", "id", "keywordId", "runId", "termSnapshot") SELECT "createdAt", "id", "keywordId", "runId", "termSnapshot" FROM "CollectionRunKeyword";
UPDATE "new_CollectionRunKeyword"
SET "expansionEnabledSnapshot" = COALESCE(
    (SELECT "expansionEnabled" FROM "Keyword" WHERE "Keyword"."id" = "new_CollectionRunKeyword"."keywordId"),
    "expansionEnabledSnapshot"
);
UPDATE "new_CollectionRunKeyword"
SET "expansionCacheTtlHoursSnapshot" = COALESCE(
    (SELECT "expansionCacheTtlHours" FROM "Keyword" WHERE "Keyword"."id" = "new_CollectionRunKeyword"."keywordId"),
    "expansionCacheTtlHoursSnapshot"
);
DROP TABLE "CollectionRunKeyword";
ALTER TABLE "new_CollectionRunKeyword" RENAME TO "CollectionRunKeyword";
CREATE INDEX "CollectionRunKeyword_keywordId_idx" ON "CollectionRunKeyword"("keywordId");
CREATE UNIQUE INDEX "CollectionRunKeyword_runId_keywordId_key" ON "CollectionRunKeyword"("runId", "keywordId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
