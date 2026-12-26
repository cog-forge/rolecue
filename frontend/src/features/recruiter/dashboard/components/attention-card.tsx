"use client";

import Link from "next/link";
import { type UseQueryResult } from "@tanstack/react-query";
import { ChevronRight, BellRing } from "lucide-react";
import { useTranslations } from "next-intl";
import { Cue } from "@/components/cue/cue";
import { CreateButton } from "@/components/ui/create-button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { useFormatters } from "@/lib/i18n/use-formatters";
import type { Todo } from "../schemas/dashboard-schema";
import { subjectTone } from "@/lib/tone";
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
  // Extra words that depend on the loaded numbers, shown under the title.
  explain?: (todo: Todo) => string;
};

// What needs the Recruiter now: one tile per kind of work, with how much there is and where to do it. When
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
      icon={BellRing}
      iconTone={subjectTone.attention}
      description={t("attention.description")}
      className={className}
    >
      {allClear ? (
        <div
          role="status"
          className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left"
        >
          <Cue mood="happy" className="w-24 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{t("allClear.title")}</p>
            <p className="text-sm text-muted-foreground">
              {t("allClear.description")}
            </p>
          </div>
          <CreateButton
            variant="outline"
            href={routes.recruiter.jobPostingNew}
            label={t("allClear.create")}
          />
        </div>
      ) : (
        <ul
          aria-label={t("todosLabel")}
          className="grid grid-cols-[repeat(auto-fit,minmax(min(15rem,100%),1fr))] gap-3"
        >
          {todos.map((todo) => (
            <TodoRow key={todo.id} {...todo} />
          ))}
        </ul>
      )}
    </OverviewCard>
  );
}

function TodoRow({
  id,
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
        <div role="status">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <span className="sr-only">{loading}</span>
        </div>
      </li>
    );
  if (query.isError)
    return (
      <li>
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
  const hue = HUES[hash(id) % HUES.length];
  return (
    <li>
      <Link
        href={href}
        title={description}
        className="group flex h-full items-center gap-4 rounded-2xl bg-muted p-4 transition-colors duration-(--duration-quick) outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span
          className={cn(
            "grid h-14 min-w-14 shrink-0 place-items-center rounded-2xl px-2 font-heading text-3xl font-bold tabular-nums",
            hue,
          )}
        >
          {todo.atLeast ? (
            <>
              <span aria-hidden>{fmt.number(todo.count)}+</span>
              <span className="sr-only">
                {t("atLeast", { count: fmt.number(todo.count) })}
              </span>
            </>
          ) : (
            fmt.number(todo.count)
          )}
        </span>
        <span className="min-w-0 flex-1 text-sm">
          <span className="block leading-snug font-semibold">{title}</span>
          {extra && (
            <span className="block text-xs text-muted-foreground">{extra}</span>
          )}
          <span className="mt-1 inline-flex items-center gap-1 font-medium text-brand-primary-ink">
            {action}
            <ChevronRight
              aria-hidden
              className="size-4 transition-transform duration-(--duration-quick) group-hover:translate-x-0.5 motion-reduce:transition-none"
            />
          </span>
        </span>
      </Link>
    </li>
  );
}

// One hue per kind of work, so the rows are told apart without reading them.
// gate-ignore: semantic row hues (UI-RULES §1b)
const HUES = [
  "bg-tone-sky-soft text-tone-sky",
  "bg-tone-sun-soft text-tone-sun",
  "bg-tone-rose-soft text-tone-rose",
  "bg-tone-mint-soft text-tone-mint",
  "bg-tone-lilac-soft text-tone-lilac",
] as const;
function hash(key: string) {
  let value = 0;
  for (const char of key) value = (value * 31 + char.charCodeAt(0)) >>> 0;
  return value;
}
