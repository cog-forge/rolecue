import { useId } from "react";
import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  accountRoleFilters,
  accountStatusFilters,
  type AccountQuery,
  type AccountRoleFilter,
  type AccountStatusFilter,
} from "../api/accounts";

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

  const roleTabs: { id: AccountRoleFilter; label: string }[] = [
    { id: "all", label: t("filterAll") },
    { id: "recruiter", label: roles("recruiter") },
    { id: "candidate", label: roles("candidate") },
    { id: "admin", label: roles("admin") },
  ];

  return (
    <div role="search" aria-label={t("label")} className="w-full space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* A filter: the tabs drive the account list below and own no panels, so they point at none. */}
        <Tabs
          className="w-full sm:w-auto"
          value={query.role}
          onValueChange={(value) =>
            onChange({
              ...query,
              offset: 0,
              searchValue: search.trim(),
              filter: "all",
              role: accountRoleFilters.parse(value),
            })
          }
        >
          <TabsList
            aria-label={t("roleFilterLabel")}
            className="max-sm:grid max-sm:h-auto max-sm:w-full max-sm:grid-cols-2"
          >
            {roleTabs.map((tab) => (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                disabled={disabled}
                aria-controls={undefined}
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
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
              className="h-9 bg-background pl-9 text-sm shadow-none"
              placeholder={t("searchPlaceholder")}
              maxLength={500}
              disabled={disabled}
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
            />
          </div>

          <Select
            value={query.status}
            disabled={disabled}
            onValueChange={(value) =>
              onChange({
                ...query,
                offset: 0,
                searchValue: search.trim(),
                filter: "all",
                status: accountStatusFilters.parse(
                  value,
                ) as AccountStatusFilter,
              })
            }
          >
            <SelectTrigger
              aria-label={t("statusFilterLabel")}
              className="h-9 w-36 bg-background text-xs shadow-none data-[size=default]:h-9"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("statusAll")}</SelectItem>
              <SelectItem value="active">{t("statusActive")}</SelectItem>
              <SelectItem value="locked">{t("filterLocked")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {query.status === "locked" && (
        <p id="locked-filter-hint" className="text-xs text-muted-foreground">
          {t("lockedHint")}
        </p>
      )}
    </div>
  );
}
