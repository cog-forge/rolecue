"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Suspense, useId, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useReducedMotion,
} from "motion/react";
import { Check } from "lucide-react";
import { MOTION_EASE, MOTION_SPRING } from "@/components/motion";
import { interviewSteps } from "@/config/navigation";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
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
      transition={{ duration: 0.24, ease: MOTION_EASE }}
    >
      {children}
    </motion.div>
  );
}

// The practice wizard. A recruitment interview enters at the preflight from its Application and has
// no practice steps, so the navigation steps aside.
function WizardLinks() {
  const t = useTranslations("candidate.setupNavigation");
  const groupId = useId();
  const reducedMotion = useReducedMotion();
  const labels = [
    t("steps.0"),
    t("steps.1"),
    t("steps.2"),
    t("steps.3"),
    t("steps.4"),
  ];
  const pathname = usePathname();
  const params = readSetupParams(useSearchParams());
  if (params.applicationId) return null;
  const { roleProfileId, focusItemId, avatarId, voiceId } = params;
  const active = interviewSteps.findIndex((step) => step.href === pathname);
  return (
    <nav
      aria-label={t("stepsLabel")}
      className={
        roleProfileId && pathname === routes.interviews.new.preflight
          ? "mx-auto w-full max-w-240"
          : undefined
      }
    >
      <LayoutGroup id={groupId}>
        <ol className="flex flex-wrap items-center gap-x-5 gap-y-3 text-xs sm:gap-x-8">
          {interviewSteps.map((step, index) => {
            const current = index === active;
            const done = active > index;
            return (
              <li key={step.href}>
                <Link
                  href={setupHref(step.href, {
                    roleProfileId,
                    focusItemId,
                    avatarId,
                    voiceId,
                  })}
                  aria-current={current ? "step" : undefined}
                  className={cn(
                    "group flex min-h-11 items-center gap-2 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    current
                      ? "font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative isolate flex size-6 shrink-0 items-center justify-center rounded-full tabular-nums transition-colors duration-(--duration-fast) motion-reduce:transition-none",
                      done &&
                        "bg-brand-secondary text-brand-secondary-foreground",
                      current && "text-brand-primary-foreground",
                      !done &&
                        !current &&
                        "border border-border group-hover:border-foreground/40",
                    )}
                  >
                    {current && (
                      <motion.span
                        layoutId="wizard-active-step"
                        transition={
                          reducedMotion ? { duration: 0 } : MOTION_SPRING
                        }
                        className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-brand-primary"
                      />
                    )}
                    <AnimatePresence mode="wait" initial={false}>
                      {done ? (
                        <motion.span
                          key="done"
                          initial={
                            reducedMotion ? false : { scale: 0.5, opacity: 0 }
                          }
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.5, opacity: 0 }}
                          transition={{
                            duration: reducedMotion ? 0 : 0.16,
                            ease: MOTION_EASE,
                          }}
                          className="flex items-center justify-center"
                        >
                          <Check className="size-3.5" />
                        </motion.span>
                      ) : (
                        <motion.span
                          key="num"
                          initial={reducedMotion ? false : { opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: reducedMotion ? 0 : 0.12 }}
                        >
                          {index + 1}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </span>
                  {labels[index]}
                </Link>
              </li>
            );
          })}
        </ol>
      </LayoutGroup>
    </nav>
  );
}
