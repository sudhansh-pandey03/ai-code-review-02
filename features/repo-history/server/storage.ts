import { prisma } from "@/lib/db";
import type {
  ActivityEntry,
  IssueRecord,
  PullRequestRecord,
  PushRecord,
  RepoRecord,
} from "../types";
import { HISTORY_SCHEMA_STATEMENTS } from "./schema";

/**
 * Postgres storage for repo history, in the "repo_history" schema (see schema.ts).
 * Uses the app's existing Prisma client for raw SQL, so it shares the same
 * DATABASE_URL and connection pool, with no Prisma model or migration needed.
 *
 * Each repo works like a folder: a row in repos, with its activity,
 * pull_requests, issues and pushes rows keyed by repo_full_name.
 */

/** Arbitrary constant: serialises table creation across concurrent instances. */
const SCHEMA_LOCK_KEY = 718_204_113;

let schemaReady: Promise<void> | null = null;

/** Creates the schema and tables once per process (IF NOT EXISTS, so it's cheap after the first time). */
export function ensureHistorySchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = prisma
      .$transaction(async (tx) => {
        await tx.$queryRawUnsafe(
          `SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(${SCHEMA_LOCK_KEY})) AS l`
        );
        for (const statement of HISTORY_SCHEMA_STATEMENTS) {
          await tx.$executeRawUnsafe(statement);
        }
      })
      .catch((error) => {
        schemaReady = null; // retry on the next call
        throw error;
      });
  }
  return schemaReady;
}

function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : value;
}

export type RepoMetadataInput = {
  fullName: string;
  htmlUrl?: string | null;
  description?: string | null;
  defaultBranch?: string | null;
  language?: string | null;
  isPrivate?: boolean | null;
  installationId?: number | null;
};

/** Creates the repo row on first sight; afterwards only fills in newer non-null metadata. */
export async function upsertRepo(input: RepoMetadataInput) {
  await ensureHistorySchema();
  const [owner, name] = input.fullName.split("/");

  await prisma.$executeRaw`
    INSERT INTO repo_history.repos
      (full_name, owner, name, html_url, description, default_branch, language, is_private, installation_id)
    VALUES (
      ${input.fullName}, ${owner}, ${name},
      ${input.htmlUrl ?? null}::text, ${input.description ?? null}::text,
      ${input.defaultBranch ?? null}::text, ${input.language ?? null}::text,
      ${input.isPrivate ?? null}::boolean, ${input.installationId ?? null}::int
    )
    ON CONFLICT (full_name) DO UPDATE SET
      html_url        = COALESCE(EXCLUDED.html_url, repo_history.repos.html_url),
      description     = COALESCE(EXCLUDED.description, repo_history.repos.description),
      default_branch  = COALESCE(EXCLUDED.default_branch, repo_history.repos.default_branch),
      language        = COALESCE(EXCLUDED.language, repo_history.repos.language),
      is_private      = COALESCE(EXCLUDED.is_private, repo_history.repos.is_private),
      installation_id = COALESCE(EXCLUDED.installation_id, repo_history.repos.installation_id)
  `;
}

/** True if this webhook delivery was already fully recorded (GitHub redelivery). */
export async function isDeliveryRecorded(deliveryId: string | null): Promise<boolean> {
  if (!deliveryId) return false;
  await ensureHistorySchema();
  const rows = await prisma.$queryRaw<{ ok: number }[]>`
    SELECT 1 AS ok FROM repo_history.activity WHERE delivery_id = ${deliveryId} LIMIT 1
  `;
  return rows.length > 0;
}

/** Adds a timeline row and bumps the repo's counters (only if the delivery is new). */
export async function appendActivity(repoFullName: string, entry: ActivityEntry) {
  await prisma.$executeRaw`
    WITH inserted AS (
      INSERT INTO repo_history.activity (repo_full_name, at, delivery_id, event, action, actor, summary, ref)
      VALUES (
        ${repoFullName}, ${entry.at}::timestamptz, ${entry.deliveryId}::text, ${entry.event},
        ${entry.action}::text, ${entry.actor}::text, ${entry.summary}, ${entry.ref}::text
      )
      ON CONFLICT (delivery_id) DO NOTHING
      RETURNING repo_full_name, at
    )
    UPDATE repo_history.repos r
    SET event_count = r.event_count + 1,
        last_event_at = GREATEST(r.last_event_at, i.at)
    FROM inserted i
    WHERE r.full_name = i.repo_full_name
  `;
}

