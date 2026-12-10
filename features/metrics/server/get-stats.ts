import { prisma } from "@/lib/db";

/**
 * All the numbers for the resume, in one object.
 * Read it from GET /api/admin/stats (see docs/metrics/README.md).
 */
export type AppStats = Awaited<ReturnType<typeof getAppStats>>;

type LatencyRow = {
  avg_ms: number | null;
  p50_ms: number | null;
  p95_ms: number | null;
};

/** Milliseconds -> seconds with one decimal place (e.g. 12345 -> 12.3). */
function toSeconds(ms: number | null | undefined): number | null {
  return ms == null ? null : Math.round(Number(ms) / 100) / 10;
}

export async function getAppStats() {
  const since7Days = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [
    totalUsers,
    usersWithAppInstalled,
    newUsersLast7Days,
    runsByStatus,
    reviewsLast7Days,
    reviewedRepos,
    activeInstallations,
    sizeTotals,
    latencyRows,
    syncedRepos,
    chunkTotals,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.githubInstallation.count(),
    prisma.user.count({ where: { createdAt: { gte: since7Days } } }),
    prisma.reviewRun.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.reviewRun.count({
      where: { status: "success", receivedAt: { gte: since7Days } },
    }),
    prisma.reviewRun.findMany({
      where: { status: "success" },
      distinct: ["repoFullName"],
      select: { repoFullName: true },
    }),
    prisma.reviewRun.findMany({
      where: { status: "success" },
      distinct: ["installationId"],
      select: { installationId: true },
    }),
    prisma.reviewRun.aggregate({
      where: { status: "success" },
      _sum: { filesCount: true, chunkCount: true },
    }),
    // percentile_cont is a Postgres function: p50 = median, p95 = "95% of reviews were faster than this".
    prisma.$queryRaw<LatencyRow[]>`
      SELECT
        AVG("latencyMs")::float AS avg_ms,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY "latencyMs")::float AS p50_ms,
        percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs")::float AS p95_ms
      FROM "review_run"
      WHERE "status" = 'success' AND "latencyMs" IS NOT NULL
    `,
    prisma.repoSync.count({ where: { status: "synced" } }),
    prisma.repoSync.aggregate({
      where: { status: "synced" },
      _sum: { chunkCount: true },
    }),
  ]);

  const count = (status: string) =>
    runsByStatus.find((row) => row.status === status)?._count._all ?? 0;

  const success = count("success");
  const failed = count("failed");
  const finished = success + failed;
  const latency = latencyRows[0];

  return {
    generatedAt: new Date().toISOString(),
    users: {
      total: totalUsers,
      withGithubAppInstalled: usersWithAppInstalled,
      newLast7Days: newUsersLast7Days,
      // Installations that got at least one AI review = real active users.
      activeInstallations: activeInstallations.length,
    },
    reviews: {
      total: success,
      last7Days: reviewsLast7Days,
      failed,
      skippedNoCode: count("skipped"),
      blockedByFreeLimit: count("rate_limited"),
      stillRunning: count("queued"),
      // Out of reviews that finished, how many were posted successfully.
      successRatePercent: finished === 0 ? null : Math.round((success / finished) * 1000) / 10,
      reposReviewed: reviewedRepos.length,
      filesReviewed: sizeTotals._sum.filesCount ?? 0,
      codeChunksEmbedded: sizeTotals._sum.chunkCount ?? 0,
    },
    // Webhook received -> review comment posted on GitHub.
    latencySeconds: {
      avg: toSeconds(latency?.avg_ms),
      p50: toSeconds(latency?.p50_ms),
      p95: toSeconds(latency?.p95_ms),
    },
    indexing: {
      reposSynced: syncedRepos,
      codeChunksIndexed: chunkTotals._sum.chunkCount ?? 0,
    },
  };
}
