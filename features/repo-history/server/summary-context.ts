import type { IssueRecord, PullRequestRecord, PushRecord } from "../types";
import {
  getRepoRecord,
  listIssueRecords,
  listPullRequestRecords,
  listPushRecords,
  readActivity,
} from "./storage";

/**
 * Helpers for the future "summarise this repo with AI" step.
 * Nothing here calls an AI model yet: buildRepoSummaryInput() gives you the
 * prompt text, and saveRepoSummary() stores the model's answer in repo_history.repos.summary.
 *
 * Example (later, e.g. with the project's existing `ai` + OpenRouter setup):
 *   const input = await buildRepoSummaryInput("owner/repo");
 *   const { text } = await generateText({ model, prompt: `Summarise this repo:\n\n${input}` });
 *   await saveRepoSummary("owner/repo", text);
 */

const DEFAULT_MAX_CHARS = 60_000;
const COMMENT_PREVIEW_CHARS = 500;

export {
  getPullRequestRecord,
  getRepoRecord,
  listTrackedRepos,
} from "./storage";

function preview(text: string | null, max = COMMENT_PREVIEW_CHARS) {
  if (!text) return "";
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/** Markdown block for one PR: what changed and what people said. Diffs left out to save tokens. */
function describePullRequest(pr: PullRequestRecord) {
  const status = pr.merged ? "merged" : pr.state;
  const lines = [
    `### PR #${pr.number}: ${pr.title} (${status})`,
    `by ${pr.author ?? "unknown"} · ${pr.headBranch} → ${pr.baseBranch} · +${pr.additions}/-${pr.deletions} in ${pr.changedFiles} files`,
  ];
  if (pr.body) lines.push(`Description: ${preview(pr.body, 1000)}`);
  if (pr.files.length) {
    lines.push("Files:");
    for (const file of pr.files) {
      lines.push(`- ${file.status} ${file.filename} (+${file.additions}/-${file.deletions})`);
    }
  }
  if (pr.commits.length) {
    lines.push("Commits:");
    for (const commit of pr.commits) {
      lines.push(`- ${commit.message.split("\n")[0]}`);
    }
  }
  const talk = [...pr.comments, ...pr.reviewComments].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  );
  if (talk.length) {
    lines.push("Comments:");
    for (const comment of talk) {
      const where = comment.path ? ` on ${comment.path}` : "";
      lines.push(`- ${comment.author ?? "unknown"}${where}: ${preview(comment.body)}`);
    }
  }
  return lines.join("\n");
}

function describeIssue(issue: IssueRecord) {
  return [
    `### Issue #${issue.number}: ${issue.title} (${issue.state})`,
    preview(issue.body, 800),
    ...issue.comments.map((c) => `- ${c.author ?? "unknown"}: ${preview(c.body)}`),
  ]
    .filter(Boolean)
    .join("\n");
}

function describePush(push: PushRecord) {
  const branch = push.ref.replace("refs/heads/", "");
  const commits = push.commits.map((c) => `  - ${c.message.split("\n")[0]}`).join("\n");
  return `- ${push.pushedAt} ${push.pusher ?? "unknown"} → ${branch}, ${push.files.length} files\n${commits}`;
}

/**
 * Collects everything stored for a repo into one markdown text (newest first),
 * cut at `maxChars` so it fits in a model's context window.
 */
export async function buildRepoSummaryInput(
  repoFullName: string,
  options: { maxChars?: number } = {}
): Promise<string> {
  const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
  const repo = await getRepoRecord(repoFullName);
  if (!repo) {
    throw new Error(`No history stored for ${repoFullName}`);
  }

  const [activity, pullRequests, issues, pushes] = await Promise.all([
    readActivity(repoFullName),
    listPullRequestRecords(repoFullName),
    listIssueRecords(repoFullName),
    listPushRecords(repoFullName, 20),
  ]);

  const parts: string[] = [
    `# ${repo.fullName}`,
    [
      repo.description && `Description: ${repo.description}`,
      repo.language && `Main language: ${repo.language}`,
      repo.defaultBranch && `Default branch: ${repo.defaultBranch}`,
      `Tracked since ${repo.firstSeenAt}, ${repo.eventCount} events, last at ${repo.lastEventAt}`,
    ]
      .filter(Boolean)
      .join("\n"),
  ];

  if (repo.summary) {
    parts.push("## Previous summary", repo.summary);
  }
  if (activity.length) {
    parts.push("## Recent activity", activity.map((e) => `- ${e.at}: ${e.summary}`).join("\n"));
  }
  if (pullRequests.length) {
    parts.push("## Pull requests", ...pullRequests.map(describePullRequest));
  }
  if (pushes.length) {
    parts.push("## Recent pushes", pushes.map(describePush).join("\n"));
  }
  if (issues.length) {
    parts.push("## Issues", ...issues.map(describeIssue));
  }

  const text = parts.join("\n\n");
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n\n…(truncated)` : text;
}

export async function getRepoSummary(repoFullName: string): Promise<string | null> {
  return (await getRepoRecord(repoFullName))?.summary ?? null;
}