/**
 * Saves the latest PR snapshot. The WHERE guard keeps an older snapshot from
 * overwriting a newer one when two webhooks for the same PR finish out of order.
 */
export async function savePullRequestRecord(repoFullName: string, pr: PullRequestRecord) {
  await prisma.$executeRaw`
    INSERT INTO repo_history.pull_requests
      (repo_full_name, number, title, state, merged, author, data, last_synced_at)
    VALUES (
      ${repoFullName}, ${pr.number}::int, ${pr.title}, ${pr.state}, ${pr.merged}::boolean,
      ${pr.author}::text, ${JSON.stringify(pr)}::jsonb, ${pr.lastSyncedAt}::timestamptz
    )
    ON CONFLICT (repo_full_name, number) DO UPDATE SET
      title = EXCLUDED.title,
      state = EXCLUDED.state,
      merged = EXCLUDED.merged,
      author = EXCLUDED.author,
      data = EXCLUDED.data,
      last_synced_at = EXCLUDED.last_synced_at
    WHERE repo_history.pull_requests.last_synced_at <= EXCLUDED.last_synced_at
  `;
}

export async function saveIssueRecord(repoFullName: string, issue: IssueRecord) {
  await prisma.$executeRaw`
    INSERT INTO repo_history.issues
      (repo_full_name, number, title, state, author, data, last_synced_at)
    VALUES (
      ${repoFullName}, ${issue.number}::int, ${issue.title}, ${issue.state},
      ${issue.author}::text, ${JSON.stringify(issue)}::jsonb, ${issue.lastSyncedAt}::timestamptz
    )
    ON CONFLICT (repo_full_name, number) DO UPDATE SET
      title = EXCLUDED.title,
      state = EXCLUDED.state,
      author = EXCLUDED.author,
      data = EXCLUDED.data,
      last_synced_at = EXCLUDED.last_synced_at
    WHERE repo_history.issues.last_synced_at <= EXCLUDED.last_synced_at
  `;
}

export async function savePushRecord(repoFullName: string, push: PushRecord) {
  await prisma.$executeRaw`
    INSERT INTO repo_history.pushes
      (repo_full_name, ref, before_sha, after_sha, pusher, pushed_at, data)
    VALUES (
      ${repoFullName}, ${push.ref}, ${push.before}, ${push.after}, ${push.pusher}::text,
      ${push.pushedAt}::timestamptz, ${JSON.stringify(push)}::jsonb
    )
  `;
}

// ---------- reads (used by summary-context.ts) ----------

type RepoRow = {
  full_name: string;
  owner: string;
  name: string;
  html_url: string | null;
  description: string | null;
  default_branch: string | null;
  language: string | null;
  is_private: boolean | null;
  installation_id: number | null;
  first_seen_at: Date;
  last_event_at: Date;
  event_count: number;
  summary: string | null;
  summary_updated_at: Date | null;
  summary_event_count: number;
  summary_started_at: Date | null;
  summary_model: string | null;
};

function toRepoRecord(row: RepoRow): RepoRecord {
  return {
    fullName: row.full_name,
    owner: row.owner,
    name: row.name,
    htmlUrl: row.html_url,
    description: row.description,
    defaultBranch: row.default_branch,
    language: row.language,
    isPrivate: row.is_private,
    installationId: row.installation_id,
    firstSeenAt: iso(row.first_seen_at)!,
    lastEventAt: iso(row.last_event_at)!,
    eventCount: Number(row.event_count),
    summary: row.summary,
    summaryUpdatedAt: iso(row.summary_updated_at),
    summaryEventCount: Number(row.summary_event_count),
    summaryStartedAt: iso(row.summary_started_at),
    summaryModel: row.summary_model,
  };
}

export async function getRepoRecord(repoFullName: string): Promise<RepoRecord | null> {
  await ensureHistorySchema();
  const rows = await prisma.$queryRaw<RepoRow[]>`
    SELECT * FROM repo_history.repos WHERE full_name = ${repoFullName}
  `;
  return rows[0] ? toRepoRecord(rows[0]) : null;
}

/** Every repo that has history, most recently active first. */
export async function listTrackedRepos(): Promise<RepoRecord[]> {
  await ensureHistorySchema();
  const rows = await prisma.$queryRaw<RepoRow[]>`
    SELECT * FROM repo_history.repos ORDER BY last_event_at DESC
  `;
  return rows.map(toRepoRecord);
}

