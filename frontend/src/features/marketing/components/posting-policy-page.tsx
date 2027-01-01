import { useLocale, useTranslations } from "next-intl";
import { CircleCheck } from "lucide-react";
import { PolicySeverityBadge } from "@/components/feedback/policy-rules";
import {
  policyRuleAnchor,
  policyText,
  postingPolicy,
  type PolicyRule,
} from "@/lib/posting-policy/posting-policy";
import { HashTarget } from "./hash-target";
import {
  PolicyHeader,
  policySectionAsideClass,
  policySectionClass,
  policySectionTitleClass,
} from "./policy-layout";
import { PublicPageShell } from "./public-page-shell";

const reviewAnchor = "review";
// The rules by what breaking one leads to, the strictest first. Inside a level they keep the policy's order.
const levels = (["block", "must_fix", "advice"] as const).map((severity) => ({
  severity,
  anchor: `level-${severity.replace("_", "-")}`,
  rules: postingPolicy.rules.filter((rule) => rule.severity === severity),
}));
const steps = ["agree", "check", "decide", "result"] as const;

export function PostingPolicyPage() {
  return (
    <PublicPageShell activeKind="postingPolicy">
      <PostingPolicyContent />
    </PublicPageShell>
  );
}

export function PostingPolicyContent() {
  const t = useTranslations("public.postingPolicy");
  const tPages = useTranslations("public.pages");
  const tSeverity = useTranslations("common.postingPolicy.severity");
  return (
    <div className="mx-auto max-w-7xl px-5 sm:px-8">
      <HashTarget />
      <PolicyHeader
        name={tPages("postingPolicy")}
        title={t("title")}
        intro={t("intro")}
        version={postingPolicy.version}
        effectiveDate={postingPolicy.effective_date}
        links={[
          ...levels.map(({ severity, anchor, rules }) => ({
            anchor,
            text: t("levelLink", {
              level: tSeverity(severity),
              count: rules.length,
            }),
          })),
          { anchor: reviewAnchor, text: t("reviewTitle") },
        ]}
      />

      {levels.map(({ severity, anchor, rules }) => (
        <section
          key={severity}
          aria-labelledby={anchor}
          className={policySectionClass}
        >
          <div className={policySectionAsideClass}>
            <h2 id={anchor} className={policySectionTitleClass}>
              {tSeverity(severity)}
            </h2>
            <p className="mt-4 max-w-sm text-base leading-7 text-(--rolecue-ink-muted)">
              {t(`levels.${severity}`)}
            </p>
          </div>
          <ul>
            {rules.map((rule) => (
              <li
                key={rule.id}
                className="border-t border-(--rolecue-border) py-3"
              >
                <Rule rule={rule} />
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section aria-labelledby={reviewAnchor} className={policySectionClass}>
        <div className={policySectionAsideClass}>
          <h2 id={reviewAnchor} className={policySectionTitleClass}>
            {t("reviewTitle")}
          </h2>
        </div>
        <ol>
          {steps.map((step, index) => (
            <li
              key={step}
              className="grid gap-2 border-t border-(--rolecue-border) py-7 sm:grid-cols-[3rem_1fr] sm:gap-5"
            >
              <span
                aria-hidden
                className="text-sm leading-7 font-semibold text-(--rolecue-brand-blue) tabular-nums"
              >
                {index + 1}
              </span>
              <div>
                <h3 className="text-xl font-semibold tracking-tight text-(--rolecue-ink)">
                  {t(`steps.${step}Title`)}
                </h3>
                <p className="mt-2 max-w-2xl text-base leading-7 text-(--rolecue-ink-muted)">
                  {t(`steps.${step}Body`)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

// A link from a rejection notice or the review screen lands here, so the rule it names is tinted.
function Rule({ rule }: { rule: PolicyRule }) {
  const t = useTranslations("public.postingPolicy");
  const locale = useLocale();
  const anchor = policyRuleAnchor(rule.id);
  return (
    <article
      id={anchor}
      aria-labelledby={`${anchor}-title`}
      className="-mx-4 grid gap-3 rounded-xl px-4 py-4 target:bg-brand-primary/10 target:ring-2 target:ring-brand-primary/40 sm:grid-cols-[6rem_1fr] sm:gap-5"
    >
      <div className="flex items-center gap-3 sm:flex-col sm:items-start sm:gap-2">
        <span className="text-sm leading-7 font-semibold text-(--rolecue-brand-blue) tabular-nums">
          {rule.id}
        </span>
        <PolicySeverityBadge severity={rule.severity} />
      </div>
      <div className="min-w-0">
        <h3
          id={`${anchor}-title`}
          className="text-xl font-semibold tracking-tight text-(--rolecue-ink)"
        >
          {policyText(rule.title, locale)}
        </h3>
        <p className="mt-2 max-w-2xl text-base leading-7 text-(--rolecue-ink-muted)">
          {policyText(rule.body, locale)}
        </p>
        {rule.exception && (
          <div className="mt-4 flex max-w-2xl items-start gap-3 rounded-lg border border-(--rolecue-border) bg-(--rolecue-surface) p-4 text-base leading-7 text-(--rolecue-ink-muted)">
            <CircleCheck
              aria-hidden
              className="mt-1.5 size-4 shrink-0 text-tone-mint"
            />
            <p>
              <strong className="font-semibold text-(--rolecue-ink)">
                {t("allowed")}
              </strong>{" "}
              {policyText(rule.exception, locale)}
            </p>
          </div>
        )}
      </div>
    </article>
  );
}
