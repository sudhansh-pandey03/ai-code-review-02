import { startOfWeek } from "date-fns";

import { getUserInstallationId } from "@/features/github/server/installation";
import { getUserSubscription } from "@/features/billing/server/subscription";
import { prisma } from "@/lib/db";

/** Free plan: this many AI reviews per week. The count resets every Monday 00:00 (server time, UTC on Vercel). */
export const FREE_WEEKLY_LIMIT = 5;

export type UsageSummary = {
  used: number;
  limit: number | null;
};

/** Start of the current usage week (Monday 00:00). Reviews before this don't count. */
function getWeekStart(): Date {
  return startOfWeek(new Date(), { weekStartsOn: 1 });
}

export async function getReviewsThisWeek(userId: string): Promise<number> {
  const installationId = await getUserInstallationId(userId);

  if (!installationId) {
    return 0;
  }

  return prisma.pullRequest.count({
    where: {
      installationId,
      status: "reviewed",
      reviewedAt: { gte: getWeekStart() },
    },
  });
}

export async function canUserReview(userId: string): Promise<boolean> {
  const subscription = await getUserSubscription(userId);

  if (subscription.plan === "pro" && subscription.status === "active") {
    return true;
  }

  const used = await getReviewsThisWeek(userId);
  return used < FREE_WEEKLY_LIMIT;
}

export async function getUsageSummary(userId: string): Promise<UsageSummary> {
  const [subscription, used] = await Promise.all([
    getUserSubscription(userId),
    getReviewsThisWeek(userId),
  ]);

  if (subscription.plan === "pro" && subscription.status === "active") {
    return { used, limit: null };
  }

  return { used, limit: FREE_WEEKLY_LIMIT };
}
