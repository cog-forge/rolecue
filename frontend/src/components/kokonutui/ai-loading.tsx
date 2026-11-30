"use client";

/**
 * Adapted from Kokonut UI's AI Loading State (MIT).
 * Copyright (c) 2025 kokonutUI. See LICENSE in this directory.
 * https://github.com/kokonut-labs/kokonutui
 */

import { CircleDashed, LoaderCircle } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

type AgentStepStatus = "pending" | "running" | "done";

export interface AgentStep {
  id: string;
  label: string;
  status: AgentStepStatus;
}

function StepIcon({ status }: { status: AgentStepStatus }) {
  const reduceMotion = useReducedMotion();

  if (status === "pending") {
    return <CircleDashed className="size-[18px] text-muted-foreground" />;
  }
  if (status === "running") {
    return (
      <LoaderCircle className="size-[18px] text-rolecue-brand motion-safe:animate-spin" />
    );
  }
  return (
    <svg
      className="size-[18px] text-rolecue-brand"
      fill="none"
      viewBox="0 0 16 16"
    >
      <circle cx="8" cy="8" r="7" fill="currentColor" opacity="0.09" />
      <motion.path
        animate={{ pathLength: 1 }}
        d="M4.5 8.25l2.25 2.25 4.75-4.75"
        initial={reduceMotion ? false : { pathLength: 0 }}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
        transition={{ duration: 0.22 }}
      />
    </svg>
  );
}

export default function AILoadingState({
  steps,
  statusLabels,
}: {
  steps: AgentStep[];
  statusLabels: Record<AgentStepStatus, string>;
}) {
  return (
    <ol
      role="list"
      className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card"
    >
      {steps.map((step) => (
        <li
          key={step.id}
          aria-current={step.status === "running" ? "step" : undefined}
          data-state={step.status}
          className="group flex items-center gap-3 px-4 py-3.5 text-sm leading-6 transition-colors motion-reduce:transition-none data-[state=running]:bg-rolecue-brand/5 sm:px-5"
        >
          <span aria-hidden="true" className="shrink-0">
            <StepIcon status={step.status} />
          </span>
          <span className="text-muted-foreground group-data-[state=running]:font-medium group-data-[state=running]:text-foreground">
            {step.label}
            <span className="sr-only"> — {statusLabels[step.status]}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
