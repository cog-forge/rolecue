import { CheckCircle2, SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { useFormatters } from "@/lib/i18n/use-formatters";
import type { Guidelines } from "../schemas/guidelines-schema";

export function GuidelinesStatus({ guidelines }: { guidelines: Guidelines }) {
  const t = useTranslations("admin.interviewGuidelines.status");
  const { date } = useFormatters();
  const saved = guidelines.version > 0;
  const savedDate = guidelines.updated_at
    ? date(guidelines.updated_at, "localDateTime")
    : null;
  const StatusIcon = saved ? CheckCircle2 : SlidersHorizontal;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
      <Badge
        variant={saved ? "positive" : "secondary"}
        className="h-6 gap-1.5 rounded-full px-2.5 font-medium tabular-nums"
      >
        <StatusIcon aria-hidden className="size-3.5 shrink-0" />
        {saved ? t("version", { version: guidelines.version }) : t("notSaved")}
      </Badge>
      {!saved && <span>{t("notSavedHint")}</span>}
      {savedDate && (
        <span className="tabular-nums">
          {guidelines.updated_by_name
            ? t("savedBy", {
                name: guidelines.updated_by_name,
                date: savedDate,
              })
            : t("savedAt", { date: savedDate })}
        </span>
      )}
    </div>
  );
}
