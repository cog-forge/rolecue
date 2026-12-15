import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminOverview } from "@/features/admin/overview/components/admin-overview";

export default async function Page() {
  const t = await getTranslations("admin.overview");
  return (
    <Suspense
      fallback={
        <div role="status" className="mx-auto w-full max-w-7xl space-y-6">
          <span className="sr-only">{t("loading")}</span>
          <Skeleton className="h-14 w-64 rounded-lg" />
          <div aria-hidden className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
          <div aria-hidden className="grid gap-4 xl:grid-cols-12">
            <Skeleton className="h-52 rounded-xl xl:order-last xl:h-100 xl:col-span-4" />
            <Skeleton className="h-86 rounded-xl xl:h-100 xl:col-span-8" />
          </div>
        </div>
      }
    >
      <AdminOverview />
    </Suspense>
  );
}
