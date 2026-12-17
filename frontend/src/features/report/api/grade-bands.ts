import { z } from "zod";
import { apiClient } from "@/lib/api/client";
import type { GradeBand } from "../utils/grade-bands";

const envelope = z.object({
  success: z.literal(true),
  data: z.object({
    bands: z.array(
      z.object({ up_to: z.number(), label: z.string(), color: z.string() }),
    ),
    is_default: z.boolean(),
  }),
});

export const gradeBandKeys = {
  mine: (userId: string) => ["grade-bands", userId] as const,
};

const PATH = "/recruiter/grade-bands";

export async function getGradeBands(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>(PATH, { signal });
  return envelope.parse(response.data).data;
}

export async function saveGradeBands(bands: GradeBand[]) {
  const response = await apiClient.put<unknown>(PATH, { bands });
  return envelope.parse(response.data).data;
}

export async function resetGradeBands() {
  const response = await apiClient.delete<unknown>(PATH);
  return envelope.parse(response.data).data;
}
