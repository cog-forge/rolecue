"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  LoaderCircle,
  Target,
  TrendingUp,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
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
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { StatTile } from "@/components/ui/stat-tile";
import { routes } from "@/config/routes";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { subjectTone } from "@/lib/tone";
import { cn } from "@/lib/utils";
import {
  deleteCandidateGoal,
  getCandidateRoleInsights,
  upsertCandidateGoal,
  type CandidateRecommendation,
  type CandidateRoleInsights,
} from "../api/analytics";

const PACING_STYLES: Record<string, string> = {
  achieved: "bg-tone-mint-soft text-tone-mint",
  on_track: "bg-tone-sky-soft text-tone-sky",
  at_risk: "bg-tone-sun-soft text-tone-sun",
  behind: "bg-tone-rose-soft text-tone-rose",
  no_goal: "bg-muted text-muted-foreground",
};
// More than this many suggestions reads as a report, not as a next step.
const MAX_STEPS = 3;
const MAX_PRIORITIES = 3;

// The API sends codes with English text. The codes below have words in the reader's language; one that is added later
// falls back to what the API wrote.
const steps = [
  "diagnostic_baseline",
  "set_practice_goal",
  "off_focus_answers",
  "weak_signal_pattern",
  "hard_difficulty_gap",
  "slow_reflex_high_knowledge",
  "rushed_answers",
  "pacing_behind",
] as const;
const questionTypes = [
  "concept_explanation",
  "comparison_choice",
  "scenario_debugging",
  "technical_experience",
] as const;
const levels = ["easy", "medium", "hard"] as const;
const known = <T extends string>(codes: readonly T[], code: string) =>
  codes.find((item) => item === code);

/**
 * The Candidate's own goal for one Role Profile: how far along they are, what to practise next, and, folded away,
 * the figures behind it.
 */
export function CandidateGoalInsightsPanel({
  roleProfileId,
}: {
  roleProfileId: string;
}) {
  const t = useTranslations("candidate.goal");
  const fmt = useFormatters();
  const [editing, setEditing] = useState(false);
  const queryKey = ["analytics", "candidate-insights", roleProfileId];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => getCandidateRoleInsights(roleProfileId),
  });

  if (isLoading)
    return (
      <div className="space-y-4 rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-6">
        <Skeleton className="h-6 w-48" />
        <div className="grid gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-20 rounded-xl" />
          ))}
        </div>
      </div>
    );
  if (isError || !data?.pacing || !Array.isArray(data.recommendations))
    return null;

  const { pacing } = data;
  const status =
    pacing.status in PACING_STYLES ? pacing.status : ("no_goal" as const);
  return (
    <section
      aria-labelledby="practice-goal-title"
      className="space-y-5 rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <IconTile icon={Target} tone={subjectTone.score} />
          <h2
            id="practice-goal-title"
            className="text-xl leading-tight font-bold"
          >
            {t("title")}
          </h2>
          {status !== "no_goal" && (
            <Badge className={PACING_STYLES[status]}>
              {t(`status.${status}`)}
            </Badge>
          )}
        </div>
        <Button variant="outline" onClick={() => setEditing(true)}>
          {t(data.goal ? "edit" : "set")}
        </Button>
      </div>

      {editing && (
        <GoalForm
          roleProfileId={roleProfileId}
          insights={data}
          queryKey={queryKey}
          onClose={() => setEditing(false)}
        />
      )}

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label={t("ready")}
          value={fmt.percent(pacing.readiness_percent, 0)}
        />
        <StatTile
          label={t("thisWeek")}
          value={
            <Of value={pacing.sessions_this_week} of={pacing.weekly_target} />
          }
        />
        <StatTile
          label={t("topics")}
          value={<Of value={pacing.achieved_topics} of={pacing.total_topics} />}
        />
        <StatTile
          label={t("average")}
          value={
            <Of
              value={
                pacing.latest_avg_score === null
                  ? null
                  : Math.round(pacing.latest_avg_score)
              }
              of={Math.round(pacing.target_score)}
            />
          }
        />
      </dl>

      {data.recommendations.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-lg font-bold">{t("next")}</h3>
          <ul className="grid gap-2">
            {data.recommendations.slice(0, MAX_STEPS).map((step) => (
              <NextStep
                key={step.code}
                step={step}
                topic={
                  data.topic_gaps.find(
                    (topic) => topic.item_id === step.focus_item_id,
                  )?.title
                }
                roleProfileId={roleProfileId}
                onSetGoal={() => setEditing(true)}
              />
            ))}
          </ul>
        </div>
      )}

      {data.tier >= 1 && <GoalDetails insights={data} />}
    </section>
  );
}

