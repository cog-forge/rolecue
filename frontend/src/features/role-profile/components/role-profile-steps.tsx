"use client";

import { useTranslations } from "next-intl";
import { StepBar } from "@/components/ui/step-bar";

const steps = ["input", "review", "confirmed"] as const;

export function RoleProfileSteps({
  current,
  onOpenSource,
}: {
  current: (typeof steps)[number];
  /** Shows the job description again, once it has been added. */
  onOpenSource?: () => void;
}) {
  const t = useTranslations("candidate.roleProfiles.steps");
  const active = steps.indexOf(current);
  return (
    <StepBar
      label={t("ariaLabel")}
      steps={steps.map((step, index) => ({
        id: step,
        label: t(step),
        state:
          index < active ? "done" : index === active ? "current" : "upcoming",
        onSelect: step === "input" && active > 0 ? onOpenSource : undefined,
      }))}
    />
  );
}
