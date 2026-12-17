"use client";

import { ArrowUpDown, Filter, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  APPLICATION_SORTS,
  APPLICATION_STATUSES,
  type ApplicationListFilters,
  type ApplicationSort,
} from "../utils/list-filters";
import { CandidateApplicationStatusBadge } from "./application-status";

// The same shape as the Question Bank filter: one Filter button with a count, a sort select, and the filters
// in effect as removable chips.
export function ApplicationFilters({
  filters,
  onChange,
}: {
  filters: ApplicationListFilters;
  onChange: (next: ApplicationListFilters) => void;
}) {
  const t = useTranslations("candidate.applications.filters");
  const tStatus = useTranslations("candidate.applications.status");
  const count = filters.statuses.length;
  const toggle = (status: ApplicationListFilters["statuses"][number]) =>
    onChange({
      ...filters,
      statuses: APPLICATION_STATUSES.filter((value) =>
        value === status
          ? !filters.statuses.includes(value)
          : filters.statuses.includes(value),
      ),
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className={cn(
                "h-9 cursor-pointer gap-1.5",
                count > 0 &&
                  "border-brand-primary bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary hover:text-brand-primary-foreground dark:border-brand-primary dark:bg-brand-primary dark:hover:bg-brand-primary",
              )}
            >
              <Filter className="size-4" aria-hidden />
              {t("button")}
              {count > 0 && (
                <span className="rounded-full bg-brand-primary-foreground px-1.5 text-xs font-semibold text-brand-primary tabular-nums">
                  {count}
                </span>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-56">
            {APPLICATION_STATUSES.map((status) => (
              <DropdownMenuCheckboxItem
                key={status}
                checked={filters.statuses.includes(status)}
                onCheckedChange={() => toggle(status)}
                // Stay open, so several statuses can be ticked in one go.
                onSelect={(event) => event.preventDefault()}
                className="cursor-pointer py-2"
              >
                <CandidateApplicationStatusBadge status={status} />
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Select
          value={filters.sort}
          onValueChange={(sort) =>
            onChange({ ...filters, sort: sort as ApplicationSort })
          }
        >
          <SelectTrigger
            size="sm"
            className="ml-auto h-9 w-auto min-w-48 cursor-pointer gap-1.5"
            aria-label={t("sortLabel")}
          >
            <ArrowUpDown className="size-4" aria-hidden />
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {APPLICATION_SORTS.map((sort) => (
              <SelectItem key={sort} value={sort}>
                {t(`sort.${sort}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {count > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-primary/30 bg-brand-primary/5 px-3 py-2.5">
          {filters.statuses.map((status) => (
            <span
              key={status}
              className="inline-flex items-center gap-2 rounded-full border border-brand-primary/40 bg-background py-1 pr-1.5 pl-3 text-sm shadow-sm"
            >
              {tStatus(status)}
              <button
                type="button"
                aria-label={t("remove", { name: tStatus(status) })}
                title={t("remove", { name: tStatus(status) })}
                onClick={() => toggle(status)}
                className="cursor-pointer rounded-full bg-rose-500/15 p-1 text-rose-600 transition-colors hover:bg-rose-600 hover:text-white focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-rose-300"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => onChange({ ...filters, statuses: [] })}
            className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/10 px-3 py-1 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-600 hover:text-white focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-rose-300"
          >
            <Trash2 className="size-4" aria-hidden />
            {t("clearAll")}
          </button>
        </div>
      )}
    </div>
  );
}
