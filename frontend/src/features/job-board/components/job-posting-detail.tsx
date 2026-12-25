"use client";
import { usePlaceName } from "@/features/locations/places";
import { ArrowButton } from "@/components/ui/arrow-button";
import { ErrorState } from "@/components/ui/error-state";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CircleCheck,
  Clock,
  ExternalLink,
  MapPin,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { ApplyDialog } from "@/features/candidate/applications/components/apply-dialog";
import { HiringSteps } from "@/features/candidate/applications/components/hiring-steps";
import { applicationHref } from "@/features/candidate/applications/utils/application-links";
import { isHttpsProfileUrl } from "@/features/profile/schemas/profile-schema";
import { cn } from "@/lib/utils";
import { getJobBoardPosting, jobBoardKeys } from "../api/job-board";
import type {
  BoardPostingDetail,
  BoardRequirement,
} from "../schemas/job-board-schema";
import { apiStatus, isAccessDenied } from "../utils/api-error";
import {
  fullDate,
  levelText,
  publicationText,
  salaryText,
  targetLabel,
} from "../utils/format";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useEmploymentType } from "@/lib/i18n/employment-type";

// Only a website the profile rules accept (https, a host, no credentials) becomes a link.
function safeWebsite(value: string | null) {
  return value && isHttpsProfileUrl(value) ? new URL(value) : null;
}

// How many skills show before "Show all"; a long JD is clamped until the Candidate expands it.
const SKILLS_SHOWN = 10;
const LONG_JD_CHARACTERS = 800;
const LONG_JD_LINES = 14;

type Variant = "page" | "panel";

// One open posting. The page variant is the /jobs/[id] route (and the mobile view); the panel
// variant sits beside the board list on wide screens, so it has no back link and an h2 title.
export function JobPostingDetail({
  id,
  backQuery = "",
  variant = "page",
}: {
  id: string;
  backQuery?: string;
  variant?: Variant;
}) {
  const t = useTranslations("candidate.jobBoard.detail");
  const user = useSessionUser();
  const cache = useQueryClient();
  // Go rejects an ID that is not a UUID, so a mistyped link is not sent at all.
  const validId = z.uuid().safeParse(id).success;
  const query = useQuery({
    queryKey: jobBoardKeys.detail(user.id, id),
    queryFn: ({ signal }) => getJobBoardPosting(id, signal),
    enabled: validId,
    // "Already applied" and intake can change at any time, so always ask again.
    refetchOnMount: "always",
    retry: false,
  });
  const denied = isAccessDenied(query.error);
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);
  // Go answers the same 404 for a posting that is missing, not open or closed to intake.
  const unavailable = apiStatus(query.error) === 404;
  const backHref = `${routes.jobs}${backQuery ? `?${backQuery}` : ""}`;
  const Heading = variant === "page" ? "h1" : "h2";
  const page = variant === "page";

  const content = !validId ? (
    <ErrorState
      heading={<Heading>{t("invalidTitle")}</Heading>}
      description={t("invalidText")}
    >
      {page && (
        <Button
          asChild
          variant="outline"
          className="h-auto min-h-11 py-2 whitespace-normal"
        >
          <Link href={backHref}>{t("browse")}</Link>
        </Button>
      )}
    </ErrorState>
  ) : query.isPending ? (
    <div role="status" className="space-y-4">
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-5 w-1/2" />
      <Skeleton className="h-11 w-48 rounded-2xl" />
      <div className="@container">
        <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      </div>
      <Skeleton className="h-64 rounded-xl" />
      <span className="sr-only">{t("loading")}</span>
    </div>
  ) : denied ? (
    <ErrorState
      heading={<Heading>{t("deniedTitle")}</Heading>}
      description={t("accessChecking")}
    />
  ) : unavailable ? (
    <ErrorState
      heading={<Heading>{t("unavailableTitle")}</Heading>}
      description={t("unavailableText")}
    >
      {page && (
        <Button
          asChild
          variant="outline"
          className="h-auto min-h-11 py-2 whitespace-normal"
        >
          <Link href={backHref}>{t("browse")}</Link>
        </Button>
      )}
    </ErrorState>
  ) : query.isError ? (
    <ErrorState
      heading={<Heading>{t("errorTitle")}</Heading>}
      description={t("errorText")}
      onRetry={() => void query.refetch()}
      retryLabel={t("retry")}
      isRetrying={query.isFetching}
    />
  ) : (
    <PostingContent
      posting={query.data}
      canApply={user.role === "candidate"}
      variant={variant}
    />
  );

  if (!page) return content;
  return (
    <section className="mx-auto w-full max-w-4xl space-y-6">
      <Link
        href={backHref}
        className="group -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeft
          className="size-4 transition-transform duration-150 group-hover:-translate-x-0.5 motion-reduce:transition-none"
          aria-hidden
        />
        {t("back")}
      </Link>
      {content}
    </section>
  );
}

