"use client";

import { useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { gooeyToast } from "goey-toast";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { dashboardKeys } from "@/features/recruiter/dashboard/api/dashboard";
import { createPosting, jobPostingKeys } from "../api/job-postings";
import {
  createBody,
  emptyPostingValues,
  withoutInputWarnings,
} from "../schemas/job-posting-schema";
import { inputIssue, isAccessDenied } from "../utils/api-error";
import { PageHeader } from "@/components/layout/page-header";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { PostingProgress } from "./posting-progress";
import { PostingForm } from "./posting-form";

export function NewJobPosting() {
  const t = useTranslations("recruiter.postings.new");
  const tp = useTranslations("recruiter.postings");
  const errorMessage = useApiErrorMessage();
  const user = useSessionUser();
  const cache = useQueryClient();
  const router = useRouter();
  // Validation is async, so two quick clicks can both reach onSubmit before isPending flips.
  const inFlight = useRef(false);

  // Creating a posting costs $0 AI: save first, then route directly to Interview Questions
  // where the Recruiter can import from their Question Bank, generate remaining with AI, or write manually.
  const create = useMutation({
    mutationFn: createPosting,
    retry: false,
    onSuccess: (posting) => {
      cache.setQueryData(
        jobPostingKeys.detail(user.id, posting.id),
        withoutInputWarnings(posting),
      );
      void cache.invalidateQueries({ queryKey: jobPostingKeys.lists(user.id) });
      void cache.invalidateQueries({ queryKey: dashboardKeys.all(user.id) });
      const flagged = posting.input_warnings?.unrecognized_requirements ?? [];
      cache.setQueryData(
        jobPostingKeys.inputWarnings(user.id, posting.id),
        flagged,
      );
      if (flagged.length) {
        gooeyToast.warning(tp("toast.inputWarning"), {
          description: tp("toast.inputWarningHint", { count: flagged.length }),
          duration: 12_000,
        });
      }
      router.replace(routes.recruiter.jobPostingQuestions(posting.id));
    },
    onError: (error) => {
      if (isAccessDenied(error)) {
        void cache.invalidateQueries({ queryKey: ["auth", "me"] });
      }
    },
  });

  const issue = useMemo(() => inputIssue(create.error), [create.error]);
  const submitError = create.isError
    ? isAccessDenied(create.error)
      ? t("noAccess")
      : t("saveFailed", {
          reason: errorMessage(create.error, t("saveFailedReason")),
        })
    : null;

  return (
    <section className="mx-auto w-full max-w-5xl space-y-8">
      <PageHeader
        back={{ href: routes.recruiter.jobPostings, label: tp("backToList") }}
        title={t("title")}
        description={t("description")}
      />
      <PostingProgress posting={null} />
      <PostingForm
        mode="create"
        defaultValues={emptyPostingValues}
        locks={{ textEditable: true, requirementsLocked: false }}
        submitting={create.isPending || create.isSuccess}
        submitError={submitError}
        serverIssue={issue}
        onSubmit={(values) => {
          if (inFlight.current) return;
          inFlight.current = true;
          create.mutate(createBody(values), {
            onError: () => {
              inFlight.current = false;
            },
          });
        }}
      />
    </section>
  );
}