/** Most recent activity, returned oldest → newest. */
export async function readActivity(repoFullName: string, limit = 50): Promise<ActivityEntry[]> {
  await ensureHistorySchema();
  const rows = await prisma.$queryRaw<
    {
      at: Date;
      delivery_id: string | null;
      event: string;
      action: string | null;
      actor: string | null;
      summary: string;
      ref: string | null;
    }[]
  >`
    SELECT at, delivery_id, event, action, actor, summary, ref
    FROM repo_history.activity
    WHERE repo_full_name = ${repoFullName}
    ORDER BY at DESC
    LIMIT ${limit}::int
  `;
  return rows.reverse().map((row) => ({
    at: iso(row.at)!,
    deliveryId: row.delivery_id,
    event: row.event,
    action: row.action,
    actor: row.actor,
    summary: row.summary,
    ref: row.ref,
  }));
}

/** PR snapshots, most recently updated first. */
export async function listPullRequestRecords(repoFullName: string, limit = 100) {
  await ensureHistorySchema();
  const rows = await prisma.$queryRaw<{ data: PullRequestRecord }[]>`
    SELECT data FROM repo_history.pull_requests
    WHERE repo_full_name = ${repoFullName}
    ORDER BY last_synced_at DESC
    LIMIT ${limit}::int
  `;
  return rows.map((row) => row.data);
}

export async function getPullRequestRecord(repoFullName: string, prNumber: number) {
  await ensureHistorySchema();
  const rows = await prisma.$queryRaw<{ data: PullRequestRecord }[]>`
    SELECT data FROM repo_history.pull_requests
    WHERE repo_full_name = ${repoFullName} AND number = ${prNumber}::int
  `;
  return rows[0]?.data ?? null;
}

export async function listIssueRecords(repoFullName: string, limit = 100) {
  await ensureHistorySchema();
  const rows = await prisma.$queryRaw<{ data: IssueRecord }[]>`
    SELECT data FROM repo_history.issues
    WHERE repo_full_name = ${repoFullName}
    ORDER BY last_synced_at DESC
    LIMIT ${limit}::int
  `;
  return rows.map((row) => row.data);
}

export async function listPushRecords(repoFullName: string, limit = 50) {
  await ensureHistorySchema();
  const rows = await prisma.$queryRaw<{ data: PushRecord }[]>`
    SELECT data FROM repo_history.pushes
    WHERE repo_full_name = ${repoFullName}
    ORDER BY pushed_at DESC
    LIMIT ${limit}::int
  `;
  return rows.map((row) => row.data);
}

/** Repos that belong to one GitHub App installation, most recently active first. */
export async function listReposForInstallation(installationId: number): Promise<RepoRecord[]> {
  await ensureHistorySchema();
  const rows = await prisma.$queryRaw<RepoRow[]>`
    SELECT * FROM repo_history.repos
    WHERE installation_id = ${installationId}::int
    ORDER BY last_event_at DESC
  `;
  return rows.map(toRepoRecord);
}

/** A lease older than this is treated as abandoned (crashed or timed-out run). */
const SUMMARY_LEASE_MINUTES = 3;

/**
 * Marks a summary generation as running. Returns the repo's event_count at that
 * moment, or null if another generation already holds a fresh lease.
 */
export async function claimSummaryLease(repoFullName: string): Promise<number | null> {
  await ensureHistorySchema();
  const rows = await prisma.$queryRaw<{ event_count: number }[]>`
    UPDATE repo_history.repos
    SET summary_started_at = now()
    WHERE full_name = ${repoFullName}
      AND (summary_started_at IS NULL
           OR summary_started_at < now() - make_interval(mins => ${SUMMARY_LEASE_MINUTES}::int))
    RETURNING event_count
  `;
  return rows[0] ? Number(rows[0].event_count) : null;
}

export async function releaseSummaryLease(repoFullName: string) {
  await prisma.$executeRaw`
    UPDATE repo_history.repos SET summary_started_at = NULL WHERE full_name = ${repoFullName}
  `;
}

/** Saves the AI summary and releases the lease. */
export async function saveRepoSummaryText(
  repoFullName: string,
  markdown: string,
  meta: { eventCount: number; model: string | null } = { eventCount: 0, model: null }
) {
  await ensureHistorySchema();
  await prisma.$executeRaw`
    UPDATE repo_history.repos
    SET summary = ${markdown},
        summary_updated_at = now(),
        summary_event_count = GREATEST(summary_event_count, ${meta.eventCount}::int),
        summary_model = ${meta.model}::text,
        summary_started_at = NULL
    WHERE full_name = ${repoFullName}
  `;
}
