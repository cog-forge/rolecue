import { useTranslations } from "next-intl";
import { Camera, ScanFace, Sun, UserRound } from "lucide-react";
import { StepBar } from "@/components/ui/step-bar";

const steps = ["details", "create", "save"] as const;

export function StudioJourney({
  current,
  complete,
}: {
  current: number;
  complete: boolean;
}) {
  const t = useTranslations("candidate.avatarStudio.journey");
  return (
    <StepBar
      label={t("label")}
      steps={steps.map((step, index) => ({
        id: step,
        label: t(`${step}.title`),
        detail: t(`${step}.description`),
        // No way back from here: leaving the creator loses the draft, so only its own close button does that.
        state:
          complete || index < current
            ? "done"
            : index === current
              ? "current"
              : "upcoming",
      }))}
    />
  );
}

const photoTips = [
  { icon: Sun, key: "light" },
  { icon: ScanFace, key: "face" },
  { icon: Camera, key: "prompts" },
] as const;

export function StudioPhotoGuide() {
  const t = useTranslations("candidate.avatarStudio.photoGuide");
  return (
    <aside
      aria-label={t("label")}
      className="rounded-2xl bg-card p-6 shadow-card ring-1 ring-border/70 sm:p-8"
    >
      <div
        aria-hidden
        className="relative mx-auto mb-6 flex size-32 items-center justify-center rounded-3xl bg-hero"
      >
        <UserRound className="size-14 text-hero-foreground" strokeWidth={1} />
        <ScanFace
          className="absolute inset-0 size-full p-2 text-rolecue-brand/70"
          strokeWidth={0.6}
        />
      </div>
      <h2 className="text-xl font-bold">{t("title")}</h2>
      <ul className="mt-6 space-y-5">
        {photoTips.map(({ icon: Icon, key }) => (
          <li key={key} className="flex gap-3">
            <Icon
              aria-hidden
              className="mt-0.5 size-5 shrink-0 text-muted-foreground"
              strokeWidth={1.5}
            />
            <div>
              <p className="text-sm font-medium">{t(`${key}Title`)}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {t(`${key}Detail`)}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-6 border-t pt-4 text-xs leading-relaxed text-muted-foreground">
        {t("footer")}
      </p>
    </aside>
  );
}
