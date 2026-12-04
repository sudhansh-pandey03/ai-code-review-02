import { handleRepoHistoryWebhook } from "@/features/repo-history/server/webhook-handler";

// Octokit fetches for big PRs run in `after()`, which shares this time budget.
export const maxDuration = 60;

export const POST = handleRepoHistoryWebhook;
