"use client";

import { useTranslations } from "next-intl";
import { FilterBar } from "@/components/data-table/filter-bar";
import { FilterChips } from "@/components/data-table/panel-controls";
import {
  APPLICATION_SORTS,
  APPLICATION_STATUSES,
  type ApplicationListFilters,
  type ApplicationSort,
} from "../utils/list-filters";
import type { CandidateApplicationStatus } from "../schemas/candidate-application-schema";

type ApplicationStatusFilter = CandidateApplicationStatus | "all";

// The colours of the status badges on the rows.
const statusDot: Record<CandidateApplicationStatus, string> = {
  pending: "bg-brand-primary",
  interview_eligible: "bg-tone-sun",
  interviewed: "bg-tone-lilac",
  approved: "bg-tone-mint",
  rejected: "bg-tone-rose",
};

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
      segments={
        <FilterChips<ApplicationStatusFilter>
          label={t("status")}
          value={filters.statuses.length === 1 ? filters.statuses[0] : "all"}
          onChange={(status) =>
            onChange({
              ...filters,
              statuses: status === "all" ? [] : [status],
            })
          }
          options={[
            { id: "all", label: t("all") },
            ...APPLICATION_STATUSES.map((status) => ({
              id: status,
              label: tStatus(status),
              dot: statusDot[status],
            })),
          ]}
        />
      }
    />
  );
}
