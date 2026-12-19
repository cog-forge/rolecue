"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  CircleAlert,
  LoaderCircle,
  Layers,
  Lock,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { gooeyToast } from "goey-toast";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { TableSkeleton } from "@/components/ui/skeleton-presets";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { routes } from "@/config/routes";
import { adminQuestionBankKeys } from "../api/keys";
import {
  adminGetDefinitions,
  adminGetPlans,
  adminSetDefault,
  adminSetPlan,
} from "@/features/recruiter/question-bank-v2/api/qbank2";
import type { EntitlementDefinition } from "@/features/recruiter/question-bank-v2/api/types";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";

// One hue per plan, so its column is recognised without reading the header.
const TIER_HUE: Record<string, string> = {
  starter: "bg-sky-500/15 text-sky-800 dark:text-sky-200", // gate-ignore: semantic plan hue (UI-RULES §1b)
  growth: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200", // gate-ignore: semantic plan hue (UI-RULES §1b)
  enterprise: "bg-violet-500/15 text-violet-800 dark:text-violet-200", // gate-ignore: semantic plan hue (UI-RULES §1b)
  scholarship: "bg-amber-500/15 text-amber-900 dark:text-amber-200", // gate-ignore: semantic plan hue (UI-RULES §1b)
  vip: "bg-rose-500/15 text-rose-800 dark:text-rose-200", // gate-ignore: semantic plan hue (UI-RULES §1b)
};

const TIERS = [
  "starter",
  "growth",
  "enterprise",
  "scholarship",
  "vip",
] as const;

type PendingDefaultChange = {
  def: EntitlementDefinition;
  nextValue: number | boolean;
  onRevert: () => void;
};

// System defaults and the plan matrix (spec §6.4). Account overrides live on each account's Limits tab.
export function AdminEntitlements() {
  const t = useTranslations("qbank.admin");
  const tCommon = useTranslations("common");
  const defs = useQuery({
    queryKey: adminQuestionBankKeys.entitlementDefinitions(),
    queryFn: () => adminGetDefinitions(),
  });
  const plans = useQuery({
    queryKey: adminQuestionBankKeys.entitlementPlans(),
    queryFn: () => adminGetPlans(),
  });

  const isLoading = defs.isPending || plans.isPending;
  const isError = defs.isError || plans.isError;
  const isFetching = defs.isFetching || plans.isFetching;
  const definitions = defs.data ?? [];

  const refetchAll = () => {
    void defs.refetch();
    void plans.refetch();
  };

  return (
    <section
      className="mx-auto w-full max-w-6xl min-w-0 space-y-6"
      aria-label={t("plansTitle")}
    >
      <PageHeader
        title={t("plansTitle")}
        description={t("plansDescription")}
        actions={
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-full px-4"
            disabled={isFetching}
            aria-busy={isFetching}
            onClick={refetchAll}
          >
            <RefreshCw
              className={cn("size-4", isFetching && "motion-safe:animate-spin")}
              aria-hidden
            />
            {t("refresh")}
          </Button>
        }
      />

      {isLoading ? (
        <div role="status" aria-label={t("loadingLabel")} className="space-y-6">
          <div aria-hidden className="space-y-6">
            <div className="space-y-3 rounded-xl border border-border bg-card p-5">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-4 w-64" />
              <div className="divide-y rounded-lg border border-border">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-4 px-3 py-3"
                  >
                    <div className="space-y-1.5">
                      <Skeleton className="h-4 w-48" />
                      <Skeleton className="h-3 w-36" />
                    </div>
                    <Skeleton className="h-9 w-24 rounded-md" />
                  </div>
                ))}
              </div>
            </div>
            <TableSkeleton rows={4} columns={6} />
          </div>
          <span className="sr-only">{t("loadingLabel")}</span>
        </div>
      ) : isError ? (
        <ErrorState
          title={t("loadFailedTitle")}
          description={t("loadFailedDescription")}
          onRetry={refetchAll}
          isRetrying={isFetching}
          retryLabel={tCommon("actions.tryAgain")}
        />
      ) : definitions.length === 0 ? (
        <EmptyState
          icons={[SlidersHorizontal]}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
          action={{
            label: t("refresh"),
            onClick: refetchAll,
            icon: RefreshCw,
            variant: "outline",
          }}
        />
      ) : (
        <>
          <Defaults defs={definitions} />
          <Matrix defs={definitions} plans={plans.data ?? {}} />
        </>
      )}
    </section>
  );
}

