"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Info } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { MotionFade } from "@/components/motion";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { cn } from "@/lib/utils";
import { getMyEntitlements, qbankKeys } from "../api/qbank2";
import { BuyCapacityButton, QUESTIONS_PER_COIN } from "./buy-capacity";
import { CapacityNotice, useCapacityStatus } from "./capacity-notice";

export function useBankUsage() {
  const user = useSessionUser();
  const q = useQuery({
    queryKey: qbankKeys.entitlements(user.id),
    queryFn: () => getMyEntitlements(),
    staleTime: 30_000,
  });
  const active = q.data?.find((e) => e.key === "qbank.max_active_questions");
  const limit = typeof active?.value === "number" ? active.value : 0;
  const used = active?.usage ?? 0;
  const pct = limit > 0 ? Math.round((used / limit) * 100) : 0;
  const level =
    limit > 0 && used >= limit
      ? "full"
      : pct >= 95
        ? "critical"
        : pct >= 80
          ? "warning"
          : "ok";
  return { entitlements: q.data, active, limit, used, pct, level } as const;
}

/** Whether the account used up a limit, such as its labels; the server refuses the next one either way. */
export function useAtLimit(key: string, enabled = true) {
  const user = useSessionUser();
  const q = useQuery({
    queryKey: qbankKeys.entitlements(user.id),
    queryFn: () => getMyEntitlements(),
    staleTime: 30_000,
    enabled,
  });
  const e = enabled ? q.data?.find((x) => x.key === key) : undefined;
  const limit = typeof e?.value === "number" ? e.value : null;
  const used = e?.usage ?? 0;
  return { full: limit !== null && used >= limit, limit: limit ?? 0, used };
}

// "312 / 1,000 · Growth plan" with 80% / 95% warnings and the grandfathering explanation when over the limit.
export function UsageBanner() {
  const t = useTranslations("qbank.usage");
  const { active, limit, used, pct, level } = useBankUsage();
  const capacity = useCapacityStatus();
  if (!active) return null;
  const over = used > limit;
  return (
    <MotionFade y={6}>
      <section
        aria-label={t("title")}
        className={cn(
          "rounded-xl p-3 text-sm transition-colors duration-(--duration-fast) bg-muted",
          level === "full" && "bg-tone-rose-soft",
          level === "critical" && "border-tone-sun/25 bg-tone-sun-soft",
          level === "warning" && "border-tone-sun/25",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-medium tabular-nums">
            <span>{t("count", { used, limit })}</span>
            {active.purchased ? (
              <>
                <span className="font-normal text-muted-foreground">
                  · {t("purchased", { n: active.purchased })}
                </span>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("details", { limit })}
                      className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <Info className="size-4" aria-hidden />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    {t("breakdown", {
                      base: limit - active.purchased,
                      source: t(`source.${active.source}` as "source.plan"),
                      n: active.purchased,
                      coins: active.purchased / QUESTIONS_PER_COIN,
                    })}
                  </TooltipContent>
                </Tooltip>
              </>
            ) : null}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {level !== "ok" && (
              <span className="text-xs text-muted-foreground">
                {t(`level.${level}` as "level.full")}
              </span>
            )}
            <BuyCapacityButton limit={limit} />
          </div>
        </div>
        <Progress
          value={Math.min(100, pct)}
          className="mt-2 h-1.5"
          indicatorClassName={cn(
            level === "ok" && "bg-chart-2",
            (level === "warning" || level === "critical") && "bg-chart-3",
            level === "full" && "bg-destructive",
          )}
          aria-label={t("title")}
        />
        {/* "Nothing was removed" would contradict a warning that questions are about to be deleted. */}
        {over && !capacity.data?.warning && (
          <p className="mt-2 text-xs text-muted-foreground">
            {t("grandfathered")}
          </p>
        )}
        <div className="mt-2 empty:hidden">
          <CapacityNotice
            action={<BuyCapacityButton limit={limit} label="again" />}
          />
        </div>
      </section>
    </MotionFade>
  );
}
