"use client";

import { useQueries } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getFieldOptions, qbankKeys } from "../api/qbank2";
import type { FieldDescriptor, OptionKind } from "../api/types";
import { useBankOptions } from "../hooks/use-bank-options";

const LIST = new Set(["multi_ref", "ref", "select", "multi_select"]);

// Filter fields whose values are keys of the account's configurable lists.
const KIND_OF_FIELD: Record<string, OptionKind> = {
  status: "status",
  difficulty: "difficulty",
  question_type: "question_type",
  level: "seniority",
};

// Turns a stored filter value (an id for labels, topics, levels and custom options) into the name people read.
// One cached options request per list field; fields that read the account's configurable lists need none.
export function useValueNames(fields: FieldDescriptor[], keys: string[]) {
  const user = useSessionUser();
  const bank = useBankOptions();
  const t = useTranslations("qbank.filters");
  const wanted = [...new Set(keys)].filter((k) => {
    if (KIND_OF_FIELD[k]) return false;
    const f = fields.find((x) => x.key === k);
    return f && LIST.has(f.type) && !f.options?.length;
  });
  const results = useQueries({
    queries: wanted.map((k) => ({
      queryKey: qbankKeys.options(user.id, k, {}, ""),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getFieldOptions(k, {}, "", signal),
      staleTime: 300_000,
    })),
  });
  return (field: string, value: string): string => {
    const kind = KIND_OF_FIELD[field];
    if (kind) {
      if (bank.find(kind, value)) return bank.label(kind, value);
      return value.startsWith("opt_") ? t("deletedValue") : value;
    }
    const f = fields.find((x) => x.key === field);
    const own = f?.options?.find((o) => o.id === value)?.label;
    if (own) return own;
    const i = wanted.indexOf(field);
    const loaded = i >= 0 ? results[i]?.data : undefined;
    const found = loaded?.find((o) => o.id === value)?.label;
    if (found) return found;
    // A saved filter can outlive its label or option: say so instead of showing an id.
    return loaded || f?.options?.length ? t("deletedValue") : value;
  };
}
