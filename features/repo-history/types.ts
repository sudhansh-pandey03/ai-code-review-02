/**
 * Shapes of the repo-history data stored in Postgres (schema "repo_history").
 * Snapshots are kept as plain JSON (jsonb) so a future AI summary step can read them directly.
 */

/** repo_history.repos row */
export type RepoRecord = {
  fullName: string;
  owner: string;
  name: string;
  htmlUrl: string | null;
  description: string | null;
  defaultBranch: string | null;
  language: string | null;
  isPrivate: boolean | null;
  installationId: number | null;
  firstSeenAt: string;
  lastEventAt: string;
  eventCount: number;
  /** AI-generated markdown summary */
  summary: string | null;
  summaryUpdatedAt: string | null;
  /** eventCount at the time the summary was generated */
  summaryEventCount: number;
  /** Set while a generation is running (lease) */
  summaryStartedAt: string | null;
  summaryModel: string | null;
};

/** repo_history.activity row */
export type ActivityEntry = {
  at: string;
  deliveryId: string | null;
  event: string;
  action: string | null;
  actor: string | null;
  /** One human-readable line, e.g. "alice commented on PR #12" */
  summary: string;
  /** Points to the detail row, e.g. "pull_requests/12" */
  ref: string | null;
};

export type ChangedFile = {
  filename: string;
  previousFilename: string | null;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  /** Unified diff; trimmed when very large (see `patchTruncated`). */
  patch: string | null;
  patchTruncated: boolean;
};

export type CommitInfo = {
  sha: string;
  message: string;
  author: string | null;
  date: string | null;
};

export type CommentInfo = {
  id: number;
  author: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  url: string;
  /** Only for inline review comments */
  path?: string | null;
  line?: number | null;
};

export type ReviewInfo = {
  id: number;
  author: string | null;
  state: string;
  body: string | null;
  submittedAt: string | null;
};

/** repo_history.pull_requests.data */
export type PullRequestRecord = {
  number: number;
  title: string;
  body: string | null;
  state: string;
  merged: boolean;
  draft: boolean;
  author: string | null;
  baseBranch: string;
  headBranch: string;
  headSha: string;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  mergedAt: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  labels: string[];
  files: ChangedFile[];
  commits: CommitInfo[];
  comments: CommentInfo[];
  reviewComments: CommentInfo[];
  reviews: ReviewInfo[];
  lastSyncedAt: string;
};

/** repo_history.issues.data */
export type IssueRecord = {
  number: number;
  title: string;
  body: string | null;
  state: string;
  author: string | null;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  labels: string[];
  comments: CommentInfo[];
  lastSyncedAt: string;
};

/** repo_history.pushes.data */
export type PushRecord = {
  ref: string;
  before: string;
  after: string;
  pusher: string | null;
  pushedAt: string;
  compareUrl: string | null;
  commits: CommitInfo[];
  files: ChangedFile[];
};
