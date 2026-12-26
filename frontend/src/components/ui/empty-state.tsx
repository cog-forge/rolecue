"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  FileText,
  Files,
  Link as LinkIcon,
  RotateCcw,
  SearchX,
  type LucideIcon,
} from "lucide-react";
import { Cue, type CueMood } from "@/components/cue/cue";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface EmptyStateAction {
  label: string;
  onClick?: () => void;
  href?: string;
  icon?: LucideIcon;
  variant?:
    "default" | "outline" | "secondary" | "ghost" | "link" | "destructive";
}

export interface EmptyStateProps {
  title?: React.ReactNode;
  /** `null` leaves the line out, when the title and the button already say it. */
  description?: React.ReactNode;
  icons?: LucideIcon[];
  action?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  variant?: "default" | "dashed" | "card" | "plain";
  /** Cue stands in for the icons when the empty state is the whole page. False keeps the icons. */
  cue?: CueMood | false;
  isSearch?: boolean;
  searchQuery?: string;
  onClearSearch?: () => void;
  onResetFilters?: () => void;
  className?: string;
  children?: React.ReactNode;
}

export function EmptyState({
  title,
  description,
  icons,
  action,
  secondaryAction,
  variant = "default",
  isSearch = false,
  searchQuery,
  onClearSearch,
  onResetFilters,
  cue = variant === "dashed" || variant === "plain"
    ? false
    : isSearch || onClearSearch || onResetFilters
      ? "think"
      : "hello",
  className,
  children,
}: EmptyStateProps) {
  const t = useTranslations("common.emptyState");

  const effectiveTitle = title ?? (isSearch ? t("searchTitle") : t("title"));

  const effectiveDescription =
    description !== undefined
      ? description
      : isSearch
        ? t("searchDescription", { query: searchQuery ?? "" })
        : t("description");

  // Default icons: if search, use SearchX. Otherwise if icons not provided, empty.
  const displayIcons =
    icons && icons.length > 0
      ? icons
      : isSearch
        ? [SearchX]
        : [LinkIcon, FileText, Files];

  return (
    <div
      role="status"
      aria-label={
        typeof effectiveTitle === "string" ? effectiveTitle : undefined
      }
      className={cn(
        "flex min-h-[16rem] w-full flex-col items-center justify-center p-8 text-center sm:p-12",
        "animate-in fade-in-50 zoom-in-95 duration-(--duration-fast) motion-reduce:animate-none",
        variant === "default" &&
          "rounded-3xl bg-card shadow-card ring-1 ring-border/70",
        variant === "dashed" &&
          "rounded-2xl border border-dashed border-border/80 bg-muted/20",
        variant === "card" &&
          "rounded-3xl bg-card p-8 shadow-card ring-1 ring-border/70",
        variant === "plain" && "border-none bg-transparent",
        className,
      )}
    >
      {/* Icon cluster: stacked layers like in @serafimcloud/empty-state */}
      {cue ? (
        <Cue mood={cue} className="mb-4 w-36" />
      ) : displayIcons.length > 0 ? (
        <div className="relative mb-5 flex items-center justify-center">
          {displayIcons.length === 1 && (
            <div className="flex size-14 items-center justify-center rounded-2xl bg-brand-secondary text-brand-secondary-foreground transition-transform duration-(--duration-fast) hover:scale-105 motion-reduce:transition-none">
              {(() => {
                const Icon = displayIcons[0];
                return (
                  <Icon className="size-7 stroke-[1.75]" aria-hidden="true" />
                );
              })()}
            </div>
          )}

          {displayIcons.length === 2 && (
            <div className="group/icons relative flex h-14 w-20 items-center justify-center">
              <div className="absolute -left-1 flex size-11 items-center justify-center -rotate-6 rounded-xl bg-tone-lilac-soft text-tone-lilac transition-transform duration-(--duration-fast) ease-(--ease-smooth-out) motion-safe:group-hover/icons:-translate-x-1 motion-safe:group-hover/icons:-rotate-12">
                {(() => {
                  const Icon = displayIcons[1];
                  return (
                    <Icon className="size-5 stroke-[1.75]" aria-hidden="true" />
                  );
                })()}
              </div>
              <div className="relative z-10 flex size-12 items-center justify-center rounded-xl bg-brand-secondary text-brand-secondary-foreground ring-4 ring-card transition-transform duration-(--duration-fast) ease-(--ease-smooth-out) motion-safe:group-hover/icons:-translate-y-0.5">
                {(() => {
                  const Icon = displayIcons[0];
                  return (
                    <Icon className="size-6 stroke-[1.75]" aria-hidden="true" />
                  );
                })()}
              </div>
            </div>
          )}

          {displayIcons.length >= 3 && (
            <div className="group/icons relative flex h-14 w-28 items-center justify-center">
              <div className="absolute -left-2 flex size-11 items-center justify-center -rotate-12 rounded-xl bg-tone-lilac-soft text-tone-lilac transition-transform duration-(--duration-fast) ease-(--ease-smooth-out) motion-safe:group-hover/icons:-translate-x-1.5 motion-safe:group-hover/icons:-rotate-18">
                {(() => {
                  const Icon = displayIcons[1];
                  return (
                    <Icon className="size-5 stroke-[1.75]" aria-hidden="true" />
                  );
                })()}
              </div>
              <div className="absolute -right-2 flex size-11 items-center justify-center rotate-12 rounded-xl bg-tone-sun-soft text-tone-sun transition-transform duration-(--duration-fast) ease-(--ease-smooth-out) motion-safe:group-hover/icons:translate-x-1.5 motion-safe:group-hover/icons:rotate-18">
                {(() => {
                  const Icon = displayIcons[2];
                  return (
                    <Icon className="size-5 stroke-[1.75]" aria-hidden="true" />
                  );
                })()}
              </div>
              <div className="relative z-10 flex size-13 items-center justify-center rounded-2xl bg-brand-secondary text-brand-secondary-foreground ring-4 ring-card transition-transform duration-(--duration-fast) ease-(--ease-smooth-out) motion-safe:group-hover/icons:-translate-y-0.5">
                {(() => {
                  const Icon = displayIcons[0];
                  return (
                    <Icon className="size-6 stroke-[1.75]" aria-hidden="true" />
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Typography */}
      <div className="max-w-md space-y-2">
        <h3 className="text-xl leading-snug font-bold text-foreground">
          {effectiveTitle}
        </h3>
        {effectiveDescription && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            {effectiveDescription}
          </p>
        )}
      </div>

      {/* Actions */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {onClearSearch && (
          <Button
            type="button"
            variant="outline"
            className="h-10 min-w-28 px-5"
            onClick={onClearSearch}
          >
            <SearchX className="size-4" aria-hidden="true" />
            {t("clearSearch")}
          </Button>
        )}

        {onResetFilters && (
          <Button
            type="button"
            variant="outline"
            className="h-10 min-w-28 px-5"
            onClick={onResetFilters}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            {t("resetFilters")}
          </Button>
        )}

        {action &&
          (action.href ? (
            <Button
              asChild
              variant={action.variant ?? "default"}
              className="h-10 min-w-28 px-5"
            >
              <Link href={action.href}>
                {action.icon && (
                  <action.icon className="size-4" aria-hidden="true" />
                )}
                {action.label}
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              variant={action.variant ?? "default"}
              className="h-10 min-w-28 px-5"
              onClick={action.onClick}
            >
              {action.icon && (
                <action.icon className="size-4" aria-hidden="true" />
              )}
              {action.label}
            </Button>
          ))}

        {secondaryAction &&
          (secondaryAction.href ? (
            <Button
              asChild
              variant={secondaryAction.variant ?? "outline"}
              className="h-10 min-w-28 px-5"
            >
              <Link href={secondaryAction.href}>
                {secondaryAction.icon && (
                  <secondaryAction.icon className="size-4" aria-hidden="true" />
                )}
                {secondaryAction.label}
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              variant={secondaryAction.variant ?? "outline"}
              className="h-10 min-w-28 px-5"
              onClick={secondaryAction.onClick}
            >
              {secondaryAction.icon && (
                <secondaryAction.icon className="size-4" aria-hidden="true" />
              )}
              {secondaryAction.label}
            </Button>
          ))}
      </div>

      {children && <div className="mt-6 w-full">{children}</div>}
    </div>
  );
}
