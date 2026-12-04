import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { requireAuth } from "@/features/auth/actions";
import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { DASHBOARD_ROUTES } from "@/features/dashboard/lib/routes";
import { getUserInstallationId } from "@/features/github/server/installation";
import { RepoHistoryContent } from "@/features/repo-history/components/repo-history-content";
import { getRepoHistoryForInstallation } from "@/features/repo-history/server/get-repo-history";

export const metadata: Metadata = {
  title: "Repo History · Dashboard",
};

// The "Generate summary" server action waits for the AI model.
export const maxDuration = 60;

const DESCRIPTION = "AI summaries of what is happening in each repository, built from GitHub activity.";

export default async function RepoHistoryPage() {
  const session = await requireAuth();
  const installationId = await getUserInstallationId(session.user.id);

  const header = <DashboardHeader title="Repo History" description={DESCRIPTION} />;

  if (!installationId) {
    return (
      <>
        {header}
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6">
          <p className="text-sm text-muted-foreground">Install the GitHub App first.</p>
          <Button nativeButton={false} render={<Link href={DASHBOARD_ROUTES.github} />}>
            Go to GitHub App
          </Button>
        </div>
      </>
    );
  }

  const items = await getRepoHistoryForInstallation(installationId);

  return (
    <>
      {header}
      <RepoHistoryContent items={items} />
    </>
  );
}