function parseValue(
  def: EntitlementDefinition,
  raw: string,
): number | boolean | null {
  if (def.value_type === "bool") return raw === "true";
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function validateNumber(
  def: EntitlementDefinition,
  value: number,
  t: ReturnType<typeof useTranslations<"qbank.admin">>,
): string | null {
  const min = def.min_value ?? 0;
  if (value < min) {
    return def.max_value != null
      ? t("rangeError", { min, max: def.max_value })
      : t("minError", { min });
  }
  if (def.max_value != null && value > def.max_value) {
    return t("rangeError", { min, max: def.max_value });
  }
  return null;
}

function formatEntitlementValue(
  value: number | boolean,
  t: ReturnType<typeof useTranslations<"qbank.admin">>,
) {
  if (typeof value === "boolean") return value ? t("on") : t("off");
  return String(value);
}

function Defaults({ defs }: { defs: EntitlementDefinition[] }) {
  const t = useTranslations("qbank.admin");
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [confirming, setConfirming] = useState<PendingDefaultChange | null>(
    null,
  );
  const save = useMutation({
    mutationFn: ({ key, value }: { key: string; value: number | boolean }) =>
      adminSetDefault(key, value),
    onSuccess: () => {
      setConfirming(null);
      void cache.invalidateQueries({
        queryKey: adminQuestionBankKeys.entitlementDefinitions(),
      });
      gooeyToast.success(t("saved"));
    },
  });

  const cancelConfirm = () => {
    if (save.isPending) return;
    confirming?.onRevert();
    save.reset();
    setConfirming(null);
  };

  return (
    <section
      className="space-y-4 rounded-xl border border-t-4 border-border border-t-sky-500 bg-card p-5" // gate-ignore: semantic panel hue (UI-RULES §1b)
      aria-labelledby="ent-defaults-h"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-300" // gate-ignore: semantic panel hue (UI-RULES §1b)
        >
          <SlidersHorizontal className="size-4.5" />
        </span>
        <div>
          <h2 id="ent-defaults-h" className="text-base font-semibold">
            {t("defaultsTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("defaultsHint")}</p>
        </div>
      </div>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {defs.map((d) => {
          const managedElsewhere = d.key === "qbank.max_active_questions";
          return (
            <li
              key={d.key}
              className="flex flex-wrap items-center gap-3 px-3.5 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{d.description}</p>
                <code className="text-xs text-muted-foreground">{d.key}</code>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Cell
                  def={d}
                  ariaLabel={t("defaultAriaLabel", { name: d.description })}
                  value={d.system_default}
                  disabled={managedElsewhere || save.isPending}
                  pending={save.isPending && save.variables?.key === d.key}
                  onSave={(v, onRevert) => {
                    if (v === null || save.isPending) return;
                    if (typeof v === "number") {
                      const err = validateNumber(d, v, t);
                      if (err) {
                        gooeyToast.error(err);
                        onRevert();
                        return;
                      }
                    }
                    save.reset();
                    setConfirming({ def: d, nextValue: v, onRevert });
                  }}
                />
                {managedElsewhere && (
                  <Link
                    href={routes.admin.businessSettings}
                    title={t("managedElsewhere")}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 text-xs font-medium text-brand-primary-ink transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Lock className="size-3 shrink-0" aria-hidden />
                    {t("editInBusinessSettings")}
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) cancelConfirm();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("confirmDefaultTitle")}</DialogTitle>
            <DialogDescription>
              {confirming
                ? t("confirmDefaultDescription", {
                    name: confirming.def.description,
                    from: formatEntitlementValue(
                      confirming.def.system_default,
                      t,
                    ),
                    to: formatEntitlementValue(confirming.nextValue, t),
                  })
                : null}
            </DialogDescription>
          </DialogHeader>
          {save.isError && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm"
            >
              <CircleAlert
                className="mt-0.5 size-4 shrink-0 text-destructive"
                aria-hidden
              />
              {errorMessage(save.error)}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-10"
              disabled={save.isPending}
              onClick={cancelConfirm}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              className="h-10"
              disabled={save.isPending || !confirming}
              aria-busy={save.isPending}
              onClick={() => {
                if (!confirming || save.isPending) return;
                save.mutate({
                  key: confirming.def.key,
                  value: confirming.nextValue,
                });
              }}
            >
              {save.isPending && (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              )}
              {save.isPending ? t("saving") : t("confirmDefaultAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Matrix({
  defs,
  plans,
}: {
  defs: EntitlementDefinition[];
  plans: Record<string, Record<string, number | boolean>>;
}) {
  const t = useTranslations("qbank.admin");
  const tTier = useTranslations("qbank.admin.tiers");
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [savingCell, setSavingCell] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: ({
      tier,
      key,
      value,
    }: {
      tier: string;
      key: string;
      value: number | boolean | null;
      onRevert: () => void;
    }) => adminSetPlan(tier, key, value),
    onMutate: ({ tier, key }) => {
      setSavingCell(`${tier}:${key}`);
    },
    onSuccess: () => {
      void cache.invalidateQueries({
        queryKey: adminQuestionBankKeys.entitlementPlans(),
      });
      gooeyToast.success(t("saved"));
    },
    onError: (e, variables) => {
      variables.onRevert();
      gooeyToast.error(errorMessage(e));
    },
    onSettled: () => {
      setSavingCell(null);
    },
  });
  return (
    <section
      className="space-y-4 rounded-xl border border-t-4 border-border border-t-violet-500 bg-card p-5" // gate-ignore: semantic panel hue (UI-RULES §1b)
      aria-labelledby="ent-plans-h"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-lg bg-violet-500/15 text-violet-700 dark:text-violet-300" // gate-ignore: semantic panel hue (UI-RULES §1b)
        >
          <Layers className="size-4.5" />
        </span>
        <div>
          <h2 id="ent-plans-h" className="text-base font-semibold">
            {t("matrixTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("matrixHint")}</p>
        </div>
      </div>
      <div className="overflow-hidden rounded-lg border border-border">
        <Table aria-label={t("matrixTitle")} className="min-w-[44rem]">
          <TableHeader className="bg-muted/40">
            <TableRow className="hover:bg-transparent">
              <TableHead
                scope="col"
                className="px-3.5 text-xs font-medium text-muted-foreground"
              >
                {t("limit")}
              </TableHead>
              {TIERS.map((tier) => (
                <TableHead
                  key={tier}
                  scope="col"
                  className="px-2.5 text-xs font-medium"
                >
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ${TIER_HUE[tier] ?? ""}`}
                  >
                    {tTier(tier)}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {defs.map((d) => (
              <TableRow key={d.key} className="border-border/70">
                <TableCell className="px-3.5 py-2.5 whitespace-normal">
                  <div className="font-medium">{d.description}</div>
                  <code className="text-xs text-muted-foreground">{d.key}</code>
                </TableCell>
                {TIERS.map((tier) => {
                  const cellId = `${tier}:${d.key}`;
                  const cellPending = savingCell === cellId;
                  return (
                    <TableCell key={tier} className="px-2.5 py-2.5">
                      <Cell
                        def={d}
                        ariaLabel={t("planAriaLabel", {
                          name: d.description,
                          tier: tTier(tier),
                        })}
                        clearAriaLabel={t("clearOverrideAria", {
                          name: d.description,
                          tier: tTier(tier),
                        })}
                        value={plans[tier]?.[d.key]}
                        placeholder={String(d.system_default)}
                        disabled={save.isPending}
                        pending={cellPending}
                        onSave={(v, onRevert) => {
                          if (save.isPending) return;
                          if (typeof v === "number") {
                            const err = validateNumber(d, v, t);
                            if (err) {
                              gooeyToast.error(err);
                              onRevert();
                              return;
                            }
                          }
                          save.mutate({ tier, key: d.key, value: v, onRevert });
                        }}
                      />
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function Cell({
  def,
  ariaLabel,
  clearAriaLabel,
  value,
  placeholder,
  disabled,
  pending,
  onSave,
}: {
  def: EntitlementDefinition;
  ariaLabel: string;
  clearAriaLabel?: string;
  value: number | boolean | undefined;
  placeholder?: string;
  disabled?: boolean;
  pending?: boolean;
  onSave: (v: number | boolean | null, onRevert: () => void) => void;
}) {
  const t = useTranslations("qbank.admin");
  const serialized = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(serialized);

  const [syncedFrom, setSyncedFrom] = useState(serialized);
  if (syncedFrom !== serialized) {
    setSyncedFrom(serialized);
    setDraft(serialized);
  }

  const revert = () => setDraft(serialized);

  const commit = () => {
    if (disabled || pending) return;
    if (draft === serialized) return;
    onSave(parseValue(def, draft), revert);
  };

  if (def.value_type === "bool") {
    return (
      <div className="flex items-center gap-1.5">
        <select
          aria-label={ariaLabel}
          aria-busy={pending}
          disabled={disabled || pending}
          value={draft}
          onChange={(e) => {
            const next = e.target.value;
            setDraft(next);
            onSave(next === "" ? null : next === "true", revert);
          }}
          className="h-9 cursor-pointer rounded-md border border-border bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <option value="">
            {placeholder !== undefined ? t("inherit") : "—"}
          </option>
          <option value="true">{t("on")}</option>
          <option value="false">{t("off")}</option>
        </select>
        {pending && (
          <LoaderCircle
            className="size-3.5 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
            aria-hidden
          />
        )}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <Input
        type="number"
        min={def.min_value ?? 0}
        max={def.max_value ?? undefined}
        aria-label={ariaLabel}
        aria-busy={pending}
        disabled={disabled || pending}
        value={draft}
        placeholder={placeholder}
        className="h-9 w-24 tabular-nums"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") revert();
        }}
      />
      {pending ? (
        <LoaderCircle
          className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
          aria-hidden
        />
      ) : (
        placeholder !== undefined &&
        draft !== "" && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={disabled}
            aria-label={clearAriaLabel ?? t("inherit")}
            title={t("inherit")}
            onClick={() => {
              setDraft("");
              onSave(null, revert);
            }}
          >
            <RotateCcw className="size-3.5" aria-hidden />
          </Button>
        )
      )}
    </div>
  );
}
