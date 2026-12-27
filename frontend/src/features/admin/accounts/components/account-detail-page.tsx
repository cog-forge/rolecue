"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import {
  ArrowLeft,
  BookOpen,
  Briefcase,
  Coins,
  History,
  LockKeyhole,
  Sparkles,
  UnlockKeyhole,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminAccountUsageCard } from "@/features/analytics/components/admin-account-usage-card";
import { UserAvatar } from "@/components/account/user-avatar";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  accountsKeys,
  getAccount,
  getAccountActionError,
  updateAccountLock,
  type AccountAction,
  type AccountList,
  type AdminAccount,
} from "../api/accounts";
import { AccountLockBadge, AccountRoleBadge } from "./account-badges";
import {
  AccountAuditHistoryPanel,
  AccountCoinsPanel,
  AccountConfigPanel,
} from "./account-detail-panels";
import { AccountLimitsPanel } from "./account-limits-panel";
import { AccountLockDialog } from "./account-lock-dialog";
import { accountDate, accountName } from "./accounts-table";
import { useAccountClock } from "../hooks/use-account-clock";
import { isAccountLocked } from "../schemas/account-state";
import { routes } from "@/config/routes";
import { useBreadcrumbLabel } from "@/components/layout/breadcrumb-labels";

type DetailTab = "overview" | "coins" | "config" | "history" | "limits";

