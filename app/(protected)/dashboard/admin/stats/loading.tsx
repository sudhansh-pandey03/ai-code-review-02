import { PageSkeleton } from "@/features/dashboard/components/page-skeleton";

export default function Loading() {
  return <PageSkeleton title="Admin stats" description="App-wide usage numbers: users, reviews, latency." variant="card" />;
}
