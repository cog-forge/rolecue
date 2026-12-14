"use client";

import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { BookOpen, Coins, History, SlidersHorizontal } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserAvatar } from "@/components/account/user-avatar";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  accountsKeys,
  getAccount,
  isAdminAccessError,
  type AccountList,
  type AdminAccount,
} from "../api/accounts";
import { AccountLockBadge, AccountRoleBadge } from "./account-badges";
import {
  AccountAuditHistoryPanel,
  AccountCoinsPanel,
  AccountConfigPanel,
} from "./account-detail-panels";
import { accountDate, accountName } from "./accounts-table";
import { isAccountLocked } from "../schemas/account-state";
import { useAccountClock } from "../hooks/use-account-clock";

export function AccountDetailsSheet({
  id,
  initialTab = "overview",
  onClose,
  onRestoreFocus,
  onAccessError,
}: {
  id: string;
  initialTab?: "overview" | "coins" | "config";
  onClose: () => void;
  onRestoreFocus: () => void;
  onAccessError: () => Promise<void>;
}) {
  const fmt = useFormatters();
  const t = useTranslations("admin.accounts");
  const errorsT = useTranslations("errors");
  const viewer = useSessionUser();
  const cache = useQueryClient();

  const detail = useQuery({
    queryKey: accountsKeys.detail(viewer.id, id),
    queryFn: ({ signal }) => getAccount(id, signal),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  });
  const denied = isAdminAccessError(detail.error);
  useEffect(() => {
    if (denied) void onAccessError();
  }, [denied, onAccessError]);

  const user = !detail.error ? detail.data : undefined;
  const now = useAccountClock(user ? [user] : [], detail.dataUpdatedAt);
  const locked = user ? isAccountLocked(user, now) : false;
  const expired = user?.banned && !locked && !!user.banExpires;

  const syncUpdatedAccount = (updated: AdminAccount) => {
    cache.setQueryData(accountsKeys.detail(viewer.id, id), updated);
    cache.setQueriesData<AccountList>(
      { queryKey: accountsKeys.lists(viewer.id) },
      (old) =>
        old && {
          ...old,
          users: old.users.map((row) =>
            row.id === updated.id ? updated : row,
          ),
        },
    );
    void cache.invalidateQueries({
      queryKey: accountsKeys.auditLogs(viewer.id, id),
    });
  };

  const canManageCoins =
    user != null &&
    (user.role === "candidate" || user.role === "recruiter") &&
    user.id !== viewer.id;
  const canManageConfig =
    user != null && (user.role === "recruiter" || user.role === "candidate");

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <SheetHeader className="shrink-0 border-b px-6 py-4">
          <SheetTitle>{t("details.title")}</SheetTitle>
          <SheetDescription>{t("details.description")}</SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {detail.isPending && (
            <div role="status" className="space-y-4">
              <span className="sr-only">{t("details.loading")}</span>
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-56 rounded-xl" />
            </div>
          )}
          {detail.error && (
            <ErrorState
              description={t("details.loadFailed")}
              onRetry={() => void detail.refetch()}
              retryLabel={t("details.retry")}
              isRetrying={detail.isFetching}
            />
          )}

          {user && (
            <div className="space-y-5">
              <div className="space-y-3 rounded-xl border bg-muted/25 p-4">
                <div className="flex items-center gap-3">
                  <UserAvatar
                    id={user.id}
                    name={accountName(user)}
                    image={user.image}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-base font-bold text-foreground">
                        {accountName(user)}
                      </h2>
                      <AccountRoleBadge role={user.role} />
                      <AccountLockBadge user={user} checkedAt={now} />
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </div>

                {user.role !== "admin" && (
                  <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 font-semibold text-foreground tabular-nums">
                      <Coins
                        className="size-3.5 text-amber-600 dark:text-amber-400"
                        aria-hidden
                      />{" "}
                      {/* gate-ignore: semantic coin icon */}
                      {t("details.kpi.coinsUnit", {
                        count: fmt.number(user.coinBalance),
                      })}
                    </span>
                    {user.role === "recruiter" && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 font-semibold text-foreground tabular-nums">
                        <BookOpen
                          className="size-3.5 text-brand-primary-ink"
                          aria-hidden
                        />
                        {t("details.kpi.questionBankChip", {
                          active: fmt.number(user.questionBankActiveCount),
                          limit: fmt.number(user.questionBankLimit),
                        })}
                        {user.questionBankCustomLimit !== null && (
                          <Badge
                            variant="secondary"
                            className="h-4 px-1.5 text-xs"
                          >
                            {t("table.custom")}
                          </Badge>
                        )}
                      </span>
                    )}
                    {user.hasCustomConfig && (
                      <Badge
                        variant="outline"
                        className="border-primary/35 bg-primary/10 text-xs font-medium text-brand-primary-ink"
                      >
                        <SlidersHorizontal
                          className="mr-1 size-3"
                          aria-hidden
                        />
                        {t("details.kpi.customOverridesActive")}
                      </Badge>
                    )}
                  </div>
                )}
              </div>

              <Tabs
                defaultValue={
                  initialTab === "coins" && !canManageCoins
                    ? "overview"
                    : initialTab === "config" && !canManageConfig
                      ? "overview"
                      : initialTab
                }
                className="space-y-4"
              >
                <TabsList className="h-auto w-full flex-wrap justify-start">
                  <TabsTrigger value="overview">
                    {t("details.tabs.overview")}
                  </TabsTrigger>
                  {canManageCoins && (
                    <TabsTrigger value="coins">
                      {t("details.tabs.coins")}
                    </TabsTrigger>
                  )}
                  {canManageConfig && (
                    <TabsTrigger value="config">
                      {t("details.tabs.config")}
                    </TabsTrigger>
                  )}
                  {canManageConfig && (
                    <TabsTrigger value="history" className="gap-1">
                      <History className="size-3.5" aria-hidden />
                      {t("details.tabs.history")}
                    </TabsTrigger>
                  )}
                </TabsList>

                <TabsContent value="overview" className="space-y-4">
                  <dl className="divide-y rounded-xl border bg-card px-4 text-sm">
                    {[
                      [t("details.accountId"), user.id],
                      [
                        t("details.emailVerification"),
                        user.emailVerified
                          ? t("details.verified")
                          : t("details.notVerified"),
                      ],
                      [t("details.created"), accountDate(user.createdAt, fmt)],
                      [
                        t("details.lastUpdated"),
                        user.updatedAt
                          ? accountDate(user.updatedAt, fmt)
                          : t("details.notAvailable"),
                      ],
                      [
                        t("details.lockDuration"),
                        locked
                          ? user.banExpires
                            ? t("lockState.until", {
                                date: accountDate(user.banExpires, fmt),
                              })
                            : t("lockState.indefinitely")
                          : t("details.noCurrentLock"),
                      ],
                    ].map(([label, value]) => (
                      <div key={label} className="space-y-0.5 py-3">
                        <dt className="text-xs text-muted-foreground">
                          {label}
                        </dt>
                        <dd className="break-words font-medium text-foreground">
                          {value}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  {expired && user.banExpires && (
                    <p className="text-xs text-muted-foreground">
                      {t("details.expired", {
                        date: accountDate(user.banExpires, fmt),
                      })}
                    </p>
                  )}
                  {user.banned && (
                    <div className="space-y-1.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3.5 text-xs">
                      <h3 className="font-semibold text-foreground">
                        {expired
                          ? t("details.previousReason")
                          : t("details.recordedReason")}
                      </h3>
                      <p className="break-words text-muted-foreground">
                        {user.banReason || t("lockState.noReason")}
                      </p>
                    </div>
                  )}
                  {user.role === "admin" && (
                    <p className="text-xs text-muted-foreground">
                      {t("details.adminReadOnly")}
                    </p>
                  )}
                </TabsContent>

                {canManageCoins && (
                  <TabsContent value="coins">
                    <AccountCoinsPanel
                      key={`${user.id}:${user.coinBalance}`}
                      user={user}
                      errorsT={errorsT}
                      onUpdated={syncUpdatedAccount}
                      compact
                    />
                  </TabsContent>
                )}

                {canManageConfig && (
                  <TabsContent value="config">
                    <AccountConfigPanel
                      key={`${user.id}:${user.planTier ?? "none"}:${user.questionBankCustomLimit ?? "d"}:${user.maxActiveJobPostingsCustom ?? "d"}:${user.interviewSlotPriceCustom ?? "d"}:${user.practicePriceCustom ?? "d"}:${user.dailyAiActionsCustom ?? "d"}:${JSON.stringify(user.featureFlags)}`}
                      user={user}
                      errorsT={errorsT}
                      onUpdated={syncUpdatedAccount}
                      compact
                    />
                  </TabsContent>
                )}

                {canManageConfig && (
                  <TabsContent value="history">
                    <AccountAuditHistoryPanel
                      viewerId={viewer.id}
                      userId={user.id}
                    />
                  </TabsContent>
                )}
              </Tabs>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
