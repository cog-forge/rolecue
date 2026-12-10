"use client";

import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeleton } from "@/components/ui/skeleton-presets";
import { ErrorState } from "@/components/ui/error-state";

import { useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UsersRound, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { DataPanel, PanelPagination } from "@/components/data-table/data-panel";
import { ACCOUNTS_PAGE_SIZE } from "../api/accounts";
import { useAccountManagement } from "../hooks/use-account-management";
import { AccountsTable } from "./accounts-table";
import { AccountsToolbar } from "./accounts-toolbar";
import { AccountLockDialog } from "./account-lock-dialog";

export function AccountManagement() {
  const tCommon = useTranslations("common");
  const t = useTranslations("admin.accounts");
  const groups = useTranslations("common.shell.nav.groups");
  const {
    list,
    params,
    search,
    now,
    total,
    filtered,
    searchPending,
    actionsBlocked,
    notice,
    needsRefresh,
    accessDenied,
    refresh,
    recoverAccess,
    changeSearch,
    changeQuery,
    changePage,
    clearFilters,
    lockDialog,
  } = useAccountManagement();
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const openManage = (
    userId: string,
    tab: "overview" | "coins" | "config",
  ) => {
    const suffix = tab === "overview" ? "" : `?tab=${tab}`;
    router.push(`/admin/users/${userId}${suffix}`);
  };
  const restoreFocus = () => {
    if (trigger.current?.isConnected && !trigger.current.disabled)
      trigger.current.focus();
    else heading.current?.focus();
  };
  return (
    <section className="min-w-0 space-y-7" aria-label={t("label")}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-[0.14em] text-workspace-accent uppercase">
            {groups("governance")}
          </p>
          <h1
            ref={heading}
            tabIndex={-1}
            className="text-3xl font-semibold tracking-tight outline-none sm:text-4xl"
          >
            {t("title")}
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {t("description")}
          </p>
        </div>
        <Button asChild variant="outline" className="h-10 gap-2">
          <Link href="/admin/business-settings">
            <SlidersHorizontal className="size-4" aria-hidden />
            System defaults
          </Link>
        </Button>
      </header>
      {accessDenied ? (
        <div className="space-y-3 rounded-xl border p-5">
          <p role="alert">{t("accessDenied")}</p>
          <Button
            variant="outline"
            className="h-11"
            onClick={() => void recoverAccess()}
          >
            {t("retryAccess")}
          </Button>
        </div>
      ) : (
        <DataPanel
          icon={UsersRound}
          summary={
            searchPending || list.isFetching
              ? t("status.loading")
              : filtered
                ? t("status.matchingCount", { count: total })
                : t("status.count", { count: total })
          }
          actions={
            <Button
              variant="ghost"
              className="h-10"
              disabled={list.isFetching || lockDialog.pending}
              onClick={() => void refresh()}
            >
              <RefreshCw className="size-4" aria-hidden />
              {t("status.refresh")}
            </Button>
          }
          toolbar={
            <AccountsToolbar
              query={params}
              search={search}
              onSearchChange={changeSearch}
              disabled={lockDialog.pending}
              onChange={changeQuery}
            />
          }
          footer={
            <PanelPagination
              page={Math.floor(params.offset / ACCOUNTS_PAGE_SIZE) + 1}
              pageSize={ACCOUNTS_PAGE_SIZE}
              total={total}
              disabled={actionsBlocked}
              label={t("status.pagination")}
              onPageChange={changePage}
            />
          }
        >
          {notice && (
            <div
              role="status"
              className="space-y-3 rounded-xl border p-4 text-sm"
            >
              <p>{notice}</p>
              {needsRefresh && (
                <Button
                  className="h-11"
                  variant="outline"
                  disabled={list.isFetching}
                  onClick={() => void refresh()}
                >
                  {t("status.retryRefresh")}
                </Button>
              )}
            </div>
          )}
          {list.error && (
            <ErrorState
              variant="inline"
              description={t("status.loadFailed")}
              onRetry={() => void refresh()}
              isRetrying={list.isFetching}
              retryLabel={tCommon("actions.retry")}
            />
          )}
          {list.isPending ? (
            <TableSkeleton label={t("status.loadingLabel")} />
          ) : list.data?.users.length ? (
            <AccountsTable
              users={list.data.users}
              checkedAt={now}
              disabled={actionsBlocked}
              onAction={(user, button) => {
                trigger.current = button;
                lockDialog.open(user);
              }}
              onView={(user, _button, tab = "overview") => {
                openManage(user.id, tab);
              }}
            />
          ) : (
            !list.error && (
              <EmptyState
                variant="plain"
                icons={[UsersRound]}
                title={filtered ? t("empty.filteredTitle") : t("empty.title")}
                description={
                  filtered ? t("empty.filteredHint") : t("empty.hint")
                }
                action={
                  filtered
                    ? {
                        label: t("empty.clear"),
                        onClick: clearFilters,
                        variant: "outline",
                      }
                    : undefined
                }
              />
            )
          )}
        </DataPanel>
      )}
      {lockDialog.account && !accessDenied && (
        <AccountLockDialog
          key={lockDialog.account.id}
          user={lockDialog.account}
          pending={lockDialog.pending}
          blocked={lockDialog.blocked}
          error={lockDialog.error}
          onCancel={lockDialog.close}
          onRestoreFocus={restoreFocus}
          onConfirm={lockDialog.confirm}
        />
      )}
    </section>
  );
}
