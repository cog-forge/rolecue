import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ExternalLink } from "lucide-react";
import { routes } from "@/config/routes";
import { policyRuleAnchor } from "@/lib/posting-policy/posting-policy";
import { cn } from "@/lib/utils";

// The Job Posting Policy, or one of its rules. It opens in a new tab so the review stays as the Admin left it.
export function PolicyLink({
  ruleId,
  className,
  children,
}: {
  ruleId?: string;
  className?: string;
  children?: ReactNode;
}) {
  const t = useTranslations("admin.moderation");
  const tCommon = useTranslations("common.labels");
  return (
    <Link
      href={
        ruleId
          ? `${routes.postingPolicy}#${policyRuleAnchor(ruleId)}`
          : routes.postingPolicy
      }
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "rounded-sm font-medium text-brand-primary-ink underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      {children ?? t("readPolicy")}{" "}
      <ExternalLink className="inline size-3.5 align-[-0.125em]" aria-hidden />
      <span className="sr-only">{tCommon("opensInNewTab")}</span>
    </Link>
  );
}
