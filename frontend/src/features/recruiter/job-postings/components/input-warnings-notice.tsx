"use client";

import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { jobPostingKeys } from "../api/job-postings";
import {
  mergeInputWarnings,
  type JobPosting,
} from "../schemas/job-posting-schema";
import { Notice } from "./notice";

// Keeps the skills a save flagged for the notice below, and points at them in a toast.
export function useKeepInputWarnings() {
  const t = useTranslations("recruiter.postings.toast");
  const user = useSessionUser();
  const cache = useQueryClient();
  return (saved: JobPosting) => {
    const flagged = saved.input_warnings?.unrecognized_requirements ?? [];
    cache.setQueryData<string[]>(
      jobPostingKeys.inputWarnings(user.id, saved.id),
      (previous) =>
        mergeInputWarnings(previous ?? [], flagged, saved.requirements),
    );
    if (flagged.length > 0)
      gooeyToast.warning(t("inputWarning"), {
        description: t("inputWarningHint", { count: flagged.length }),
        duration: 12_000,
      });
  };
}

// The requirement names of the last saves that look like no real skill. They are kept in this tab's cache only
// (the server stores nothing) and never block anything.
export function InputWarningsNotice({ postingId }: { postingId: string }) {
  const t = useTranslations("recruiter.postings.inputWarnings");
  const user = useSessionUser();
  const cache = useQueryClient();
  const key = jobPostingKeys.inputWarnings(user.id, postingId);
  const { data: requirements } = useQuery({
    queryKey: key,
    queryFn: () => cache.getQueryData<string[]>(key) ?? null,
    staleTime: Infinity,
    retry: false,
  });
  if (!requirements?.length) return null;
  return (
    <Notice role="status" tone="warning" title={t("title")}>
      <p>{t("intro", { count: requirements.length })}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 font-medium">
        {requirements.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <p className="mt-2 text-muted-foreground">{t("outro")}</p>
    </Notice>
  );
}
