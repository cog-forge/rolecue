import { z } from "zod";
import { apiClient } from "@/lib/api/client";
import {
  recruiterOverviewSchema,
  type OverviewRange,
} from "../schemas/overview-schema";

export const overviewKeys = {
  all: (userId: string) => ["recruiter-dashboard", userId, "overview"] as const,
  window: (userId: string, range: OverviewRange) =>
    [...overviewKeys.all(userId), range.from, range.to] as const,
};

export async function getRecruiterOverview(
  range: OverviewRange,
  signal?: AbortSignal,
) {
  // The range is whole local days: from the start of the first day to the start of the day after the last.
  const from = new Date(`${range.from}T00:00:00`);
  const to = new Date(`${range.to}T00:00:00`);
  to.setDate(to.getDate() + 1);
  const response = await apiClient.get<unknown>("/recruiter/overview", {
    params: { from: from.toISOString(), to: to.toISOString() },
    signal,
  });
  return z
    .object({ success: z.literal(true), data: recruiterOverviewSchema })
    .parse(response.data).data;
}
