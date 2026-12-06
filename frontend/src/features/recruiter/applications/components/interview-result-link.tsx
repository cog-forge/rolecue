import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  defaultInterviewResultFilters,
  interviewResultHref,
} from "../utils/application-filters";
import type { ApplicationDetail } from "../schemas/application-detail-schema";

export function InterviewResultLink({
  application,
}: {
  application: ApplicationDetail;
}) {
  const t = useTranslations("recruiter.applications.results");
  if (
    !application.interview?.completed_at &&
    application.status !== "interviewed"
  ) {
    return null;
  }
  return (
    <Button asChild variant="outline" className="h-11">
      <Link
        href={interviewResultHref(application.job_posting_id, application.id, {
          ...defaultInterviewResultFilters,
          posting: application.job_posting_id,
          status: application.status === "interviewed" ? "interviewed" : "all",
        })}
      >
        {t("open")}
        <ChevronRight aria-hidden />
      </Link>
    </Button>
  );
}
