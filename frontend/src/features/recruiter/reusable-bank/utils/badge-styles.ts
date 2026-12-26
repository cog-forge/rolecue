import type { ReusableBankQuestionType } from "../schemas/reusable-bank-schema";

export const DIFFICULTY_BADGE_CLASS: Record<string, string> = {
  easy: "border-tone-mint/25 bg-tone-mint-soft text-tone-mint",
  medium: "border-tone-sun/25 bg-tone-sun-soft text-tone-sun",
  hard: "border-tone-rose/25 bg-tone-rose-soft text-tone-rose",
};

export type QuestionTypeMeta = {
  label: string;
  shortLabel: string;
  badgeClass: string;
  barClass: string;
};

export const QUESTION_TYPE_META: Record<string, QuestionTypeMeta> = {
  conceptual: {
    label: "Theory & Concepts",
    shortLabel: "Theory",
    badgeClass: "border-tone-sky/25 bg-tone-sky-soft text-tone-sky font-medium",
    barClass: "bg-chart-1",
  },
  practical: {
    label: "Practical & Hands-on",
    shortLabel: "Practical",
    badgeClass:
      "border-tone-teal/25 bg-tone-teal-soft text-tone-teal font-medium",
    barClass: "bg-tone-teal",
  },
  debugging: {
    label: "Debugging & Incident",
    shortLabel: "Debugging",
    badgeClass:
      "border-tone-peach/25 bg-tone-peach-soft text-tone-peach font-medium",
    barClass: "bg-chart-3",
  },
  problem_solving: {
    label: "Logic & Problem-Solving",
    shortLabel: "Logic",
    badgeClass:
      "border-tone-lilac/25 bg-tone-lilac-soft text-tone-lilac font-medium",
    barClass: "bg-chart-4",
  },
  system_design: {
    label: "System Design",
    shortLabel: "System Design",
    badgeClass:
      "border-brand-primary/25 bg-brand-secondary text-brand-secondary-foreground font-medium",
    barClass: "bg-brand-deep",
  },
  behavioral: {
    label: "Behavioral & Situational",
    shortLabel: "Behavioral",
    badgeClass:
      "border-tone-rose/25 bg-tone-rose-soft text-tone-rose font-medium",
    barClass: "bg-chart-5",
  },
};

const NEUTRAL_BADGE =
  "border-border/80 bg-muted/60 text-muted-foreground font-medium";

/** A key an account defined (or a value deleted elsewhere) has no built-in styling: show it neutrally, never crash. */
export function difficultyBadgeClass(key: string | null | undefined): string {
  return (key && DIFFICULTY_BADGE_CLASS[key]) || NEUTRAL_BADGE;
}

export function questionTypeMeta(key: string): QuestionTypeMeta {
  const known = QUESTION_TYPE_META[key];
  if (known) return known;
  const label = key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  return {
    label,
    shortLabel: label,
    badgeClass: NEUTRAL_BADGE,
    barClass: "bg-muted-foreground",
  };
}

export function inferQuestionTypeFromText(
  content: string,
): ReusableBankQuestionType {
  const lower = content.toLowerCase();
  if (
    /(debug|troubleshoot|incident|outage|rollback|roll back|intermittent|latency|slow query|memory leak|deadlock|production issue|root cause|bottleneck|diagnos|crash|failing)/.test(
      lower,
    )
  ) {
    return "debugging";
  }
  if (
    /(design a |architect|scalab|high availability|distributed|microservice|system design|trade-off|tradeoff|load balanc|sharding|replication|event-driven|throughput)/.test(
      lower,
    )
  ) {
    return "system_design";
  }
  if (
    /(tell me about a time|describe a situation|disagree|conflict|teammate|stakeholder|mentor|leadership|feedback|deadline|collaborat)/.test(
      lower,
    )
  ) {
    return "behavioral";
  }
  if (
    /(algorithm|complexity|big-o|data structure|optimize|rate limit|edge case|logic|reconsider your initial approach|prove)/.test(
      lower,
    )
  ) {
    return "problem_solving";
  }
  if (
    /(how would you implement|how do you configure|walk through|in practice|hands-on|write a |build a |deploy|migrate|ci\/cd|pipeline|testing strategy|unit test|integration test|middleware|endpoint)/.test(
      lower,
    )
  ) {
    return "practical";
  }
  return "conceptual";
}

export const TECH_TAG_BADGE_CLASS =
  "border-tone-sky/25 bg-tone-sky-soft text-tone-sky font-semibold";

export const SCORING_GUIDE_BADGE_CLASS =
  "border-border/80 bg-muted/40 text-muted-foreground font-normal";

export const SENIORITY_BADGE_CLASS =
  "border-brand-primary/25 bg-brand-secondary text-brand-secondary-foreground";

export const READY_BADGE_CLASS =
  "border-tone-mint/25 bg-tone-mint-soft text-tone-mint font-medium";

export const ATTENTION_BADGE_CLASS =
  "border-tone-sun/25 bg-tone-sun-soft text-tone-sun font-medium";

const TOPIC_PALETTE = [
  {
    match: "/software-engineering",
    pill: "border-brand-primary/25 bg-brand-secondary text-brand-secondary-foreground hover:bg-brand-primary/20",
    dot: "bg-brand-deep",
  },
  {
    match: "/cloud-devops",
    pill: "border-tone-teal/25 bg-tone-teal-soft text-tone-teal hover:bg-tone-teal/20",
    dot: "bg-tone-teal",
  },
  {
    match: "/data-ai",
    pill: "border-tone-lilac/25 bg-tone-lilac-soft text-tone-lilac hover:bg-tone-lilac/20",
    dot: "bg-chart-4",
  },
  {
    match: "/qa",
    pill: "border-tone-sun/25 bg-tone-sun-soft text-tone-sun hover:bg-tone-sun/20",
    dot: "bg-chart-3",
  },
  {
    match: "/soft-skills",
    pill: "border-tone-rose/25 bg-tone-rose-soft text-tone-rose hover:bg-tone-rose/20",
    dot: "bg-chart-5",
  },
] as const;

const FALLBACK_TOPIC_PILL =
  "border-tone-teal/25 bg-tone-teal-soft text-tone-teal hover:bg-tone-teal/20";
const FALLBACK_TOPIC_DOT = "bg-tone-teal";

export function topicPillClass(path: string | null | undefined): string {
  if (!path) {
    return "border-dashed border-muted-foreground/35 bg-transparent text-muted-foreground hover:bg-muted/50";
  }
  const found = TOPIC_PALETTE.find(
    (entry) => path === entry.match || path.startsWith(`${entry.match}/`),
  );
  return found ? found.pill : FALLBACK_TOPIC_PILL;
}

export function topicDotClass(path: string | null | undefined): string {
  if (!path) return "bg-muted-foreground/50";
  const found = TOPIC_PALETTE.find(
    (entry) => path === entry.match || path.startsWith(`${entry.match}/`),
  );
  return found ? found.dot : FALLBACK_TOPIC_DOT;
}
