"use client";

import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { reauthenticationHref } from "@/features/auth/utils/auth-navigation";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  SecurityPanel,
  SecurityRow,
  SecuritySection,
} from "@/features/auth/components/security-section";
import { useEndLocalSession } from "@/features/auth/hooks/use-sign-out";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { authClient } from "@/lib/auth/client";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useQuery } from "@tanstack/react-query";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { AlertCircle, Download, LoaderCircle, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import {
  deleteMyAccount,
  ERASURE_CONFIRMATION,
  EXPORT_LINK_MINUTES,
  fetchErasureRequirements,
  fetchMyDataExport,
} from "../api/account";

// Saves the export as a file. The object URL is revoked right after the click.
function saveJson(data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "rolecue-data-export.json";
  document.body.append(link);
  link.click();
  link.remove();
  // Revoking at once can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AccountDataSettings() {
  const t = useTranslations("auth.security.data");
  const message = useApiErrorMessage();
  const user = useSessionUser();
  const [pending, setPending] = useState(false);

  async function download() {
    if (pending) return;
    setPending(true);
    try {
      saveJson(await fetchMyDataExport());
      gooeyToast.success(t("readyTitle"), {
        description: t("readyDescription"),
      });
    } catch (error) {
      gooeyToast.error(t("failedTitle"), {
        description: message(error, t("failedDescription")),
      });
    } finally {
      setPending(false);
    }
  }

  // The API has no export for Administrators.
  if (user.role === "admin") return null;
  return (
    <SecuritySection id="account-data" title={t("title")}>
      <SecurityPanel>
        <SecurityRow
          icon={<Download />}
          title={t("rowTitle")}
          description={t("rowDescription", { minutes: EXPORT_LINK_MINUTES })}
          action={
            <Button
              variant="outline"
              className="min-h-11"
              disabled={pending}
              aria-busy={pending}
              onClick={() => void download()}
            >
              {pending && <LoaderCircle className="animate-spin" aria-hidden />}
              {pending ? t("preparing") : t("download")}
            </Button>
          }
        />
      </SecurityPanel>
    </SecuritySection>
  );
}

export function DeleteAccountSettings() {
  const t = useTranslations("auth.security.danger");
  const tRequest = useTranslations("auth.security.request");
  const user = useSessionUser();
  const [open, setOpen] = useState(false);
  // Administrator accounts are refused by the API (ADMIN_CANNOT_SELF_DELETE).
  if (user.role === "admin") return null;
  return (
    <SecuritySection id="delete-account" title={t("title")}>
      <SecurityPanel>
        <SecurityRow
          icon={<Trash2 />}
          title={t("rowTitle")}
          description={t("rowDescription")}
          action={
            <Button
              variant="destructive"
              className="min-h-11"
              onClick={() => setOpen(true)}
            >
              {t("open")}
            </Button>
          }
        />
      </SecurityPanel>
      <DeleteAccountDialog open={open} onOpenChange={setOpen} />
    </SecuritySection>
  );
}

// The typed word lives inside the dialog content, so closing the dialog drops it. While the request
// runs, Esc and outside clicks are ignored so the outcome is never lost.
function DeleteAccountDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        onOpenChange(next);
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-md"
      >
        <DeleteAccountForm
          onBusyChange={setBusy}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function DeleteAccountForm({
  onBusyChange,
  onCancel,
}: {
  onBusyChange: (busy: boolean) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("auth.security.danger");
  const tRequest = useTranslations("auth.security.request");
  const message = useApiErrorMessage();
  const user = useSessionUser();
  const endLocalSession = useEndLocalSession();
  const inputId = useId();
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [forfeit, setForfeit] = useState(false);
  // Read each time the dialog opens: the balance and pending payments change.
  const requirements = useQuery({
    queryKey: ["account", "deletion-requirements"],
    queryFn: ({ signal }) => fetchErasureRequirements(signal),
    retry: false,
    gcTime: 0,
  });
  const needs = requirements.data;
  const askPassword = needs?.has_password === true;
  const askCode = !askPassword && needs?.has_totp === true;
  const signInAgain =
    needs !== undefined && !askPassword && !askCode && !needs.recent_sign_in;
  const coins = needs?.wallet_balance ?? 0;
  const ready =
    needs !== undefined &&
    !needs.pending_payment &&
    !signInAgain &&
    (!askPassword || password !== "") &&
    (!askCode || code.trim() !== "") &&
    (coins <= 0 || forfeit);
  const matches = typed.trim() === ERASURE_CONFIRMATION;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!matches || !ready || pending) return;
    setPending(true);
    onBusyChange(true);
    setError(null);
    try {
      await deleteMyAccount({
        ...(askPassword && { password }),
        ...(askCode && { totp_code: code.trim() }),
        ...(coins > 0 && { forfeit_balance: forfeit }),
      });
    } catch (failure) {
      setError(message(failure));
      setPending(false);
      onBusyChange(false);
      return;
    }
    // The API already removed the session; this call only clears the cookie, so its failure is moot.
    try {
      await authClient.signOut();
    } catch {
      // nothing to recover: the account is gone
    }
    gooeyToast.success(t("deletedTitle"), {
      description: t("deletedDescription"),
    });
    onBusyChange(false);
    await endLocalSession();
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{t("dialogTitle")}</DialogTitle>
        <DialogDescription>{t("dialogDescription")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5 rounded-lg bg-tone-rose-soft px-3 py-2 text-sm text-foreground">
        <p>{t("walletWarning")}</p>
        {user.role === "recruiter" && <p>{t("recruiterWarning")}</p>}
      </div>
      {user.email && (
        <p className="rounded-lg bg-tone-rose-soft px-3 py-2 text-sm font-medium text-foreground wrap-anywhere">
          {user.email}
        </p>
      )}
      {requirements.isPending && (
        <div role="status">
          <Skeleton className="h-16 rounded-lg" />
          <span className="sr-only">{t("checking")}</span>
        </div>
      )}
      {requirements.isError && (
        <ErrorState
          variant="compact"
          title={t("checkFailed")}
          description={message(requirements.error)}
          onRetry={() => void requirements.refetch()}
          retryLabel={t("retry")}
          isRetrying={requirements.isFetching}
        />
      )}
      {needs?.pending_payment && (
        <p className="text-sm text-destructive">{t("pendingPayment")}</p>
      )}
      {signInAgain && (
        <div className="space-y-2 rounded-lg bg-tone-rose-soft p-3 text-sm">
          <p className="text-destructive">{t("signInAgain")}</p>
          <Button asChild size="sm" variant="outline" className="h-9">
            <Link href={reauthenticationHref(routes.settings)}>
              {tRequest("signInAgain")}
            </Link>
          </Button>
        </div>
      )}
      {askPassword && (
        <div className="space-y-2">
          <label
            htmlFor={`${inputId}-password`}
            className="text-sm font-medium"
          >
            {t("passwordLabel")}
          </label>
          <Input
            id={`${inputId}-password`}
            type="password"
            autoComplete="current-password"
            value={password}
            disabled={pending}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
      )}
      {askCode && (
        <div className="space-y-2">
          <label htmlFor={`${inputId}-code`} className="text-sm font-medium">
            {t("codeLabel")}
          </label>
          <Input
            id={`${inputId}-code`}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            value={code}
            disabled={pending}
            onChange={(event) => setCode(event.target.value)}
          />
        </div>
      )}
      {coins > 0 && (
        <label className="flex cursor-pointer items-start gap-2 text-sm">
          <Checkbox
            checked={forfeit}
            disabled={pending}
            onCheckedChange={(value) => setForfeit(value === true)}
          />
          <span>{t("forfeit", { coins })}</span>
        </label>
      )}
      <div className="space-y-2">
        <label htmlFor={inputId} className="text-sm font-medium">
          {t("confirmLabel", { word: t("confirmWord") })}
        </label>
        <Input
          id={inputId}
          value={typed}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          disabled={pending}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          onChange={(event) => setTyped(event.target.value)}
        />
        {error && (
          <div
            id={`${inputId}-error`}
            role="alert"
            className="flex items-start gap-2 rounded-lg bg-tone-rose-soft p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>{error}</p>
          </div>
        )}
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={pending}
          onClick={onCancel}
        >
          {t("cancel")}
        </Button>
        <Button
          type="submit"
          variant="destructive"
          className="min-h-11"
          disabled={!matches || !ready || pending}
          aria-busy={pending}
        >
          {pending && <LoaderCircle className="animate-spin" aria-hidden />}
          {pending ? t("deleting") : t("confirm")}
        </Button>
      </DialogFooter>
    </form>
  );
}
