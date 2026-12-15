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
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { routes } from "@/config/routes";
import { useFormatters } from "@/lib/i18n/use-formatters";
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
  achieved:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  on_track: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  at_risk:
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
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

  if (
    isError ||
    !data ||
    !data.pacing ||
    !Array.isArray(data.recommendations)
  ) {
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
              className={
                PACING_STYLES[data.pacing.status] ?? PACING_STYLES.no_goal
              }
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

          {(saveMutation.isError || removeMutation.isError) && (
            <p className="text-xs text-destructive">
              Could not update practice goal. Please check your inputs and try
              again.
            </p>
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
                    <p className="text-xs text-muted-foreground">
                      {rec.detail}
                    </p>
                  </div>
                </div>
                {rec.action_type === "focus_topic" && rec.focus_item_id ? (
                  <Button
                    asChild
                    size="sm"
                    variant="secondary"
                    className="gap-1.5"
                  >
                    <Link
                      href={`${routes.roleProfiles.roadmap(roleProfileId)}?focus=${rec.focus_item_id}`}
                    >
                      Practice Topic
                      <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  </Button>
                ) : rec.action_type === "start_practice" ? (
                  <Button
                    asChild
                    size="sm"
                    variant="secondary"
                    className="gap-1.5"
                  >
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
                  {d.avg_score !== null
                    ? `${Math.round(d.avg_score)}/100`
                    : "—"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Skip rate: {Math.round(d.skip_rate * 100)}%
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Question Types Breakdown (Tier 1+) */}
      {data.tier >= 1 && data.question_types.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Performance by Question Type
          </h3>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {data.question_types.map((qt) => (
              <div
                key={qt.question_type}
                className="rounded-xl border bg-muted/20 p-3 text-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium capitalize">
                    {qt.question_type.replaceAll("_", " ")}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    n={qt.question_count}
                  </span>
                </div>
                <p className="mt-1 text-lg font-bold tabular-nums">
                  {qt.avg_score !== null
                    ? `${Math.round(qt.avg_score)}/100`
                    : "—"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Skip rate: {Math.round(qt.skip_rate * 100)}%
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tier 1+ Follow-up Recovery & Recurring Rubric "Zero-Point Traps" */}
      {data.tier >= 1 &&
        (data.follow_up_recovery ||
          (Array.isArray(data.zero_point_traps) &&
            data.zero_point_traps.length > 0)) && (
          <div className="grid gap-4 lg:grid-cols-2">
            {data.follow_up_recovery && (
              <div className="space-y-2 rounded-2xl border bg-muted/20 p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold tracking-wide text-muted-foreground uppercase">
                    Follow-up Recovery Rate
                  </h3>
                  <Badge variant="outline" className="capitalize">
                    {data.follow_up_recovery.diagnosis.replaceAll("_", " ")}
                  </Badge>
                </div>
                <p className="text-lg font-bold tabular-nums">
                  {Math.round(data.follow_up_recovery.recovery_rate * 100)}%{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    ({data.follow_up_recovery.recovered_count} /{" "}
                    {data.follow_up_recovery.follow_up_question_count} probed
                    questions)
                  </span>
                </p>
                <p className="text-muted-foreground">
                  {data.follow_up_recovery.diagnosis === "structuring_gap"
                    ? "You recover well when probed — you know the material, so focus on structuring your initial answer."
                    : data.follow_up_recovery.diagnosis === "depth_gap"
                      ? "Follow-up probing rarely lifts scores — strengthen foundational depth and concrete trade-offs."
                      : "Keep practicing core answers with clear examples and edge cases."}
                </p>
              </div>
            )}

            {Array.isArray(data.zero_point_traps) &&
              data.zero_point_traps.length > 0 && (
                <div className="space-y-2 rounded-2xl border bg-muted/20 p-4 text-xs">
                  <h3 className="font-semibold tracking-wide text-muted-foreground uppercase">
                    Recurring Rubric Traps (n ≥ 5)
                  </h3>
                  <div className="space-y-1.5">
                    {data.zero_point_traps.map((trap) => (
                      <div
                        key={`${trap.metric_name}-${trap.criterion_name}`}
                        className="flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">
                            {trap.criterion_name}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {trap.metric_name} · n={trap.attempts}
                          </p>
                        </div>
                        <span className="shrink-0 font-semibold text-amber-600 tabular-nums dark:text-amber-400">
                          {Math.round(trap.zero_rate * 100)}% zero
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
          </div>
        )}

      {/* Tier 2 Charts: Metric Trend + Score vs Thinking Time Quadrant */}
      {data.tier >= 2 &&
        (data.metric_trend.length > 0 || data.turn_scatter.length > 0) && (
          <CandidateTier2Charts insights={data} />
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
              <p className="text-[11px] text-muted-foreground">
                Speaking Length
              </p>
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

const LINE_COLORS = ["#0284c7", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444"];

function CandidateTier2Charts({
  insights,
}: {
  insights: CandidateRoleInsights;
}) {
  const fmt = useFormatters();
  // Pivot metric_trend into one point per session for Recharts LineChart.
  const metricNames = Array.from(
    new Set(insights.metric_trend.map((p) => p.metric_name)),
  );
  const bySession = new Map<string, Record<string, string | number>>();
  const dateCounts = new Map<string, number>();
  for (const pt of insights.metric_trend) {
    if (!bySession.has(pt.interview_id)) {
      const base = fmt.date(pt.completed_at, "utcShortDate");
      const seen = (dateCounts.get(base) ?? 0) + 1;
      dateCounts.set(base, seen);
      const label = seen > 1 ? `${base} #${seen}` : base;
      bySession.set(pt.interview_id, { session: label });
    }
    const row = bySession.get(pt.interview_id)!;
    row[pt.metric_name] = Math.round(pt.score);
  }
  const trendData = Array.from(bySession.values());

  const scatterData = insights.turn_scatter.map((pt) => ({
    thinkingSec: Number((pt.client_thinking_ms / 1000).toFixed(1)),
    score: Math.round(pt.score),
    label: `${pt.question_type} (${pt.difficulty})`,
  }));

  if (trendData.length < 2 && scatterData.length < 3) {
    return null;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {trendData.length >= 2 && (
        <div className="space-y-2 rounded-2xl border bg-muted/15 p-4">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Metric Progress Trend
          </h3>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="session" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} width={30} />
                <Tooltip />
                {metricNames.slice(0, 5).map((name, idx) => (
                  <Line
                    key={name}
                    type="monotone"
                    dataKey={name}
                    stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {scatterData.length >= 3 && (
        <div className="space-y-2 rounded-2xl border bg-muted/15 p-4">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Score vs Thinking Time (Quadrants: 15s × 70 pts)
          </h3>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis
                  type="number"
                  dataKey="thinkingSec"
                  name="Thinking"
                  unit="s"
                  domain={[0, 60]}
                  tick={{ fontSize: 11 }}
                />
                <YAxis
                  type="number"
                  dataKey="score"
                  name="Score"
                  domain={[0, 100]}
                  tick={{ fontSize: 11 }}
                  width={30}
                />
                <ReferenceLine x={15} stroke="#94a3b8" strokeDasharray="3 3" />
                <ReferenceLine y={70} stroke="#94a3b8" strokeDasharray="3 3" />
                <Tooltip cursor={{ strokeDasharray: "3 3" }} />
                <Scatter name="Questions" data={scatterData} fill="#0284c7" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
