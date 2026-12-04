import type { Octokit } from "octokit";
import { getGithubApp } from "@/features/github/utils/github-app";
import type {
  ChangedFile,
  CommentInfo,
  CommitInfo,
  IssueRecord,
  PullRequestRecord,
  PushRecord,
  ReviewInfo,
} from "../types";

/** Large diffs are cut so a single PR snapshot stays readable for the AI later. */
const MAX_PATCH_CHARS = 20_000;
const PER_PAGE = 100;

/**
 * The `octokit` package's App builds installation clients from its full Octokit
 * (with paginate + REST plugins), but types them as the bare core class.
 */
export type InstallationOctokit = Octokit;

export async function getOctokit(installationId: number): Promise<InstallationOctokit> {
  const octokit = await getGithubApp().getInstallationOctokit(installationId);
  return octokit as unknown as InstallationOctokit;
}

function splitRepo(repoFullName: string) {
  const [owner, repo] = repoFullName.split("/");
  return { owner, repo };
}

type RawFile = {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
};

function toChangedFile(file: RawFile): ChangedFile {
  const patch = file.patch ?? null;
  const tooLong = patch !== null && patch.length > MAX_PATCH_CHARS;
  return {
    filename: file.filename,
    previousFilename: file.previous_filename ?? null,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    changes: file.changes,
    patch: tooLong ? patch.slice(0, MAX_PATCH_CHARS) : patch,
    patchTruncated: tooLong,
  };
}

type RawCommit = {
  sha: string;
  commit: { message: string; author?: { name?: string; date?: string } | null };
  author?: { login?: string } | null;
};

function toCommit(commit: RawCommit): CommitInfo {
  return {
    sha: commit.sha,
    message: commit.commit.message,
    author: commit.author?.login ?? commit.commit.author?.name ?? null,
    date: commit.commit.author?.date ?? null,
  };
}

type RawComment = {
  id: number;
  user?: { login: string } | null;
  body?: string;
  created_at: string;
  updated_at: string;
  html_url: string;
  path?: string;
  line?: number | null;
};

function toComment(comment: RawComment): CommentInfo {
  return {
    id: comment.id,
    author: comment.user?.login ?? null,
    body: comment.body ?? "",
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
    url: comment.html_url,
    ...(comment.path !== undefined ? { path: comment.path, line: comment.line ?? null } : {}),
  };
}

function labelNames(labels: Array<string | { name?: string }>): string[] {
  return labels
    .map((label) => (typeof label === "string" ? label : label.name ?? ""))
    .filter(Boolean);
}

/** Full snapshot of a PR: details, every changed file with diff, commits, comments, reviews. */
export async function fetchPullRequest(
  octokit: InstallationOctokit,
  repoFullName: string,
  pullNumber: number
): Promise<PullRequestRecord> {
  const { owner, repo } = splitRepo(repoFullName);
  const base = { owner, repo, per_page: PER_PAGE };

  const [{ data: pr }, files, commits, comments, reviewComments, reviews] = await Promise.all([
    octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
      owner,
      repo,
      pull_number: pullNumber,
    }),
    octokit.paginate("GET /repos/{owner}/{repo}/pulls/{pull_number}/files", {
      ...base,
      pull_number: pullNumber,
    }),
    octokit.paginate("GET /repos/{owner}/{repo}/pulls/{pull_number}/commits", {
      ...base,
      pull_number: pullNumber,
    }),
    octokit.paginate("GET /repos/{owner}/{repo}/issues/{issue_number}/comments", {
      ...base,
      issue_number: pullNumber,
    }),
    octokit.paginate("GET /repos/{owner}/{repo}/pulls/{pull_number}/comments", {
      ...base,
      pull_number: pullNumber,
    }),
    octokit.paginate("GET /repos/{owner}/{repo}/pulls/{pull_number}/reviews", {
      ...base,
      pull_number: pullNumber,
    }),
  ]);

  return {
    number: pr.number,
    title: pr.title,
    body: pr.body ?? null,
    state: pr.state,
    merged: pr.merged,
    draft: pr.draft ?? false,
    author: pr.user?.login ?? null,
    baseBranch: pr.base.ref,
    headBranch: pr.head.ref,
    headSha: pr.head.sha,
    htmlUrl: pr.html_url,
    createdAt: pr.created_at,
    updatedAt: pr.updated_at,
    closedAt: pr.closed_at,
    mergedAt: pr.merged_at,
    additions: pr.additions,
    deletions: pr.deletions,
    changedFiles: pr.changed_files,
    labels: labelNames(pr.labels),
    files: files.map(toChangedFile),
    commits: commits.map(toCommit),
    comments: comments.map(toComment),
    reviewComments: reviewComments.map(toComment),
    reviews: reviews.map(
      (review): ReviewInfo => ({
        id: review.id,
        author: review.user?.login ?? null,
        state: review.state,
        body: review.body || null,
        submittedAt: review.submitted_at ?? null,
      })
    ),
    lastSyncedAt: new Date().toISOString(),
  };
}

/** An issue (not a PR) and all its comments. */
export async function fetchIssue(
  octokit: InstallationOctokit,
  repoFullName: string,
  issueNumber: number
): Promise<IssueRecord> {
  const { owner, repo } = splitRepo(repoFullName);

  const [{ data: issue }, comments] = await Promise.all([
    octokit.request("GET /repos/{owner}/{repo}/issues/{issue_number}", {
      owner,
      repo,
      issue_number: issueNumber,
    }),
    octokit.paginate("GET /repos/{owner}/{repo}/issues/{issue_number}/comments", {
      owner,
      repo,
      issue_number: issueNumber,
      per_page: PER_PAGE,
    }),
  ]);

  return {
    number: issue.number,
    title: issue.title,
    body: issue.body ?? null,
    state: issue.state,
    author: issue.user?.login ?? null,
    htmlUrl: issue.html_url,
    createdAt: issue.created_at,
    updatedAt: issue.updated_at,
    labels: labelNames(issue.labels),
    comments: comments.map(toComment),
    lastSyncedAt: new Date().toISOString(),
  };
}

const ZERO_SHA = /^0+$/;

/** What a push changed, using the compare API (before...after). */
export async function fetchPush(
  octokit: InstallationOctokit,
  repoFullName: string,
  push: { ref: string; before: string; after: string; pusher: string | null; compareUrl: string | null }
): Promise<PushRecord> {
  const { owner, repo } = splitRepo(repoFullName);
  const record: PushRecord = {
    ref: push.ref,
    before: push.before,
    after: push.after,
    pusher: push.pusher,
    pushedAt: new Date().toISOString(),
    compareUrl: push.compareUrl,
    commits: [],
    files: [],
  };

  // New branch (before = 000…) or deleted branch (after = 000…): nothing to compare.
  if (ZERO_SHA.test(push.before) || ZERO_SHA.test(push.after)) {
    if (!ZERO_SHA.test(push.after)) {
      const { data: commit } = await octokit.request("GET /repos/{owner}/{repo}/commits/{ref}", {
        owner,
        repo,
        ref: push.after,
      });
      record.commits = [toCommit(commit)];
      record.files = (commit.files ?? []).map(toChangedFile);
    }
    return record;
  }

  const { data: compare } = await octokit.request("GET /repos/{owner}/{repo}/compare/{basehead}", {
    owner,
    repo,
    basehead: `${push.before}...${push.after}`,
  });

  record.commits = compare.commits.map(toCommit);
  record.files = (compare.files ?? []).map(toChangedFile);
  return record;
}
