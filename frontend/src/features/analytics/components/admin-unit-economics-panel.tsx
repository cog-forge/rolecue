"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, DollarSign, TrendingDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { SectionHeading } from "@/components/ui/section-heading";
import { getAdminUnitEconomics } from "../api/analytics";

export function AdminUnitEconomicsPanel() {
  const t = useTranslations("admin.analytics.unitEconomics");
  const [windowDays, setWindowDays] = useState(30);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin", "unit-economics", windowDays],
    queryFn: () => getAdminUnitEconomics(windowDays),
  });

  if (isLoading) {
    return (
      <div className="space-y-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
        <div className="h-5 w-48 animate-pulse rounded bg-muted" />
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-20 animate-pulse rounded-lg bg-muted/60"
            />
          ))}
        </div>
      </div>
    );
  }

  if (
    isError ||
    !data ||
    !data.by_interview_type ||
    !Array.isArray(data.by_plan_tier)
  ) {
    return null;
  }

  const practice = data.by_interview_type.practice;
  const recruitment = data.by_interview_type.recruitment;

  return (
    <section className="space-y-5 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
      <SectionHeading
        icon={DollarSign}
        title={t("title")}
        hint={t("hint")}
        actions={
          <div className="flex items-center gap-1.5">
            {[7, 30, 90].map((d) => (
              <Button
                key={d}
                size="sm"
                variant={windowDays === d ? "default" : "outline"}
                className="h-8 px-2.5 text-xs"
                onClick={() => setWindowDays(d)}
              >
                {t("windowDays", { days: d })}
              </Button>
            ))}
          </div>
        }
      />

      {/* 3 Core Unit Cost KPIs */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-muted p-3.5">
          <p className="text-xs text-muted-foreground">{t("practiceAvg")}</p>
          <p className="mt-1 text-xl font-heading font-bold tabular-nums">
            ${practice ? Number(practice.avg_ai_cost_usd).toFixed(4) : "0.0000"}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("sessionsSummary", {
              sessions: practice?.sessions ?? 0,
              total: practice
                ? Number(practice.total_ai_cost_usd).toFixed(4)
                : "0.0000",
            })}
            {(practice?.unpriced_calls ?? 0) > 0 && (
              <span className="text-tone-sun">
                {t("unpricedSuffix", { count: practice?.unpriced_calls ?? 0 })}
              </span>
            )}
          </p>
        </div>
        <div className="rounded-xl bg-muted p-3.5">
          <p className="text-xs text-muted-foreground">
            {t("recruitmentAvg")}
          </p>
          <p className="mt-1 text-xl font-heading font-bold tabular-nums">
            $
            {recruitment
              ? Number(recruitment.avg_ai_cost_usd).toFixed(4)
              : "0.0000"}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("sessionsSummary", {
              sessions: recruitment?.sessions ?? 0,
              total: recruitment
                ? Number(recruitment.total_ai_cost_usd).toFixed(4)
                : "0.0000",
            })}
            {(recruitment?.unpriced_calls ?? 0) > 0 && (
              <span className="text-tone-sun">
                {t("unpricedSuffix", {
                  count: recruitment?.unpriced_calls ?? 0,
                })}
              </span>
            )}
          </p>
        </div>
        <div className="rounded-xl bg-muted p-3.5">
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            {t("nonInterview")}
            <InfoTip label={t("nonInterviewTipLabel")}>
              {t("nonInterviewTipBody")}
            </InfoTip>
          </p>
          <p className="mt-1 text-xl font-heading font-bold tabular-nums">
            ${Number(data.non_interview_ai_cost_usd || 0).toFixed(4)}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("nonInterviewHint")}
            {(data.non_interview_unpriced_calls ?? 0) > 0 && (
              <span className="text-tone-sun">
                {t("unpricedSuffix", {
                  count: data.non_interview_unpriced_calls ?? 0,
                })}
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Top High-Cost / Low-Efficiency Accounts */}
      {Array.isArray(data.top_inefficient_accounts) &&
        data.top_inefficient_accounts.length > 0 && (
          <div className="space-y-2">
            <SectionHeading
              level={3}
              icon={TrendingDown}
              title={t("highCostTitle")}
              hint={t("highCostHint")}
            />
            <div className="divide-y rounded-lg border text-xs">
              {data.top_inefficient_accounts.map((acc) => (
                <div
                  key={acc.user_id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 tabular-nums"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {acc.name || acc.email}{" "}
                      <span className="text-muted-foreground capitalize">
                        ({acc.role})
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span>{t("coinsSpent", { coins: acc.coins_spent })}</span>
                    <span className="font-semibold text-tone-rose">
                      ${Number(acc.total_ai_cost_usd).toFixed(4)}
                    </span>
                    <Button
                      asChild
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                    >
                      <Link href={`/admin/users/${acc.user_id}`}>
                        {t("inspect")}
                        <ArrowRight className="ml-1 size-3" aria-hidden />
                      </Link>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
    </section>
  );
}
