import type { ReusableBankQuestionType } from "../schemas/reusable-bank-schema";

export const DIFFICULTY_BADGE_CLASS: Record<string, string> = {
  easy: "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  medium:
    "border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-300",
  hard: "border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-300",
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
    badgeClass:
      "border-blue-500/35 bg-blue-500/12 text-blue-700 dark:border-blue-400/35 dark:bg-blue-400/15 dark:text-blue-300 font-medium",
    barClass: "bg-blue-500 dark:bg-blue-400",
  },
  practical: {
    label: "Practical & Hands-on",
    shortLabel: "Practical",
    badgeClass:
      "border-teal-500/35 bg-teal-500/12 text-teal-700 dark:border-teal-400/35 dark:bg-teal-400/15 dark:text-teal-300 font-medium",
    barClass: "bg-teal-500 dark:bg-teal-400",
  },
  debugging: {
    label: "Debugging & Incident",
    shortLabel: "Debugging",
    badgeClass:
      "border-orange-500/35 bg-orange-500/12 text-orange-700 dark:border-orange-400/35 dark:bg-orange-400/15 dark:text-orange-300 font-medium",
    barClass: "bg-orange-500 dark:bg-orange-400",
  },
  problem_solving: {
    label: "Logic & Problem-Solving",
    shortLabel: "Logic",
    badgeClass:
      "border-purple-500/35 bg-purple-500/12 text-purple-700 dark:border-purple-400/35 dark:bg-purple-400/15 dark:text-purple-300 font-medium",
    barClass: "bg-purple-500 dark:bg-purple-400",
  },
  system_design: {
    label: "System Design",
    shortLabel: "System Design",
    badgeClass:
      "border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:border-indigo-400/35 dark:bg-indigo-400/15 dark:text-indigo-300 font-medium",
    barClass: "bg-indigo-500 dark:bg-indigo-400",
  },
  behavioral: {
    label: "Behavioral & Situational",
    shortLabel: "Behavioral",
    badgeClass:
      "border-pink-500/35 bg-pink-500/12 text-pink-700 dark:border-pink-400/35 dark:bg-pink-400/15 dark:text-pink-300 font-medium",
    barClass: "bg-pink-500 dark:bg-pink-400",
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
  "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:border-sky-400/35 dark:bg-sky-400/12 dark:text-sky-300 font-semibold";

export const SCORING_GUIDE_BADGE_CLASS =
  "border-border/80 bg-muted/40 text-muted-foreground font-normal";

export const SENIORITY_BADGE_CLASS =
  "border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300";

export const READY_BADGE_CLASS =
  "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium";

export const ATTENTION_BADGE_CLASS =
  "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium";

const TOPIC_PALETTE = [
  {
    match: "/software-engineering",
    pill: "border-indigo-500/35 bg-indigo-500/12 text-indigo-700 hover:bg-indigo-500/20 dark:border-indigo-400/35 dark:bg-indigo-400/15 dark:text-indigo-200",
    dot: "bg-indigo-500 dark:bg-indigo-400",
  },
  {
    match: "/cloud-devops",
    pill: "border-cyan-500/35 bg-cyan-500/12 text-cyan-800 hover:bg-cyan-500/20 dark:border-cyan-400/35 dark:bg-cyan-400/15 dark:text-cyan-200",
    dot: "bg-cyan-500 dark:bg-cyan-400",
  },
  {
    match: "/data-ai",
    pill: "border-violet-500/35 bg-violet-500/12 text-violet-800 hover:bg-violet-500/20 dark:border-violet-400/35 dark:bg-violet-400/15 dark:text-violet-200",
    dot: "bg-violet-500 dark:bg-violet-400",
  },
  {
    match: "/qa",
    pill: "border-amber-500/35 bg-amber-500/12 text-amber-800 hover:bg-amber-500/20 dark:border-amber-400/35 dark:bg-amber-400/15 dark:text-amber-200",
    dot: "bg-amber-500 dark:bg-amber-400",
  },
  {
    match: "/soft-skills",
    pill: "border-pink-500/35 bg-pink-500/12 text-pink-800 hover:bg-pink-500/20 dark:border-pink-400/35 dark:bg-pink-400/15 dark:text-pink-200",
    dot: "bg-pink-500 dark:bg-pink-400",
  },
] as const;

const FALLBACK_TOPIC_PILL =
  "border-teal-500/35 bg-teal-500/12 text-teal-800 hover:bg-teal-500/20 dark:border-teal-400/35 dark:bg-teal-400/15 dark:text-teal-200";
const FALLBACK_TOPIC_DOT = "bg-teal-500 dark:bg-teal-400";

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
