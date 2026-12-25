import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { FilterBar, FilterSelect } from "@/components/data-table/filter-bar";
import { FilterChips } from "@/components/data-table/panel-controls";
import {
  accountRoleFilters,
  type AccountQuery,
  type AccountRoleFilter,
  type AccountStatusFilter,
} from "../api/accounts";

export function AccountsToolbar({
  query,
  search,
  count,
  actions,
  onSearchChange,
  disabled,
  onChange,
}: {
  query: AccountQuery;
  /** What the filters found, or that it is loading. */
  count: ReactNode;
  actions?: ReactNode;
  search: string;
  onSearchChange: (value: string) => void;
  disabled: boolean;
  onChange: (query: AccountQuery) => void;
}) {
  const t = useTranslations("admin.accounts.toolbar");
  const roles = useTranslations("common.shell.roles");
  const apply = (patch: Partial<AccountQuery>) =>
    onChange({
      ...query,
      offset: 0,
      searchValue: search.trim(),
      filter: "all",
      ...patch,
    });
  const filtered =
    search.trim() !== "" || query.role !== "all" || query.status !== "all";

  return (
    <FilterBar
      label={t("label")}
      segments={
        <FilterChips<AccountRoleFilter>
          label={t("roleFilterLabel")}
          value={query.role}
          disabled={disabled}
          onChange={(role) => apply({ role })}
          options={accountRoleFilters.options.map((role) => ({
            id: role,
            label: role === "all" ? t("filterAll") : roles(role),
          }))}
        />
      }
      search={{
        value: search,
        onChange: onSearchChange,
        label: t("searchLabel"),
        placeholder: t("searchPlaceholder"),
        maxLength: 500,
        disabled,
      }}
      count={count}
      actions={actions}
      onClear={
        filtered
          ? () => {
              onSearchChange("");
              apply({ role: "all", status: "all", searchValue: "" });
            }
          : undefined
      }
    >
      <FilterSelect<AccountStatusFilter>
        label={t("statusFilterLabel")}
        value={query.status}
        rest="all"
        disabled={disabled}
        options={[
          { value: "all", label: t("statusAll") },
          { value: "active", label: t("statusActive") },
          { value: "locked", label: t("filterLocked") },
        ]}
        onChange={(status) => apply({ status })}
      />
    </FilterBar>
  );
}
