import { notFound } from "next/navigation";

import { requireAuth } from "@/features/auth/actions";
import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { AdminStatsContent } from "@/features/metrics/components/admin-stats-content";
import { isAdminEmail } from "@/features/metrics/lib/admin";
import { getAppStats } from "@/features/metrics/server/get-stats";

// Admin-only: anyone not in ADMIN_EMAILS gets a 404, so the page's existence isn't revealed.
export default async function AdminStatsPage() {
  const session = await requireAuth();

  if (!isAdminEmail(session.user.email)) {
    notFound();
  }

  const stats = await getAppStats();

  return (
    <>
      <DashboardHeader
        title="Admin stats"
        description="App-wide usage numbers: users, reviews, latency."
      />
      <AdminStatsContent stats={stats} />
    </>
  );
}
