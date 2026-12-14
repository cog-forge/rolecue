"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  getPosting,
  jobPostingKeys,
} from "@/features/recruiter/job-postings/api/job-postings";
import { PostingProgress } from "@/features/recruiter/job-postings/components/posting-progress";
import { PostingTabs } from "@/features/recruiter/job-postings/components/posting-tabs";
import { AnswerPreview } from "./answer-preview";
import { PostingDocuments } from "./posting-documents";

// The posting's "Reverse questions" tab: which documents it answers from, and a box to test the answers.
export function PostingReverseQuestions({ postingId }: { postingId: string }) {
  const t = useTranslations("recruiter.knowledge.posting");
  const navT = useTranslations("common.shell.nav.items");
  const user = useSessionUser();
  const posting = useQuery({
    queryKey: jobPostingKeys.detail(user.id, postingId),
    queryFn: ({ signal }) => getPosting(postingId, signal),
    staleTime: 30_000,
    retry: false,
  });
  return (
    <section className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        back={{
          href: routes.recruiter.jobPostings,
          label: navT("myJobPostings"),
        }}
        title={t("title")}
        description={t("description")}
      />
      {posting.data && <PostingProgress posting={posting.data} />}
      {posting.data && (
        <PostingTabs
          postingId={postingId}
          active="reverse-questions"
          status={posting.data.status}
        />
      )}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <PostingDocuments postingId={postingId} />
        <AnswerPreview postingId={postingId} />
      </div>
    </section>
  );
}
