"use client";

import { useTranslations } from "next-intl";
import {
  FilterBar,
  FilterDropdown,
  FilterSelect,
} from "@/components/data-table/filter-bar";
import { Input } from "@/components/ui/input";
import type { TimeWindow, TimeWindowError } from "../lib/time-window";
import type {
  TransactionStatusFilter,
  TransactionTypeFilter,
} from "../schemas/billing-schema";
import { TimeWindowFilter } from "./time-window-filter";

type TransactionToolbarProps = {
  tab: TransactionTypeFilter;
  onTabChange: (tab: TransactionTypeFilter) => void;
  search: string;
  onSearchChange: (val: string) => void;
  status: TransactionStatusFilter;
  onStatusChange: (val: TransactionStatusFilter) => void;
  packageFilter: string;
  onPackageFilterChange: (val: string) => void;
  packageOptions?: { value: string; label: string }[];
  amountMin: string;
  onAmountMinChange: (val: string) => void;
  amountMax: string;
  onAmountMaxChange: (val: string) => void;
  amountError?: boolean;
  timeWindow: TimeWindow;
  onTimeWindowChange: (window: TimeWindow) => void;
  timeWindowError?: TimeWindowError;
  onReset: () => void;
  /** How many transactions match, or null while that is unknown. */
  total: number | null;
  filtered: boolean;
};

const TABS: TransactionTypeFilter[] = [
  "all",
  "topup",
  "spend",
  "refund",
  "adjustment",
  "trade",
];
const STATUSES = ["success", "pending", "failed", "cancelled"] as const;

export function TransactionToolbar({
  tab,
  onTabChange,
  search,
  onSearchChange,
  status,
  onStatusChange,
  packageFilter,
  onPackageFilterChange,
  packageOptions = [],
  amountMin,
  onAmountMinChange,
  amountMax,
  onAmountMaxChange,
  amountError,
  timeWindow,
  onTimeWindowChange,
  timeWindowError,
  onReset,
  total,
  filtered,
}: TransactionToolbarProps) {
  const t = useTranslations("admin.billing.transactions.toolbar");
  const tCommon = useTranslations("common");
  return (
    <FilterBar
      label={t("filters")}
      segments={
        <FilterDropdown<TransactionTypeFilter>
          label={t("categories")}
          rest="all"
          value={tab}
          onChange={onTabChange}
          options={TABS.map((id) => ({
            id,
            label: id === "all" ? tCommon("labels.all") : t(`tabs.${id}`),
          }))}
        />
      }
      search={{
        value: search,
        onChange: onSearchChange,
        label: t("searchLabel"),
        placeholder: t("searchPlaceholder"),
      }}
      count={total === null ? null : t("count", { count: total })}
      onClear={filtered ? onReset : undefined}
    >
      <TimeWindowFilter
        value={timeWindow}
        onChange={onTimeWindowChange}
        error={timeWindowError}
      />
      <FilterSelect<TransactionStatusFilter>
        label={t("statusLabel")}
        value={status}
        rest="all"
        options={(["all", ...STATUSES] as const).map((value) => ({
          value,
          label: t(`statuses.${value}`),
        }))}
        onChange={onStatusChange}
      />
      <FilterSelect
        label={t("packageLabel")}
        value={packageFilter}
        rest="all"
        options={[{ value: "all", label: t("allPackages") }, ...packageOptions]}
        onChange={onPackageFilterChange}
      />
      <div className="col-span-2 flex flex-wrap items-center gap-1.5">
        <Input
          type="number"
          min={0}
          value={amountMin}
          onChange={(e) => onAmountMinChange(e.target.value)}
          placeholder={t("minAmountPlaceholder")}
          aria-label={t("minAmountLabel")}
          className="h-11 w-full rounded-full bg-card px-4 text-sm shadow-none sm:w-36"
        />
        <span className="text-xs text-muted-foreground">–</span>
        <Input
          type="number"
          min={0}
          value={amountMax}
          onChange={(e) => onAmountMaxChange(e.target.value)}
          placeholder={t("maxAmountPlaceholder")}
          aria-label={t("maxAmountLabel")}
          aria-invalid={amountError}
          className="h-11 w-full rounded-full bg-card px-4 text-sm shadow-none sm:w-36"
        />
        {amountError && (
          <p role="alert" className="basis-full text-xs text-destructive">
            {t("amountOrder")}
          </p>
        )}
      </div>
    </FilterBar>
  );
}