/** A figure and what it is measured against. */
function Of({ value, of }: { value: number | null; of: number }) {
  const fmt = useFormatters();
  return (
    <>
      {value === null ? "—" : fmt.number(value)}
      <span className="font-sans text-sm font-normal text-muted-foreground">
        {" / "}
        {fmt.number(of)}
      </span>
    </>
  );
}

function NextStep({
  step,
  topic,
  roleProfileId,
  onSetGoal,
}: {
  step: CandidateRecommendation;
  topic?: string;
  roleProfileId: string;
  onSetGoal: () => void;
}) {
  const t = useTranslations("candidate.goal");
  const Icon =
    step.severity === "warning"
      ? AlertTriangle
      : step.severity === "action"
        ? TrendingUp
        : CheckCircle2;
  const name = known(steps, step.code);
  const roadmap = routes.roleProfiles.roadmap(roleProfileId);
  const href =
    step.action_type === "focus_topic" && step.focus_item_id
      ? `${roadmap}?focus=${step.focus_item_id}`
      : step.action_type === "start_practice"
        ? roadmap
        : null;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted p-3 pl-4">
      <p className="flex min-w-0 flex-1 basis-36 items-center gap-2.5 text-sm font-medium">
        <Icon
          aria-hidden
          className={cn(
            "size-4 shrink-0",
            step.severity === "warning"
              ? "text-tone-sun"
              : "text-brand-primary-ink",
          )}
        />
        {topic ? t("focus", { topic }) : name ? t(`steps.${name}`) : step.title}
      </p>
      {href ? (
        <Button asChild variant="outline" size="sm">
          <Link href={href}>
            {t("practise")}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      ) : step.action_type === "set_goal" ? (
        <Button variant="outline" size="sm" onClick={onSetGoal}>
          {t("set")}
        </Button>
      ) : null}
    </li>
  );
}

