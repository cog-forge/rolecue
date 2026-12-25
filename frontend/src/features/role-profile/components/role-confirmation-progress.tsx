"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";
import AILoadingState, {
  type AgentStep,
} from "@/components/kokonutui/ai-loading";
import type { PreparationPhase } from "../api/confirmation";

export type ConfirmationPhase =
  "saving" | "waiting" | PreparationPhase | "ready";

const phases = ["saving", "topics", "questions", "publishing"] as const;

export function RoleConfirmationProgress({
  phase,
  profileTitle,
}: {
  phase: ConfirmationPhase;
  profileTitle: string;
}) {
  const t = useTranslations("candidate.roadmap.confirmation");
  const focusHeading = useCallback((node: HTMLHeadingElement | null) => {
    node?.focus();
  }, []);
  const current =
    phase === "ready"
      ? phases.length
      : phase === "waiting"
        ? 1
        : phases.indexOf(phase);
  const steps = phases.map((id, index): AgentStep => ({
    id,
    label: t(id),
    status:
      index < current
        ? "done"
        : index === current && phase !== "waiting"
          ? "running"
          : "pending",
  }));

  return (
    <section className="grid min-h-[calc(100svh-9rem)] place-items-center py-8 md:min-h-[calc(100svh-10rem)]">
      <div className="w-full max-w-lg">
        <h1
          ref={focusHeading}
          tabIndex={-1}
          className="text-3xl leading-tight font-extrabold text-balance outline-none sm:text-4xl sm:leading-tight"
        >
          {t("title")}
        </h1>
        <p className="mt-2 wrap-anywhere text-sm leading-relaxed text-muted-foreground">
          {profileTitle}
        </p>
        <div className="mt-7">
          <AILoadingState
            steps={steps}
            statusLabels={{
              pending: t("pendingStatus"),
              running: t("runningStatus"),
              done: t("doneStatus"),
            }}
          />
        </div>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          {t("keepOpen")}
        </p>
        <p className="sr-only" role="status">
          {t(phase)}
        </p>
      </div>
    </section>
  );
}
