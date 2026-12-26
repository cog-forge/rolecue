import { AlertTriangle, Circle, CircleCheck, CircleDashed } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import type { RoadmapItem } from "../api/roadmap";

export function TopicStatus({ item }: { item: RoadmapItem }) {
  const t = useTranslations("candidate.roadmap");
  const Icon =
    item.learning_status === "achieved"
      ? CircleCheck
      : item.learning_status === "in_progress"
        ? CircleDashed
        : Circle;
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
        item.learning_status === "achieved"
          ? "bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)"
          : item.learning_status === "in_progress"
            ? "bg-brand-secondary text-brand-secondary-foreground"
            : "bg-muted text-muted-foreground",
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {t(`status.${item.learning_status}`)}
    </span>
  );
}
export function TopicScore({
  item,
  windowSize,
  threshold,
}: {
  item: RoadmapItem;
  windowSize: number;
  threshold: number;
}) {
  const t = useTranslations("candidate.roadmap");
  const fmt = useFormatters();
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
      <p className="font-medium tabular-nums">
        {item.score === null
          ? t("notEvaluated")
          : t("average", { score: fmt.number(item.score) })}
      </p>
      {item.score !== null && item.evidence_question_count < windowSize && (
        <p className="text-xs text-muted-foreground">{t("provisional")}</p>
      )}
      {item.score !== null &&
        item.score >= threshold &&
        item.evidence_question_count >= windowSize &&
        item.learning_status !== "achieved" && (
          <p className="flex items-start gap-1.5 text-xs font-medium text-destructive">
            <AlertTriangle
              className="mt-0.5 size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>{t("belowThreshold", { threshold })}</span>
          </p>
        )}
    </div>
  );
}
