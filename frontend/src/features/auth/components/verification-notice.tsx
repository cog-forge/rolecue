"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { AlertCircle, CircleCheck, LoaderCircle, Mail } from "lucide-react";
import { gooeyToast } from "goey-toast";
import { Button } from "@/components/ui/button";
import { RoleCueMark } from "@/components/brand/rolecue-mark";
import { authClient } from "@/lib/auth/client";
import { routes } from "@/config/routes";
import { SignOutButton } from "./sign-out-button";

export function VerificationNotice({
  email,
  onRetry,
  checking,
}: {
  email: string;
  onRetry: () => void;
  checking: boolean;
}) {
  const t = useTranslations("auth.verification");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(false);

  async function send() {
    if (sending) return;
    setSending(true);
    setError(false);
    try {
      const result = await authClient.sendVerificationEmail({
        email,
        callbackURL: routes.afterEmailVerification,
      });
      if (result.error) throw new Error("Verification email failed");
      setSent(true);
      gooeyToast.success(t("sent"), {
        description: t("sentDescription"),
      });
    } catch {
      setError(true);
      gooeyToast.error(t("emailFailed"), {
        description: t("tryLater"),
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <section
        aria-labelledby="verification-title"
        className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center text-card-foreground shadow-sm sm:p-8"
      >
        <RoleCueMark className="mx-auto size-24 object-contain" />
        <h1
          id="verification-title"
          className="mt-4 text-2xl font-semibold tracking-tight"
        >
          {t("heading")}
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          {t("description")}
        </p>
        <p className="mt-3 break-all text-sm font-semibold text-foreground">
          {email}
        </p>
        {sent && (
          <div
            role="status"
            className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-(--rolecue-status-on-bg) px-3 py-2.5 text-sm text-(--rolecue-status-on-ink)"
          >
            <CircleCheck className="size-4 shrink-0" aria-hidden />
            <p>{t("checkInbox")}</p>
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
          >
            <AlertCircle className="size-4 shrink-0" aria-hidden />
            <p>{t("sendError")}</p>
          </div>
        )}
        <Button
          className="mt-6 h-11 w-full rounded-xl"
          onClick={() => void send()}
          disabled={sending}
          aria-busy={sending}
        >
          {sending ? (
            <LoaderCircle className="animate-spin" aria-hidden />
          ) : (
            <Mail aria-hidden />
          )}
          {sending ? t("sending") : sent ? t("resend") : t("send")}
        </Button>
        <Button
          variant="link"
          className="mt-2"
          onClick={onRetry}
          disabled={checking}
        >
          {t("verified")}
        </Button>
        <div className="mt-4 border-t border-border pt-4">
          <SignOutButton />
        </div>
      </section>
    </main>
  );
}
