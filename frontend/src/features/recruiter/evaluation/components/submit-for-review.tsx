"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { pillClass } from "@/components/layout/page-header";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  jobPostingKeys,
  resubmitPosting,
  submitPosting,
} from "@/features/recruiter/job-postings/api/job-postings";
import type { JobPosting } from "@/features/recruiter/job-postings/schemas/job-posting-schema";
import {
  getBank,
  questionBankKeys,
} from "@/features/recruiter/question-bank/api/question-bank";
import { ReviewSubmissionDialog } from "@/features/recruiter/question-bank/components/review-submission-dialog";
import { coverageBlocks } from "@/lib/api/coverage-schema";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";

// The last step before Admin review is this screen, so it can send the posting from here too.
export function SubmitForReview({
  posting,
  dirty,
}: {
  posting: JobPosting;
  dirty: boolean;
}) {
  const t = useTranslations("recruiter.questionBank");
  const tPostings = useTranslations("recruiter.postings.detail");
  const errorMessage = useApiErrorMessage();
  const user = useSessionUser();
  const router = useRouter();
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const preparing =
    (posting.status === "pending" && !posting.review_submitted) ||
    posting.status === "rejected";
  const bank = useQuery({
    queryKey: questionBankKeys.detail(user.id, posting.id),
    queryFn: ({ signal }) => getBank(posting.id, signal),
    enabled: preparing,
    retry: false,
  });
  const rejected = posting.status === "rejected";
  const send = useMutation({
    mutationFn: () =>
      rejected ? resubmitPosting(posting.id) : submitPosting(posting.id),
    retry: false,
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: jobPostingKeys.all(user.id) });
      void cache.invalidateQueries({ queryKey: questionBankKeys.all(user.id) });
      setOpen(false);
      gooeyToast.success(t("submit.toast"));
      router.push(routes.recruiter.jobPostings);
    },
  });

  const ready =
    bank.data !== undefined &&
    bank.data.questions.length > 0 &&
    bank.data.grading_ready &&
    !coverageBlocks(bank.data.coverage);
  if (!preparing || !ready) return null;

  return (
    <div className="flex flex-col gap-1 sm:items-end">
      <Button
        type="button"
        className={pillClass}
        disabled={dirty || send.isPending}
        aria-busy={send.isPending}
        onClick={() => {
          send.reset();
          setOpen(true);
        }}
      >
        {send.isPending && (
          <LoaderCircle
            className="size-4 animate-spin motion-reduce:animate-none"
            aria-hidden
          />
        )}
        {t(rejected ? "submit.resubmit" : "submit.submit")}
      </Button>
      {dirty && (
        <p className="text-xs text-muted-foreground">
          {tPostings("saveBeforeSubmit")}
        </p>
      )}
      {open && (
        <ReviewSubmissionDialog
          postingId={posting.id}
          posting={posting}
          questionCount={bank.data?.questions.length ?? 0}
          rejected={rejected}
          pending={send.isPending}
          error={
            send.isError ? errorMessage(send.error, t("submit.failed")) : null
          }
          onCancel={() => setOpen(false)}
          onConfirm={() => send.mutate()}
        />
      )}
    </div>
  );
}
