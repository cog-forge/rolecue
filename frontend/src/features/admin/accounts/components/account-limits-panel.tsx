"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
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
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const { date } = useFormatters();
  const dateTime = (v: string) => date(v, "calendarDayTime");
  const key = adminQuestionBankKeys.accountEntitlements(userId);
  const query = useQuery({
    queryKey: key,
    queryFn: () => adminGetAccount(userId),
  });
  const [editing, setEditing] = useState<Entitlement | null>(null);

  const clear = useMutation({
    mutationFn: (k: string) =>
      adminClearOverride(userId, k, "override removed"),
    onSuccess: () => void cache.invalidateQueries({ queryKey: key }),
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  if (query.isLoading) return <Skeleton className="h-48 w-full" />;
  const overrides = new Map(
    (query.data?.overrides ?? []).map((o) => [o.key, o]),
  );

  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-5"
      aria-labelledby="acct-limits-h"
    >
      <div>
        <h2 id="acct-limits-h" className="text-base font-semibold">
          {t("title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">{t("limit")}</th>
              <th className="py-2 pr-3 font-medium">{t("value")}</th>
              <th className="py-2 pr-3 font-medium">{t("usage")}</th>
              <th className="py-2 pr-3 font-medium">{t("source")}</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {(query.data?.effective ?? []).map((e) => {
              const ov = overrides.get(e.key);
              return (
                <tr key={e.key} className="border-b last:border-0 align-top">
                  <td className="py-2 pr-3">
                    <div className="font-medium">{e.description}</div>
                    <code className="text-xs text-muted-foreground">
                      {e.key}
                    </code>
                  </td>
                  <td className="py-2 pr-3 tabular-nums">
                    {typeof e.value === "boolean"
                      ? e.value
                        ? t("on")
                        : t("off")
                      : e.value}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">
                    {e.usage != null ? e.usage : "—"}
                  </td>
                  <td className="py-2 pr-3">
                    <Badge
                      variant={e.source === "override" ? "default" : "outline"}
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
                  <td className="py-2 text-right whitespace-nowrap">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setEditing(e)}
                    >
                      {t("override")}
                    </Button>
                    {ov && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => clear.mutate(e.key)}
                        disabled={clear.isPending}
                      >
                        {t("remove")}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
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

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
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
                onChange={(e) => setValue(e.target.value)}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              >
                <option value="true">{t("on")}</option>
                <option value="false">{t("off")}</option>
              </select>
            ) : (
              <Input
                id="ov-value"
                type="number"
                min={0}
                value={value}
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
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("reasonPlaceholder")}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ov-expires">{t("expiry")}</Label>
            <Input
              id="ov-expires"
              type="date"
              value={expires}
              onChange={(e) => setExpires(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("expiryHint")}</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            disabled={
              reason.trim().length < 3 || value === "" || save.isPending
            }
            onClick={() => save.mutate()}
          >
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
