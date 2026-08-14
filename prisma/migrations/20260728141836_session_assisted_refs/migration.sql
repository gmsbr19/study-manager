-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Session" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "topicId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "questionsTotal" INTEGER NOT NULL DEFAULT 0,
    "questionsCorrect" INTEGER NOT NULL DEFAULT 0,
    "questionsAssisted" INTEGER,
    "questionRefs" TEXT NOT NULL DEFAULT '[]',
    "assistedRefs" TEXT NOT NULL DEFAULT '[]',
    "predictedAccuracy" REAL,
    "note" TEXT,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Session_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Session" ("createdAt", "id", "kind", "note", "occurredAt", "predictedAccuracy", "questionRefs", "questionsAssisted", "questionsCorrect", "questionsTotal", "stage", "topicId") SELECT "createdAt", "id", "kind", "note", "occurredAt", "predictedAccuracy", "questionRefs", "questionsAssisted", "questionsCorrect", "questionsTotal", "stage", "topicId" FROM "Session";
DROP TABLE "Session";
ALTER TABLE "new_Session" RENAME TO "Session";
CREATE INDEX "Session_topicId_occurredAt_idx" ON "Session"("topicId", "occurredAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
