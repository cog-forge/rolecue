import { useTranslations } from "next-intl";
import { Check, Circle, CircleDot, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CandidateApplication } from "../schemas/candidate-application-schema";

const labels = ["applied", "review", "interview", "decision"] as const;
type StepState = "done" | "current" | "ended" | "upcoming";

const barClass: Record<StepState, string> = {
  done: "bg-chart-2",
  current: "bg-brand-primary",
  ended: "bg-destructive",
  upcoming: "bg-secondary dark:bg-muted",
};

const stepIcon: Record<StepState, LucideIcon> = {
  done: Check,
  current: CircleDot,
  ended: X,
  upcoming: Circle,
};

const stepIconClass: Record<StepState, string> = {
  done: "text-tone-mint",
  current: "text-brand-primary-ink",
  ended: "text-destructive",
  upcoming: "opacity-60",
};

// Where the Application stands. A rejection ends at the step it happened: the final decision after
// an interview, the interview window after an approved CV, otherwise the CV review.
export function progressSteps(
  application: Pick<
    CandidateApplication,
    "status" | "interview" | "interview_deadline"
  >,
): StepState[] {
  const { status } = application;
  // Withdrawn ends the run where it stood, like a rejection.
  if (status === "rejected" || status === "withdrawn") {
    const end = application.interview
      ? 3
      : application.interview_deadline
        ? 2
        : 1;
    return labels.map((_, i) =>
      i < end ? "done" : i === end ? "ended" : "upcoming",
    );
  }
  const current =
    status === "pending"
      ? 1
      : status === "interview_eligible"
        ? 2
        : status === "interviewed"
          ? 3
          : labels.length;
  return labels.map((_, i) =>
    i < current ? "done" : i === current ? "current" : "upcoming",
  );
}

// Four short bars with labels; each step's state is also spelled out for screen readers.
export function ApplicationProgress({
  application,
  onHero = false,
  className,
}: {
  application: Pick<
    CandidateApplication,
    "status" | "interview" | "interview_deadline"
  >;
  /** On the pastel hero card, where a tinted track would disappear. */
  onHero?: boolean;
  className?: string;
}) {
  const t = useTranslations("candidate.applications.progress");
  const states = progressSteps(application);
  return (
    <ol
      aria-label={t("label")}
      className={cn("grid grid-cols-4 items-start gap-2", className)}
    >
      {labels.map((label, i) => {
        const state = states[i];
        const Icon = stepIcon[state];
        return (
          <li
            key={label}
            aria-current={state === "current" ? "step" : undefined}
            className="min-w-0 space-y-1.5"
          >
            <span
              aria-hidden
              className={cn(
                "block h-2 rounded-full",
                state === "upcoming" && onHero ? "bg-card" : barClass[state],
              )}
            />
            <span
              className={cn(
                "flex items-center gap-1 text-[11px] whitespace-nowrap sm:text-xs",
                state === "upcoming"
                  ? onHero
                    ? "text-hero-muted"
                    : "text-muted-foreground"
                  : "font-semibold",
              )}
            >
              <Icon
                aria-hidden
                className={cn("size-3 shrink-0", stepIconClass[state])}
              />
              <span className="min-w-0 truncate">
                {t(`steps.${label}`)}
                <span className="sr-only">
                  {t("stateAnnounce", { state: t(`state.${state}`) })}
                </span>
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
