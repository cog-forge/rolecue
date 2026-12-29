import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { CandidateApplicationList } from "@/features/candidate/applications/components/application-list";

// The list reads its page from the URL on the client, so paging does not re-render this route.
export default async function Page() {
  const t = await getTranslations("candidate.applications.page");
  return (
    <section className="w-full space-y-6">
      <PageHeader title={t("title")} />
      <Suspense>
        <CandidateApplicationList />
      </Suspense>
    </section>
  );
}
