"use client";

import { useTranslations } from "next-intl";
import { FilterBar, FilterMenu } from "@/components/data-table/filter-bar";
import {
  APPLICATION_SORTS,
  APPLICATION_STATUSES,
  type ApplicationListFilters,
  type ApplicationSort,
} from "../utils/list-filters";
import { CandidateApplicationStatusBadge } from "./application-status";

export function ApplicationFilters({
  filters,
  total,
  onChange,
}: {
  filters: ApplicationListFilters;
  /** How many applications match, or null while that is unknown. */
  total: number | null;
  onChange: (next: ApplicationListFilters) => void;
}) {
  const t = useTranslations("candidate.applications.filters");
  const tStatus = useTranslations("candidate.applications.status");
  return (
    <FilterBar
      label={t("label")}
      count={total === null ? null : t("count", { count: total })}
      onClear={
        filters.statuses.length
          ? () => onChange({ ...filters, statuses: [] })
          : undefined
      }
      sort={{
        label: t("sortLabel"),
        value: filters.sort,
        options: APPLICATION_SORTS.map((sort) => ({
          value: sort,
          label: t(`sort.${sort}`),
        })),
        onChange: (sort) =>
          onChange({ ...filters, sort: sort as ApplicationSort }),
      }}
    >
      <FilterMenu
        label={t("status")}
        values={filters.statuses}
        options={APPLICATION_STATUSES.map((status) => ({
          value: status,
          label: tStatus(status),
          content: <CandidateApplicationStatusBadge status={status} />,
        }))}
        onChange={(statuses) => onChange({ ...filters, statuses })}
      />
    </FilterBar>
  );
}
