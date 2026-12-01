"use client";

import { Check, FileText, PencilLine } from "lucide-react";
import { LiquidDots } from "@/components/amicro/liquid-dots";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { RoleSummary } from "../schemas/role-profile-schema";
import { statusLabel } from "../lib/labels";

const statusIcons = {
  draft: FileText,
  analyzing: LiquidDots,
  review: PencilLine,
  confirmed: Check,
} as const;

export function RoleProfileStatus({
  status,
}: {
  status: RoleSummary["status"];
}) {
  const t = useTranslations("candidate.roleProfiles.labels");
  const Icon = statusIcons[status];
  return (
    <Badge
      variant={
        status === "confirmed"
          ? "positive"
          : status === "draft"
            ? "outline"
            : "secondary"
      }
      className={cn(
        "h-auto min-h-6 max-w-full gap-1.5 py-0.5 whitespace-normal",
        status === "analyzing" &&
          "bg-workspace-accent/12 text-blue-800 dark:text-blue-200",
        status === "review" &&
          "bg-amber-100/80 text-amber-950 dark:bg-amber-400/15 dark:text-amber-200",
      )}
    >
      <Icon aria-hidden="true" />
      {statusLabel(t, status)}
    </Badge>
  );
}
