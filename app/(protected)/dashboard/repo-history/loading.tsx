import { PageSkeleton } from "@/features/dashboard/components/page-skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Repo History"
      description="AI summaries of what is happening in each repository, built from GitHub activity."
      variant="card"
    />
  );
}
