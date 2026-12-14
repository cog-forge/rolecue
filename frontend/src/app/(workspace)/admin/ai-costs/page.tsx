import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { AiCosts } from "@/features/admin/ai-costs/components/ai-costs";

function AiCostsFallback() {
  return (
    <div
      role="status"
      aria-label="Loading AI Costs"
      className="mx-auto w-full min-w-0 max-w-7xl space-y-5"
    >
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-44 rounded-xl" />
      </div>
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<AiCostsFallback />}>
      <AiCosts />
    </Suspense>
  );
}
