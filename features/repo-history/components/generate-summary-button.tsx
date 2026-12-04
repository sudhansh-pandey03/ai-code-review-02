"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { generateRepoSummaryAction } from "../actions/summary";

type GenerateSummaryButtonProps = {
  repoFullName: string;
  hasSummary: boolean;
  /** A generation started elsewhere (e.g. by a webhook) is still running */
  running: boolean;
};

export function GenerateSummaryButton({ repoFullName, hasSummary, running }: GenerateSummaryButtonProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const busy = pending || running;

  function generate() {
    startTransition(async () => {
      const result = await generateRepoSummaryAction(repoFullName);

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      if (result.status === "busy") {
        toast.info("A summary is already being generated. Refresh in a moment.");
      } else {
        toast.success(`Summary updated for ${repoFullName}`);
      }
      router.refresh();
    });
  }

  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={generate}>
      {busy ? "Generating…" : hasSummary ? "Regenerate summary" : "Generate summary"}
    </Button>
  );
}
