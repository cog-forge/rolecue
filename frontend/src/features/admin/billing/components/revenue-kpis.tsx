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
// A hue and icon per panel, so the four figures are told apart at a glance .
const PANEL: { icon: LucideIcon; chip: string }[] = [
  {
    icon: CreditCard,
    chip: "bg-tone-mint-soft text-tone-mint",
  },
  {
    icon: Users,
    chip: "bg-tone-sky-soft text-tone-sky",
  },
  {
    icon: Receipt,
    chip: "bg-tone-lilac-soft text-tone-lilac",
  },
  {
    icon: Percent,
    chip: "bg-tone-sun-soft text-tone-sun",
  },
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
                "border-border/70 p-5 max-sm:not-first:border-t sm:max-lg:nth-[n+3]:border-t",
                index > 0 && "lg:border-l",
              )}
            >
              <dl className="flex flex-col gap-1.5">
                <dt className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <span
                    aria-hidden
                    className={cn(
                      "grid size-9 place-items-center rounded-lg",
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
                    "font-heading font-bold whitespace-nowrap text-foreground tabular-nums",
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
