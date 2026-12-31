import { apiClient } from "@/lib/api/client";
import {
  HISTORY_PAGE_SIZE,
  historyPageEnvelopeSchema,
  PRACTICE_ROLES_PAGE_SIZE,
  practiceRolePageEnvelopeSchema,
} from "../schemas/history-schema";
import { ANY_TIME, rangeInstants, type DateRange } from "@/lib/date-range";
import type { HistoryFilters } from "../utils/history-params";

export type RoleListFilters = Omit<HistoryFilters, "type">;

// Scoped to the user: the history belongs to one Candidate.
export const historyKeys = {
  all: (userId: string) => ["interview-history", userId] as const,
  lists: (userId: string) => [...historyKeys.all(userId), "list"] as const,
  list: (userId: string, filters: HistoryFilters) =>
    [...historyKeys.lists(userId), filters] as const,
  roles: (userId: string, filters: RoleListFilters) =>
    [...historyKeys.all(userId), "roles", filters] as const,
  roleSessions: (userId: string, roleProfileId: string, range: DateRange) =>
    [
      ...historyKeys.all(userId),
      "role-sessions",
      roleProfileId,
      range,
    ] as const,
};

function periodParams(range: DateRange = ANY_TIME) {
  const { from, to } = rangeInstants(range);
  return {
    ...(from && { started_from: from }),
    ...(to && { started_to: to }),
  };
}

export async function listInterviewHistory(
  filters: HistoryFilters & { roleProfileId?: string },
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>("/interviews", {
    params: {
      type: filters.type,
      ...(filters.roleProfileId && { role_profile_id: filters.roleProfileId }),
      ...periodParams(filters.range),
      page: filters.page,
      page_size: HISTORY_PAGE_SIZE,
    },
    signal,
  });
  return historyPageEnvelopeSchema.parse(response.data).data;
}

export async function listPracticeRoles(
  filters: RoleListFilters,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>("/interviews/practice-roles", {
    params: {
      ...periodParams(filters.range),
      page: filters.page,
      page_size: PRACTICE_ROLES_PAGE_SIZE,
    },
    signal,
  });
  return practiceRolePageEnvelopeSchema.parse(response.data).data;
}
