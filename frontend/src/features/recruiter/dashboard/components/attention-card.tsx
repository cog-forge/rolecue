"use client";

import { InfoTip } from "@/components/ui/info-tip";
import Link from "next/link";
import { type UseQueryResult } from "@tanstack/react-query";
import { ChevronRight, CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { CreateButton } from "@/components/ui/create-button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useFormatters } from "@/lib/i18n/use-formatters";
import type { Todo } from "../schemas/dashboard-schema";
import { OverviewCard } from "./overview-card";

export type TodoRowProps = {
  id: string;
  query: UseQueryResult<Todo>;
  title: string;
  description: string;
  action: string;
  // Screen-reader text while the count loads.
  loading: string;
  href: string;
  // Extra words that depend on the loaded numbers, shown under the description.
  explain?: (todo: Todo) => string;
};

// What needs the Recruiter now: one row per kind of work, with how much there is and where to do it. When
// every count loaded and is exactly zero it says so and offers a new posting.
export function AttentionCard({
  todos,
  allClear,
  className,
}: {
  todos: TodoRowProps[];
  allClear: boolean;
  className?: string;
}) {
  const t = useTranslations("recruiter.dashboard");
  return (
    <OverviewCard
      id="recruiter-attention"
      title={t("attention.title")}
      description={t("attention.description")}
      className={className}
    >
      {allClear ? (
        <div
          role="status"
          className="grid justify-items-center gap-3 py-6 text-center"
        >
          <CircleCheck className="size-6 text-muted-foreground" aria-hidden />
          <p className="font-medium">{t("allClear.title")}</p>
          <p className="max-w-xs text-sm text-muted-foreground">
            {t("allClear.description")}
          </p>
          <CreateButton
            variant="outline"
            href={routes.recruiter.jobPostingNew}
            label={t("allClear.create")}
            className="mt-2"
          />
        </div>
      ) : (
        <ul aria-label={t("todosLabel")} className="-mx-2 divide-y">
          {todos.map((todo) => (
            <TodoRow key={todo.id} {...todo} />
          ))}
        </ul>
      )}
    </OverviewCard>
  );
}

function TodoRow({
  query,
  title,
  description,
  action,
  loading,
  href,
  explain,
}: TodoRowProps) {
  const t = useTranslations("recruiter.dashboard.todo");
  const tCommon = useTranslations("common");
  const fmt = useFormatters();
  if (query.isPending)
    return (
      <li>
        <div role="status" className="flex items-center gap-4 px-2 py-3">
          <Skeleton className="h-8 w-12 rounded-md" />
          <Skeleton className="h-10 flex-1 rounded-md" />
          <span className="sr-only">{loading}</span>
        </div>
      </li>
    );
  if (query.isError)
    return (
      <li className="px-2 py-3">
        <ErrorState
          variant="compact"
          title={title}
          description={t("loadFailed")}
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
          retryLabel={tCommon("actions.tryAgain")}
        />
      </li>
    );
  const todo = query.data;
  // Nothing to do in a row means nothing to show, unless the count is only a lower bound.
  if (todo.count === 0 && !todo.atLeast) return null;
  const extra = explain?.(todo);
  return (
    <li className="flex flex-col gap-3 px-2 py-3">
      <div className="flex min-w-0 items-start gap-4">
        <p
          className="min-w-12 text-2xl leading-8 font-semibold text-rolecue-brand tabular-nums dark:text-sky-300"
          aria-label={
            todo.atLeast
              ? t("atLeast", { count: fmt.number(todo.count) })
              : fmt.number(todo.count)
          }
        >
          {fmt.number(todo.count)}
          {todo.atLeast && "+"}
        </p>
        <div className="min-w-0 space-y-1">
          <p className="flex items-center gap-1.5 font-medium">
            {title}
            <InfoTip label={title}>
              {description}
              {extra ? ` ${extra}` : ""}
            </InfoTip>
          </p>
        </div>
      </div>
      <Button asChild variant="outline" className="h-10 self-start rounded-2xl">
        <Link href={href}>
          {action}
          <ChevronRight aria-hidden />
        </Link>
      </Button>
    </li>
  );
}