export function AccountDetailPage({
  id,
  initialTab = "overview",
}: {
  id: string;
  initialTab?: DetailTab;
}) {
  const fmt = useFormatters();
  const t = useTranslations("admin.accounts");
  const errorsT = useTranslations("errors");
  const viewer = useSessionUser();
  const cache = useQueryClient();
  const lockTriggerRef = useRef<HTMLButtonElement>(null);

  const [lockOpen, setLockOpen] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);

  const detail = useQuery({
    queryKey: accountsKeys.detail(viewer.id, id),
    queryFn: ({ signal }) => getAccount(id, signal),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  });

  const user = !detail.error ? detail.data : undefined;
  useBreadcrumbLabel(id, user ? accountName(user) : undefined);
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

  const lockMutation = useMutation({
    mutationFn: (action: AccountAction) => updateAccountLock(action),
    onSuccess: (res) => {
      syncUpdatedAccount(res.user);
      setLockOpen(false);
      setLockError(null);
      gooeyToast.success(
        res.user.banned
          ? t("details.lockFeedback.locked")
          : t("details.lockFeedback.unlocked"),
      );
    },
    onError: (err) => {
      setLockError(
        getAccountActionError(err, errorsT, t("details.lockFeedback.failed")),
      );
    },
  });

  const canManageCoins =
    user != null &&
    (user.role === "candidate" || user.role === "recruiter") &&
    user.id !== viewer.id;
  const canManageConfig =
    user != null && (user.role === "recruiter" || user.role === "candidate");

  const resolvedDefaultTab: DetailTab =
    initialTab === "coins" && !canManageCoins
      ? "overview"
      : (initialTab === "config" ||
            initialTab === "history" ||
            initialTab === "limits") &&
          !canManageConfig
        ? "overview"
        : initialTab;

  return (
    <section className="w-full min-w-0 space-y-6">
      <Link
        href={routes.admin.users}
        className="group -mt-3 -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground transition-colors duration-(--duration-quick) outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeft
          className="size-4 transition-transform duration-(--duration-quick) group-hover:-translate-x-0.5 motion-reduce:transition-none"
          aria-hidden
        />
        {t("details.backToAccounts")}
      </Link>

      {detail.isPending && (
        <div role="status" className="space-y-4">
          <span className="sr-only">{t("details.loading")}</span>
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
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
        <>
          <div className="rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-4">
                <UserAvatar
                  id={user.id}
                  name={accountName(user)}
                  image={user.image}
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="truncate text-3xl leading-tight font-extrabold text-foreground sm:text-4xl sm:leading-tight">
                      {accountName(user)}
                    </h1>
                    <AccountRoleBadge role={user.role} />
                    <AccountLockBadge user={user} checkedAt={now} />
                    {user.planTier && (
                      <Badge
                        variant="outline"
                        className="border-transparent bg-brand-secondary text-xs capitalize text-brand-secondary-foreground"
                      >
                        <Sparkles className="mr-1 size-3" aria-hidden />
                        {user.planTier}
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-sm text-muted-foreground">
                    {user.email}
                  </p>
                </div>
              </div>

              {canManageConfig && (
                <Button
                  ref={lockTriggerRef}
                  type="button"
                  variant={locked ? "outline" : "destructive"}
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    setLockError(null);
                    setLockOpen(true);
                  }}
                >
                  {locked ? (
                    <UnlockKeyhole className="size-4" aria-hidden />
                  ) : (
                    <LockKeyhole className="size-4" aria-hidden />
                  )}
                  {locked ? t("actions.unlock") : t("actions.lock")}
                </Button>
              )}
            </div>

            {user.role !== "admin" && (
              <div className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-muted px-3.5 py-2.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t("details.kpi.coinBalance")}
                  </p>
                  <p className="mt-1 flex items-center gap-1.5 text-lg font-bold text-foreground tabular-nums">
                    <Coins className="size-4 text-tone-sun" aria-hidden />{" "}
                    {/* gate-ignore: semantic coin icon */}
                    {t("details.kpi.coinsUnit", {
                      count: fmt.number(user.coinBalance),
                    })}
                  </p>
                </div>

                {user.role === "recruiter" ? (
                  <>
                    <div className="rounded-xl bg-muted px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-muted-foreground">
                          {t("details.kpi.questionBank")}
                        </p>
                        {user.questionBankCustomLimit !== null && (
                          <Badge
                            variant="outline"
                            className="h-5 border-transparent bg-brand-secondary px-1.5 text-xs text-brand-secondary-foreground"
                          >
                            {t("table.custom")}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 flex items-center gap-1.5 text-lg font-bold text-foreground tabular-nums">
                        <BookOpen
                          className="size-4 text-brand-primary-ink"
                          aria-hidden
                        />
                        {user.questionBankActiveCount} /{" "}
                        {fmt.number(user.questionBankLimit)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-muted px-3.5 py-2.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        {t("details.kpi.activePostings")}
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-lg font-bold text-foreground tabular-nums">
                        <Briefcase
                          className="size-4 text-muted-foreground"
                          aria-hidden
                        />
                        {fmt.number(user.activeJobPostingsCount)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-muted px-3.5 py-2.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        {t("details.kpi.slotAndAi")}
                      </p>
                      <p className="mt-1 text-lg font-bold text-foreground tabular-nums">
                        {t("details.kpi.slotAndAiValue", {
                          slot: fmt.number(user.interviewSlotPriceCoins),
                          ai: fmt.number(user.dailyAiActionsLimit),
                        })}
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-xl bg-muted px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-muted-foreground">
                          {t("details.kpi.practicePrice")}
                        </p>
                        {user.practicePriceCustom !== null && (
                          <Badge
                            variant="outline"
                            className="h-5 border-transparent bg-brand-secondary px-1.5 text-xs text-brand-secondary-foreground"
                          >
                            {t("table.custom")}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-lg font-bold text-foreground tabular-nums">
                        {user.practicePriceCoins === 0
                          ? t("details.kpi.freeZeroCoins")
                          : t("details.kpi.coinsUnit", {
                              count: fmt.number(user.practicePriceCoins),
                            })}
                      </p>
                    </div>
                    <div className="rounded-xl bg-muted px-3.5 py-2.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        {t("details.kpi.dailyAiLimit")}
                      </p>
                      <p className="mt-1 text-lg font-bold text-foreground tabular-nums">
                        {t("details.kpi.perDay", {
                          count: fmt.number(user.dailyAiActionsLimit),
                        })}
                      </p>
                    </div>
                    <div className="rounded-xl bg-muted px-3.5 py-2.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        {t("details.kpi.configMode")}
                      </p>
                      <p className="mt-1 text-sm font-semibold text-foreground">
                        {user.hasCustomConfig
                          ? t("details.kpi.customOverridesActive")
                          : t("details.kpi.inheritingDefaults")}
                      </p>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <Tabs defaultValue={resolvedDefaultTab} className="space-y-5">
            <TabsList className="h-auto w-full flex-wrap justify-start">
              <TabsTrigger value="overview">
                {t("details.tabs.overview")}
              </TabsTrigger>
              <TabsTrigger value="usage">Usage &amp; AI Cost</TabsTrigger>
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
              {canManageConfig && user.role === "recruiter" && (
                <TabsTrigger value="limits">
                  {t("details.tabs.limits")}
                </TabsTrigger>
              )}
              {canManageConfig && (
                <TabsTrigger value="history" className="gap-1.5">
                  <History className="size-3.5" aria-hidden />
                  {t("details.tabs.history")}
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="overview" className="space-y-4">
              <div className="rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
                <h2 className="text-xl leading-tight font-bold text-foreground">
                  {t("details.metadataTitle")}
                </h2>
                <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("details.emailVerification")}
                    </dt>
                    <dd className="mt-0.5 font-medium">
                      {user.emailVerified
                        ? t("details.verified")
                        : t("details.notVerified")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("details.created")}
                    </dt>
                    <dd className="mt-0.5 font-medium tabular-nums">
                      {accountDate(user.createdAt, fmt)}
                    </dd>
                  </div>
                  {user.updatedAt && (
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        {t("details.lastUpdated")}
                      </dt>
                      <dd className="mt-0.5 font-medium tabular-nums">
                        {accountDate(user.updatedAt, fmt)}
                      </dd>
                    </div>
                  )}
                  <div className="sm:col-span-2 lg:col-span-3">
                    <dt className="text-xs text-muted-foreground">
                      {t("details.accountId")}
                    </dt>
                    <dd className="mt-0.5 font-mono text-xs break-all">
                      {user.id}
                    </dd>
                  </div>
                </dl>
              </div>

              {(locked || expired) && (
                <div className="space-y-2 rounded-xl bg-tone-rose-soft p-5 text-sm">
                  <h3 className="font-bold">
                    {expired
                      ? t("details.previousReason")
                      : t("details.recordedReason")}
                  </h3>
                  <p className="break-words text-muted-foreground">
                    {user.banReason || t("lockState.noReason")}
                  </p>
                  {user.banExpires && (
                    <p className="text-xs text-muted-foreground">
                      {locked
                        ? t("lockState.until", {
                            date: accountDate(user.banExpires, fmt),
                          })
                        : t("details.expired", {
                            date: accountDate(user.banExpires, fmt),
                          })}
                    </p>
                  )}
                </div>
              )}

              {user.role === "admin" && (
                <p className="text-xs text-muted-foreground">
                  {t("details.adminReadOnly")}
                </p>
              )}
            </TabsContent>

            <TabsContent value="usage">
              <AdminAccountUsageCard userId={user.id} />
            </TabsContent>
            {canManageCoins && (
              <TabsContent value="coins">
                <AccountCoinsPanel
                  key={`${user.id}:${user.coinBalance}`}
                  user={user}
                  errorsT={errorsT}
                  onUpdated={syncUpdatedAccount}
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
                />
              </TabsContent>
            )}

            {canManageConfig && user.role === "recruiter" && (
              <TabsContent value="limits">
                <AccountLimitsPanel userId={user.id} />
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

          {lockOpen && (
            <AccountLockDialog
              // An expired lock is not a lock: the dialog offers Lock again, as the list does.
              user={{ ...user, banned: locked }}
              pending={lockMutation.isPending}
              blocked={lockMutation.isPending}
              error={lockError}
              onCancel={() => setLockOpen(false)}
              onRestoreFocus={() => lockTriggerRef.current?.focus()}
              onConfirm={async (action) => {
                await lockMutation.mutateAsync(action);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
