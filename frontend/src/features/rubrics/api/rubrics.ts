import { apiClient } from "@/lib/api/client";
import {
  rubricEnvelopeSchema,
  rubricPageEnvelopeSchema,
  rubricMetricsEnvelopeSchema,
  type RubricValues,
} from "../schemas/rubric-schema";
export const rubricKeys = {
  all: (userId: string) => ["rubrics", userId] as const,
  active: (userId: string) => [...rubricKeys.all(userId), "active"] as const,
  detail: (userId: string, id: string) =>
    [...rubricKeys.all(userId), "detail", id] as const,
};
const PAGE = 20;

async function listScope(
  scope: "system" | "own",
  status: string,
  offset: number,
  signal?: AbortSignal,
  search?: string,
) {
  const res = await apiClient.get<unknown>("/rubrics", {
    params: { scope, status, limit: PAGE, offset, search },
    signal,
  });
  return rubricPageEnvelopeSchema.parse(res.data).data;
}

// "all" is the system templates followed by the Recruiter's own rubrics. The API lists one scope at a time,
// so both are read and paged here; the library is small enough for that.
export async function listRubrics(
  scope: "system" | "own" | "all",
  status: string,
  offset: number,
  signal?: AbortSignal,
  search?: string,
): Promise<Awaited<ReturnType<typeof listScope>>> {
  if (scope === "all") {
    const both = await Promise.all(
      (["system", "own"] as const).map(async (one) => {
        const items = [];
        let at = 0;
        for (;;) {
          const page = await listScope(one, status, at, signal, search);
          const rows = page.items ?? [];
          items.push(...rows);
          at += rows.length;
          if (at >= page.pagination.total || rows.length === 0) break;
        }
        return items;
      }),
    );
    const items = [
      ...new Map(both.flat().map((rubric) => [rubric.id, rubric])).values(),
    ];
    return {
      items: items.slice(offset, offset + PAGE),
      pagination: { total: items.length },
    };
  }
  return listScope(scope, status, offset, signal, search);
}
export async function getRubric(id: string, signal?: AbortSignal) {
  const res = await apiClient.get<unknown>(
    `/rubrics/${encodeURIComponent(id)}`,
    { signal },
  );
  return rubricEnvelopeSchema.parse(res.data).data;
}
export async function getRubricMetrics(signal?: AbortSignal) {
  const res = await apiClient.get<unknown>("/evaluation-metrics", { signal });
  return rubricMetricsEnvelopeSchema.parse(res.data).data.items;
}
export async function writeRubric(input: {
  id?: string;
  body:
    | RubricValues
    | { updated_at: string; is_active: boolean }
    | (RubricValues & { updated_at: string });
}) {
  const res = input.id
    ? await apiClient.patch<unknown>(`/rubrics/${input.id}`, input.body)
    : await apiClient.post<unknown>("/rubrics", input.body);
  return rubricEnvelopeSchema.parse(res.data).data;
}
export async function copyRubric(id: string) {
  const res = await apiClient.post<unknown>(`/rubrics/${id}/copies`, {});
  return rubricEnvelopeSchema.parse(res.data).data;
}
export async function deleteRubric(id: string) {
  await apiClient.delete(`/rubrics/${id}`);
}

// Page through both permitted scopes so the picker never silently truncates a recruiter's library.
export async function listActiveRubrics(signal?: AbortSignal) {
  const results = await Promise.all(
    (["system", "own"] as const).map(async (scope) => {
      const items = [];
      let offset = 0;
      for (;;) {
        const page = await listRubrics(scope, "active", offset, signal);
        const rows = page.items ?? [];
        items.push(
          ...rows.filter(
            (rubric) =>
              rubric.is_active && (rubric.scope === "system" || rubric.is_own),
          ),
        );
        offset += rows.length;
        if (offset >= page.pagination.total || rows.length === 0) break;
      }
      return items;
    }),
  );
  return [
    ...new Map(results.flat().map((rubric) => [rubric.id, rubric])).values(),
  ];
}
