"use client";

import { useTranslations } from "next-intl";

import { useId, type ReactNode } from "react";
import { ErrorState } from "@/components/ui/error-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import { IconTile, type IconTileTone } from "@/components/ui/icon-tile";

// Shared shadcn frame and transitions.dev skeleton reveal for every dashboard widget.
export function DashboardCard({
  title,
  children,
  className,
  action,
  icon,
  iconTone = "brand",
  tone,
  isLoading = false,
  compact = false,
}: {
  title: string;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
  icon: LucideIcon;
  /** The pastel of the subject, from lib/tone.ts. */
  iconTone?: IconTileTone;
  /** The hero ground, for the one card that says what to do next. */
  tone?: "hero";
  isLoading?: boolean;
  compact?: boolean;
}) {
  const titleId = useId();
  const t = useTranslations("candidate.dashboard");
  return (
    <section
      aria-labelledby={titleId}
      aria-busy={isLoading}
      className={cn("min-w-0", className)}
    >
      <Card
        className={cn(
          "h-full gap-4 overflow-hidden rounded-3xl py-5 [--card-spacing:--spacing(5)] sm:py-6 sm:[--card-spacing:--spacing(6)]",
          tone === "hero" && "bg-hero text-hero-foreground ring-0",
        )}
      >
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex min-w-0 items-center gap-3">
            <IconTile icon={icon} tone={tone === "hero" ? "hero" : iconTone} />
            <h2
              id={titleId}
              className="min-w-0 text-xl leading-tight font-bold"
            >
              {title}
            </h2>
          </CardTitle>
          {action}
        </CardHeader>
        <CardContent>
          <div
            className={cn(
              "t-skel",
              compact ? "min-h-20" : "min-h-32",
              !isLoading && "is-revealed",
            )}
          >
            <div
              className="t-skel-skeleton"
              aria-hidden={!isLoading}
              inert={!isLoading}
            >
              <CardLoading label={t("loadingCard", { title })} />
            </div>
            <div
              className="t-skel-content relative! space-y-4"
              aria-hidden={isLoading}
              inert={isLoading}
            >
              {children}
            </div>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

export function CardLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <Skeleton className="h-8 w-24" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-3/4" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function CardError({
  message,
  disabled,
  onRetry,
}: {
  message: string;
  disabled: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations("candidate.dashboard");
  return (
    <ErrorState
      variant="compact"
      description={message}
      isRetrying={disabled}
      onRetry={onRetry}
      retryLabel={t("retry")}
    />
  );
}
