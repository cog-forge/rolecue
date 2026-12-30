import { formatNumber } from "@/lib/i18n/formatters";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import { SectionHeading } from "@/components/ui/section-heading";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/error-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { dateTick, utcTime } from "../lib/dates";
import { formatUsd } from "../lib/money";
import type { Summary } from "../schemas/ai-costs-schema";

export function Money({
  usd,
  unavailable,
}: {
  usd: string | null;
  unavailable?: string;
}) {
  const t = useTranslations("admin.aiCosts.costUi");
  if (usd === null)
    return (
      <span className="text-muted-foreground">
        {unavailable ?? t("unavailable")}
      </span>
    );
  return (
    <span className="inline-flex max-w-full flex-wrap items-baseline gap-x-2 gap-y-1 tabular-nums">
      <span className="break-all" title={`${usd} USD`}>
        {formatUsd(usd)}
      </span>
    </span>
  );
}

export function CostLoading({
  label,
  className = "h-32",
}: {
  label: string;
  className?: string;
}) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <Skeleton
        aria-hidden="true"
        className={`motion-reduce:animate-none ${className}`}
      />
    </div>
  );
}

export function CostError({
  title,
  retry,
}: {
  title: string;
  retry: () => void;
}) {
  return <ErrorState title={title} variant="compact" onRetry={retry} />;
}

export function CostTable({
  label,
  headers,
  rows,
  empty,
  emptyAction,
  scrollRows = false,
}: {
  label: string;
  headers: string[];
  rows: { key: string; cells: ReactNode[] }[];
  empty?: string;
  emptyAction?: ReactNode;
  scrollRows?: boolean;
}) {
  const t = useTranslations("admin.aiCosts.costUi");
  if (!rows.length)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-4">
        <p className="text-sm text-muted-foreground">
          {empty ?? t("emptyRecords")}
        </p>
        {emptyAction}
      </div>
    );
  return (
    <div
      role="region"
      aria-label={t("tableScrollAria", { label })}
      tabIndex={0}
      className={`overflow-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&>[data-slot=table-container]]:overflow-visible ${scrollRows ? "max-h-96" : ""}`}
    >
      <Table aria-label={label}>
        <TableHeader
          className={scrollRows ? "sticky top-0 z-10 bg-card" : undefined}
        >
          <TableRow>
            {headers.map((header) => (
              <TableHead key={header} scope="col">
                {header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ key, cells }) => (
            <TableRow key={key}>
              {cells.map((cell, index) => (
                <TableCell
                  key={index}
                  className="max-w-72 whitespace-normal [overflow-wrap:anywhere] first:min-w-28"
                >
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function DataStatus({ summary }: { summary: Summary }) {
  const t = useTranslations("admin.aiCosts.costUi");
  const { counts } = summary;
  const figures = [
    [t("pending"), counts.pending],
    [t("unknownCost"), counts.unknown],
    [t("missingUsage"), counts.missing_usage],
    [t("unpriced"), counts.unpriced],
  ] as const;
  const incomplete = figures.some(([, count]) => count > 0);
  return (
    <section
      aria-label={t("dataCompleteness")}
      className="space-y-3 rounded-2xl bg-card shadow-card ring-1 ring-border/70 px-4 py-4 sm:px-5"
    >
      <SectionHeading
        icon={ShieldCheck}
        title={t("dataCompleteness")}
        hint={t("updatedAt", { time: utcTime(summary.generated_at) })}
        hintLabel={t("updatedHintLabel")}
      />
      {incomplete && (
        <p className="flex items-center gap-1.5 text-sm font-medium text-tone-sun">
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
          {t("partialData")}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-2 sm:grid-cols-4">
        {figures.map(([label, count]) => (
          <div key={label} className="space-y-0.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">
              {formatNumber(count, "en")}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Comparison({ summary }: { summary: Summary }) {
  const t = useTranslations("admin.aiCosts.costUi");
  const previous = summary.previous;
  return (
    <p className="text-xs text-muted-foreground">
      {previous.has_data ? (
        <>
          <Money usd={previous.total_usd} /> {t("previousPeriod")}{" "}
          <span
            title={t("previousRangeTitle", {
              from: utcTime(previous.from),
              to: utcTime(previous.to),
            })}
          >
            {t("previousRangeShort", {
              from: dateTick(previous.from),
              to: dateTick(previous.to),
            })}
          </span>
        </>
      ) : (
        t("previousIncomplete")
      )}
    </p>
  );
}
