"use server";

import { revalidatePath } from "next/cache";
import { getServerSession } from "@/features/auth/actions";
import { getUserInstallationId } from "@/features/github/server/installation";
import { generateRepoSummary } from "../server/generate-summary";
import { getRepoRecord } from "../server/storage";
import { REPO_HISTORY_ROUTE } from "../lib/routes";

export type GenerateSummaryResponse =
  | { ok: true; status: "generated" | "busy" }
  | { ok: false; error: string };

/** Generates the AI summary for a repo the signed-in user's GitHub App installation owns. */
export async function generateRepoSummaryAction(
  repoFullName: string
): Promise<GenerateSummaryResponse> {
  const session = await getServerSession();
  if (!session) {
    return { ok: false, error: "Please sign in again." };
  }

  const installationId = await getUserInstallationId(session.user.id);
  const repo = await getRepoRecord(repoFullName);

  // Never reveal or touch repos from another user's installation.
  if (!installationId || !repo || repo.installationId !== installationId) {
    return { ok: false, error: "Repository not found." };
  }

  try {
    const result = await generateRepoSummary(repoFullName);
    revalidatePath(REPO_HISTORY_ROUTE);
    return { ok: true, status: result.status === "busy" ? "busy" : "generated" };
  } catch (error) {
    console.error(`[repo-history] Manual summary for ${repoFullName} failed:`, error);
    return { ok: false, error: "The AI model did not return a summary. Try again in a minute." };
  }
}
