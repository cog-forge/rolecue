"use client";

import { useRef, useState } from "react";
import { SectionHeading } from "@/components/ui/section-heading";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import {
  CircleAlert,
  LoaderCircle,
  Lock,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { gooeyToast } from "@/components/ui/goey-toaster";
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
import { routes } from "@/config/routes";
import { adminQuestionBankKeys } from "../api/keys";
import {
  adminGetDefinitions,
  adminSetDefault,
} from "@/features/recruiter/question-bank-v2/api/qbank2";
import type { EntitlementDefinition } from "@/features/recruiter/question-bank-v2/api/types";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";

type PendingDefaultChange = {
  def: EntitlementDefinition;
  nextValue: number | boolean;
  onRevert: () => void;
};

// Unified global limits for all users. Account-specific overrides live on each account's Limits tab.
export function AdminEntitlements() {
  const t = useTranslations("qbank.admin");
  const tCommon = useTranslations("common");
  const defs = useQuery({
    queryKey: adminQuestionBankKeys.entitlementDefinitions(),
    queryFn: () => adminGetDefinitions(),
  });

  const isLoading = defs.isPending;
  const isError = defs.isError;
  const isFetching = defs.isFetching;
  const definitions = defs.data ?? [];

  const refetchAll = () => {
    void defs.refetch();
  };

  return (
    <section className="w-full min-w-0 space-y-6" aria-label={t("plansTitle")}>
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
            <div className="space-y-3 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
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
        <Defaults defs={definitions} />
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
  if (!Number.isInteger(value)) return t("integerError");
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

// The API describes each limit in English; the screen names it in the viewer's language.
function useDefinitionName() {
  const t = useTranslations("qbank.admin.definitions");
  const locale = useLocale();
  return (def: EntitlementDefinition) => {
    const key = def.key.replace(/^qbank\./, "") as Parameters<typeof t>[0];
    return locale !== "en" && t.has(key) ? t(key) : def.description;
  };
}

function Defaults({ defs }: { defs: EntitlementDefinition[] }) {
  const t = useTranslations("qbank.admin");
  const definitionName = useDefinitionName();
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
      className="space-y-4 rounded-3xl bg-card p-6 shadow-card ring-1 ring-border/70"
      aria-labelledby="ent-defaults-h"
    >
      <SectionHeading
        id="ent-defaults-h"
        icon={SlidersHorizontal}
        title={t("defaultsTitle")}
        hint={t("defaultsHint")}
      />
      <ul className="divide-y divide-border rounded-lg border border-border">
        {defs.map((d) => {
          const managedElsewhere = d.key === "qbank.max_active_questions";
          return (
            <li
              key={d.key}
              className="flex flex-wrap items-center gap-3 px-3.5 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium" title={d.key}>
                  {definitionName(d)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Cell
                  def={d}
                  ariaLabel={t("defaultAriaLabel", { name: definitionName(d) })}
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
                    name: definitionName(confirming.def),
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
              className="flex items-start gap-2 rounded-xl bg-tone-rose-soft p-3 text-sm"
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

function Cell({
  def,
  ariaLabel,
  value,
  disabled,
  pending,
  onSave,
}: {
  def: EntitlementDefinition;
  ariaLabel: string;
  value: number | boolean | undefined;
  disabled?: boolean;
  pending?: boolean;
  onSave: (v: number | boolean | null, onRevert: () => void) => void;
}) {
  const t = useTranslations("qbank.admin");
  const serialized = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(serialized);
  const committedRef = useRef(false);

  const [syncedFrom, setSyncedFrom] = useState(serialized);
  if (syncedFrom !== serialized) {
    setSyncedFrom(serialized);
    setDraft(serialized);
  }

  const revert = () => {
    committedRef.current = false;
    setDraft(serialized);
  };

  const commit = () => {
    if (disabled || pending || committedRef.current) return;
    if (draft === serialized) return;
    committedRef.current = true;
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
          className="h-9 cursor-pointer rounded-md border border-border bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <option value="">—</option>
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
        className="h-9 w-24 tabular-nums"
        onChange={(e) => {
          committedRef.current = false;
          setDraft(e.target.value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
            e.currentTarget.blur();
          }
          if (e.key === "Escape") revert();
        }}
      />
      {pending && (
        <LoaderCircle
          className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
          aria-hidden
        />
      )}
    </div>
  );
}
