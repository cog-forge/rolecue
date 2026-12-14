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
          "bg-brand-secondary text-brand-secondary-foreground",
        status === "review" &&
          "border-border bg-(--rolecue-wash-pink) text-foreground",
      )}
    >
      <Icon aria-hidden="true" />
      {statusLabel(t, status)}
    </Badge>
  );
}
