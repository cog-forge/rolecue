import { z } from "zod";
import { apiClient } from "@/lib/api/client";
import {
  recruiterOverviewSchema,
  type OverviewDays,
} from "../schemas/overview-schema";

export const overviewKeys = {
  all: (userId: string) => ["recruiter-dashboard", userId, "overview"] as const,
  window: (userId: string, days: OverviewDays) =>
    [...overviewKeys.all(userId), days] as const,
};

export async function getRecruiterOverview(
  days: OverviewDays,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>("/recruiter/overview", {
    params: { days },
    signal,
  });
  return z
    .object({ success: z.literal(true), data: recruiterOverviewSchema })
    .parse(response.data).data;
}
