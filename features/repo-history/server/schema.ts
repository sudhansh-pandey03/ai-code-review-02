/**
 * repo-history tables. Run automatically (once per process) by ensureHistorySchema()
 * in storage.ts. To create them by hand, run these statements in order.
 *
 * They live in their own Postgres schema, "repo_history", NOT in "public".
 * Prisma only manages "public", so `prisma migrate` ignores these tables and
 * never tries to drop them, and prisma/schema.prisma does not need to change.
 */
export const HISTORY_SCHEMA_STATEMENTS: string[] = [
  `CREATE SCHEMA IF NOT EXISTS repo_history`,
  `-- One row per GitHub repo (the repo's "folder").
CREATE TABLE IF NOT EXISTS repo_history.repos (
  full_name          text PRIMARY KEY,           -- "owner/repo"
  owner              text NOT NULL,
  name               text NOT NULL,
  html_url           text,
  description        text,
  default_branch     text,
  language           text,
  is_private         boolean,
  installation_id    integer,
  first_seen_at      timestamptz NOT NULL DEFAULT now(),
  last_event_at      timestamptz NOT NULL DEFAULT now(),
  event_count        integer NOT NULL DEFAULT 0,
  summary            text,                       -- AI summary (future step)
  summary_updated_at timestamptz
)`,
  `-- Timeline: one row per webhook delivery.
CREATE TABLE IF NOT EXISTS repo_history.activity (
  id             bigserial PRIMARY KEY,
  repo_full_name text NOT NULL REFERENCES repo_history.repos (full_name) ON DELETE CASCADE ON UPDATE CASCADE,
  at             timestamptz NOT NULL DEFAULT now(),
  delivery_id    text UNIQUE,                    -- GitHub's X-GitHub-Delivery, dedupes redeliveries
  event          text NOT NULL,
  action         text,
  actor          text,
  summary        text NOT NULL,
  ref            text                            -- e.g. "pull_requests/12"
)`,
  `CREATE INDEX IF NOT EXISTS activity_repo_at_idx ON repo_history.activity (repo_full_name, at DESC)`,
  `-- Latest full snapshot of each PR: files + diffs, commits, comments, reviews (in data).
CREATE TABLE IF NOT EXISTS repo_history.pull_requests (
  repo_full_name text NOT NULL REFERENCES repo_history.repos (full_name) ON DELETE CASCADE ON UPDATE CASCADE,
  number         integer NOT NULL,
  title          text NOT NULL,
  state          text NOT NULL,
  merged         boolean NOT NULL DEFAULT false,
  author         text,
  data           jsonb NOT NULL,                 -- PullRequestRecord
  last_synced_at timestamptz NOT NULL,
  PRIMARY KEY (repo_full_name, number)
)`,
  `-- Latest snapshot of each issue and its comments.
CREATE TABLE IF NOT EXISTS repo_history.issues (
  repo_full_name text NOT NULL REFERENCES repo_history.repos (full_name) ON DELETE CASCADE ON UPDATE CASCADE,
  number         integer NOT NULL,
  title          text NOT NULL,
  state          text NOT NULL,
  author         text,
  data           jsonb NOT NULL,                 -- IssueRecord
  last_synced_at timestamptz NOT NULL,
  PRIMARY KEY (repo_full_name, number)
)`,
  `-- What each push changed.
CREATE TABLE IF NOT EXISTS repo_history.pushes (
  id             bigserial PRIMARY KEY,
  repo_full_name text NOT NULL REFERENCES repo_history.repos (full_name) ON DELETE CASCADE ON UPDATE CASCADE,
  ref            text NOT NULL,
  before_sha     text NOT NULL,
  after_sha      text NOT NULL,
  pusher         text,
  pushed_at      timestamptz NOT NULL,
  data           jsonb NOT NULL                  -- PushRecord
)`,
  `CREATE INDEX IF NOT EXISTS pushes_repo_at_idx ON repo_history.pushes (repo_full_name, pushed_at DESC)`,
  `-- Summary bookkeeping (added for AI summaries; ADD COLUMN IF NOT EXISTS keeps older installs working).
ALTER TABLE repo_history.repos
  ADD COLUMN IF NOT EXISTS summary_event_count integer NOT NULL DEFAULT 0,  -- event_count when the summary was made
  ADD COLUMN IF NOT EXISTS summary_started_at  timestamptz,                 -- lease: a generation is running
  ADD COLUMN IF NOT EXISTS summary_model       text`,
  `CREATE INDEX IF NOT EXISTS repos_installation_idx ON repo_history.repos (installation_id)`,
];
