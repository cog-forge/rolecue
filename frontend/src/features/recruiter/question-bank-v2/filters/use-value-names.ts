"use client";

import { useQueries } from "@tanstack/react-query";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getFieldOptions, qbankKeys } from "../api/qbank2";
import type { FieldDescriptor } from "../api/types";

const LIST = new Set(["multi_ref", "ref", "select", "multi_select"]);

// Turns a stored filter value (an id for labels, topics, levels and custom options) into the name people read.
// One cached options request per list field; fields with built-in options need none.
export function useValueNames(fields: FieldDescriptor[], keys: string[]) {
  const user = useSessionUser();
  const wanted = [...new Set(keys)].filter((k) => {
    const f = fields.find((x) => x.key === k);
    return f && LIST.has(f.type) && !f.options?.length;
  });
  const results = useQueries({
    queries: wanted.map((k) => ({
      queryKey: qbankKeys.options(user.id, k, {}, ""),
      queryFn: ({ signal }: { signal: AbortSignal }) => getFieldOptions(k, {}, "", signal),
      staleTime: 300_000,
    })),
  });
  return (field: string, value: string): string => {
    const f = fields.find((x) => x.key === field);
    const own = f?.options?.find((o) => o.id === value)?.label;
    if (own) return own;
    const i = wanted.indexOf(field);
    return (i >= 0 ? results[i]?.data?.find((o) => o.id === value)?.label : undefined) ?? value;
  };
}
