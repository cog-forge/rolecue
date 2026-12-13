import type { QueryClient } from "@tanstack/react-query";
import { reusableBankKeys } from "@/features/recruiter/reusable-bank/api/reusable-bank";
import { qbankKeys } from "./qbank2";

export type QuestionBankInvalidationScope = "items" | "metadata" | "all";

export type QuestionBankInvalidationOptions = {
  questionId?: string;
};

/**
 * Bi-directional cache invalidation helper for the recruiter Question Bank
 * (`qbankKeys` <-> `reusableBankKeys`).
 *
 * Scopes:
 * - `"items"`: invalidates search/list views, facets, option sets, labels,
 *   entitlements, tags, and topics (plus per-question events/versions when
 *   `opts.questionId` is set). Preserves static `frameworks`, `prefs`,
 *   `customFields`, and `performance`.
 * - `"metadata"`: `"items"` plus workspace field metadata, custom fields,
 *   preferences, and question detail caches.
 * - `"all"`: all `qbankKeys` plus `reusableBankKeys` list/tags/topics
 *   (still preserving static `reusableBankKeys.frameworks`).
 */
export async function invalidateQuestionBankCaches(
  queryClient: QueryClient,
  userId: string,
  scope: QuestionBankInvalidationScope,
  opts?: QuestionBankInvalidationOptions,
): Promise<void> {
  const reusableListPrefix = [...reusableBankKeys.all(userId), "list"] as const;

  if (scope === "all") {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: qbankKeys.all(userId) }),
      queryClient.invalidateQueries({ queryKey: reusableListPrefix }),
      queryClient.invalidateQueries({
        queryKey: reusableBankKeys.tags(userId),
      }),
      queryClient.invalidateQueries({
        queryKey: reusableBankKeys.topics(userId),
      }),
    ]);
    return;
  }

  const tasks: Promise<void>[] = [
    queryClient.invalidateQueries({
      queryKey: [...qbankKeys.all(userId), "search"],
    }),
    queryClient.invalidateQueries({
      queryKey: [...qbankKeys.all(userId), "options"],
    }),
    queryClient.invalidateQueries({ queryKey: qbankKeys.optionSets(userId) }),
    queryClient.invalidateQueries({ queryKey: qbankKeys.labels(userId) }),
    queryClient.invalidateQueries({ queryKey: qbankKeys.entitlements(userId) }),
    queryClient.invalidateQueries({ queryKey: reusableListPrefix }),
    queryClient.invalidateQueries({ queryKey: reusableBankKeys.tags(userId) }),
    queryClient.invalidateQueries({
      queryKey: reusableBankKeys.topics(userId),
    }),
  ];

  if (opts?.questionId) {
    tasks.push(
      queryClient.invalidateQueries({
        queryKey: qbankKeys.events(userId, opts.questionId),
      }),
      queryClient.invalidateQueries({
        queryKey: qbankKeys.versions(userId, opts.questionId),
      }),
    );
  }

  if (scope === "metadata") {
    tasks.push(
      queryClient.invalidateQueries({ queryKey: qbankKeys.fields(userId) }),
      queryClient.invalidateQueries({
        queryKey: qbankKeys.customFields(userId),
      }),
      queryClient.invalidateQueries({ queryKey: qbankKeys.prefs(userId) }),
      queryClient.invalidateQueries({
        queryKey: [...qbankKeys.all(userId), "detail"],
      }),
    );
  }

  await Promise.all(tasks);
}
