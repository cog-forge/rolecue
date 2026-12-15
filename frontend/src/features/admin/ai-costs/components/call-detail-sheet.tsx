import { formatNumber } from "@/lib/i18n/formatters";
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

export function callStatus(call: CallItem) {
  switch (call.status) {
    case "succeeded":
      return call.cost_usd === null ? "Unpriced" : "Succeeded";
    case "missing_usage":
      return "Missing usage";
    case "sent":
      return "Usage not received";
    case "failed":
      return "Failed";
    case "unknown":
      return "Unknown cost";
    default:
      return call.status;
  }
}

export function CallStatusBadge({ call }: { call: CallItem }) {
  const label = callStatus(call);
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
        ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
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
  return (
    <Money
      usd={call.cost_usd}
      vnd={call.cost_vnd}
      currency={currency}
      unavailable={
        call.status === "succeeded" ? "No price" : "Cost not available"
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
          <SheetTitle>Provider call details</SheetTitle>
          <SheetDescription>
            Route, operation and billed meters for this attempt.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-5">
          {query.isPending && <CostLoading label="Loading provider call" />}
          {query.isError && (
            <CostError
              title="Couldn’t load provider call"
              retry={() => void query.refetch()}
            />
          )}
          {call && (
            <>
              <dl className="grid gap-3 sm:grid-cols-2">
                {[
                  ["Provider", call.provider],
                  ["Model / deployment", call.model],
                  ["Task", call.task],
                  ["Region", call.region || "—"],
                  ["Sent", utcTime(call.sent_at)],
                  [
                    "Finished",
                    call.finished_at ? utcTime(call.finished_at) : "—",
                  ],
                  ["Status", <CallStatusBadge key="status" call={call} />],
                  ["Reason", call.reason || "—"],
                  ["Operation ID", call.operation_id],
                  ["Provider request ID", call.provider_request_id || "—"],
                  ["Call ID", call.id],
                  [
                    "Recorded spend",
                    <CallCost key="cost" call={call} currency={currency} />,
                  ],
                  [
                    "Interview ID",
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
                    className="min-w-0 rounded-lg border bg-muted/20 p-3"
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
                <h3 className="font-semibold">Billed meters</h3>
                <CostTable
                  label="Billed meters"
                  headers={["Meter", "Quantity", "Rate (USD)", "Cost (USD)"]}
                  empty="No metered usage was recorded for this call."
                  rows={call.meters.map((meter, index) => ({
                    key: `${meter.meter}/${index}`,
                    cells: [
                      meter.meter,
                      meter.quantity,
                      meter.usd_per_unit === null ? (
                        "No price"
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
                        unavailable="No price"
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
