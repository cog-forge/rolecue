import { useId } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Ban, ExternalLink, Lightbulb, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { routes } from "@/config/routes";
import {
  findPolicyRule,
  policyRuleAnchor,
  policyText,
  type PolicySeverity,
} from "@/lib/posting-policy/posting-policy";
import { cn } from "@/lib/utils";

const severityStyle: Record<
  PolicySeverity,
  { icon: typeof Ban; className: string }
> = {
  block: {
    icon: Ban,
    className: "bg-destructive/10 text-destructive dark:bg-destructive/20",
  },
  must_fix: {
    icon: Wrench,
    className: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  advice: {
    icon: Lightbulb,
    className: "bg-brand-primary/10 text-brand-primary-ink",
  },
};

/** What breaking a rule leads to, in one word: the icon and the text carry it, not the colour alone. */
export function PolicySeverityBadge({
  severity,
  className,
}: {
  severity: PolicySeverity;
  className?: string;
}) {
  const t = useTranslations("common.postingPolicy.severity");
  const { icon: Icon, className: tone } = severityStyle[severity];
  return (
    <Badge className={cn(tone, className)}>
      <Icon aria-hidden />
      {t(severity)}
    </Badge>
  );
}

/**
 * The Job Posting Policy rules a decision cites. Each one links to its text on the public policy page. A
 * rule this build does not know (a newer policy) shows its ID alone, and an empty list shows nothing.
 */
export function PolicyRules({
  ruleIds,
  label,
  className,
}: {
  ruleIds: string[];
  label?: string;
  className?: string;
}) {
  const t = useTranslations("common.labels");
  const locale = useLocale();
  const labelId = useId();
  if (ruleIds.length === 0) return null;
  return (
    <div className={cn("space-y-1.5 text-sm", className)}>
      {label && (
        <p id={labelId} className="font-semibold text-foreground">
          {label}
        </p>
      )}
      <ul
        aria-labelledby={label ? labelId : undefined}
        className="divide-y rounded-lg border bg-background/80"
      >
        {ruleIds.map((id) => {
          const rule = findPolicyRule(id);
          return (
            <li key={id} className="flex items-start gap-3 px-3.5 py-2.5">
              <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs leading-5 font-semibold whitespace-nowrap text-foreground tabular-nums">
                {id}
              </span>
              {rule && (
                <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                  <Link
                    href={`${routes.postingPolicy}#${policyRuleAnchor(id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block rounded-sm py-0.5 font-medium text-brand-primary-ink underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {policyText(rule.title, locale)}
                    <ExternalLink
                      className="ml-1.5 inline size-3.5 align-[-0.125em]"
                      aria-hidden
                    />{" "}
                    <span className="sr-only">{t("opensInNewTab")}</span>
                  </Link>
                  <p className="leading-relaxed text-muted-foreground">
                    {policyText(rule.body, locale)}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
