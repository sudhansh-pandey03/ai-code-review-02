-- CreateTable
CREATE TABLE "review_run" (
    "id" TEXT NOT NULL,
    "pullRequestId" TEXT NOT NULL,
    "installationId" INTEGER NOT NULL,
    "repoFullName" TEXT NOT NULL,
    "prNumber" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "latencyMs" INTEGER,
    "filesCount" INTEGER,
    "chunkCount" INTEGER,
    "errorMessage" TEXT,

    CONSTRAINT "review_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "review_run_receivedAt_idx" ON "review_run"("receivedAt");

-- CreateIndex
CREATE INDEX "review_run_installationId_idx" ON "review_run"("installationId");
