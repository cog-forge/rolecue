"use client";
import { useTranslations } from "next-intl";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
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
          <h2 className="text-lg font-bold">{t("title")}</h2>
          {posting.interview_duration !== null && (
            <p className="text-sm text-muted-foreground tabular-nums">
              {t("interviewLength", { minutes: posting.interview_duration })}
            </p>
          )}
        </div>
        <section className="space-y-3">
          <h3 className="text-lg font-bold">{tBoard("skillsHeading")}</h3>
          {posting.requirements.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {tBoard("noSkills")}
            </p>
          ) : (
            <Skills requirements={posting.requirements} />
          )}
        </section>
        <Accordion
          type="single"
          collapsible
          className="rounded-xl border px-4 bg-card"
        >
          <AccordionItem value="description" className="border-b-0">
            <AccordionTrigger className="cursor-pointer text-lg font-semibold hover:no-underline">
              {tBoard("description")}
            </AccordionTrigger>
            <AccordionContent>
              <JobDescription text={posting.raw_text} />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </CardContent>
    </Card>
  );
}
