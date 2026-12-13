"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { routes } from "@/config/routes";
import {
  deleteCandidateGoal,
  getCandidateRoleInsights,
  upsertCandidateGoal,
  type CandidateRoleInsights,
} from "../api/analytics";

interface CandidateGoalInsightsPanelProps {
  roleProfileId: string;
}

const PACING_STYLES: Record<string, string> = {
  achieved: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  on_track: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  at_risk: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  behind: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  no_goal: "border-border bg-muted text-muted-foreground",
};

export function CandidateGoalInsightsPanel({
  roleProfileId,
}: CandidateGoalInsightsPanelProps) {
  const queryClient = useQueryClient();
  const [editingGoal, setEditingGoal] = useState(false);
  const [weeklyTarget, setWeeklyTarget] = useState(3);
  const [targetScore, setTargetScore] = useState(80);
  const [targetDate, setTargetDate] = useState("");
  const [priorityIds, setPriorityIds] = useState<string[]>([]);

  const queryKey = ["analytics", "candidate-insights", roleProfileId];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => getCandidateRoleInsights(roleProfileId),
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      upsertCandidateGoal(roleProfileId, {
        weekly_sessions_target: weeklyTarget,
        target_score: targetScore,
        target_date: targetDate ? targetDate : null,
        priority_item_ids: priorityIds,
      }),
    onSuccess: () => {
      setEditingGoal(false);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const removeMutation = useMutation({
    mutationFn: () => deleteCandidateGoal(roleProfileId),
    onSuccess: () => {
      setEditingGoal(false);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const openEditor = (insights?: CandidateRoleInsights) => {
    setWeeklyTarget(insights?.goal?.weekly_sessions_target ?? 3);
    setTargetScore(insights?.goal?.target_score ?? 80);
    setTargetDate(insights?.goal?.target_date ?? "");
    setPriorityIds(insights?.goal?.priority_item_ids ?? []);
    setEditingGoal(true);
  };

  const togglePriority = (id: string) => {
    setPriorityIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  };

  if (isLoading) {
    return (
      <div className="rounded-3xl border bg-card p-5 sm:p-6">
        <div className="h-5 w-48 animate-pulse rounded bg-muted" />
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="h-20 animate-pulse rounded-xl bg-muted/60" />
          <div className="h-20 animate-pulse rounded-xl bg-muted/60" />
          <div className="h-20 animate-pulse rounded-xl bg-muted/60" />
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return null;
  }

  return (
    <section className="space-y-5 rounded-3xl border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Target className="size-4 text-primary" aria-hidden />
            <h2 className="text-base font-semibold tracking-tight">
              Practice Goal &amp; Personal Improvement
            </h2>
            <Badge
              variant="outline"
              className={PACING_STYLES[data.pacing.status] ?? PACING_STYLES.no_goal}
            >
              {data.pacing.status.replace("_", " ")}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {data.tier === 0
              ? "Complete 1 practice interview to establish your baseline."
              : data.tier === 1
                ? `${data.completed_sessions} completed session(s). Reach 3 sessions & 15 spoken answers to unlock reflex insights.`
                : `Full coaching unlocked across ${data.completed_sessions} sessions (${data.voice_turn_count} spoken answers).`}
          </p>
        </div>

        <Button
          variant={data.goal ? "outline" : "default"}
          size="sm"
          onClick={() => openEditor(data)}
        >
          {data.goal ? "Edit Goal" : "Set Practice Goal"}
        </Button>
      </div>

      {/* Inline Goal Form (3 lightweight fields + max 3 priority roadmap topics) */}
      {editingGoal && (
        <div className="space-y-4 rounded-2xl border bg-muted/30 p-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="goal-weekly">Sessions / week</Label>
              <Input
                id="goal-weekly"
                type="number"
                min={1}
                max={21}
                value={weeklyTarget}
                onChange={(e) => setWeeklyTarget(Number(e.target.value) || 1)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="goal-score">Target score (1–100)</Label>
              <Input
                id="goal-score"
                type="number"
                min={1}
                max={100}
                value={targetScore}
                onChange={(e) => setTargetScore(Number(e.target.value) || 80)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="goal-date">Target date (optional)</Label>
              <Input
                id="goal-date"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
              />
            </div>
          </div>

          {data.topic_gaps.length > 0 && (
            <div className="space-y-2">
              <Label>Priority skills to master (up to 3)</Label>
              <div className="flex flex-wrap gap-2">
                {data.topic_gaps.map((topic) => {
                  const selected = priorityIds.includes(topic.item_id);
                  return (
                    <button
                      key={topic.item_id}
                      type="button"
                      onClick={() => togglePriority(topic.item_id)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-foreground hover:bg-muted"
                      }`}
                    >
                      {topic.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                {saveMutation.isPending ? "Saving..." : "Save Goal"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setEditingGoal(false)}
              >
                Cancel
              </Button>
            </div>
            {data.goal && (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={removeMutation.isPending}
                onClick={() => removeMutation.mutate()}
              >
                Remove Goal
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Pacing & Readiness Summary */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border bg-muted/25 p-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">
            Readiness
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums">
            {data.pacing.readiness_percent}%
          </p>
        </div>
        <div className="rounded-2xl border bg-muted/25 p-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">
            Weekly Cadence
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums">
            {data.pacing.sessions_this_week} / {data.pacing.weekly_target}
          </p>
        </div>
        <div className="rounded-2xl border bg-muted/25 p-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">
            Roadmap Mastered
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums">
            {data.pacing.achieved_topics} / {data.pacing.total_topics}
          </p>
        </div>
        <div className="rounded-2xl border bg-muted/25 p-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">
            Recent Avg vs Target
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums">
            {data.pacing.latest_avg_score !== null
              ? `${Math.round(data.pacing.latest_avg_score)}`
              : "—"}{" "}
            <span className="text-sm font-normal text-muted-foreground">
              / {Math.round(data.pacing.target_score)}
            </span>
          </p>
        </div>
      </div>

      {/* Actionable Recommendations */}
      {data.recommendations.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <Sparkles className="size-3.5" aria-hidden />
            Next Best Actions
          </h3>
          <div className="grid gap-2.5">
            {data.recommendations.map((rec) => (
              <div
                key={rec.code}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-background p-3.5"
              >
                <div className="flex items-start gap-2.5">
                  {rec.severity === "warning" ? (
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                  ) : rec.severity === "action" ? (
                    <TrendingUp className="mt-0.5 size-4 shrink-0 text-primary" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-sky-500" />
                  )}
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">{rec.title}</p>
                    <p className="text-xs text-muted-foreground">{rec.detail}</p>
                  </div>
                </div>
                {rec.action_type === "focus_topic" && rec.focus_item_id ? (
                  <Button asChild size="sm" variant="secondary" className="gap-1.5">
                    <Link
                      href={`${routes.roleProfiles.roadmap(roleProfileId)}?focus=${rec.focus_item_id}`}
                    >
                      Practice Topic
                      <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  </Button>
                ) : rec.action_type === "start_practice" ? (
                  <Button asChild size="sm" variant="secondary" className="gap-1.5">
                    <Link href={routes.roleProfiles.roadmap(roleProfileId)}>
                      Start Practice
                      <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  </Button>
                ) : rec.action_type === "set_goal" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openEditor(data)}
                  >
                    Set Goal
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Difficulty Breakdown (Tier 1+) */}
      {data.tier >= 1 && data.difficulty_breakdown.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Performance by Difficulty
          </h3>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {data.difficulty_breakdown.map((d) => (
              <div
                key={d.difficulty}
                className="rounded-xl border bg-muted/20 p-3 text-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium capitalize">{d.difficulty}</span>
                  <span className="text-xs text-muted-foreground">
                    n={d.question_count}
                  </span>
                </div>
                <p className="mt-1 text-lg font-bold tabular-nums">
                  {d.avg_score !== null ? `${Math.round(d.avg_score)}/100` : "—"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Skip rate: {Math.round(d.skip_rate * 100)}%
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tier 2 Reflex & Fluency Profile */}
      {data.tier >= 2 && data.reflex && (
        <div className="space-y-2 rounded-2xl border bg-muted/20 p-4">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <Clock className="size-3.5" aria-hidden />
            Reflex &amp; Spoken Delivery (Median P50)
          </h3>
          <div className="grid gap-3 sm:grid-cols-4 text-sm">
            <div>
              <p className="text-[11px] text-muted-foreground">Thinking Time</p>
              <p className="font-semibold tabular-nums">
                {data.reflex.median_thinking_ms !== null
                  ? `${(data.reflex.median_thinking_ms / 1000).toFixed(1)}s`
                  : "—"}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Speaking Length</p>
              <p className="font-semibold tabular-nums">
                {data.reflex.median_speaking_ms !== null
                  ? `${(data.reflex.median_speaking_ms / 1000).toFixed(1)}s`
                  : "—"}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Avg Retakes</p>
              <p className="font-semibold tabular-nums">
                {data.reflex.avg_retake_count.toFixed(1)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">
                Repeats / Nudges
              </p>
              <p className="font-semibold tabular-nums">
                {data.reflex.total_repeats} / {data.reflex.total_nudges}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
