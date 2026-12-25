"use client";

import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  CircleAlert,
  CircleDashed,
  CircleHelp,
  Coins,
  Eye,
  Info,
  LoaderCircle,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { usePlaceName } from "@/features/locations/places";
import { PolicySeverityBadge } from "@/components/feedback/policy-rules";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import {
  employmentTypeKey,
  useEmploymentType,
} from "@/lib/i18n/employment-type";
import { useSeniorityLevel } from "@/lib/i18n/seniority-level";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  findPolicyRule,
  policyText,
} from "@/lib/posting-policy/posting-policy";
import { cn } from "@/lib/utils";
import { moderationKeys, reviewPostingWithAI } from "../api/moderation";
import type {
  AIReviewSummary,
  FieldComparison,
  PolicyCheck,
  ReviewPosting,
} from "../schemas/moderation-schema";
import { problemChecks } from "../utils/ai-review";
import { PolicyLink } from "./policy-link";

// The AI review of a posting: the stored one when there is one, or the run button. It only advises, so the
// decision never waits for it and a failure is an ordinary state.
export function AIReviewPanel({
  posting,
}: {
  posting: Pick<ReviewPosting, "id" | "ai_review">;
}) {
  const t = useTranslations("admin.moderation.review.aiReview");
  const errorMessage = useApiErrorMessage();
  const locale = useLocale();
  const user = useSessionUser();
  const cache = useQueryClient();
  const mutationKey = moderationKeys.aiReview(user.id, posting.id);
  const run = useMutation({
    mutationKey,
    mutationFn: () => reviewPostingWithAI(posting.id, locale),
    retry: false,
    // The review belongs to the posting: the reject dialog and a later visit read it from there.
    onSuccess: (review) =>
      cache.setQueryData<ReviewPosting>(
        moderationKeys.detail(user.id, posting.id),
        (current) => current && { ...current, ai_review: review },
      ),
  });
  // Also true for a run started before the Admin left this page and came back.
  const running = useIsMutating({ mutationKey }) > 0;
  const review = posting.ai_review;
  return (
    <section
      aria-labelledby="ai-review-heading"
      className="@container/ai-review space-y-4 rounded-xl border border-rolecue-brand/30 bg-rolecue-brand/[0.04] p-5"
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionHeading
            size="lg"
            id="ai-review-heading"
            icon={Sparkles}
            title={t("title")}
            className="min-w-0"
          />
          <Button
            type="button"
            size="sm"
            variant={review ? "outline" : "default"}
            className="h-9 rounded-full px-4"
            disabled={running}
            aria-busy={running}
            onClick={() => run.mutate()}
          >
            {running ? (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden
              />
            ) : (
              <Sparkles className="size-4" aria-hidden />
            )}
            {running ? t("running") : review ? t("rerun") : t("run")}
          </Button>
        </div>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
          {t.rich("intro", {
            policy: (chunks) => <PolicyLink>{chunks}</PolicyLink>,
          })}
        </p>
      </div>

      <div
        role="status"
        className={cn(
          "text-sm leading-relaxed empty:hidden",
          !running && run.isSuccess && "sr-only",
        )}
      >
        {running ? (
          <p className="text-muted-foreground">{t("runningHint")}</p>
        ) : run.isSuccess ? (
          t("finished")
        ) : run.isError ? (
          <Note icon={Info} title={errorMessage(run.error, t("failed"))}>
            <p>{review ? t("previousKept") : t("notChecked")}</p>
          </Note>
        ) : null}
      </div>

      {review && <ReviewResult review={review} />}
    </section>
  );
}

