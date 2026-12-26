"use client";

import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getPosting, jobPostingKeys } from "../api/job-postings";
import {
  keepInputWarnings,
  postingLocks,
  type InputWarnings,
  type JobPosting,
  type PostingPatch,
} from "../schemas/job-posting-schema";
import { ContactWarning } from "./contact-warning";
import { Notice } from "./notice";

// Keeps what a save flagged for the notice below, and points at the flagged skills in a toast. Contact details
// need no toast: the form already warned when the JD was uploaded. `patch` is null for a create.
export function useKeepInputWarnings() {
  const t = useTranslations("recruiter.postings.toast");
  const user = useSessionUser();
  const cache = useQueryClient();
  return (saved: JobPosting, patch: PostingPatch | null) => {
    cache.setQueryData<InputWarnings>(
      jobPostingKeys.inputWarnings(user.id, saved.id),
      (previous) => keepInputWarnings(previous, saved, patch),
    );
    const count = saved.input_warnings?.unrecognized_requirements?.length ?? 0;
    if (count > 0)
      gooeyToast.warning(t("inputWarning"), {
        description: t("inputWarningHint", { count }),
        duration: 12_000,
      });
  };
}

// What the last saves flagged: contact details in the JD and requirement names that look like no real skill.
// The warnings are kept in this tab's cache only (the server stores nothing) and never block anything.
export function InputWarningsNotice({ postingId }: { postingId: string }) {
  const t = useTranslations("recruiter.postings.inputWarnings");
  const user = useSessionUser();
  const cache = useQueryClient();
  const key = jobPostingKeys.inputWarnings(user.id, postingId);
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => cache.getQueryData<InputWarnings>(key) ?? null,
    staleTime: Infinity,
    retry: false,
  });
  // Read from the cache only: the pages that show this notice load the posting themselves.
  const { data: posting } = useQuery({
    queryKey: jobPostingKeys.detail(user.id, postingId),
    queryFn: ({ signal }) => getPosting(postingId, signal),
    enabled: false,
  });
  if (!data) return null;
  const { contacts, requirements } = data;
  return (
    <>
      <ContactWarning
        excerpts={contacts}
        advice={
          posting && postingLocks(posting).textEditable
            ? "uploadAgain"
            : "locked"
        }
      />
      {requirements.length > 0 && (
        <Notice role="status" tone="warning" title={t("title")}>
          <p>{t("intro", { count: requirements.length })}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 font-medium">
            {requirements.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
          <p className="mt-2 text-muted-foreground">{t("outro")}</p>
        </Notice>
      )}
    </>
  );
}