function PostingContent({
  posting,
  canApply,
  variant,
}: {
  posting: BoardPostingDetail;
  canApply: boolean;
  variant: Variant;
}) {
  const employmentType = useEmploymentType();
  const placeName = usePlaceName();
  const t = useTranslations("candidate.jobBoard");
  const fmt = useFormatters();
  const [applying, setApplying] = useState(false);
  const website = safeWebsite(posting.company_website);
  const salary = salaryText(posting, fmt, t);
  const Heading = variant === "page" ? "h1" : "h2";
  const Section = variant === "page" ? "h2" : "h3";
  const facts: { label: string; value: string }[] = [
    {
      label: t("detail.facts.level"),
      value: levelText(posting.seniority_level, t),
    },
    ...(posting.employment_type
      ? [
          {
            label: t("detail.facts.employmentType"),
            value: employmentType(posting.employment_type),
          },
        ]
      : []),
    ...(salary ? [{ label: t("detail.facts.salary"), value: salary }] : []),
    ...(posting.interview_duration
      ? [
          {
            label: t("detail.facts.interviewLength"),
            value: t("detail.facts.minutes", {
              count: posting.interview_duration,
            }),
          },
        ]
      : []),
  ];

  return (
    <article className="space-y-7 duration-300 animate-in fade-in motion-reduce:animate-none">
      <header className="space-y-4">
        <div className="space-y-2">
          <Heading
            className={cn(
              "font-semibold tracking-tight text-balance [overflow-wrap:anywhere]",
              variant === "page"
                ? "text-2xl sm:text-[1.75rem] sm:leading-tight"
                : "text-xl sm:text-2xl",
            )}
          >
            {posting.title}
          </Heading>
          <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
            {website ? (
              <a
                href={website.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-sm font-medium text-foreground underline-offset-4 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-0"
              >
                <Building2 className="size-4 shrink-0" aria-hidden />
                {/* Without a company name, the website's host still says whose posting it is. */}
                {posting.company_name ?? website.hostname}
                <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                <span className="sr-only">{t("detail.newTab")}</span>
              </a>
            ) : (
              posting.company_name && (
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground [overflow-wrap:anywhere]">
                  <Building2 className="size-4 shrink-0" aria-hidden />
                  {posting.company_name}
                </span>
              )
            )}
            {posting.location && (
              <span className="inline-flex items-center gap-1.5 [overflow-wrap:anywhere]">
                <MapPin className="size-4 shrink-0" aria-hidden />
                {placeName(posting.location)}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-4 shrink-0" aria-hidden />
              <time
                dateTime={posting.published_at ?? posting.created_at}
                title={fullDate(
                  posting.published_at ?? posting.created_at,
                  fmt,
                )}
              >
                {publicationText(posting, fmt, t)}
              </time>
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {canApply &&
            (posting.already_applied ? (
              <Button
                asChild
                variant="outline"
                className="h-auto min-h-11 border-(--rolecue-status-on-ink)/25 bg-(--rolecue-status-on-bg) py-2 text-(--rolecue-status-on-ink) whitespace-normal hover:bg-(--rolecue-status-on-bg)/85 hover:text-(--rolecue-status-on-ink)"
              >
                <Link
                  href={
                    posting.application_id
                      ? applicationHref(posting.application_id)
                      : routes.applications
                  }
                >
                  <CircleCheck aria-hidden className="size-4 shrink-0" />
                  {t("detail.applied")}
                </Link>
              </Button>
            ) : (
              <ArrowButton
                className="px-6"
                onClick={() => setApplying(true)}
                label={t("detail.apply")}
              />
            ))}
          {variant === "panel" && (
            <Link
              href={routes.job(posting.id)}
              className="inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-medium text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {t("detail.openPage")}
              <ArrowUpRight className="size-4" aria-hidden />
            </Link>
          )}
        </div>
        {canApply && posting.already_applied && (
          <p role="status" className="text-sm text-muted-foreground">
            {t("detail.alreadyApplied")}
          </p>
        )}
      </header>

      {/* Sized by the panel, not the screen: four narrow tiles would break a salary in the middle of a number. */}
      <div className="@container">
        <dl className="grid grid-cols-2 gap-3 text-sm @2xl:grid-cols-4">
          {facts.map((fact) => (
            <div
              key={fact.label}
              className="space-y-1 rounded-xl border bg-card p-3.5"
            >
              <dt className="text-xs text-muted-foreground">{fact.label}</dt>
              <dd className="font-medium tabular-nums [overflow-wrap:anywhere]">
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <section className="space-y-3">
        <Section className="text-base font-semibold">
          {t("detail.skillsHeading")}
        </Section>
        {posting.requirements.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("detail.noSkills")}
          </p>
        ) : (
          <Skills requirements={posting.requirements} />
        )}
      </section>

      <section className="space-y-3">
        <Section className="text-base font-semibold">
          {t("detail.howHiring")}
        </Section>
        <HiringSteps />
      </section>

      <section className="space-y-3">
        <Section className="text-base font-semibold">
          {t("detail.description")}
        </Section>
        <JobDescription text={posting.raw_text} />
      </section>

      {/* Kept mounted while open: the "applied" refetch must not take the success step away. */}
      {canApply && (!posting.already_applied || applying) && (
        <ApplyDialog
          posting={posting}
          open={applying}
          onOpenChange={setApplying}
        />
      )}
    </article>
  );
}

// Required skills come first; past SKILLS_SHOWN the rest wait behind "Show all".
export function Skills({ requirements }: { requirements: BoardRequirement[] }) {
  const t = useTranslations("candidate.jobBoard");
  const fmt = useFormatters();
  const [expanded, setExpanded] = useState(false);
  const ordered = [
    ...requirements.filter((r) => r.type === "required"),
    ...requirements.filter((r) => r.type === "preferred"),
  ];
  const shown = expanded ? ordered : ordered.slice(0, SKILLS_SHOWN);
  const groups = [
    {
      id: "required",
      title: t("detail.required"),
      items: shown.filter((r) => r.type === "required"),
    },
    {
      id: "preferred",
      title: t("detail.niceToHave"),
      items: shown.filter((r) => r.type === "preferred"),
    },
  ];
  return (
    <div className="space-y-4">
      {groups.map(
        (group) =>
          group.items.length > 0 && (
            <div key={group.id} className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                {group.title}
              </p>
              <ul aria-label={group.title} className="flex flex-wrap gap-2">
                {group.items.map((item, i) => (
                  <li
                    key={`${item.name}-${i}`}
                    title={targetLabel(item.target, t)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-sm [overflow-wrap:anywhere]",
                      item.type === "preferred"
                        ? "border-dashed border-border bg-muted/30 text-muted-foreground"
                        : "border-brand-primary/20 bg-brand-secondary/60 font-medium text-brand-secondary-foreground",
                    )}
                  >
                    {item.name}
                  </li>
                ))}
              </ul>
            </div>
          ),
      )}
      {ordered.length > SKILLS_SHOWN && (
        <Button
          type="button"
          variant="ghost"
          className="h-auto min-h-11 py-2 whitespace-normal px-2"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded
            ? t("detail.showFewer")
            : t("detail.showAll", { count: fmt.number(ordered.length) })}
        </Button>
      )}
    </div>
  );
}

export function JobDescription({ text }: { text: string }) {
  const t = useTranslations("candidate.jobBoard.detail");
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  if (!text.trim())
    return (
      <p className="text-sm text-muted-foreground">{t("noDescription")}</p>
    );
  const long =
    text.length > LONG_JD_CHARACTERS || text.split("\n").length > LONG_JD_LINES;
  const clamped = long && !expanded;
  return (
    <div className="space-y-2">
      {/* Recruiter text is untrusted: render it as text, never as HTML. */}
      <p
        id={id}
        className={cn(
          "max-w-[68ch] text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]",
          clamped &&
            "max-h-72 overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]",
        )}
      >
        {text}
      </p>
      {long && (
        <Button
          type="button"
          variant="ghost"
          className="h-auto min-h-11 py-2 whitespace-normal px-2"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? t("showLess") : t("showFull")}
        </Button>
      )}
    </div>
  );
}