function GoalForm({
  roleProfileId,
  insights,
  queryKey,
  onClose,
}: {
  roleProfileId: string;
  insights: CandidateRoleInsights;
  queryKey: string[];
  onClose: () => void;
}) {
  const t = useTranslations("candidate.goal.form");
  const queryClient = useQueryClient();
  const { goal } = insights;
  const [weekly, setWeekly] = useState(goal?.weekly_sessions_target ?? 3);
  const [score, setScore] = useState(goal?.target_score ?? 80);
  const [date, setDate] = useState(goal?.target_date ?? "");
  const [priorities, setPriorities] = useState<string[]>(
    goal?.priority_item_ids ?? [],
  );
  const done = {
    onSuccess: () => {
      onClose();
      void queryClient.invalidateQueries({ queryKey });
    },
  };
  const save = useMutation({
    mutationFn: () =>
      upsertCandidateGoal(roleProfileId, {
        weekly_sessions_target: weekly,
        target_score: score,
        target_date: date || null,
        priority_item_ids: priorities,
      }),
    ...done,
  });
  const remove = useMutation({
    mutationFn: () => deleteCandidateGoal(roleProfileId),
    ...done,
  });
  const busy = save.isPending || remove.isPending;
  const toggle = (id: string) =>
    setPriorities((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : current.length < MAX_PRIORITIES
          ? [...current, id]
          : current,
    );
  return (
    <form
      className="space-y-4 rounded-2xl bg-muted p-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="goal-weekly">{t("weekly")}</Label>
          <Input
            id="goal-weekly"
            type="number"
            min={1}
            max={21}
            value={weekly}
            onChange={(event) => setWeekly(Number(event.target.value) || 1)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="goal-score">{t("score")}</Label>
          <Input
            id="goal-score"
            type="number"
            min={1}
            max={100}
            value={score}
            onChange={(event) => setScore(Number(event.target.value) || 80)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="goal-date">{t("date")}</Label>
          <Input
            id="goal-date"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </div>
      </div>
      {insights.topic_gaps.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">
            {t("priorities", { max: MAX_PRIORITIES })}
          </legend>
          <div className="flex flex-wrap gap-2">
            {insights.topic_gaps.map((topic) => {
              const selected = priorities.includes(topic.item_id);
              return (
                <Button
                  key={topic.item_id}
                  type="button"
                  size="sm"
                  variant={selected ? "default" : "outline"}
                  aria-pressed={selected}
                  disabled={!selected && priorities.length >= MAX_PRIORITIES}
                  className="h-auto min-h-8 whitespace-normal"
                  onClick={() => toggle(topic.item_id)}
                >
                  {topic.title}
                </Button>
              );
            })}
          </div>
        </fieldset>
      )}
      {(save.isError || remove.isError) && (
        <p role="alert" className="text-sm text-destructive">
          {t("error")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy}>
          {save.isPending && (
            <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
          )}
          {t("save")}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
          {t("cancel")}
        </Button>
        {goal && (
          <Button
            type="button"
            variant="destructive"
            className="ml-auto"
            disabled={busy}
            onClick={() => remove.mutate()}
          >
            {t("remove")}
          </Button>
        )}
      </div>
    </form>
  );
}

function GoalDetails({ insights }: { insights: CandidateRoleInsights }) {
  const t = useTranslations("candidate.goal.details");
  const difficulty = useTranslations(
    "candidate.report.scoring.difficultyLevel",
  );
  const fmt = useFormatters();
  const traps = insights.zero_point_traps ?? [];
  const { reflex, follow_up_recovery: recovery } = insights;
  const seconds = (ms: number | null) =>
    ms === null
      ? "—"
      : t("seconds", {
          count: fmt.number(ms / 1000, { maximumFractionDigits: 1 }),
        });
  return (
    <Accordion type="single" collapsible className="rounded-2xl bg-muted px-4">
      <AccordionItem value="details" className="border-0">
        <AccordionTrigger className="min-h-12 items-center font-semibold">
          {t("open")}
        </AccordionTrigger>
        <AccordionContent className="space-y-4 pb-4">
          <div className="grid items-start gap-3 md:grid-cols-2">
            <ScoreList
              title={t("byDifficulty")}
              rows={insights.difficulty_breakdown.map((row) => {
                const level = known(levels, row.difficulty);
                return {
                  label: level ? difficulty(level) : row.difficulty,
                  score: row.avg_score,
                };
              })}
            />
            <ScoreList
              title={t("byType")}
              rows={insights.question_types.map((row) => {
                const type = known(questionTypes, row.question_type);
                return {
                  label: type
                    ? t(`types.${type}`)
                    : row.question_type.replaceAll("_", " "),
                  score: row.avg_score,
                };
              })}
            />
            {traps.length > 0 && (
              <DetailBlock title={t("traps")}>
                <ul className="divide-y">
                  {traps.map((trap) => (
                    <li
                      key={`${trap.metric_name}-${trap.criterion_name}`}
                      className="flex items-baseline justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0"
                    >
                      <span className="min-w-0">{trap.criterion_name}</span>
                      <span className="shrink-0 font-semibold text-tone-sun tabular-nums">
                        {fmt.percent(trap.zero_rate * 100, 0)}
                      </span>
                    </li>
                  ))}
                </ul>
              </DetailBlock>
            )}
            {(reflex || recovery) && (
              <DetailBlock title={t("answering")}>
                <dl className="divide-y text-sm">
                  {reflex && (
                    <>
                      <Fact label={t("thinking")}>
                        {seconds(reflex.median_thinking_ms)}
                      </Fact>
                      <Fact label={t("speaking")}>
                        {seconds(reflex.median_speaking_ms)}
                      </Fact>
                    </>
                  )}
                  {recovery && (
                    <Fact label={t("recovery")}>
                      {fmt.percent(recovery.recovery_rate * 100, 0)}
                    </Fact>
                  )}
                </dl>
              </DetailBlock>
            )}
            {insights.tier >= 2 && <GoalCharts insights={insights} />}
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

function DetailBlock({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-3 rounded-xl bg-card p-4">
      <h3 className="text-base font-bold">{title}</h3>
      {children}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

function ScoreList({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; score: number | null }[];
}) {
  const fmt = useFormatters();
  if (rows.length === 0) return null;
  return (
    <DetailBlock title={title}>
      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={row.label} className="space-y-1.5 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 first-letter:uppercase">
                {row.label}
              </span>
              <span className="font-semibold tabular-nums">
                {row.score === null ? "—" : fmt.number(Math.round(row.score))}
              </span>
            </div>
            <Progress value={row.score ?? 0} aria-label={row.label} />
          </li>
        ))}
      </ul>
    </DetailBlock>
  );
}

function GoalCharts({ insights }: { insights: CandidateRoleInsights }) {
  const t = useTranslations("candidate.goal.details");
  const fmt = useFormatters();
  // One point per session, with a line for each metric.
  const metricNames = Array.from(
    new Set(insights.metric_trend.map((point) => point.metric_name)),
  ).slice(0, 5);
  const bySession = new Map<string, Record<string, string | number>>();
  const dateCounts = new Map<string, number>();
  for (const point of insights.metric_trend) {
    if (!bySession.has(point.interview_id)) {
      const day = fmt.date(point.completed_at, "utcShortDate");
      const seen = (dateCounts.get(day) ?? 0) + 1;
      dateCounts.set(day, seen);
      bySession.set(point.interview_id, {
        session: seen > 1 ? `${day} #${seen}` : day,
      });
    }
    bySession.get(point.interview_id)![point.metric_name] = Math.round(
      point.score,
    );
  }
  const trend = Array.from(bySession.values());
  const scatter = insights.turn_scatter.map((point) => ({
    seconds: Number((point.client_thinking_ms / 1000).toFixed(1)),
    score: Math.round(point.score),
  }));
  const axis = { tick: { fontSize: 11 } };
  return (
    <>
      {trend.length >= 2 && (
        <DetailBlock title={t("trend")}>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="session" {...axis} />
                <YAxis domain={[0, 100]} width={30} {...axis} />
                <Tooltip />
                <Legend iconType="plainline" wrapperStyle={{ fontSize: 11 }} />
                {metricNames.map((name, index) => (
                  <Line
                    key={name}
                    type="monotone"
                    dataKey={name}
                    stroke={`var(--chart-${index + 1})`}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </DetailBlock>
      )}
      {scatter.length >= 3 && (
        <DetailBlock title={t("scatter")}>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis
                  type="number"
                  dataKey="seconds"
                  name={t("thinking")}
                  unit="s"
                  domain={[0, 60]}
                  {...axis}
                />
                <YAxis
                  type="number"
                  dataKey="score"
                  name={t("score")}
                  domain={[0, 100]}
                  width={30}
                  {...axis}
                />
                <ReferenceLine
                  y={insights.pacing.target_score}
                  stroke="var(--chart-2)"
                  strokeDasharray="3 3"
                />
                <Tooltip cursor={{ strokeDasharray: "3 3" }} />
                <Scatter data={scatter} fill="var(--chart-1)" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </DetailBlock>
      )}
    </>
  );
}
