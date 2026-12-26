"use client";

import { useId, type Ref } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Sparkles } from "lucide-react";
import { PolicySeverityBadge } from "@/components/feedback/policy-rules";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { policyText, postingPolicy } from "@/lib/posting-policy/posting-policy";
import { cn } from "@/lib/utils";
import { inPolicyOrder } from "../utils/ai-review";
import { PolicyLink } from "./policy-link";

// Every rule of the policy, by what breaking it leads to, the strictest first.
const groups = (["block", "must_fix", "advice"] as const).map((severity) => ({
  severity,
  rules: postingPolicy.rules.filter((rule) => rule.severity === severity),
}));

// The policy rules a rejection cites. The list scrolls inside the dialog, so the line above it always names
// what is chosen. `suggested` marks the rules the AI found broken; they can be unticked like any other.
export function RulePicker({
  value,
  suggested,
  onChange,
  disabled,
  error,
  ref,
}: {
  value: string[];
  suggested: string[];
  onChange: (ruleIds: string[]) => void;
  disabled?: boolean;
  error?: string;
  /** The first checkbox, where the focus goes when the choice is refused. */
  ref?: Ref<HTMLButtonElement>;
}) {
  const t = useTranslations("admin.moderation.dialog");
  const locale = useLocale();
  const id = useId();
  const toggle = (ruleId: string, checked: boolean) =>
    onChange(
      inPolicyOrder(
        checked ? [...value, ruleId] : value.filter((item) => item !== ruleId),
      ),
    );
  return (
    <fieldset
      disabled={disabled}
      aria-describedby={[`${id}-selected`, error ? `${id}-error` : ""]
        .filter(Boolean)
        .join(" ")}
      className="min-w-0 space-y-2"
    >
      <legend className="text-sm font-medium">
        {t("rulesLabel")}{" "}
        <span className="text-muted-foreground">{t("required")}</span>
      </legend>
      <p
        id={`${id}-selected`}
        className={cn(
          "text-xs leading-relaxed tabular-nums",
          value.length > 0
            ? "font-medium text-brand-primary-ink"
            : "text-muted-foreground",
        )}
      >
        {t("rulesSelected", { count: value.length, rules: value.join(", ") })}
      </p>
      <div
        className={cn(
          "max-h-44 overflow-y-auto overscroll-contain rounded-lg border sm:max-h-60",
          error && "border-destructive",
        )}
      >
        {groups.map(({ severity, rules }) => (
          <div
            key={severity}
            role="group"
            aria-labelledby={`${id}-${severity}`}
            className="not-last:border-b"
          >
            <p
              id={`${id}-${severity}`}
              className="sticky top-0 z-10 flex border-b bg-popover px-3 py-1.5"
            >
              <PolicySeverityBadge severity={severity} />
            </p>
            {rules.map((rule) => (
              <label
                key={rule.id}
                className="flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors duration-(--duration-quick) hover:bg-muted/60 has-disabled:cursor-not-allowed has-data-checked:bg-brand-primary/10 motion-reduce:transition-none"
              >
                <Checkbox
                  ref={rule === groups[0].rules[0] ? ref : undefined}
                  className="mt-0.5 scroll-mt-12"
                  checked={value.includes(rule.id)}
                  onCheckedChange={(checked) =>
                    toggle(rule.id, checked === true)
                  }
                />
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="font-semibold tabular-nums">
                      {rule.id}
                    </span>{" "}
                    {policyText(rule.title, locale)}
                  </span>{" "}
                  {suggested.includes(rule.id) && (
                    <Badge className="bg-brand-primary/10 text-brand-primary-ink">
                      <Sparkles aria-hidden />
                      {t("suggestedBadge")}
                    </Badge>
                  )}
                </span>
              </label>
            ))}
          </div>
        ))}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {suggested.length > 0 && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("rulesSuggested")}
        </p>
      )}
      <p className="text-xs">
        <PolicyLink />
      </p>
    </fieldset>
  );
}
