"use client";

import { useState } from "react";
import { ChevronDown, Scale } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { EvaluationCriteria } from "@/features/recruiter/evaluation/components/evaluation-criteria";
import { cn } from "@/lib/utils";

// The evaluation weights sit with the questions they score. Closed until asked for, so the bank stays
// the first thing on the screen.
export function WeightsSection({ postingId }: { postingId: string }) {
  const t = useTranslations("recruiter.evaluation");
  const [open, setOpen] = useState(
    () =>
      typeof window !== "undefined" && window.location.hash === "#evaluation",
  );
  return (
    <div id="evaluation" className="space-y-4">
      <Button
        type="button"
        variant="outline"
        className="min-h-11 text-brand-primary-ink"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Scale aria-hidden />
        {t("title")}
        <ChevronDown
          aria-hidden
          className={cn("size-4 transition-transform", open && "rotate-180")}
        />
      </Button>
      {open && <EvaluationCriteria postingId={postingId} embedded />}
    </div>
  );
}
