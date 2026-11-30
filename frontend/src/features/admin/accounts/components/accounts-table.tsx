import type { DataTableColumn } from "@/components/data-table/data-table";
import { PanelTable } from "@/components/data-table/data-panel";
import { PersonCell } from "@/components/data-table/panel-controls";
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
  return fmt.date(date, "momentPadded");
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
  onView: (user: AdminAccount, trigger: HTMLButtonElement | null) => void;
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
      id: "lock",
      header: t("table.lockState"),
      className: "max-w-72 whitespace-normal",
      cell: (user) => (
        <>
          <AccountLockBadge user={user} checkedAt={checkedAt} />
          {isAccountLocked(user, checkedAt) && (
            <>
              <p className="mt-2 break-words text-xs text-muted-foreground">
                {user.banReason || t("lockState.noReason")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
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
      className: "text-xs text-muted-foreground",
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
