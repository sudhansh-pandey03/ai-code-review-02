# repo-history

Saves what changes in each connected GitHub repo to Postgres and keeps an AI summary of each repo up to date.
This feature lives in its own folder. The only existing code it changes is the sidebar entry
(`features/dashboard/lib/routes.ts` and `features/dashboard/components/dashboard-nav.tsx`).

## How it works

1. GitHub sends a webhook to `POST /api/repo-history/webhook` ([route](../../app/api/repo-history/webhook/route.ts)).
2. [webhook-handler.ts](server/webhook-handler.ts) checks the signature, then passes the same request to the
   existing `handleGithubWebhook`, so AI PR reviews keep working as before.
3. After the response is sent, [record-event.ts](server/record-event.ts) uses Octokit
   ([github-fetch.ts](server/github-fetch.ts)) to fetch the full details, and
   [storage.ts](server/storage.ts) saves them to Postgres.
4. If the summary is due, [generate-summary.ts](server/generate-summary.ts) regenerates it (see below).

| Event | What Octokit fetches |
|---|---|
| `pull_request` | PR details, every changed file with its diff, commits, comments, reviews |
| `issue_comment` on a PR | The same full PR snapshot, refreshed |
| `issue_comment` on an issue, `issues` | The issue and all its comments |
| `pull_request_review`, `pull_request_review_comment` | The same full PR snapshot, refreshed |
| `push` | The commits and changed files (compare API) |
| anything else | Only a row in `activity` |

## Database

It uses the same database (`DATABASE_URL`) and Prisma client as the rest of the app, through raw SQL.
The tables live in their own Postgres schema, **`repo_history`**, not in `public`.
Prisma only manages `public`, so `prisma migrate` leaves these tables alone and `prisma/schema.prisma` stays unchanged.

The tables are created automatically on the first webhook ([schema.ts](server/schema.ts)).
Each repo works like a folder: one row in `repos`, plus its rows in the other tables.

| Table | Holds |
|---|---|
| `repo_history.repos` | One row per repo: metadata, event count, AI `summary` and its bookkeeping |
| `repo_history.activity` | Timeline, one row per webhook (deduplicated by GitHub delivery id) |
| `repo_history.pull_requests` | Latest full snapshot per PR (`data` jsonb) |
| `repo_history.issues` | Latest snapshot per issue and its comments (`data` jsonb) |
| `repo_history.pushes` | Files and commits per push (`data` jsonb) |

Useful queries:

```sql
SELECT full_name, event_count, last_event_at FROM repo_history.repos;
SELECT at, summary FROM repo_history.activity WHERE repo_full_name = 'owner/repo' ORDER BY at DESC;
SELECT data->'files' FROM repo_history.pull_requests WHERE repo_full_name = 'owner/repo' AND number = 12;
```

Reliability details:
- A redelivered webhook is skipped once it has been fully recorded.
- If an Octokit call fails, no activity row is written, so redelivering the event from GitHub retries it.
- An older PR or issue snapshot never overwrites a newer one.

## Setup

1. GitHub App settings → **Webhook URL**: change it to `https://<your-domain>/api/repo-history/webhook`.
   The old reviews still run, because this route forwards every request to the old handler.
2. GitHub App → **Permissions & events**, subscribe to: Pull request, Issue comment, Issues,
   Pull request review, Pull request review comment, Push.
   The app needs read access to Contents, Pull requests and Issues.
3. Make sure the database user can create a schema (the Neon owner role can).
   Otherwise run the statements in [schema.ts](server/schema.ts) once by hand.

## AI summary

[generate-summary.ts](server/generate-summary.ts) builds the input from everything stored
([summary-context.ts](server/summary-context.ts)), sends it to the same OpenRouter setup the PR reviews use,
and saves the markdown in `repo_history.repos.summary`. The previous summary goes into the input, so
the model updates it rather than starting over.

**When it runs**
- **Automatically**, after a webhook is recorded, if there is no summary yet, a PR was just merged,
  or 10 events arrived since the last summary.
- **Manually**, from the dashboard page **`/dashboard/repo-history`** (Generate / Regenerate button).
  The page lists only repos from the signed-in user's GitHub App installation, with each summary and
  recent activity. It is in the sidebar as **Repo History**.

A database lease (`summary_started_at`) makes sure only one generation runs per repo at a time.
A lease older than 3 minutes counts as abandoned.

**Optional settings (env)**

| Variable | Default | Meaning |
|---|---|---|
| `REPO_SUMMARY_MODEL` | `openrouter/free` | OpenRouter model for summaries |
| `REPO_SUMMARY_EVERY_N_EVENTS` | `10` | New events before an automatic refresh |
| `REPO_SUMMARY_AUTO` | on | Set to `off` to generate only from the dashboard |

In code:

```ts
import { generateRepoSummary } from "@/features/repo-history/server/generate-summary";
await generateRepoSummary("owner/repo"); // { status: "generated", summary } | { status: "busy" }
```
