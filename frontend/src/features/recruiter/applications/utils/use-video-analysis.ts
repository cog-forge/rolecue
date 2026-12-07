"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  applicationKeys,
  getVideoAnalysis,
  requestVideoAnalysis,
} from "../api/applications";
import { VIDEO_ANALYSIS_POLL_MS, isInFlight } from "./video-analysis";

// The state of the AI analysis of an Application's recording, and the Recruiter's request for it. The read
// never calls the analyzer. An analysis that is queued or running is read again every few seconds until it
// finishes; nothing polls otherwise.
export function useVideoAnalysisState(
  postingId: string,
  applicationId: string,
) {
  const user = useSessionUser();
  const cache = useQueryClient();
  const key = applicationKeys.videoAnalysis(user.id, postingId, applicationId);
  const state = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getVideoAnalysis(postingId, applicationId, signal),
    retry: false,
    refetchInterval: (query) =>
      isInFlight(query.state.data?.analysis) ? VIDEO_ANALYSIS_POLL_MS : false,
  });
  const ask = useMutation({
    mutationFn: () => requestVideoAnalysis(postingId, applicationId),
    retry: false,
    onSuccess: (analysis) => {
      cache.setQueryData(key, { available: true, analysis });
    },
  });
  return { state, ask };
}
