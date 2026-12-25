"use client";

import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { setupHref } from "@/features/interview-setup/lib/setup-params";
import { isCustomTarget, isKnownTarget } from "../lib/targets";
import type { RoleProfile } from "../schemas/role-profile-schema";
import {
  proficiencyLabel,
  requirementLabel,
  seniorityLabel,
} from "../lib/labels";

// embedded: the Role Profile page already shows the title, seniority and the next actions in its header.
export function RoleReviewSummary({
  profile,
  embedded = false,
}: {
  profile: RoleProfile;
  embedded?: boolean;
}) {
  const t = useTranslations("candidate.roleProfiles.summary");
  const labels = useTranslations("candidate.roleProfiles.labels");
  return (
    <div className="space-y-4">
      {!embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="min-w-0 text-2xl font-bold [overflow-wrap:anywhere]">
            {profile.title}
          </h2>
          {profile.seniorityLevel && (
            <Badge variant="secondary" className="h-7 px-3 text-sm">
              {seniorityLabel(labels, profile.seniorityLevel)}
            </Badge>
          )}
        </div>
      )}
      <section className="rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-6">
        <div className="border-b pb-4">
          <h2 className="flex flex-wrap items-center gap-2 text-xl leading-tight font-bold">
            {t("requirementsTitle")}
            <span className="min-w-6 rounded-full bg-brand-secondary px-2 py-0.5 text-center text-xs font-semibold text-brand-secondary-foreground tabular-nums">
              {profile.requirements.length}
            </span>
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("requirementsHelp")}
          </p>
        </div>
        <ul className="gap-x-8 md:grid md:grid-cols-2">
          {profile.requirements.map((item, index) => {
            const customTarget = isCustomTarget(item);
            return (
              <li
                key={`${item.kind}-${item.name}`}
                className="min-w-0 border-b py-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="min-w-0 text-base font-medium break-words">
                    {item.name}
                  </p>
                  <Badge
                    variant="secondary"
                    aria-label={t("proficiencyLabel", { name: item.name })}
                    className="h-7 px-3 text-sm"
                  >
                    {isKnownTarget(item.target)
                      ? proficiencyLabel(labels, item.target)
                      : customTarget
                        ? labels("savedTarget")
                        : proficiencyLabel(labels, "Unspecified")}
                  </Badge>
                </div>
                {customTarget && (
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {item.target}
                  </p>
                )}
                <p className="mt-2 text-xs text-muted-foreground">
                  {requirementLabel(labels, item)}
                </p>
                {item.evidenceText && (
                  <Accordion type="single" collapsible className="mt-1">
                    <AccordionItem value="source">
                      <AccordionTrigger
                        aria-label={t("sourceLabel", { number: index + 1 })}
                        className="min-h-11 items-center text-xs font-normal text-muted-foreground"
                      >
                        {t("fromJd")}
                      </AccordionTrigger>
                      <AccordionContent>
                        <blockquote className="rounded-lg bg-muted px-3 py-2 leading-relaxed text-muted-foreground">
                          “{item.evidenceText}”
                        </blockquote>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {profile.refinementNote && (
        <div className="space-y-2 rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-6">
          <h2 className="text-xl leading-tight font-bold">{t("noteTitle")}</h2>
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">
            {profile.refinementNote}
          </p>
        </div>
      )}
      {!embedded && (
        <div className="flex flex-wrap items-center justify-between gap-5 border-t pt-6">
          <div className="flex items-start gap-3">
            <span
              className="t-success-check mt-1 shrink-0 text-workspace-accent"
              data-state="in"
              aria-hidden="true"
            >
              <Check className="size-5" />
            </span>
            <div>
              <h2 className="font-bold">{t("savedTitle")}</h2>
              <p role="status" className="mt-1 text-sm text-muted-foreground">
                {t("savedStatus")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              asChild
              variant="outline"
              className="h-auto min-h-11 py-2 whitespace-normal"
            >
              <Link href={routes.roleProfiles.root}>{t("later")}</Link>
            </Button>
            <Button asChild className="h-auto min-h-11 py-2 whitespace-normal">
              <Link
                href={setupHref(routes.interviews.new.interviewer, {
                  roleProfileId: profile.id,
                })}
              >
                {t("continue")} <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
