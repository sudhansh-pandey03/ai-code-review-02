import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AppStats } from "../server/get-stats";

type Metric = { label: string; value: string; hint?: string };

function show(value: number | null, suffix = ""): string {
  return value === null ? "—" : `${value.toLocaleString("en-IN")}${suffix}`;
}

function MetricGrid({ title, metrics }: { title: string; metrics: Metric[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {metrics.map((metric) => (
          <div key={metric.label} className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{metric.label}</span>
            <span className="text-2xl font-semibold tabular-nums tracking-tight">
              {metric.value}
            </span>
            {metric.hint ? (
              <span className="text-xs text-muted-foreground">{metric.hint}</span>
            ) : null}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** Same numbers as GET /api/admin/stats, as cards. */
export function AdminStatsContent({ stats }: { stats: AppStats }) {
  return (
    <div className="flex flex-1 flex-col gap-4 p-6">
      <MetricGrid
        title="Users"
        metrics={[
          { label: "Total users", value: show(stats.users.total) },
          { label: "GitHub App installed", value: show(stats.users.withGithubAppInstalled) },
          { label: "Active (got a review)", value: show(stats.users.activeInstallations) },
          { label: "New in last 7 days", value: show(stats.users.newLast7Days) },
        ]}
      />
      <MetricGrid
        title="Reviews"
        metrics={[
          { label: "AI reviews posted", value: show(stats.reviews.total) },
          { label: "Last 7 days", value: show(stats.reviews.last7Days) },
          {
            label: "Success rate",
            value: show(stats.reviews.successRatePercent, "%"),
            hint: `${stats.reviews.failed} failed`,
          },
          { label: "Repos reviewed", value: show(stats.reviews.reposReviewed) },
          { label: "Files reviewed", value: show(stats.reviews.filesReviewed) },
          { label: "Code chunks embedded", value: show(stats.reviews.codeChunksEmbedded) },
          { label: "Skipped (no code)", value: show(stats.reviews.skippedNoCode) },
          { label: "Blocked by free limit", value: show(stats.reviews.blockedByFreeLimit) },
        ]}
      />
      <MetricGrid
        title="Latency (webhook → review posted)"
        metrics={[
          { label: "Average", value: show(stats.latencySeconds.avg, " s") },
          { label: "p50 (median)", value: show(stats.latencySeconds.p50, " s") },
          { label: "p95", value: show(stats.latencySeconds.p95, " s") },
          { label: "Still running", value: show(stats.reviews.stillRunning) },
        ]}
      />
      <MetricGrid
        title="RAG indexing"
        metrics={[
          { label: "Repos synced", value: show(stats.indexing.reposSynced) },
          { label: "Code chunks indexed", value: show(stats.indexing.codeChunksIndexed) },
        ]}
      />
      <p className="text-xs text-muted-foreground">
        Updated {new Date(stats.generatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST.
        Counting started when review metrics were deployed.
      </p>
    </div>
  );
}
