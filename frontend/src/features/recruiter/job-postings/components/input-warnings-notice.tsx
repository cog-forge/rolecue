"use client";

import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { jobPostingKeys } from "../api/job-postings";
import { Notice } from "./notice";

// Requirement names the last save flagged as unrecognised. The warning is kept in this tab's cache only (the
// server stores nothing) and never blocks anything: the Recruiter can keep the names and still generate.
export function InputWarningsNotice({ postingId }: { postingId: string }) {
  const t = useTranslations("recruiter.postings.inputWarnings");
  const user = useSessionUser();
  const cache = useQueryClient();
  const key = jobPostingKeys.inputWarnings(user.id, postingId);
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => cache.getQueryData<string[]>(key) ?? [],
    staleTime: Infinity,
    retry: false,
  });
  if (!data?.length) return null;
  return (
    <Notice role="status" tone="warning" title={t("title")}>
      <p>{t("intro", { count: data.length })}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 font-medium">
        {data.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <p className="mt-2 text-muted-foreground">{t("outro")}</p>
    </Notice>
  );
}
