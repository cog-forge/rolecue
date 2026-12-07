"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const steps = ["input", "review", "confirmed"] as const;

export function RoleProfileSteps({
  current,
}: {
  current: (typeof steps)[number];
}) {
  const t = useTranslations("candidate.roleProfiles.steps");
  const active = steps.indexOf(current);
  return (
    <ol
      aria-label={t("ariaLabel")}
      className="grid max-w-lg grid-cols-3 gap-2 text-xs sm:gap-3 sm:text-sm"
    >
      {steps.map((step, index) => (
        <li
          key={step}
          aria-current={index === active ? "step" : undefined}
          className={cn(
            "flex min-w-0 items-center gap-1.5 border-t-2 pt-2 sm:gap-2",
            index <= active ? "border-rolecue-brand/45" : "border-border",
            index === active
              ? "border-rolecue-brand font-semibold text-rolecue-brand"
              : "text-muted-foreground",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-full",
              index <= active && "bg-rolecue-brand/10 text-rolecue-brand",
              index > active && "bg-muted",
            )}
          >
            {index < active ? <Check className="size-3.5" /> : index + 1}
          </span>
          {t(step)}
          <span className="sr-only">
            {index < active
              ? t("complete")
              : index === active
                ? t("current")
                : t("upcoming")}
          </span>
        </li>
      ))}
    </ol>
  );
}
