"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  adminInterviewKeys,
  initialInterviewQuery,
  isAdminInterviewAccessError,
  listAdminInterviews,
  type AdminInterviewQuery,
  type InterviewType,
} from "../api/interviews";

// The names behind the owner and Job Posting filters, kept so a filter reads as a name, never as an ID.
export type InterviewFilterLabels = {
  candidate: string | null;
  jobPosting: string | null;
};

// Owns the list query, its filters and paging for the Admin interview sessions screen.
export function useAdminInterviews() {
  const viewer = useSessionUser();
  const [query, setQuery] = useState<AdminInterviewQuery>(
    initialInterviewQuery,
  );
  const [labels, setLabels] = useState<InterviewFilterLabels>({
    candidate: null,
    jobPosting: null,
  });
  const list = useQuery({
    queryKey: adminInterviewKeys.list(viewer.id, query),
    queryFn: ({ signal }) => listAdminInterviews(query, signal),
    enabled: viewer.role === "admin",
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  // Any change of filter returns to the first page.
  const refine = (patch: Partial<Omit<AdminInterviewQuery, "page">>) =>
    setQuery((current) => ({ ...current, ...patch, page: 1 }));
  return {
    list,
    query,
    labels,
    denied: isAdminInterviewAccessError(list.error),
    filterType: (type: InterviewType | null) => refine({ type }),
    filterCandidate: (id: string | null, label: string | null) => {
      refine({ candidateId: id });
      setLabels((current) => ({ ...current, candidate: label }));
    },
    filterJobPosting: (id: string | null, label: string | null) => {
      refine({ jobPostingId: id });
      setLabels((current) => ({ ...current, jobPosting: label }));
    },
    clearFilters: () => {
      setQuery(initialInterviewQuery);
      setLabels({ candidate: null, jobPosting: null });
    },
    changePage: (page: number) => setQuery((current) => ({ ...current, page })),
  };
}
