"use client";

import { useEffect } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  getFields,
  qbankKeys,
  searchQuestions,
  setPinnedFields,
} from "../api/qbank2";
import type { FieldDescriptor, FilterNode } from "../api/types";
import { countClauses, selectableFields } from "../filters/ast";
import { ActiveFilterBar } from "../filters/active-filter-bar";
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
  const fieldsQuery = useQuery({
    queryKey: qbankKeys.fields(user.id),
    queryFn: ({ signal }) => getFields(signal),
    staleTime: 5 * 60_000,
  });
  const fields = fieldsQuery.data ?? [];
  const active = countClauses(filter) > 0;

  const matches = useQuery({
    queryKey: [...qbankKeys.all(user.id), "import-ids", filter],
    queryFn: ({ signal }) =>
      searchQuestions({ filter, page: { limit: 200 } }, signal),
    enabled: active,
    placeholderData: keepPreviousData,
  });
  useEffect(() => {
    if (!active) onMatchingIds(null);
    else if (matches.data)
      onMatchingIds(new Set(matches.data.items.map((i) => i.id)));
  }, [active, matches.data, onMatchingIds]);

  const pin = useMutation({
    mutationFn: (keys: string[]) => setPinnedFields(keys),
    onMutate: (keys) => {
      cache.setQueryData<FieldDescriptor[]>(qbankKeys.fields(user.id), (old) =>
        old?.map((f) => ({ ...f, pinned: keys.includes(f.key) })),
      );
    },
    onError: () =>
      void cache.invalidateQueries({ queryKey: qbankKeys.fields(user.id) }),
  });
  const togglePin = (key: string, pinned: boolean) => {
    const current = fields.filter((f) => f.pinned).map((f) => f.key);
    pin.mutate(
      pinned
        ? [...new Set([...current, key])]
        : current.filter((k) => k !== key),
    );
  };

  if (fields.length === 0) return null;

  return (
    <>
      <FilterPanel
        fields={selectableFields(fields, filter)}
        filter={filter}
        onChange={onFilterChange}
        onTogglePin={togglePin}
        hideRql
      />
      {active && (
        <ActiveFilterBar
          fields={fields}
          filter={filter}
          onChange={onFilterChange}
          matching={matches.data?.items.length ?? 0}
        />
      )}
    </>
  );
}
