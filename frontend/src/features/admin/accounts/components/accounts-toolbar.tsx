import { useId } from "react";
import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { FilterChips } from "@/components/data-table/panel-controls";
import { Input } from "@/components/ui/input";
import { accountFilters, type AccountQuery } from "../api/accounts";

export function AccountsToolbar({
  query,
  search,
  onSearchChange,
  disabled,
  onChange,
}: {
  query: AccountQuery;
  search: string;
  onSearchChange: (value: string) => void;
  disabled: boolean;
  onChange: (query: AccountQuery) => void;
}) {
  const t = useTranslations("admin.accounts.toolbar");
  const roles = useTranslations("common.shell.roles");
  const searchId = useId();
  return (
    <div role="search" aria-label={t("label")} className="w-full space-y-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full max-w-xs">
          <label htmlFor={searchId} className="sr-only">
            {t("searchLabel")}
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            id={searchId}
            type="search"
            className="h-10 bg-background pl-9 shadow-none"
            placeholder={t("searchPlaceholder")}
            maxLength={500}
            disabled={disabled}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </div>
        <FilterChips
          label={t("filterLabel")}
          value={query.filter}
          disabled={disabled}
          onChange={(filter) =>
            onChange({
              ...query,
              offset: 0,
              searchValue: search.trim(),
              filter: accountFilters.parse(filter),
            })
          }
          options={[
            { id: "all", label: t("filterAll") },
            { id: "locked", label: t("filterLocked") },
            { id: "candidate", label: roles("candidate") },
            { id: "recruiter", label: roles("recruiter") },
            { id: "admin", label: roles("admin") },
          ]}
        />
      </div>
      {query.filter === "locked" && (
        <p id="locked-filter-hint" className="text-xs text-muted-foreground">
          {t("lockedHint")}
        </p>
      )}
    </div>
  );
}
