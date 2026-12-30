"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  adminInterviewKeys,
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

// The filters and the page live in the URL, so a reload, Back and a shared link keep the view.
function queryFrom(params: URLSearchParams): AdminInterviewQuery {
  const type = params.get("type");
  const page = Number(params.get("page"));
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    type: type === "practice" || type === "recruitment" ? type : null,
    candidateId: params.get("candidate"),
    jobPostingId: params.get("posting"),
  };
}

function show({ page, type, candidateId, jobPostingId }: AdminInterviewQuery) {
  const params = new URLSearchParams();
  if (type) params.set("type", type);
  if (candidateId) params.set("candidate", candidateId);
  if (jobPostingId) params.set("posting", jobPostingId);
  if (page > 1) params.set("page", String(page));
  const search = params.toString();
  window.history.pushState(
    null,
    "",
    window.location.pathname + (search && `?${search}`),
  );
}

// Owns the list query, its filters and paging for the Admin interview sessions screen.
export function useAdminInterviews() {
  const viewer = useSessionUser();
  const query = queryFrom(useSearchParams());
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
    show({ ...query, ...patch, page: 1 });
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
      show({ page: 1, type: null, candidateId: null, jobPostingId: null });
      setLabels({ candidate: null, jobPosting: null });
    },
    changePage: (page: number) => show({ ...query, page }),
  };
}
