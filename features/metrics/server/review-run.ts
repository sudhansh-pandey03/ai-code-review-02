import { prisma } from "@/lib/db";

/**
 * Review metrics. Every webhook that asks for a review creates one ReviewRun row,
 * and the Inngest function fills in the result when it finishes.
 *
 * All helpers here are "best effort": if writing a metric fails we only log it,
 * so a metrics bug can never stop a real review from being posted.
 */

type StartReviewRunInput = {
  pullRequestId: string;
  installationId: number;
  repoFullName: string;
  prNumber: number;
  action: string;
  status?: "queued" | "rate_limited";
};

/** Called by the webhook as soon as a review is requested. Returns the run id, or null if saving failed. */
export async function startReviewRun(input: StartReviewRunInput): Promise<string | null> {
  try {
    const run = await prisma.reviewRun.create({
      data: { ...input, status: input.status ?? "queued" },
    });
    return run.id;
  } catch (error) {
    console.error("metrics: could not create review run", error);
    return null;
  }
}

type FinishReviewRunInput = {
  status: "success" | "failed" | "skipped";
  filesCount?: number;
  chunkCount?: number;
  errorMessage?: string;
};

/** Called by the Inngest function when the review is posted, skipped or failed. Saves latency too. */
export async function finishReviewRun(
  reviewRunId: string | null | undefined,
  input: FinishReviewRunInput
): Promise<void> {
  if (!reviewRunId) {
    return;
  }

  try {
    const run = await prisma.reviewRun.findUnique({
      where: { id: reviewRunId },
      select: { receivedAt: true },
    });

    if (!run) {
      return;
    }

    const finishedAt = new Date();

    await prisma.reviewRun.update({
      where: { id: reviewRunId },
      data: {
        ...input,
        errorMessage: input.errorMessage?.slice(0, 500),
        finishedAt,
        // Latency = time from webhook received to review posted (what the user actually waits).
        // Math.max guards against small clock differences between serverless machines.
        latencyMs: Math.max(0, finishedAt.getTime() - run.receivedAt.getTime()),
      },
    });
  } catch (error) {
    console.error("metrics: could not finish review run", error);
  }
}
