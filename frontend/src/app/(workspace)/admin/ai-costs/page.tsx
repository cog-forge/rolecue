import { Suspense } from "react";
import { AiCosts } from "@/features/admin/ai-costs/components/ai-costs";

export default function Page() {
  return (
    <Suspense fallback={<h1 className="text-2xl font-semibold">AI Costs</h1>}>
      <AiCosts />
    </Suspense>
  );
}
