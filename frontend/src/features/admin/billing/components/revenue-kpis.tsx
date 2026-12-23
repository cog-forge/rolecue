import { useTranslations } from "next-intl";
import {
  CreditCard,
  Percent,
  Receipt,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { ComparisonKind } from "../lib/compare";
import { formatCoinAmount, formatVND } from "../lib/format";
import type { RevenueReport } from "../schemas/billing-schema";
import { ComparisonDelta } from "./comparison-delta";
import { SwapValue } from "./swap-value";
import { useFormatters } from "@/lib/i18n/use-formatters";

type Figure = {
  label: string;
  value: string;
  current: number;
  previous: number;
  kind: ComparisonKind;
  note?: string;
};
// A hue and icon per panel, so the four figures are told apart at a glance (Grafana-style stat panels).
const PANEL: { icon: LucideIcon; bar: string; chip: string }[] = [
  {
    icon: CreditCard,
    bar: "border-t-emerald-500",
    chip: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  }, // gate-ignore: semantic metric hue (UI-RULES §1b)
  {
    icon: Users,
    bar: "border-t-sky-500",
    chip: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  }, // gate-ignore: semantic metric hue (UI-RULES §1b)
  {
    icon: Receipt,
    bar: "border-t-violet-500",
    chip: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  }, // gate-ignore: semantic metric hue (UI-RULES §1b)
  {
    icon: Percent,
    bar: "border-t-amber-500",
    chip: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  }, // gate-ignore: semantic metric hue (UI-RULES §1b)
];

export function RevenueKpis({
  report,
  comparisonRange,
}: {
  report: RevenueReport;
  comparisonRange: string;
}) {
  const fmt = useFormatters();
  const t = useTranslations("admin.billing.revenue.kpis");
  const count = (value: number) => formatCoinAmount(value, fmt.locale);
  const { current: now, comparison: before } = report;
  const returning = Math.max(0, now.paying_users - now.new_payers);
  const figures: Figure[] = [
    {
      label: t("revenue"),
      value: formatVND(now.revenue_vnd),
      current: now.revenue_vnd,
      previous: before.revenue_vnd,
      kind: "money",
      note: t("revenueNote", { count: count(now.successful_topups) }),
    },
    {
      label: t("payingUsers"),
      value: count(now.paying_users),
      current: now.paying_users,
      previous: before.paying_users,
      kind: "count",
      note: t("payingUsersNote", {
        newPayers: count(now.new_payers),
        returning: count(returning),
      }),
    },
    {
      label: t("averageOrder"),
      value: formatVND(now.average_order_vnd),
      current: now.average_order_vnd,
      previous: before.average_order_vnd,
      kind: "money",
    },
    {
      label: t("paymentSuccess"),
      value: fmt.percent(now.payment_success_rate),
      current: now.payment_success_rate,
      previous: before.payment_success_rate,
      kind: "rate",
      note: t("paymentSuccessNote", {
        settled: count(now.successful_topups),
        attempts: count(now.topup_attempts),
      }),
    },
  ];

  return (
    <section aria-label={t("label")}>
      <Card className="gap-0 p-0">
        {/* Each figure is a labelled group with its own term and values: a dl may not hold role groups. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {figures.map((figure, index) => (
            <div
              key={figure.label}
              role="group"
              aria-label={figure.label}
              className={cn(
                "border-t-4 border-border/70 p-5",
                PANEL[index].bar,
                index > 0 && "lg:border-l",
              )}
            >
              <dl className="flex flex-col gap-1.5">
                <dt className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <span
                    aria-hidden
                    className={cn(
                      "grid size-7 place-items-center rounded-md",
                      PANEL[index].chip,
                    )}
                  >
                    {(() => {
                      const Icon = PANEL[index].icon;
                      return <Icon className="size-4" />;
                    })()}
                  </span>
                  {figure.label}
                </dt>
                <dd
                  className={cn(
                    "font-semibold tracking-tight whitespace-nowrap text-foreground tabular-nums",
                    index === 0
                      ? "text-2xl sm:text-[1.875rem] sm:leading-9"
                      : "text-xl sm:text-2xl",
                  )}
                >
                  <SwapValue value={figure.value} />
                </dd>
                <dd className="text-sm">
                  <ComparisonDelta
                    current={figure.current}
                    previous={figure.previous}
                    kind={figure.kind}
                  />
                </dd>
                {index === 0 && (
                  <dd className="text-xs text-muted-foreground">
                    {t("versus", { range: comparisonRange })}
                  </dd>
                )}
                {figure.note && (
                  <dd className="mt-1 text-xs text-muted-foreground">
                    {figure.note}
                  </dd>
                )}
              </dl>
            </div>
          ))}
        </div>
      </Card>
    </section>
  );
}
