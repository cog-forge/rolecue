import { apiClient } from "@/lib/api/client";
import { ANY_TIME, rangeInstants, type DateRange } from "@/lib/date-range";
import type { UseQueryResult } from "@tanstack/react-query";
import {
  interviewHistoryPageEnvelopeSchema,
  roleProfilePageEnvelopeSchema,
} from "../schemas/dashboard-schema";

export const PRACTICE_WINDOW_SIZE = 20;
// The most sessions one page of the API holds; a period with more shows its latest ones.
export const PRACTICE_RANGE_SIZE = 100;
export type PracticeQuery = UseQueryResult<
  Awaited<ReturnType<typeof listPracticeInterviews>>
>;

// Progress, recent sessions and the next action share one bounded history read.
export const dashboardKeys = {
  all: (userId: string) => ["dashboard", userId] as const,
  roleProfiles: (userId: string) =>
    [...dashboardKeys.all(userId), "role-profiles"] as const,
  practice: (userId: string) =>
    [
      ...dashboardKeys.all(userId),
      "practice-interviews",
      PRACTICE_WINDOW_SIZE,
    ] as const,
  practiceIn: (userId: string, range: DateRange) =>
    [...dashboardKeys.all(userId), "practice-in", range] as const,
};

export async function listDashboardRoleProfiles(
  limit: number,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>("/role-profiles", {
    params: { limit, offset: 0 },
    signal,
  });
  return roleProfilePageEnvelopeSchema.parse(response.data).data;
}

export async function listPracticeInterviews(
  pageSize: number,
  signal?: AbortSignal,
  range: DateRange = ANY_TIME,
) {
  const { from, to } = rangeInstants(range);
  const response = await apiClient.get<unknown>("/interviews", {
    params: {
      type: "practice",
      page: 1,
      page_size: pageSize,
      ...(from && { started_from: from }),
      ...(to && { started_to: to }),
    },
    signal,
  });
  return interviewHistoryPageEnvelopeSchema.parse(response.data).data;
}
