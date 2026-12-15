import { CheckCircle2, PauseCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// Status is always text plus an icon, never colour alone. Active uses the semantic status
// tokens from globals.css; inactive stays neutral.
export function VoiceStatus({ active }: { active: boolean }) {
  const t = useTranslations("admin.voices.status");
  const Icon = active ? CheckCircle2 : PauseCircle;
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap",
        active
          ? "bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)"
          : "bg-muted text-muted-foreground",
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {active ? t("active") : t("inactive")}
    </span>
  );
}
