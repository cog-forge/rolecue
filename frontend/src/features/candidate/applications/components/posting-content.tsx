"use client";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import {
  JobDescription,
  Skills,
} from "@/features/job-board/components/job-posting-detail";
import type { CandidateApplication } from "../schemas/candidate-application-schema";

/** What the posting published, kept readable after it leaves the job board. */
export function PostingContent({
  posting,
}: {
  posting: NonNullable<CandidateApplication["posting"]>;
}) {
  const t = useTranslations("candidate.applications.detail.posting");
  const tBoard = useTranslations("candidate.jobBoard.detail");
  return (
    <Card>
      <CardContent className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">{t("title")}</h2>
          {posting.interview_duration !== null && (
            <p className="text-sm text-muted-foreground tabular-nums">
              {t("interviewLength", { minutes: posting.interview_duration })}
            </p>
          )}
        </div>
        <section className="space-y-3">
          <h3 className="text-base font-semibold">{tBoard("skillsHeading")}</h3>
          {posting.requirements.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {tBoard("noSkills")}
            </p>
          ) : (
            <Skills requirements={posting.requirements} />
          )}
        </section>
        <section className="space-y-3">
          <h3 className="text-base font-semibold">{tBoard("description")}</h3>
          <JobDescription text={posting.raw_text} />
        </section>
      </CardContent>
    </Card>
  );
}
