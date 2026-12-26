import { useQuery } from "@tanstack/react-query";
import { getInterviewDelta } from "../api/analytics";

/** This session against the ones before it. The report's cards share the one request. */
export function useInterviewDelta(interviewId: string, enabled = true) {
  return useQuery({
    queryKey: ["analytics", "interview-delta", interviewId],
    queryFn: () => getInterviewDelta(interviewId),
    enabled,
    retry: false,
  });
}
