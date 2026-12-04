import type { ActivityEntry } from "../types";
import { fetchIssue, fetchPullRequest, fetchPush, getOctokit } from "./github-fetch";
import {
  appendActivity,
  isDeliveryRecorded,
  saveIssueRecord,
  savePullRequestRecord,
  savePushRecord,
  upsertRepo,
} from "./storage";

/** Only the payload fields this feature reads. GitHub sends much more. */
type WebhookPayload = {
  action?: string;
  installation?: { id: number };
  sender?: { login: string } | null;
  repository?: {
    full_name: string;
    html_url?: string;
    description?: string | null;
    default_branch?: string;
    language?: string | null;
    private?: boolean;
  };
  pull_request?: { number: number; title?: string };
  issue?: { number: number; title?: string; pull_request?: unknown };
  comment?: { body?: string };
  review?: { state?: string };
  ref?: string;
  before?: string;
  after?: string;
  compare?: string;
  pusher?: { name?: string } | null;
};

type Detail = { ref: string | null; summary: string; prMerged?: boolean };

export type RecordedEvent = { repoFullName: string; prMerged: boolean };

/**
 * Turns one GitHub webhook delivery into rows in the repo_history schema.
 * Safe to call for any event: unknown events are still logged to the activity table.
 */
export async function recordWebhookEvent(input: {
  eventName: string;
  deliveryId: string | null;
  rawBody: string;
}): Promise<RecordedEvent | null> {
  const { eventName, deliveryId } = input;
  const payload = JSON.parse(input.rawBody) as WebhookPayload;
  const repository = payload.repository;

  // ping, installation, etc. carry no single repository.
  if (!repository) {
    return null;
  }

  // GitHub redelivery of an event we already stored completely.
  if (await isDeliveryRecorded(deliveryId)) {
    return null;
  }

  const repoFullName = repository.full_name;
  const installationId = payload.installation?.id ?? null;
  const actor = payload.sender?.login ?? null;

  // Repo row first: the other tables reference it.
  await upsertRepo({
    fullName: repoFullName,
    htmlUrl: repository.html_url,
    description: repository.description,
    defaultBranch: repository.default_branch,
    language: repository.language,
    isPrivate: repository.private,
    installationId,
  });

  const detail = await fetchAndSaveDetail(eventName, payload, repoFullName, installationId, actor);

  // Written last, so a failed fetch leaves no activity row and a redelivery retries it.
  const entry: ActivityEntry = {
    at: new Date().toISOString(),
    deliveryId,
    event: eventName,
    action: payload.action ?? null,
    actor,
    summary: detail.summary,
    ref: detail.ref,
  };
  await appendActivity(repoFullName, entry);

  return { repoFullName, prMerged: detail.prMerged ?? false };
}

async function fetchAndSaveDetail(
  eventName: string,
  payload: WebhookPayload,
  repoFullName: string,
  installationId: number | null,
  actor: string | null
): Promise<Detail> {
  const who = actor ?? "someone";
  const action = payload.action ?? "";

  // Without an installation we cannot call the API; just log the event.
  if (installationId === null) {
    return { ref: null, summary: `${eventName}${action ? ` ${action}` : ""} by ${who}` };
  }

  const savePr = async (prNumber: number) => {
    const octokit = await getOctokit(installationId);
    const pr = await fetchPullRequest(octokit, repoFullName, prNumber);
    await savePullRequestRecord(repoFullName, pr);
    return { ref: `pull_requests/${prNumber}`, pr };
  };

  const saveIssue = async (issueNumber: number) => {
    const octokit = await getOctokit(installationId);
    const issue = await fetchIssue(octokit, repoFullName, issueNumber);
    await saveIssueRecord(repoFullName, issue);
    return { ref: `issues/${issueNumber}`, issue };
  };

  switch (eventName) {
    case "pull_request": {
      const number = payload.pull_request!.number;
      const { ref, pr } = await savePr(number);
      const prMerged = action === "closed" && pr.merged;
      const verb = prMerged ? "merged" : action;
      return {
        ref,
        prMerged,
        summary: `${who} ${verb} PR #${number} "${pr.title}" (${pr.changedFiles} files, +${pr.additions}/-${pr.deletions})`,
      };
    }

    case "pull_request_review": {
      const number = payload.pull_request!.number;
      const { ref } = await savePr(number);
      const state = payload.review?.state ?? action;
      return { ref, summary: `${who} reviewed PR #${number} (${state})` };
    }

    case "pull_request_review_comment": {
      const number = payload.pull_request!.number;
      const { ref } = await savePr(number);
      return { ref, summary: `${who} ${action} an inline review comment on PR #${number}` };
    }

    case "issue_comment": {
      const number = payload.issue!.number;
      if (payload.issue!.pull_request) {
        const { ref } = await savePr(number);
        return { ref, summary: `${who} ${action} a comment on PR #${number}` };
      }
      const { ref } = await saveIssue(number);
      return { ref, summary: `${who} ${action} a comment on issue #${number}` };
    }

    case "issues": {
      const number = payload.issue!.number;
      const { ref, issue } = await saveIssue(number);
      return { ref, summary: `${who} ${action} issue #${number} "${issue.title}"` };
    }

    case "push": {
      const octokit = await getOctokit(installationId);
      const push = await fetchPush(octokit, repoFullName, {
        ref: payload.ref ?? "",
        before: payload.before ?? "",
        after: payload.after ?? "",
        pusher: payload.pusher?.name ?? actor,
        compareUrl: payload.compare ?? null,
      });
      await savePushRecord(repoFullName, push);
      const branch = push.ref.replace("refs/heads/", "");
      return {
        ref: `pushes/${push.after.slice(0, 7)}`,
        summary: `${push.pusher ?? who} pushed ${push.commits.length} commit(s) to ${branch} (${push.files.length} files changed)`,
      };
    }

    default:
      return { ref: null, summary: `${eventName}${action ? ` ${action}` : ""} by ${who}` };
  }
}
