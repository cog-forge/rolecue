"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { routes } from "@/config/routes";
import { policyRuleAnchor } from "@/lib/posting-policy/posting-policy";
import { Notice } from "./notice";

// The Job Posting Policy, or one of its rules. It opens in a new tab so the posting draft stays as it is.
export function PolicyLink({
  ruleId,
  children,
}: {
  ruleId?: string;
  children: ReactNode;
}) {
  const t = useTranslations("common.labels");
  return (
    <Link
      href={
        ruleId
          ? `${routes.postingPolicy}#${policyRuleAnchor(ruleId)}`
          : routes.postingPolicy
      }
      target="_blank"
      rel="noopener"
      className="rounded-sm font-medium text-brand-primary-ink underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
      <span className="sr-only"> {t("opensInNewTab")}</span>
    </Link>
  );
}

// Excerpts of a JD that look like contact details, which rule JP-10 does not allow. It only warns: the check
// can be wrong and an Admin decides. `advice` says what to do where the warning is shown.
export function ContactWarning({
  excerpts,
  advice,
}: {
  excerpts: string[];
  advice: "chooseAgain" | "uploadAgain" | "locked";
}) {
  const t = useTranslations("recruiter.postings.inputWarnings.contact");
  if (excerpts.length === 0) return null;
  return (
    <Notice role="status" tone="warning" title={t("title")}>
      <p>
        {t.rich("intro", {
          rule: (chunks) => <PolicyLink ruleId="JP-10">{chunks}</PolicyLink>,
        })}
      </p>
      <ul className="list-disc space-y-1 pl-5 font-medium">
        {excerpts.map((excerpt, index) => (
          <li key={index}>{excerpt}</li>
        ))}
      </ul>
      <p>{t(advice)}</p>
      <p className="text-muted-foreground">{t("maybeWrong")}</p>
    </Notice>
  );
}