function ReviewResult({ review }: { review: AIReviewSummary }) {
  const t = useTranslations("admin.moderation.review.aiReview");
  const fmt = useFormatters();
  const problems = problemChecks(review);
  const passed = review.policy_checks.filter(
    (check) => check.status === "pass",
  );
  const unchecked = problems.filter((check) => check.status === "unchecked");
  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-lg border bg-card p-4">
        <RecommendationBadge recommendation={review.recommendation} />
        <p
          lang={review.language}
          className="text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]"
        >
          {review.summary}
        </p>
        <p className="text-xs text-muted-foreground">
          {t.rich("madeAt", {
            date: fmt.date(review.created_at, "moment"),
            version: review.policy_version,
            time: (chunks) => (
              <time dateTime={review.created_at}>{chunks}</time>
            ),
          })}
        </p>
      </div>

      {(review.jd_truncated || unchecked.length > 0) && (
        <Note icon={Eye} title={t("selfCheck.title")}>
          <ul className="list-disc space-y-1 pl-4">
            {review.jd_truncated && <li>{t("selfCheck.jdTruncated")}</li>}
            {unchecked.length > 0 && (
              <li>
                {t("selfCheck.unchecked", {
                  count: unchecked.length,
                  rules: fmt.list(unchecked.map((check) => check.rule_id)),
                })}
              </li>
            )}
          </ul>
        </Note>
      )}

      <div className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          {t("rulesTitle")}
          {problems.length > 0 && (
            <Badge variant="outline" className="bg-card tabular-nums">
              {fmt.number(problems.length)}
            </Badge>
          )}
        </h3>
        <div className="divide-y rounded-lg border bg-card">
          {problems.length > 0 ? (
            <ul aria-label={t("rulesTitle")} className="divide-y">
              {problems.map((check) => (
                <CheckItem
                  key={check.rule_id}
                  check={check}
                  language={review.language}
                />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-3 text-sm">{t("noProblems")}</p>
          )}
          {passed.length > 0 && <PassedRules checks={passed} />}
        </div>
      </div>

      {review.field_comparison.length > 0 && (
        <ComparisonTable rows={review.field_comparison} />
      )}
    </div>
  );
}

// Something the Admin should know but not worry about.
function Note({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/[0.08] px-4 py-3 text-sm leading-relaxed">
      <Icon
        aria-hidden
        className="mt-1 size-4 shrink-0 text-amber-700 dark:text-amber-300"
      />
      <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
        <p className="font-semibold">{title}</p>
        {children}
      </div>
    </div>
  );
}

// Results are always an icon and a word, never the colour alone.
type Tone = "good" | "warning" | "bad" | "neutral";
const toneClass: Record<Tone, string> = {
  good: "bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)",
  warning: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  bad: "bg-destructive/10 text-red-700 dark:bg-destructive/20 dark:text-red-300",
  neutral: "border-border bg-muted text-foreground",
};

function ResultBadge({
  icon: Icon,
  tone,
  children,
}: {
  icon: LucideIcon;
  tone: Tone;
  children: ReactNode;
}) {
  return (
    <Badge
      className={cn(
        "h-auto min-h-5 text-left whitespace-normal",
        toneClass[tone],
      )}
    >
      <Icon aria-hidden />
      {children}
    </Badge>
  );
}

const recommendationLook = {
  approve_recommended: { icon: CheckCircle2, tone: "good" },
  needs_review: { icon: AlertTriangle, tone: "warning" },
  reject_recommended: { icon: CircleAlert, tone: "bad" },
} as const satisfies Record<
  AIReviewSummary["recommendation"],
  { icon: LucideIcon; tone: Tone }
>;

function RecommendationBadge({
  recommendation,
}: Pick<AIReviewSummary, "recommendation">) {
  const t = useTranslations("admin.moderation.review.aiReview.recommendations");
  return (
    <ResultBadge {...recommendationLook[recommendation]}>
      {t(recommendation)}
    </ResultBadge>
  );
}

const checkLook = {
  violation: { icon: CircleAlert, tone: "bad" },
  warning: { icon: AlertTriangle, tone: "warning" },
  insufficient_data: { icon: CircleHelp, tone: "neutral" },
  unchecked: { icon: CircleDashed, tone: "neutral" },
  pass: { icon: CheckCircle2, tone: "good" },
} as const satisfies Record<
  PolicyCheck["status"],
  { icon: LucideIcon; tone: Tone }
>;

function RuleId({ id }: { id: string }) {
  return (
    <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs leading-5 font-semibold whitespace-nowrap tabular-nums">
      {id}
    </span>
  );
}

// The rule's title, as a link to its text on the policy page. Nothing for a rule this build does not know.
function RuleTitle({ id }: { id: string }) {
  const locale = useLocale();
  const rule = findPolicyRule(id);
  return rule ? (
    <PolicyLink ruleId={id}>{policyText(rule.title, locale)}</PolicyLink>
  ) : null;
}

// The quote and the suggestion are other people's text: they are shown as plain text, as they are. A finding
// about something that is missing has no quote.
function CheckItem({
  check,
  language,
}: {
  check: PolicyCheck;
  language: string;
}) {
  const t = useTranslations("admin.moderation.review.aiReview");
  return (
    <li className="space-y-2 px-4 py-3.5 text-sm leading-relaxed">
      <div className="flex flex-wrap items-center gap-2">
        <RuleId id={check.rule_id} />
        {check.severity && <PolicySeverityBadge severity={check.severity} />}
        <span className="ml-auto">
          <ResultBadge {...checkLook[check.status]}>
            {t(`statuses.${check.status}`)}
          </ResultBadge>
        </span>
      </div>
      <p className="[overflow-wrap:anywhere]">
        <RuleTitle id={check.rule_id} />
      </p>
      {check.evidence && (
        <Finding label={t("evidence")}>
          <blockquote className="whitespace-pre-wrap">
            “{check.evidence}”
          </blockquote>
        </Finding>
      )}
      {check.suggestion && (
        <Finding label={t("suggestion")}>
          <p lang={language}>{check.suggestion}</p>
        </Finding>
      )}
    </li>
  );
}

function Finding({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="@lg/ai-review:grid @lg/ai-review:grid-cols-[5.5rem_minmax(0,1fr)] @lg/ai-review:gap-3">
      <p className="text-muted-foreground">{label}</p>
      <div className="min-w-0 [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

function PassedRules({ checks }: { checks: PolicyCheck[] }) {
  const t = useTranslations("admin.moderation.review.aiReview");
  return (
    <Accordion type="single" collapsible>
      <AccordionItem value="passed">
        <AccordionTrigger className="min-h-11 items-center px-4">
          <span className="flex items-center gap-2">
            <CheckCircle2
              className="size-4 shrink-0 text-(--rolecue-cue-green)"
              aria-hidden
            />
            {t("passed", { count: checks.length })}
          </span>
        </AccordionTrigger>
        <AccordionContent className="px-4 pb-3.5">
          <ul className="space-y-2">
            {checks.map((check) => (
              <li key={check.rule_id} className="flex items-start gap-2.5">
                <RuleId id={check.rule_id} />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <RuleTitle id={check.rule_id} />
                </span>
              </li>
            ))}
          </ul>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

const comparisonLook = {
  match: { icon: CheckCircle2, tone: "good" },
  mismatch: { icon: AlertTriangle, tone: "warning" },
  not_in_jd: { icon: Info, tone: "neutral" },
  different_currency: { icon: Coins, tone: "neutral" },
  unchecked: { icon: CircleDashed, tone: "neutral" },
} as const satisfies Record<
  FieldComparison["result"],
  { icon: LucideIcon; tone: Tone }
>;

const comparedFields = [
  "title",
  "seniority_level",
  "salary",
  "location",
  "employment_type",
  "company",
] as const;

// One row per field. Where the panel is narrow a row becomes a small block with its own labels; the explicit
// roles keep it a table for a screen reader, which `display` would otherwise take away.
function ComparisonTable({ rows }: { rows: FieldComparison[] }) {
  const t = useTranslations("admin.moderation.review.aiReview.comparison");
  const tCommon = useTranslations("common.labels");
  const fmt = useFormatters();
  const seniorityLevel = useSeniorityLevel();
  const placeName = usePlaceName();
  const employmentType = useEmploymentType();
  // Stored values are for machines ("mid", "full_time", "20000000 - 30000000 VND"). A level or a type we do not
  // know, as a JD can have, is shown as it was written.
  const storedWords = (field: string, value: string) => {
    if (field === "seniority_level") return seniorityLevel(value);
    if (field === "location") return placeName(value);
    if (field === "employment_type" && employmentTypeKey(value))
      return employmentType(value);
    return value;
  };
  const postingValue = ({ field, posting_value: value }: FieldComparison) => {
    if (field === "salary")
      return value.replace(/\d{4,}/g, (digits) => fmt.number(Number(digits)));
    return storedWords(field, value);
  };
  const fieldLabel = (field: string) => {
    const known = comparedFields.find((name) => name === field);
    return known ? t(`fields.${known}`) : field.replaceAll("_", " ");
  };
  const columnHeader = "px-3 py-2 font-medium";
  const value =
    "col-span-2 flex gap-3 @xl/ai-review:table-cell @xl/ai-review:px-3 @xl/ai-review:py-3 @xl/ai-review:align-top";
  const narrowLabel =
    "w-14 shrink-0 text-muted-foreground @xl/ai-review:hidden";
  return (
    <div className="space-y-2">
      <h3 id="ai-review-comparison" className="text-sm font-semibold">
        {t("title")}
      </h3>
      <div className="relative overflow-hidden rounded-lg border bg-card">
        <table
          role="table"
          aria-labelledby="ai-review-comparison"
          className="block w-full text-left text-sm leading-relaxed @xl/ai-review:table @xl/ai-review:table-fixed"
        >
          <thead
            role="rowgroup"
            className="sr-only bg-muted/40 text-xs text-muted-foreground @xl/ai-review:not-sr-only @xl/ai-review:table-header-group"
          >
            <tr role="row">
              <th
                role="columnheader"
                scope="col"
                className={cn(columnHeader, "w-[20%]")}
              >
                {t("field")}
              </th>
              <th
                role="columnheader"
                scope="col"
                className={cn(columnHeader, "w-[28%]")}
              >
                {t("result")}
              </th>
              <th role="columnheader" scope="col" className={columnHeader}>
                {t("posting")}
              </th>
              <th role="columnheader" scope="col" className={columnHeader}>
                {t("jd")}
              </th>
            </tr>
          </thead>
          <tbody
            role="rowgroup"
            className="block divide-y @xl/ai-review:table-row-group"
          >
            {rows.map((row) => (
              <tr
                key={row.field}
                role="row"
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 px-4 py-3 @xl/ai-review:table-row"
              >
                <th
                  role="rowheader"
                  scope="row"
                  className="font-medium [overflow-wrap:anywhere] @xl/ai-review:px-3 @xl/ai-review:py-3 @xl/ai-review:align-top"
                >
                  {fieldLabel(row.field)}
                </th>
                <td
                  role="cell"
                  className="@xl/ai-review:px-3 @xl/ai-review:py-3 @xl/ai-review:align-top"
                >
                  <ResultBadge {...comparisonLook[row.result]}>
                    {t(`results.${row.result}`)}
                  </ResultBadge>
                </td>
                <td role="cell" className={value}>
                  <span aria-hidden className={narrowLabel}>
                    {t("posting")}
                  </span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {postingValue(row) || (
                      <span className="text-muted-foreground">
                        {tCommon("notSet")}
                      </span>
                    )}
                  </span>
                </td>
                <td role="cell" className={value}>
                  <span aria-hidden className={narrowLabel}>
                    {t("jd")}
                  </span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {storedWords(row.field, row.jd_value) || (
                      <span className="text-muted-foreground">–</span>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
