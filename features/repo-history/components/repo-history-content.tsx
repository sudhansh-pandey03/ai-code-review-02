import { formatDistanceToNow } from "date-fns";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ReviewMarkdown } from "@/features/reviews/components/review-markdown";
import type { ActivityEntry, RepoRecord } from "../types";
import { GenerateSummaryButton } from "./generate-summary-button";

/** Matches SUMMARY_LEASE_MINUTES in storage.ts. */
const LEASE_MS = 3 * 60 * 1000;

export type RepoHistoryItem = { repo: RepoRecord; activity: ActivityEntry[] };

function ago(isoDate: string) {
  return formatDistanceToNow(new Date(isoDate), { addSuffix: true });
}

function isRunning(repo: RepoRecord) {
  return (
    repo.summaryStartedAt !== null &&
    Date.now() - new Date(repo.summaryStartedAt).getTime() < LEASE_MS
  );
}

function RepoHistoryCard({ repo, activity }: RepoHistoryItem) {
  const newEvents = repo.eventCount - repo.summaryEventCount;

  return (
    <Card className="max-w-4xl">
      <CardHeader className="grid-cols-[1fr_auto]">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="truncate">
            {repo.htmlUrl ? (
              <a href={repo.htmlUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {repo.fullName}
              </a>
            ) : (
              repo.fullName
            )}
          </CardTitle>
          <CardDescription className="text-xs">
            {repo.eventCount} events · last activity {ago(repo.lastEventAt)}
            {repo.summaryUpdatedAt
              ? ` · summary ${ago(repo.summaryUpdatedAt)}${newEvents > 0 ? ` (${newEvents} new events since)` : ""}`
              : ""}
          </CardDescription>
        </div>
        <GenerateSummaryButton
          repoFullName={repo.fullName}
          hasSummary={repo.summary !== null}
          running={isRunning(repo)}
        />
      </CardHeader>

      <CardContent className="flex flex-col gap-4 border-t border-border pt-4">
        {repo.summary ? (
          <ReviewMarkdown markdown={repo.summary} />
        ) : (
          <p className="text-xs text-muted-foreground">
            No summary yet. It is generated automatically after the first events, or click Generate summary.
          </p>
        )}

        {activity.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground">Recent activity</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {[...activity].reverse().map((entry, index) => (
                <li key={`${entry.at}-${index}`} className="flex gap-2">
                  <span className="shrink-0 text-muted-foreground">{ago(entry.at)}</span>
                  <span>{entry.summary}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

export function RepoHistoryContent({ items }: { items: RepoHistoryItem[] }) {
  if (items.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="text-sm">No repository history yet.</p>
        <p className="max-w-md text-xs text-muted-foreground">
          History is recorded when GitHub sends webhooks to /api/repo-history/webhook. Open a pull request
          or comment on one in a connected repository to get started.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 md:p-6">
      {items.map((item) => (
        <RepoHistoryCard key={item.repo.fullName} {...item} />
      ))}
    </div>
  );
}
