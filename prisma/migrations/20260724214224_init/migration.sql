-- CreateTable
CREATE TABLE "Period" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "start" DATETIME,
    "end" DATETIME,
    "order" INTEGER NOT NULL DEFAULT 0,
    "slots" INTEGER NOT NULL DEFAULT 2
);

-- CreateTable
CREATE TABLE "Block" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'gray',
    "coverUrl" TEXT,
    "gate" TEXT,
    "sustains" TEXT,
    "note" TEXT,
    "hours" INTEGER,
    "periodId" INTEGER,
    CONSTRAINT "Block_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "Period" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Topic" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "tier" TEXT NOT NULL,
    "note" TEXT,
    "ammoEmbasamento" INTEGER,
    "ammoAprofundamento" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "selfRating" TEXT,
    "frozen" BOOLEAN NOT NULL DEFAULT false,
    "keepStudying" BOOLEAN NOT NULL DEFAULT false,
    "longTerm" BOOLEAN NOT NULL DEFAULT false,
    "examAt" DATETIME,
    "blockId" INTEGER NOT NULL,
    "parentId" INTEGER,
    CONSTRAINT "Topic_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "Block" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Topic_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Topic" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Exam" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "label" TEXT NOT NULL DEFAULT 'P1',
    "date" DATETIME NOT NULL,
    "weight" REAL NOT NULL DEFAULT 1,
    "blockId" INTEGER NOT NULL,
    CONSTRAINT "Exam_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "Block" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExamTopic" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "examId" INTEGER NOT NULL,
    "topicId" INTEGER NOT NULL,
    CONSTRAINT "ExamTopic_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExamTopic_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Prereq" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "dependentId" INTEGER NOT NULL,
    "prerequisiteId" INTEGER NOT NULL,
    CONSTRAINT "Prereq_dependentId_fkey" FOREIGN KEY ("dependentId") REFERENCES "Topic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Prereq_prerequisiteId_fkey" FOREIGN KEY ("prerequisiteId") REFERENCES "Topic" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Session" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "topicId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "questionsTotal" INTEGER NOT NULL DEFAULT 0,
    "questionsCorrect" INTEGER NOT NULL DEFAULT 0,
    "questionRefs" TEXT NOT NULL DEFAULT '[]',
    "predictedAccuracy" REAL,
    "note" TEXT,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Session_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "Block_code_key" ON "Block"("code");

-- CreateIndex
CREATE INDEX "Block_periodId_order_idx" ON "Block"("periodId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "Topic_code_key" ON "Topic"("code");

-- CreateIndex
CREATE INDEX "Topic_blockId_order_idx" ON "Topic"("blockId", "order");

-- CreateIndex
CREATE INDEX "Topic_parentId_idx" ON "Topic"("parentId");

-- CreateIndex
CREATE INDEX "Exam_blockId_date_idx" ON "Exam"("blockId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ExamTopic_examId_topicId_key" ON "ExamTopic"("examId", "topicId");

-- CreateIndex
CREATE UNIQUE INDEX "Prereq_dependentId_prerequisiteId_key" ON "Prereq"("dependentId", "prerequisiteId");

-- CreateIndex
CREATE INDEX "Session_topicId_occurredAt_idx" ON "Session"("topicId", "occurredAt");
