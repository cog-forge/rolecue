"use client";

import { useTranslations } from "next-intl";
import {
  CheckCircle2,
  CircleAlert,
  Clock3,
  LoaderCircle,
  Quote,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { DocumentStatus } from "../schemas/knowledge-schema";

const statusTone: Record<DocumentStatus, string> = {
  processing: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  review: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  active: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  failed: "bg-destructive/10 text-destructive",
};
const statusIcon = {
  processing: LoaderCircle,
  review: Clock3,
  active: CheckCircle2,
  failed: CircleAlert,
};

const chip =
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium";

// The lifecycle of a library document, as a tinted chip. Processing announces itself to screen readers when it
// changes, without moving focus.
export function StatusBadge({ status }: { status: DocumentStatus }) {
  const t = useTranslations("recruiter.knowledge.library.status");
  const Icon = statusIcon[status];
  return (
    <span
      className={cn(chip, statusTone[status])}
      role={status === "processing" ? "status" : undefined}
    >
      <Icon
        aria-hidden
        className={cn(
          "size-3.5",
          status === "processing" && "animate-spin motion-reduce:animate-none",
        )}
      />
      {t(status)}
    </span>
  );
}

const sourceTone = {
  grounded: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  general: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  fixed: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
} as const;

// Where a reply came from: the posting's documents, a general practice answer, or the fixed line.
export function SourceBadge({ source }: { source: keyof typeof sourceTone }) {
  const t = useTranslations("recruiter.knowledge.source");
  return (
    <span className={cn(chip, sourceTone[source])}>
      <Quote aria-hidden className="size-3.5" />
      {t(source)}
    </span>
  );
}
