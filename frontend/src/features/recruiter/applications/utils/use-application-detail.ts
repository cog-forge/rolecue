"use client";

import { useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  apiError,
  isAccessDenied,
} from "@/features/recruiter/job-postings/utils/api-error";
import { applicationKeys, getApplicationDetail } from "../api/applications";
import type { ApplicationInterview } from "../schemas/application-detail-schema";

// Poll interval while a recording is uploading/processing or an evaluation is pending.
export const APPLICATION_PENDING_POLL_MS = 5_000;
// Stop automatic polling after 60 checks (~5 minutes); a manual "Check again" resets the counter.
export const MAX_PENDING_POLLS = 60;

export function isInterviewPendingWork(
  interview: ApplicationInterview | null | undefined,
) {
  if (!interview) return false;
  return (
    interview.status === "pending" ||
    interview.record_status === "uploading" ||
    interview.record_status === "processing"
  );
}

export function useApplicationDetail(
  postingId: string,
  applicationId: string,
  options?: { pollWhilePending?: boolean },
) {
  const user = useSessionUser();
  const cache = useQueryClient();
  const pollWhilePending = options?.pollWhilePending === true;
  const pollsRef = useRef(0);
  const loadedRef = useRef(false);

  useEffect(() => {
    pollsRef.current = 0;
    loadedRef.current = false;
  }, [postingId, applicationId]);

  const query = useQuery({
    queryKey: applicationKeys.detail(user.id, postingId, applicationId),
    queryFn: async ({ signal }) => {
      const detail = await getApplicationDetail(
        postingId,
        applicationId,
        signal,
      );
      if (pollWhilePending) {
        if (loadedRef.current && isInterviewPendingWork(detail.interview)) {
          pollsRef.current += 1;
        } else if (!isInterviewPendingWork(detail.interview)) {
          pollsRef.current = 0;
        }
        loadedRef.current = true;
      }
      return detail;
    },
    refetchOnMount: "always",
    retry: false,
    refetchIntervalInBackground: false,
    refetchInterval: pollWhilePending
      ? (q) => {
          if (q.state.status === "error") return false;
          if (!isInterviewPendingWork(q.state.data?.interview)) return false;
          if (pollsRef.current >= MAX_PENDING_POLLS) return false;
          return APPLICATION_PENDING_POLL_MS;
        }
      : false,
  });
  const denied = isAccessDenied(query.error);
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  const { refetch } = query;
  const refresh = useCallback(() => {
    pollsRef.current = 0;
    return refetch();
  }, [refetch]);

  return {
    query,
    refresh,
    denied,
    notFound: apiError(query.error).status === 404,
  };
}
