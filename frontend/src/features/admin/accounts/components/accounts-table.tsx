import { SlidersHorizontal } from "lucide-react";
import { CoinIcon } from "@/components/icons/coin-icon";
import type { DataTableColumn } from "@/components/data-table/data-table";
import { PanelTable } from "@/components/data-table/data-panel";
import { PersonCell } from "@/components/data-table/panel-controls";
import { Badge } from "@/components/ui/badge";
import { useTranslations } from "next-intl";
import type { AdminAccount } from "../api/accounts";
import { AccountRoleBadge, AccountLockBadge } from "./account-badges";
import { AccountRowActions } from "./account-row-actions";
import { isAccountLocked } from "../schemas/account-state";
import type { Formatters } from "@/lib/i18n/formatters";
import { useFormatters } from "@/lib/i18n/use-formatters";

export function accountName(user: AdminAccount) {
  return user.name?.trim() || user.email;
}
export function accountDate(date: Date, fmt: Formatters) {
  return fmt.date(date, "localDateTime");
}

export function AccountsTable({
  users,
  checkedAt,
  disabled,
  onAction,
  onView,
}: {
  users: AdminAccount[];
  checkedAt: number;
  disabled: boolean;
  onAction: (user: AdminAccount, trigger: HTMLButtonElement | null) => void;
  onView: (
    user: AdminAccount,
    trigger: HTMLButtonElement | null,
    tab?: "overview" | "coins" | "config",
  ) => void;
}) {
  const fmt = useFormatters();
  const t = useTranslations("admin.accounts");
  const columns: DataTableColumn<AdminAccount>[] = [
    {
      id: "account",
      header: t("table.account"),
      cell: (user) => (
        <PersonCell
          id={user.id}
          name={accountName(user)}
          subtitle={user.email}
          image={user.image}
        />
      ),
    },
    {
      id: "role",
      header: t("table.role"),
      cell: (user) => <AccountRoleBadge role={user.role} />,
    },
    {
      id: "coins",
      header: t("table.coins"),
      cell: (user) =>
        user.role === "admin" ? (
          <span className="text-xs text-muted-foreground">—</span>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={(e) => onView(user, e.currentTarget, "coins")}
            title={t("table.coinsTooltip")}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 -mx-2 text-sm font-semibold text-foreground tabular-nums transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CoinIcon className="size-3.5" />{" "}
            {/* gate-ignore: semantic coin icon */}
            {fmt.number(user.coinBalance)}
          </button>
        ),
    },
    {
      id: "questionBank",
      header: t("table.quotasConfig"),
      cell: (user) => {
        if (user.role === "admin") {
          return <span className="text-xs text-muted-foreground">—</span>;
        }
        if (user.role !== "recruiter") {
          return (
            <button
              type="button"
              disabled={disabled}
              onClick={(e) => onView(user, e.currentTarget, "config")}
              title={t("table.candidateConfigTooltip")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 -mx-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              {user.hasCustomConfig ? (
                <Badge
                  variant="outline"
                  className="border-transparent bg-brand-secondary px-1.5 text-xs font-medium text-brand-secondary-foreground"
                >
                  <SlidersHorizontal className="mr-1 size-3" aria-hidden />
                  {t("table.custom")}
                </Badge>
              ) : (
                <span>{t("table.systemDefaults")}</span>
              )}
            </button>
          );
        }
        const pct = Math.min(
          100,
          Math.round(
            (user.questionBankActiveCount /
              Math.max(1, user.questionBankLimit)) *
              100,
          ),
        );
        const atOrOver = user.questionBankActiveCount >= user.questionBankLimit;
        const nearFull = !atOrOver && pct >= 85;
        return (
          <button
            type="button"
            disabled={disabled}
            onClick={(e) => onView(user, e.currentTarget, "config")}
            title={t("table.recruiterConfigTooltip")}
            className="min-w-28 cursor-pointer space-y-1 rounded-md px-2 py-1 -mx-2 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          >
            <div className="flex items-center gap-1.5 text-xs tabular-nums">
              <span
                className={
                  atOrOver
                    ? "font-semibold text-destructive"
                    : nearFull
                      ? "font-semibold text-tone-sun" // gate-ignore: semantic warning threshold
                      : "font-medium text-foreground"
                }
              >
                {t("table.questionsUsage", {
                  used: user.questionBankActiveCount,
                  limit: user.questionBankLimit,
                })}
              </span>
              {user.hasCustomConfig && (
                <Badge
                  variant="outline"
                  className="h-5 border-transparent bg-brand-secondary px-1.5 text-xs font-medium text-brand-secondary-foreground"
                >
                  {t("table.custom")}
                </Badge>
              )}
            </div>
            <div className="h-1 w-24 overflow-hidden rounded-full bg-muted">
              <div
                style={{ width: `${pct}%` }}
                className={
                  atOrOver
                    ? "h-full bg-destructive"
                    : nearFull
                      ? "h-full bg-chart-3" // gate-ignore: semantic warning threshold
                      : "h-full bg-primary"
                }
              />
            </div>
          </button>
        );
      },
    },
    {
      id: "lock",
      header: t("table.lockState"),
      className: "max-w-64 whitespace-normal",
      cell: (user) => (
        <>
          <AccountLockBadge user={user} checkedAt={checkedAt} />
          {isAccountLocked(user, checkedAt) && (
            <>
              <p className="mt-1.5 break-words text-xs text-muted-foreground">
                {user.banReason || t("lockState.noReason")}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {user.banExpires
                  ? t("lockState.until", {
                      date: accountDate(user.banExpires, fmt),
                    })
                  : t("lockState.indefinitely")}
              </p>
            </>
          )}
        </>
      ),
    },
    {
      id: "created",
      header: t("table.created"),
      className: "hidden text-muted-foreground xl:table-cell",
      cell: (user) => (
        <time dateTime={user.createdAt.toISOString()}>
          {accountDate(user.createdAt, fmt)}
        </time>
      ),
    },
  ];
  return (
    <PanelTable
      rows={users}
      columns={columns}
      getRowId={(user) => user.id}
      label={t("table.label")}
      rowActionLabel={t("table.actions")}
      rowAction={(user) => (
        <AccountRowActions
          user={user}
          checkedAt={checkedAt}
          disabled={disabled}
          onAction={onAction}
          onView={onView}
        />
      )}
    />
  );
}
