import { formatNumber } from "@/lib/i18n/formatters";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  HelpCircle,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { aiCosts } from "../api/ai-costs";
import { utcTime } from "../lib/dates";
import type { Currency } from "../lib/money";
import type { CallItem } from "../schemas/ai-costs-schema";
import { CostError, CostLoading, CostTable, Money } from "./cost-ui";

type CallDetailT = ReturnType<
  typeof useTranslations<"admin.aiCosts.callDetail">
>;

export function callStatus(call: CallItem, t?: CallDetailT) {
  switch (call.status) {
    case "succeeded":
      return call.cost_usd === null
        ? t
          ? t("status.unpriced")
          : "Unpriced"
        : t
          ? t("status.succeeded")
          : "Succeeded";
    case "missing_usage":
      return t ? t("status.missingUsage") : "Missing usage";
    case "sent":
      return t ? t("status.sent") : "Usage not received";
    case "failed":
      return t ? t("status.failed") : "Failed";
    case "unknown":
      return t ? t("status.unknown") : "Unknown cost";
    default:
      return call.status;
  }
}

export function CallStatusBadge({ call }: { call: CallItem }) {
  const t = useTranslations("admin.aiCosts.callDetail");
  const label = callStatus(call, t);
  const isSuccess = call.status === "succeeded" && call.cost_usd !== null;
  const isFailed = call.status === "failed";
  const isPending = call.status === "sent";
  const isWarning =
    (call.status === "succeeded" && call.cost_usd === null) ||
    call.status === "missing_usage";

  const Icon = isSuccess
    ? CheckCircle2
    : isFailed
      ? XCircle
      : isPending
        ? Clock
        : isWarning
          ? TriangleAlert
          : HelpCircle;

  const tone = isSuccess
    ? "bg-[var(--rolecue-status-on-bg)] text-[var(--rolecue-status-on-ink)]"
    : isFailed
      ? "bg-destructive/10 text-destructive"
      : isPending || isWarning
        ? "bg-tone-sun-soft text-tone-sun"
        : "bg-muted text-muted-foreground";

  return (
    <Badge
      variant="outline"
      className={cn(
        "inline-flex items-center gap-1 border-transparent text-xs font-medium whitespace-nowrap",
        tone,
      )}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      {label}
    </Badge>
  );
}

export function CallCost({
  call,
  currency,
}: {
  call: CallItem;
  currency: Currency;
}) {
  const t = useTranslations("admin.aiCosts.callDetail");
  return (
    <Money
      usd={call.cost_usd}
      vnd={call.cost_vnd}
      currency={currency}
      unavailable={
        call.status === "succeeded" ? t("noPrice") : t("costNotAvailable")
      }
    />
  );
}

export function CallDetailSheet({
  id,
  currency,
  onClose,
  restoreFocus,
}: {
  id: string | null;
  currency: Currency;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  const t = useTranslations("admin.aiCosts.callDetail");
  const query = useQuery({ ...aiCosts.call(id ?? ""), enabled: id !== null });
  const call = query.data;

  return (
    <Sheet
      open={id !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        <SheetHeader>
          <SheetTitle>{t("title")}</SheetTitle>
          <SheetDescription>{t("description")}</SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-5">
          {query.isPending && <CostLoading label={t("loading")} />}
          {query.isError && (
            <CostError
              title={t("loadError")}
              retry={() => void query.refetch()}
            />
          )}
          {call && (
            <>
              <dl className="grid gap-3 sm:grid-cols-2">
                {[
                  [t("fields.provider"), call.provider],
                  [t("fields.model"), call.model],
                  [t("fields.task"), call.task],
                  [t("fields.region"), call.region || "—"],
                  [t("fields.sent"), utcTime(call.sent_at)],
                  [
                    t("fields.finished"),
                    call.finished_at ? utcTime(call.finished_at) : "—",
                  ],
                  [
                    t("fields.status"),
                    <CallStatusBadge key="status" call={call} />,
                  ],
                  [t("fields.reason"), call.reason || "—"],
                  [t("fields.operationId"), call.operation_id],
                  [
                    t("fields.providerRequestId"),
                    call.provider_request_id || "—",
                  ],
                  [t("fields.callId"), call.id],
                  [
                    t("fields.recordedSpend"),
                    <CallCost key="cost" call={call} currency={currency} />,
                  ],
                  [
                    t("fields.interviewId"),
                    call.interview_id ? (
                      <Link
                        key="interview"
                        className="inline-flex min-h-11 items-center rounded-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        href={routes.admin.interview(call.interview_id)}
                      >
                        {call.interview_id}
                      </Link>
                    ) : (
                      "—"
                    ),
                  ],
                ].map(([label, value]) => (
                  <div
                    className="min-w-0 rounded-xl bg-muted p-3"
                    key={String(label)}
                  >
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="mt-1 text-sm font-medium [overflow-wrap:anywhere]">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              <section className="space-y-2">
                <h3 className="font-bold">{t("billedMeters")}</h3>
                <CostTable
                  label={t("billedMeters")}
                  headers={[
                    t("meterHeader"),
                    t("quantityHeader"),
                    t("rateHeader"),
                    t("costHeader"),
                  ]}
                  empty={t("metersEmpty")}
                  rows={call.meters.map((meter, index) => ({
                    key: `${meter.meter}/${index}`,
                    cells: [
                      meter.meter,
                      meter.quantity,
                      meter.usd_per_unit === null ? (
                        t("noPrice")
                      ) : (
                        <span key="rate">
                          <Money usd={meter.usd_per_unit} /> /{" "}
                          {meter.unit_size === null
                            ? "—"
                            : formatNumber(meter.unit_size, "en")}
                        </span>
                      ),
                      <Money
                        key="cost"
                        usd={meter.cost_usd}
                        unavailable={t("noPrice")}
                      />,
                    ],
                  }))}
                />
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
