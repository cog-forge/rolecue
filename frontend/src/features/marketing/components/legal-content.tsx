"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { legal } from "@/config/legal";
import { routes } from "@/config/routes";
import { usePriceCopyValues } from "@/lib/pricing/use-public-prices";
import { cn } from "@/lib/utils";
import { HashTarget } from "./hash-target";
import {
  PolicyHeader,
  policyLinkClass,
  policySectionAsideClass,
  policySectionClass,
  policySectionTitleClass,
} from "./policy-layout";

export type LegalKind = "terms" | "privacy";

// Each section and its statements, in reading order.
const sections = {
  terms: [
    ["about", ["capstone", "tools", "notBroker"]],
    ["account", ["truthful", "control"]],
    ["interview", ["ai", "scores", "practice", "recruitment", "decision"]],
    ["recruiter", ["policy", "candidateData", "responsibility"]],
    ["coins", ["use", "prices", "topUp", "unused", "spent", "deletion"]],
    ["avatar", ["inside", "rights", "review"]],
    ["prohibited", ["identity", "cheating", "data", "system"]],
    ["violations", ["actions", "posting", "lock"]],
  ],
  privacy: [
    ["stored", ["account", "candidate", "recruiter", "interview", "other"]],
    ["access", ["recruiter", "log", "admin", "hidden"]],
    ["ai", ["never", "review", "fallback"]],
    ["processors", ["avaturn", "payos", "resend", "aws", "abroad"]],
    ["retention", ["recording", "rest"]],
    ["rights", ["export", "deletion", "recruiter", "recording"]],
  ],
} as const;

// What each AI task receives and who runs it (docs/compliance/llm-processors.md).
const aiTasks = [
  "content",
  "draftCheck",
  "postingReview",
  "followUp",
  "closing",
  "grading",
  "advice",
  "video",
  "speech",
] as const;

export function LegalContent({
  kind,
  supportEmail,
}: {
  kind: LegalKind;
  /** While it is missing, the page points to the support address in the account emails. */
  supportEmail?: string;
}) {
  const t = useTranslations("public");
  const values = usePriceCopyValues();
  const link = (href: string) =>
    function PolicyLink(chunks: React.ReactNode) {
      return (
        <Link href={href} className={cn(policyLinkClass, "font-medium")}>
          {chunks}
        </Link>
      );
    };
  const rich = {
    ...values,
    policy: link(routes.postingPolicy),
    privacy: link(routes.privacy),
    settings: link(routes.settings),
    pricing: link(routes.pricing),
    strong: (chunks: React.ReactNode) => (
      <strong className="font-semibold text-(--rolecue-ink)">{chunks}</strong>
    ),
  };
  // The keys come from the table above; the page test renders every one of them in both languages.
  const text = (key: string) =>
    t.rich(`${kind}.${key}` as "terms.about.capstone", rich);
  const title = (id: string) => t(`${kind}.${id}.title` as "terms.about.title");
  const ids = sections[kind].map(([id]) => id);

  return (
    <div className="mx-auto max-w-7xl px-5 sm:px-8">
      <HashTarget />
      <PolicyHeader
        name={t(`pages.${kind}`)}
        title={t(`pages.${kind}Title`)}
        intro={t(`pages.${kind}Intro`)}
        version={legal.version}
        effectiveDate={legal.effectiveDate}
        links={[
          ...ids.map((id) => ({ anchor: id, text: title(id) })),
          { anchor: "contact", text: t("policy.contactTitle") },
        ]}
      />
      {sections[kind].map(([id, items]) => (
        <LegalSection key={id} id={id} title={title(id)}>
          <ul>
            {items.map((item) => (
              <Statement key={item}>{text(`${id}.${item}`)}</Statement>
            ))}
          </ul>
          {id === "ai" && (
            <ul className="mt-8 grid gap-4 sm:grid-cols-2">
              {aiTasks.map((task) => (
                <li
                  key={task}
                  className="rounded-xl border border-(--rolecue-border) bg-(--rolecue-surface) p-5"
                >
                  <h3 className="text-base font-semibold text-(--rolecue-ink)">
                    {t(`privacy.aiTasks.${task}.title`)}
                  </h3>
                  <dl className="mt-3 grid gap-3 text-base leading-7">
                    {(["data", "processor"] as const).map((row) => (
                      <div key={row}>
                        <dt className="text-sm text-(--rolecue-ink-muted)">
                          {t(`privacy.aiTasks.${row}`)}
                        </dt>
                        <dd className="text-(--rolecue-ink)">
                          {t(`privacy.aiTasks.${task}.${row}`)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </LegalSection>
      ))}
      <LegalSection id="contact" title={t("policy.contactTitle")}>
        <ul>
          <Statement>
            {supportEmail
              ? t.rich("policy.contactEmail", {
                  email: () => (
                    <a
                      href={`mailto:${supportEmail}`}
                      className={cn(policyLinkClass, "font-medium break-all")}
                    >
                      {supportEmail}
                    </a>
                  ),
                })
              : t("policy.contactMissing")}
          </Statement>
          <Statement>{t("policy.changes")}</Statement>
        </ul>
      </LegalSection>
    </div>
  );
}

function LegalSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={policySectionClass}>
      <div className={policySectionAsideClass}>
        <h2 id={id} className={policySectionTitleClass}>
          {title}
        </h2>
      </div>
      <div>{children}</div>
    </section>
  );
}

function Statement({ children }: { children: React.ReactNode }) {
  return (
    <li className="max-w-2xl border-t border-(--rolecue-border) py-5 text-base leading-7 text-(--rolecue-ink-muted)">
      {children}
    </li>
  );
}
