import type { RepoHistoryItem } from "../components/repo-history-content";
import { listReposForInstallation, readActivity } from "./storage";

const ACTIVITY_PER_REPO = 10;

/** Repos of one installation, each with its latest activity, for the dashboard page. */
export async function getRepoHistoryForInstallation(installationId: number): Promise<RepoHistoryItem[]> {
  const repos = await listReposForInstallation(installationId);
  return Promise.all(
    repos.map(async (repo) => ({
      repo,
      activity: await readActivity(repo.fullName, ACTIVITY_PER_REPO),
    }))
  );
}
