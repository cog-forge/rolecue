import { useTranslations } from "next-intl";
import { History } from "lucide-react";
import { useFormatters } from "@/lib/i18n/use-formatters";
import type { BusinessSettings } from "../schemas/business-settings-schema";

export function BusinessSettingsStatus({
  settings,
}: {
  settings: BusinessSettings;
}) {
  const t = useTranslations("admin.businessSettings.status");
  const { date } = useFormatters();
  const saved = settings.version > 0;
  const savedDate = settings.updated_at
    ? date(settings.updated_at, "localDateTime")
    : null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs wrap-anywhere text-muted-foreground @min-[52rem]:justify-end @min-[52rem]:text-right">
      <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-1 font-medium text-foreground tabular-nums">
        <History className="size-3.5 text-muted-foreground" aria-hidden />
        {saved ? t("version", { version: settings.version }) : t("notSaved")}
      </span>
      {!saved && <span>{t("notSavedHint")}</span>}
      {savedDate && (
        <span>
          {settings.updated_by_name
            ? t("savedBy", { name: settings.updated_by_name, date: savedDate })
            : t("savedAt", { date: savedDate })}
        </span>
      )}
    </div>
  );
}
