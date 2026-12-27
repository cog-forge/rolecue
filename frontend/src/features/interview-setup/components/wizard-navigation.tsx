"use client";
import { useTranslations } from "next-intl";
import { Suspense, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { MOTION_NORMAL } from "@/components/motion";
import { StepBar, type StepItem } from "@/components/ui/step-bar";
import { interviewSteps } from "@/config/navigation";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useSavedSetup } from "../api/saved-setup";
import { useUnfinishedPractice } from "../api/setup-catalog";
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

// The saved setup knows whether the interviewer, the voice and the room are chosen; the URL may carry none of
// them. An unfinished interview already has all three. Reads nothing without a Role Profile.
function useInterviewerChosen(roleProfileId: string | undefined) {
  const user = useSessionUser();
  const enabled = roleProfileId !== undefined;
  const setup = useSavedSetup(
    user.id,
    { mode: "practice", roleProfileId: roleProfileId ?? "none" },
    enabled,
  );
  const unfinished = useUnfinishedPractice(user.id, enabled);
  if (!enabled) return false;
  return (
    unfinished.data?.has(roleProfileId) ||
    (setup.data !== undefined &&
      !setup.data.blockers.some((blocker) => blocker.field))
  );
}

// The practice wizard. A recruitment interview enters at the preflight from its Application and has
// no practice steps, so the navigation steps aside.
function WizardLinks() {
  const t = useTranslations("candidate.setupNavigation");
  const labels = [t("steps.0"), t("steps.1"), t("steps.2")];
  const pathname = usePathname();
  const params = readSetupParams(useSearchParams());
  const { roleProfileId, focusItemId, avatarId, voiceId } = params;
  const active = interviewSteps.findIndex((step) => step.href === pathname);
  const interviewerChosen = useInterviewerChosen(
    pathname === routes.interviews.new.preflight && !params.applicationId
      ? roleProfileId
      : undefined,
  );
  if (params.applicationId) return null;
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
            : active > index &&
                (step.href === routes.interviews.new.interviewer
                  ? interviewerChosen
                  : roleProfileId)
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
