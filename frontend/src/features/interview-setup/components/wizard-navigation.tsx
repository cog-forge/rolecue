"use client";
import { useTranslations } from "next-intl";
import { Suspense, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { MOTION_NORMAL } from "@/components/motion";
import { StepBar, type StepItem } from "@/components/ui/step-bar";
import { interviewSteps } from "@/config/navigation";
import { readSetupParams, setupHref } from "../lib/setup-params";

export function WizardNavigation() {
  return (
    <Suspense fallback={null}>
      <WizardLinks />
    </Suspense>
  );
}

/** Directional slide-fade transition between interview setup wizard steps. */
export function WizardStepTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();
  const active = interviewSteps.findIndex((step) => step.href === pathname);
  const [prevIndex, setPrevIndex] = useState(active);
  const [direction, setDirection] = useState(1);

  if (active !== prevIndex) {
    setPrevIndex(active);
    setDirection(active >= prevIndex ? 1 : -1);
  }

  if (reducedMotion) {
    return <div>{children}</div>;
  }

  return (
    <motion.div
      key={pathname}
      initial={{ opacity: 0, x: direction * 18 }}
      animate={{ opacity: 1, x: 0 }}
      transition={MOTION_NORMAL}
    >
      {children}
    </motion.div>
  );
}

// The practice wizard. A recruitment interview enters at the preflight from its Application and has
// no practice steps, so the navigation steps aside.
function WizardLinks() {
  const t = useTranslations("candidate.setupNavigation");
  const labels = [t("steps.0"), t("steps.1"), t("steps.2")];
  const pathname = usePathname();
  const params = readSetupParams(useSearchParams());
  if (params.applicationId) return null;
  const { roleProfileId, focusItemId, avatarId, voiceId } = params;
  const active = interviewSteps.findIndex((step) => step.href === pathname);
  // The Role Profile form and requirements check sit beside the wizard, not inside it.
  if (active < 0) return null;
  return (
    <StepBar
      label={t("stepsLabel")}
      steps={interviewSteps.map((step, index): StepItem => {
        const current = index === active;
        // Every later step is built from the Role Profile picked in the first one.
        const locked = index > 0 && !current && !roleProfileId;
        return {
          id: step.href,
          label: labels[index],
          // Done only when the choice it stands for was made, not because a later page is open.
          state: current
            ? "current"
            : active > index && roleProfileId
              ? "done"
              : "upcoming",
          detail: locked ? t("needsProfile") : undefined,
          href: locked
            ? undefined
            : setupHref(step.href, {
                roleProfileId,
                focusItemId,
                avatarId,
                voiceId,
              }),
        };
      })}
    />
  );
}
