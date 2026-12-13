"use client";

import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getOptionSets, getPreferences, qbankKeys } from "../api/qbank2";
import type { BankOption, OptionKind } from "../api/types";
import {
  DEFAULT_PREFS,
  EMPTY_SETS,
  findOption,
  optionName,
  pickable,
} from "../utils/options";

/** The account's configurable lists (status, difficulty, question type, seniority, archive reason). */
export function useBankOptions({ fresh = false }: { fresh?: boolean } = {}) {
  const user = useSessionUser();
  const cache = useQueryClient();
  const tName = useTranslations("qbank.optionNames");
  const query = useQuery({
    queryKey: qbankKeys.optionSets(user.id),
    queryFn: ({ signal }) => getOptionSets(signal),
    // The settings screens show how many questions use each value, which changes whenever a question is
    // saved anywhere, so they always refetch on open.
    staleTime: fresh ? 0 : 300_000,
  });
  const sets = query.data ?? EMPTY_SETS;

  const translate = useCallback(
    (kind: OptionKind, textKey: string) => {
      const path = `${kind}.${textKey}` as Parameters<typeof tName>[0];
      return tName.has(path) ? tName(path) : undefined;
    },
    [tName],
  );

  return useMemo(() => {
    const find = (kind: OptionKind, key: string | null | undefined) =>
      findOption(sets[kind], key);
    return {
      sets,
      isLoading: query.isLoading,
      isError: query.isError,
      list: (kind: OptionKind) => sets[kind],
      find,
      /** Values a picker may offer, plus the ones the question already holds. */
      pickable: (kind: OptionKind, ...keep: (string | null | undefined)[]) =>
        pickable(sets[kind], keep),
      /** The display name of a stored key. */
      label: (kind: OptionKind, key: string | null | undefined) =>
        key ? optionName(find(kind, key), key, translate) : "",
      /** The display name of an option object. */
      nameOf: (o: BankOption) => optionName(o, o.key, translate),
      color: (kind: OptionKind, key: string | null | undefined) =>
        find(kind, key)?.color,
      refresh: () =>
        cache.invalidateQueries({ queryKey: qbankKeys.optionSets(user.id) }),
    };
  }, [sets, query.isLoading, query.isError, translate, cache, user.id]);
}

/** The account's preferences (defaults for a new question, required fields, list view, filter fields). */
export function useBankPrefs() {
  const user = useSessionUser();
  const query = useQuery({
    queryKey: qbankKeys.prefs(user.id),
    queryFn: ({ signal }) => getPreferences(signal),
    staleTime: 300_000,
  });
  return {
    prefs: query.data ?? DEFAULT_PREFS,
    isLoading: query.isLoading,
    loaded: !!query.data,
    // True once the request ended either way. The list uses it so a failed preferences request falls back
    // to the defaults instead of holding the list back (forms keep using `loaded` and never save defaults over real values).
    settled: query.isSuccess || query.isError,
  };
}
