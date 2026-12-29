"use client";

import { useState } from "react";
import { SectionHeading } from "@/components/ui/section-heading";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { LoaderCircle, SlidersHorizontal, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { Label } from "@/components/ui/label";
import { TableSkeleton } from "@/components/ui/skeleton-presets";
import { adminQuestionBankKeys } from "@/features/admin/question-bank/api/keys";
import {
  adminClearOverride,
  adminGetAccount,
  adminSetOverride,
} from "@/features/recruiter/question-bank-v2/api/qbank2";
import type { Entitlement } from "@/features/recruiter/question-bank-v2/api/types";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";

// Effective Question Bank limits of one account, where each value comes from, and the override form (spec §6.4).
export function AccountLimitsPanel({ userId }: { userId: string }) {
  const t = useTranslations("qbank.admin.limits");
  const tCommon = useTranslations("common");
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const { date } = useFormatters();
  const dateTime = (v: string) => date(v, "calendarDayTime");
  const key = adminQuestionBankKeys.accountEntitlements(userId);
  const query = useQuery({
    queryKey: key,
    queryFn: () => adminGetAccount(userId),
    retry: false,
  });
  const [editing, setEditing] = useState<Entitlement | null>(null);
  const [removing, setRemoving] = useState<Entitlement | null>(null);

  const clear = useMutation({
    mutationFn: (k: string) =>
      adminClearOverride(userId, k, "override removed"),
    onSuccess: () => {
      setRemoving(null);
      gooeyToast.success(t("removed"));
      void cache.invalidateQueries({ queryKey: key });
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  if (query.isPending) {
    return (
      <div role="status">
        <span className="sr-only">{t("loadingLabel")}</span>
        <div aria-hidden>
          <TableSkeleton rows={4} columns={4} />
        </div>
      </div>
    );
  }

  if (query.isError) {
    return (
      <ErrorState
        variant="inline"
        title={t("loadFailedTitle")}
        description={t("loadFailedDescription")}
        onRetry={() => void query.refetch()}
        retryLabel={tCommon("actions.retry")}
        isRetrying={query.isFetching}
      />
    );
  }

  const effective = query.data?.effective ?? [];
  const overrides = new Map(
    (query.data?.overrides ?? []).map((o) => [o.key, o]),
  );

  return (
    <section
      className="space-y-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5"
      aria-labelledby="acct-limits-h"
    >
      <SectionHeading
        id="acct-limits-h"
        title={t("title")}
        hint={t("description")}
      />
      {effective.length === 0 ? (
        <EmptyState
          variant="plain"
          icons={[SlidersHorizontal]}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[540px] text-sm">
            <thead className="bg-muted">
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th scope="col" className="px-3 py-2.5 font-medium">
                  {t("limit")}
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  {t("value")}
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  {t("usage")}
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  {t("source")}
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  <span className="sr-only">{t("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {effective.map((e) => {
                const ov = overrides.get(e.key);
                return (
                  <tr
                    key={e.key}
                    className="border-b align-top last:border-0 hover:bg-muted/30"
                  >
                    <td className="px-3 py-3">
                      <div className="font-medium">{e.description}</div>
                      <code className="text-xs text-muted-foreground">
                        {e.key}
                      </code>
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      {typeof e.value === "boolean"
                        ? e.value
                          ? t("on")
                          : t("off")
                        : e.value}
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      {e.usage != null ? e.usage : "—"}
                    </td>
                    <td className="px-3 py-3">
                      <Badge
                        variant={
                          e.source === "override" ? "default" : "outline"
                        }
                      >
                        {t(`sources.${e.source}`)}
                      </Badge>
                      {ov && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {ov.reason}
                          {ov.expires_at
                            ? ` · ${t("expires", { date: dateTime(ov.expires_at) })}`
                            : ""}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setEditing(e)}
                        >
                          <SlidersHorizontal className="size-3.5" aria-hidden />
                          {t("override")}
                        </Button>
                        {ov && (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => setRemoving(e)}
                            disabled={clear.isPending}
                          >
                            <Trash2 className="size-3.5" aria-hidden />
                            {t("remove")}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t("downgradeNote")}</p>
      {editing && (
        <OverrideDialog
          key={editing.key}
          userId={userId}
          entitlement={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void cache.invalidateQueries({ queryKey: key });
          }}
        />
      )}
      {removing && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !clear.isPending) setRemoving(null);
          }}
        >
          <DialogContent
            className="sm:max-w-md"
            onEscapeKeyDown={(event) => {
              if (clear.isPending) event.preventDefault();
            }}
            onPointerDownOutside={(event) => {
              if (clear.isPending) event.preventDefault();
            }}
          >
            <DialogHeader>
              <DialogTitle>{t("removeConfirmTitle")}</DialogTitle>
              <DialogDescription>
                {t("removeConfirmDescription", { name: removing.description })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={clear.isPending}
                onClick={() => setRemoving(null)}
              >
                {t("cancel")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={clear.isPending}
                aria-busy={clear.isPending}
                onClick={() => {
                  if (clear.isPending) return;
                  clear.mutate(removing.key);
                }}
              >
                {clear.isPending && (
                  <LoaderCircle
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                )}
                {clear.isPending ? t("removing") : t("removeConfirmAction")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

function OverrideDialog({
  userId,
  entitlement,
  onClose,
  onSaved,
}: {
  userId: string;
  entitlement: Entitlement;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("qbank.admin.limits");
  const errorMessage = useApiErrorMessage();
  const isBool = typeof entitlement.value === "boolean";
  const [value, setValue] = useState(String(entitlement.value));
  const [reason, setReason] = useState("");
  const [expires, setExpires] = useState("");

  const save = useMutation({
    mutationFn: () =>
      adminSetOverride(userId, entitlement.key, {
        value: isBool ? value === "true" : Number(value),
        reason: reason.trim(),
        expires_at: expires
          ? new Date(`${expires}T23:59:59`).toISOString()
          : null,
      }),
    onSuccess: () => {
      gooeyToast.success(t("saved"));
      onSaved();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const today = new Date().toISOString().slice(0, 10);
  const valueValid = isBool || /^\d+$/.test(value.trim());
  const expiryValid = expires === "" || expires >= today;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-md"
        onEscapeKeyDown={(event) => {
          if (save.isPending) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (save.isPending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("overrideTitle")}</DialogTitle>
          <DialogDescription>{entitlement.description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="ov-value">{t("value")}</Label>
            {isBool ? (
              <select
                id="ov-value"
                value={value}
                disabled={save.isPending}
                onChange={(e) => setValue(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <option value="true">{t("on")}</option>
                <option value="false">{t("off")}</option>
              </select>
            ) : (
              <Input
                id="ov-value"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={value}
                disabled={save.isPending}
                aria-invalid={value !== "" && !valueValid}
                onChange={(e) => setValue(e.target.value)}
              />
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="ov-reason">{t("reason")}</Label>
            <Input
              id="ov-reason"
              value={reason}
              maxLength={300}
              disabled={save.isPending}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("reasonPlaceholder")}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ov-expires">{t("expiry")}</Label>
            <Input
              id="ov-expires"
              type="date"
              min={today}
              value={expires}
              disabled={save.isPending}
              aria-invalid={!expiryValid}
              onChange={(e) => setExpires(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("expiryHint")}</p>
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={save.isPending}
            onClick={onClose}
          >
            {t("cancel")}
          </Button>
          <Button
            type="button"
            disabled={
              reason.trim().length < 3 ||
              value === "" ||
              !valueValid ||
              !expiryValid ||
              save.isPending
            }
            aria-busy={save.isPending}
            onClick={() => {
              if (save.isPending) return;
              save.mutate();
            }}
          >
            {save.isPending && (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden
              />
            )}
            {save.isPending ? t("saving") : t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
