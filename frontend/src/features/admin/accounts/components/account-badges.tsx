import {
  Briefcase,
  HelpCircle,
  LockKeyhole,
  ShieldCheck,
  UnlockKeyhole,
  UserRound,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { AdminAccount } from "../api/accounts";
import { isAccountLocked } from "../schemas/account-state";

export function AccountRoleBadge({ role }: { role: AdminAccount["role"] }) {
  const t = useTranslations("admin.accounts.badges");
  const roles = useTranslations("common.shell.roles");
  const Icon =
    role === "candidate"
      ? UserRound
      : role === "recruiter"
        ? Briefcase
        : role === "admin"
          ? ShieldCheck
          : HelpCircle;
  const colors =
    role === "candidate"
      ? "border-border bg-secondary text-secondary-foreground"
      : role === "recruiter"
        ? "border-transparent bg-brand-secondary text-brand-secondary-foreground"
        : "border-border bg-muted text-muted-foreground";
  return (
    <Badge variant="outline" className={`h-6 gap-1.5 ${colors}`}>
      <Icon aria-hidden />
      {role === "candidate" || role === "recruiter" || role === "admin"
        ? roles(role)
        : t("unknownRole")}
    </Badge>
  );
}

export function AccountLockBadge({
  user,
  checkedAt,
}: {
  user: AdminAccount;
  checkedAt: number;
}) {
  const t = useTranslations("admin.accounts.badges");
  const locked = isAccountLocked(user, checkedAt);
  const Icon = locked ? LockKeyhole : UnlockKeyhole;
  const colors = locked
    ? "border-destructive/30 bg-destructive/10 text-destructive"
    : "border-(--rolecue-cue-green)/30 bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)";
  return (
    <Badge variant="outline" className={`h-6 gap-1.5 ${colors}`}>
      <Icon aria-hidden />
      {locked ? t("locked") : t("active")}
    </Badge>
  );
}
