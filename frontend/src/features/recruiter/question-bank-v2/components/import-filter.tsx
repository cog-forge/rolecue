"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getFields, qbankKeys, searchQuestions, setPinnedFields } from "../api/qbank2";
import type { FieldDescriptor, FilterNode } from "../api/types";
import { clausesOf, countClauses, removeClause } from "../filters/ast";
import { useValueNames } from "../filters/use-value-names";
import { FilterPanel } from "../filters/filter-panel";

type Props = {
  filter: FilterNode;
  onFilterChange: (f: FilterNode) => void;
  /** Ids of the questions that match the filter, or null while no filter is set. */
  onMatchingIds: (ids: Set<string> | null) => void;
};

// The same Filter panel as the Question Bank screen, for pickers (for example "Add from Question Bank").
// It reports which questions match; the picker keeps its own list and hides the rest.
export function ImportFilter({ filter, onFilterChange, onMatchingIds }: Props) {
  const user = useSessionUser();
  const cache = useQueryClient();
  const fieldsQuery = useQuery({ queryKey: qbankKeys.fields(user.id), queryFn: ({ signal }) => getFields(signal) });
  const fields = fieldsQuery.data ?? [];
  const active = countClauses(filter) > 0;

  const matches = useQuery({
    queryKey: [...qbankKeys.all(user.id), "import-ids", filter],
    queryFn: ({ signal }) => searchQuestions({ filter, page: { limit: 200 } }, signal),
    enabled: active,
    placeholderData: keepPreviousData,
  });
  useEffect(() => {
    if (!active) onMatchingIds(null);
    else if (matches.data) onMatchingIds(new Set(matches.data.items.map((i) => i.id)));
  }, [active, matches.data, onMatchingIds]);

  const pin = useMutation({
    mutationFn: (keys: string[]) => setPinnedFields(keys),
    onMutate: (keys) => {
      cache.setQueryData<FieldDescriptor[]>(qbankKeys.fields(user.id), (old) => old?.map((f) => ({ ...f, pinned: keys.includes(f.key) })));
    },
    onError: () => void cache.invalidateQueries({ queryKey: qbankKeys.fields(user.id) }),
  });
  const togglePin = (key: string, pinned: boolean) => {
    const current = fields.filter((f) => f.pinned).map((f) => f.key);
    pin.mutate(pinned ? [...new Set([...current, key])] : current.filter((k) => k !== key));
  };

  const t = useTranslations("qbank.filters");
  const nameOf = useValueNames(fields, clausesOf(filter).map((c) => c.field));
  if (fields.length === 0) return null;

  const clauses = clausesOf(filter);

  return (
    <>
      <FilterPanel fields={fields} filter={filter} onChange={onFilterChange} onTogglePin={togglePin} hideRql />
      {active && (
        <div className="flex basis-full flex-wrap items-center gap-1.5" aria-live="polite">
          <span className="text-xs text-muted-foreground tabular-nums">{t("matching", { count: matches.data?.items.length ?? 0 })}</span>
          {clauses.map((c) => {
            const fname = fields.find((f) => f.key === c.field)?.name ?? c.field;
            const vals = c.values.length ? c.values.slice(0, 2).map((v) => nameOf(c.field, v)).join(", ") + (c.values.length > 2 ? ` +${c.values.length - 2}` : "") : "";
            return (
              <span key={c.field} className="inline-flex items-center gap-1 rounded-full bg-violet-500/10 py-0.5 pr-1 pl-2.5 text-xs font-medium text-violet-800 dark:text-violet-200">
                {fname}{vals && `: ${vals}`}
                <button type="button" aria-label={t("removeFilter", { name: fname })} onClick={() => onFilterChange(removeClause(filter, c.field))} className="cursor-pointer rounded-full p-0.5 hover:bg-violet-500/25 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            );
          })}
          <button type="button" onClick={() => onFilterChange({})} className="cursor-pointer text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
            {t("clearAll")}
          </button>
        </div>
      )}
    </>
  );
}
