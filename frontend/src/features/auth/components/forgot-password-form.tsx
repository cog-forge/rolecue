"use client";

import { RoleCueMark } from "@/components/brand/rolecue-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { routes } from "@/config/routes";
import { authClient } from "@/lib/auth/client";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, LoaderCircle, MailCheck } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { gooeyToast } from "goey-toast";
import { useShakeInvalidFields } from "../hooks/use-shake-invalid-fields";
import {
  createForgotPasswordSchema,
  type ForgotPasswordValues,
} from "../schemas/recovery-schema";
import { useTranslations } from "next-intl";

export function ForgotPasswordForm() {
  const t = useTranslations("auth.forgotPassword");
  const v = useTranslations("validation");
  const forgotPasswordSchema = useMemo(
    () => createForgotPasswordSchema(v),
    [v],
  );
  const [submitted, setSubmitted] = useState(false);
  const [requestError, setRequestError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
  });
  useShakeInvalidFields(formRef, submitCount);
  const submit = async ({ email }: ForgotPasswordValues) => {
    setRequestError("");
    try {
      const result = await authClient.requestPasswordReset({
        email,
        redirectTo: routes.resetPassword,
      });
      if (result.error) throw new Error("Password reset request failed");
      // Keep the response generic so the UI does not reveal whether an account exists.
      setSubmitted(true);
      gooeyToast.info(t("toastTitle"), {
        description: t("toastDescription"),
      });
    } catch {
      setRequestError(t("errorDescription"));
      gooeyToast.error(t("error"), {
        description: t("errorDescription"),
      });
    }
  };

  return (
    <div className="w-full">
      <header className="mb-6 text-center">
        <RoleCueMark className="mx-auto size-28 object-contain" priority />
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
          {t("title")}
        </h1>
        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
          {t("description")}
        </p>
      </header>
      {submitted ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-5 text-center text-sm leading-6 text-muted-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-200"
        >
          <span
            className="flex size-10 items-center justify-center rounded-xl bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)"
            aria-hidden
          >
            <MailCheck className="size-5" />
          </span>
          <p>{t("sent")}</p>
        </div>
      ) : (
        <form
          ref={formRef}
          onSubmit={handleSubmit(submit)}
          noValidate
          className="space-y-4"
        >
          <div
            className={`t-input-wrap space-y-1.5 ${errors.email ? "is-error" : ""}`}
          >
            <label
              htmlFor="forgot-email"
              className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              {t("email")}
            </label>
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              disabled={isSubmitting}
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? "forgot-email-error" : undefined}
              data-auth-input
              className={`t-input h-11 rounded-xl bg-card px-3.5 text-sm shadow-2xs sm:h-12 ${errors.email ? "is-error" : ""}`}
              {...register("email")}
            />
            {errors.email && (
              <p
                id="forgot-email-error"
                role="alert"
                className="t-error-msg text-xs font-medium text-destructive"
              >
                {errors.email.message}
              </p>
            )}
          </div>
          {requestError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>{requestError}</p>
            </div>
          )}
          <Button
            type="submit"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="h-11 w-full rounded-xl sm:h-12"
          >
            {isSubmitting && (
              <LoaderCircle className="animate-spin" aria-hidden />
            )}
            {isSubmitting ? t("sending") : t("send")}
          </Button>
        </form>
      )}
      <p className="mt-5 text-center text-sm text-muted-foreground">
        <Link
          href={routes.login}
          className="rounded-sm font-semibold text-brand-primary-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t("back")}
        </Link>
      </p>
    </div>
  );
}
