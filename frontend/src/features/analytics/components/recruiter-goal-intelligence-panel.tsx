"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { routes } from "@/config/routes";
import {
  deleteRecruiterGoal,
  getJobPostingIntelligence,
  upsertRecruiterGoal,
  type JobPostingIntelligence,
} from "../api/analytics";
import { useCodedText } from "../hooks/use-coded-text";
import { useDifficulty } from "../hooks/use-difficulty";

interface RecruiterGoalIntelligencePanelProps {
  jobPostingId: string;
}

const PACING_STYLES: Record<string, string> = {
  achieved:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  on_track: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  at_risk:
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  behind: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  too_early: "border-border bg-muted text-muted-foreground",
  no_goal: "border-border bg-muted text-muted-foreground",
};

const PACING_STATUSES = [
  "achieved",
  "on_track",
  "at_risk",
  "behind",
  "too_early",
  "no_goal",
] as const;
type PacingStatus = (typeof PACING_STATUSES)[number];

function defaultDeadline() {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

export function RecruiterGoalIntelligencePanel({
  jobPostingId,
}: RecruiterGoalIntelligencePanelProps) {
  const t = useTranslations("recruiter.insights.goal");
  const tInsights = useTranslations("recruiter.insights");
  const text = useCodedText("goal.suggestions");
  const difficulty = useDifficulty();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [targetHires, setTargetHires] = useState(2);
  const [targetDeadline, setTargetDeadline] = useState(defaultDeadline);
  const [minScore, setMinScore] = useState(75);
  const [targetApps, setTargetApps] = useState("");
  const [targetInterviewed, setTargetInterviewed] = useState("");
  const [targetQualified, setTargetQualified] = useState("");
  const [simThreshold, setSimThreshold] = useState<number | null>(null);

  const queryKey = ["analytics", "posting-intelligence", jobPostingId];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => getJobPostingIntelligence(jobPostingId),
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      upsertRecruiterGoal(jobPostingId, {
        target_hires: targetHires,
        target_deadline: targetDeadline,
        min_score_threshold: minScore,
        target_applications: targetApps ? Number(targetApps) : null,
        target_interviewed: targetInterviewed
          ? Number(targetInterviewed)
          : null,
        target_qualified: targetQualified ? Number(targetQualified) : null,
      }),
    onSuccess: () => {
      setEditing(false);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const applyThresholdMutation = useMutation({
    mutationFn: (threshold: number) =>
      upsertRecruiterGoal(jobPostingId, {
        target_hires: data!.goal!.target_hires,
        target_deadline: data!.goal!.target_deadline,
        min_score_threshold: threshold,
        target_applications: data!.goal!.target_applications ?? null,
        target_interviewed: data!.goal!.target_interviewed ?? null,
        target_qualified: data!.goal!.target_qualified ?? null,
      }),
    onSuccess: () => {
      setSimThreshold(null);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteRecruiterGoal(jobPostingId),
    onSuccess: () => {
      setEditing(false);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const openEditor = (intel?: JobPostingIntelligence) => {
    setTargetHires(intel?.goal?.target_hires ?? 2);
    setTargetDeadline(intel?.goal?.target_deadline ?? defaultDeadline());
    setMinScore(intel?.goal?.min_score_threshold ?? 75);
    setTargetApps(
      intel?.goal?.target_applications
        ? String(intel.goal.target_applications)
        : "",
    );
    setTargetInterviewed(
      intel?.goal?.target_interviewed
        ? String(intel.goal.target_interviewed)
        : "",
    );
    setTargetQualified(
      intel?.goal?.target_qualified ? String(intel.goal.target_qualified) : "",
    );
    setEditing(true);
  };

  if (isLoading) {
    return (
      <div className="rounded-2xl border bg-card p-5">
        <div className="h-5 w-52 animate-pulse rounded bg-muted" />
        <div className="mt-4 grid gap-3 sm:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-xl bg-muted/60"
            />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !data || !data.pacing || !data.funnel || !data.slot_forecast) {
    return null;
  }

  const pacingLabel = (status: string) =>
    PACING_STATUSES.includes(status as PacingStatus)
      ? t(`pacing.${status as PacingStatus}`)
      : status.replaceAll("_", " ");
  const autoQual = Math.ceil(targetHires * 2.5);
  const autoInt = Math.ceil(autoQual / 0.35);
  const autoApps = Math.ceil(autoInt / 0.4);

  return (
    <section className="space-y-5 rounded-2xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Target className="size-4 shrink-0 text-primary" aria-hidden />
            <h2 className="text-lg font-semibold tracking-tight">
              {t("title")}
            </h2>
            <Badge
              variant="outline"
              className={
                PACING_STYLES[data.pacing.status] ?? PACING_STYLES.no_goal
              }
            >
              {pacingLabel(data.pacing.status)}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">{t("description")}</p>
        </div>

        <Button
          size="sm"
          variant={data.goal ? "outline" : "default"}
          onClick={() => openEditor(data)}
        >
          {data.goal ? t("edit") : t("set")}
        </Button>
      </div>

      {/* Goal Editor (2 primary fields + min score + optional Advanced funnel overrides) */}
      {editing && (
        <div className="space-y-4 rounded-xl border bg-muted/30 p-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="rec-hires">{t("hires")}</Label>
              <Input
                id="rec-hires"
                type="number"
                min={1}
                value={targetHires}
                onChange={(e) =>
                  setTargetHires(Math.max(1, Number(e.target.value) || 1))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-deadline">{t("deadline")}</Label>
              <Input
                id="rec-deadline"
                type="date"
                value={targetDeadline}
                onChange={(e) => setTargetDeadline(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-min-score">{t("threshold")}</Label>
              <Input
                id="rec-min-score"
                type="number"
                min={1}
                max={100}
                value={minScore}
                onChange={(e) => setMinScore(Number(e.target.value) || 75)}
              />
            </div>
          </div>

          <button
            type="button"
            className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={() => setShowAdvanced((v) => !v)}
          >
            {showAdvanced ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
            {t("advanced", {
              applications: autoApps,
              interviewed: autoInt,
              qualified: autoQual,
            })}
          </button>

          {showAdvanced && (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="rec-apps">{t("applications")}</Label>
                <Input
                  id="rec-apps"
                  type="number"
                  min={1}
                  placeholder={String(autoApps)}
                  value={targetApps}
                  onChange={(e) => setTargetApps(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rec-int">{t("interviewed")}</Label>
                <Input
                  id="rec-int"
                  type="number"
                  min={1}
                  placeholder={String(autoInt)}
                  value={targetInterviewed}
                  onChange={(e) => setTargetInterviewed(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rec-qual">{t("qualified")}</Label>
                <Input
                  id="rec-qual"
                  type="number"
                  min={1}
                  placeholder={String(autoQual)}
                  value={targetQualified}
                  onChange={(e) => setTargetQualified(e.target.value)}
                />
              </div>
            </div>
          )}

          {(saveMutation.isError || deleteMutation.isError) && (
            <p className="text-xs text-destructive">{t("saveFailed")}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                {saveMutation.isPending ? t("saving") : t("save")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setEditing(false)}
              >
                {t("cancel")}
              </Button>
            </div>
            {data.goal && (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate()}
              >
                {t("remove")}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Hide full Funnel & Question Health on draft/unpublished postings ([H5]) */}
      {data.status === "pending" || data.status === "rejected" ? (
        <p className="text-xs text-muted-foreground">{t("inactive")}</p>
      ) : (
        <>
          {/* 5-Stage Funnel */}
          <div className="grid gap-2.5 sm:grid-cols-5">
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[11px] text-muted-foreground">
                {t("stage.applied")}
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums">
                {data.funnel.applied}
                {data.goal && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {" "}
                    / {data.goal.effective_applications}
                  </span>
                )}
              </p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[11px] text-muted-foreground">
                {t("stage.cvApproved")}
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums">
                {data.funnel.cv_approved}
              </p>
              <p className="text-[10px] text-muted-foreground">
                {t("rate", {
                  percent: Math.round(data.funnel.cv_pass_rate * 100),
                })}
              </p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[11px] text-muted-foreground">
                {t("stage.interviewed")}
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums">
                {data.funnel.interviewed}
                {data.goal && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {" "}
                    / {data.goal.effective_interviewed}
                  </span>
                )}
              </p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[11px] text-muted-foreground">
                {t("stage.qualified")}
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums">
                {data.funnel.qualified}
                {data.goal && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {" "}
                    / {data.goal.effective_qualified}
                  </span>
                )}
              </p>
              <p className="text-[10px] text-muted-foreground">
                {t("rate", {
                  percent: Math.round(data.funnel.qualification_rate * 100),
                })}
              </p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[11px] text-muted-foreground">
                {t("stage.hired")}
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums">
                {data.funnel.hired}
                {data.goal && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {" "}
                    / {data.goal.target_hires}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Slot Forecast Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/15 px-3.5 py-2.5 text-xs">
            <span className="flex items-center gap-1.5 font-medium">
              <Users className="size-3.5 shrink-0 text-primary" aria-hidden />
              {t("slots", {
                used: data.slot_forecast.consumed_slots,
                total: data.slot_forecast.total_slots,
                remaining: data.slot_forecast.remaining_slots,
              })}
            </span>
            {data.slot_forecast.shortfall_slots > 0 && (
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              >
                {t("moreSlots", {
                  count: data.slot_forecast.shortfall_slots,
                })}
              </Badge>
            )}
          </div>

          {/* Interactive Threshold Simulator (Phase 2A — 0 API calls, with n < 5 guardrail) */}
          {data.score_distribution.length > 0 &&
            (() => {
              const activeThreshold =
                simThreshold ??
                Math.round(data.goal?.min_score_threshold ?? 75);
              const denom = Math.max(
                data.funnel.completed_count,
                data.score_distribution.length,
              );
              const simQualified = data.score_distribution.filter(
                (s) => s >= activeThreshold,
              ).length;
              const smallSample = data.score_distribution.length < 5;
              const simRate = Math.round((simQualified / denom) * 100);
              const targetQual = data.goal?.effective_qualified ?? 5;
              const stillNeeded = Math.max(0, targetQual - simQualified);
              const effRate = smallSample
                ? 0.35
                : Math.max(simQualified / denom, 0.05);
              const simSlotsNeeded =
                stillNeeded > 0 ? Math.ceil(stillNeeded / effRate) : 0;
              const simShortfall = Math.max(
                0,
                simSlotsNeeded - data.slot_forecast.remaining_slots,
              );
              return (
                <div className="space-y-2.5 rounded-xl border bg-muted/15 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <SlidersHorizontal
                        className="size-3.5 shrink-0 text-primary"
                        aria-hidden
                      />
                      {t("simulator.title", {
                        count: data.score_distribution.length,
                      })}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {t("simulator.minScore", { score: activeThreshold })}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={95}
                    step={1}
                    value={activeThreshold}
                    onChange={(e) => setSimThreshold(Number(e.target.value))}
                    aria-label={t("simulator.label")}
                    className="w-full accent-primary"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                    <span className="tabular-nums">
                      {t.rich("simulator.result", {
                        qualified: simQualified,
                        percent: simRate,
                        slots: simShortfall,
                        strong: (chunks) => (
                          <strong className="text-foreground">{chunks}</strong>
                        ),
                      })}
                      {smallSample && ` ${t("simulator.smallSample")}`}
                    </span>
                    {data.goal &&
                      activeThreshold !==
                        Math.round(data.goal.min_score_threshold) && (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 text-xs"
                          disabled={applyThresholdMutation.isPending}
                          onClick={() =>
                            applyThresholdMutation.mutate(activeThreshold)
                          }
                        >
                          {applyThresholdMutation.isPending
                            ? t("simulator.applying")
                            : t("simulator.apply", { score: activeThreshold })}
                        </Button>
                      )}
                  </div>
                </div>
              );
            })()}

          {/* Bottleneck Suggestions with 1-click Deep-Links */}
          {data.suggestions.length > 0 && (
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-lg font-semibold text-foreground">
                <Sparkles className="size-3.5 shrink-0" aria-hidden />
                {t("suggestionsTitle")}
              </h3>
              <div className="space-y-2">
                {data.suggestions.map((s) => (
                  <div
                    key={s.code}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background p-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className={`mt-0.5 size-4 shrink-0 ${
                          s.severity === "critical"
                            ? "text-rose-500"
                            : s.severity === "warning"
                              ? "text-amber-500"
                              : "text-sky-500"
                        }`}
                      />
                      <div className="space-y-0.5">
                        <p className="text-sm font-medium">{text(s).title}</p>
                        <p className="text-xs text-muted-foreground">
                          {text(s).detail}
                        </p>
                      </div>
                    </div>
                    {s.action_type === "set_goal" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEditor(data)}
                      >
                        {t("set")}
                      </Button>
                    ) : s.action_type === "review_question_bank" ? (
                      <Button
                        asChild
                        size="sm"
                        variant="secondary"
                        className="gap-1"
                      >
                        <Link
                          href={routes.recruiter.jobPostingQuestions(
                            jobPostingId,
                          )}
                        >
                          {t("openBank")}
                          <ArrowRight className="size-3.5" aria-hidden />
                        </Link>
                      </Button>
                    ) : s.action_type === "review_cvs" ||
                      s.action_type === "review_qualified" ? (
                      <Button
                        asChild
                        size="sm"
                        variant="secondary"
                        className="gap-1"
                      >
                        <Link href={routes.recruiter.applications}>
                          {t("reviewApplicants")}
                          <ArrowRight className="size-3.5" aria-hidden />
                        </Link>
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Anonymized Question Health (only when n >= 5, Fairness Boundary preserved) */}
          {data.question_health.length > 0 && (
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-lg font-semibold text-foreground">
                <BarChart3 className="size-3.5 shrink-0" aria-hidden />
                {t("questionsTitle")}
              </h3>
              <div className="divide-y rounded-xl border">
                {data.question_health.slice(0, 5).map((q) => (
                  <div
                    key={q.core_question_id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{q.content}</p>
                      <p className="text-muted-foreground">
                        {difficulty(q.difficulty)} ·{" "}
                        {t("samples", { count: q.sample_count })}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span>
                        {tInsights("average", {
                          value:
                            q.avg_score !== null
                              ? String(Math.round(q.avg_score))
                              : "—",
                        })}
                      </span>
                      <span>
                        {tInsights("skip", {
                          percent: Math.round(q.skip_rate * 100),
                        })}
                      </span>
                      <span>{t("repeats", { value: q.avg_repeats })}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
