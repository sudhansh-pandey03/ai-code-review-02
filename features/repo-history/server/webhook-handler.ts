import { after } from "next/server";
import { getGithubApp } from "@/features/github/utils/github-app";
// The existing review flow, imported (not modified) so it keeps working unchanged.
import { handleGithubWebhook } from "@/features/github/server/webhook-handler";
import { recordWebhookEvent } from "./record-event";
import { maybeAutoSummarize } from "./generate-summary";

/**
 * Webhook entry point for the repo-history feature.
 *
 * 1. Verifies GitHub's signature.
 * 2. Hands the same request to the existing handler (AI PR reviews).
 * 3. After the response is sent, fetches change details with Octokit and
 *    saves them to Postgres (schema "repo_history", see schema.ts).
 * 4. Regenerates the repo's AI summary when it is due (generate-summary.ts).
 *
 * Point the GitHub App's webhook URL at /api/repo-history/webhook to use it.
 */
export async function handleRepoHistoryWebhook(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");
  const eventName = request.headers.get("x-github-event") ?? "unknown";
  const deliveryId = request.headers.get("x-github-delivery");

  if (!signature || !(await getGithubApp().webhooks.verify(rawBody, signature))) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  // Runs after the response, even if the existing handler throws.
  after(async () => {
    let recorded;
    try {
      recorded = await recordWebhookEvent({ eventName, deliveryId, rawBody });
    } catch (error) {
      console.error(`[repo-history] Failed to record ${eventName} (${deliveryId}):`, error);
      return;
    }

    if (!recorded) return;

    try {
      await maybeAutoSummarize(recorded.repoFullName, { prMerged: recorded.prMerged });
    } catch (error) {
      console.error(`[repo-history] Summary for ${recorded.repoFullName} failed:`, error);
    }
  });

  // The body stream was consumed above, so rebuild the request for the old handler.
  const forwarded = new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: rawBody,
  });

  return handleGithubWebhook(forwarded);
}
