import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { ArrowUpRight } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { ArrowButton } from "@/components/ui/arrow-button";
import { routes } from "@/config/routes";
import { CandidateApplicationList } from "@/features/candidate/applications/components/application-list";

// The list reads its page from the URL on the client, so paging does not re-render this route.
export default async function Page() {
  const [t, tList] = await Promise.all([
    getTranslations("candidate.applications.page"),
    getTranslations("candidate.applications.list"),
  ]);
  return (
    <section className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <ArrowButton
            arrow={ArrowUpRight}
            href={routes.jobs}
            label={tList("browse")}
          />
        }
      />
      <Suspense>
        <CandidateApplicationList />
      </Suspense>
    </section>
  );
}
