"use client";

import { RoleCueMark } from "@/components/brand/rolecue-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { routes } from "@/config/routes";
import { authClient } from "@/lib/auth/client";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CircleCheck, LoaderCircle } from "lucide-react";
import { PasswordVisibilityIcon } from "@/components/icons/password-visibility-icon";
import Link from "next/link";
import { getAuthErrorMessage } from "../utils/get-auth-error-message";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { useShakeInvalidFields } from "../hooks/use-shake-invalid-fields";
import {
  createResetPasswordSchema,
  type ResetPasswordValues,
} from "../schemas/recovery-schema";
import { useTranslations } from "next-intl";

export function ResetPasswordForm({ token }: { token?: string }) {
  const t = useTranslations("auth.resetPassword");
  const v = useTranslations("validation");
  const te = useTranslations("errors");
  const resetPasswordSchema = useMemo(() => createResetPasswordSchema(v), [v]);
  const [complete, setComplete] = useState(false);
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [expired, setExpired] = useState(false);
  // Ask the auth service about the link before anyone types a password: it redirects a dead token to
  // the callback with ?error=. If the check itself fails, the form stays and the submit reports it.
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const callback = encodeURIComponent(
      window.location.origin + "/reset-password",
    );
    fetch(
      `/api/auth/reset-password/${encodeURIComponent(token)}?callbackURL=${callback}`,
      { signal: controller.signal },
    )
      .then((response) => {
        if (new URL(response.url).searchParams.has("error")) setExpired(true);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [token]);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    // A mismatch shows on leaving the field, not only after submitting.
    mode: "onTouched",
  });
  useShakeInvalidFields(formRef, submitCount);
  const submit = async ({ password }: ResetPasswordValues) => {
    setMessage("");
    try {
      const result = await authClient.resetPassword({
        newPassword: password,
        token,
      });
      if (result.error) {
        const reason = getAuthErrorMessage(result.error, t("invalid"), te);
        setMessage(reason);
        gooeyToast.error(t("failed"), { description: reason });
        return;
      }
      setComplete(true);
      gooeyToast.success(t("updated"), {
        description: t("signInNew"),
      });
    } catch {
      setMessage(t("error"));
      gooeyToast.error(t("failed"), {
        description: t("errorToast"),
      });
    }
  };

  if (!token || expired) {
    return (
      <div className="w-full text-center">
        <header className="mb-6">
          <RoleCueMark className="mx-auto size-28 object-contain" priority />
          <div
            className="mx-auto mt-3 flex size-11 items-center justify-center rounded-xl bg-destructive/10 text-destructive"
            aria-hidden
          >
            <AlertCircle className="size-5" />
          </div>
          <h1 className="mt-3 text-3xl leading-tight font-extrabold text-foreground">
            {t("unavailable")}
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
            {t("missing")}
          </p>
        </header>
        <Button asChild className="h-11 w-full sm:h-12">
          <Link href={routes.forgotPassword}>{t("request")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="w-full">
      <header className="mb-6 text-center">
        <RoleCueMark className="mx-auto size-28 object-contain" priority />
        <h1 className="mt-2 text-3xl leading-tight font-extrabold text-foreground">
          {t("heading")}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{t("help")}</p>
      </header>
      {complete ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-5 text-center text-sm leading-6 text-muted-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-(--duration-fast)"
        >
          <span
            className="flex size-10 items-center justify-center rounded-xl bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)"
            aria-hidden
          >
            <CircleCheck className="size-5" />
          </span>
          <p>
            {t.rich("complete", {
              link: (chunks) => (
                <Link
                  href={routes.login}
                  className="rounded-sm font-semibold text-brand-primary-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {chunks}
                </Link>
              ),
            })}
          </p>
        </div>
      ) : (
        <form
          ref={formRef}
          onSubmit={handleSubmit(submit)}
          noValidate
          className="space-y-4"
        >
          <div
            className={`t-input-wrap space-y-1.5 ${errors.password ? "is-error" : ""}`}
          >
            <label
              htmlFor="reset-password"
              className="block text-xs font-semibold text-muted-foreground"
            >
              {t("password")}
            </label>
            <div className="relative">
              <Input
                id="reset-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                disabled={isSubmitting}
                aria-invalid={!!errors.password}
                aria-describedby={
                  errors.password
                    ? "reset-password-error"
                    : "reset-password-help"
                }
                data-auth-input
                className={`t-input h-11 rounded-xl bg-card px-3.5 pr-12 text-sm shadow-2xs sm:h-12 ${errors.password ? "is-error" : ""}`}
                {...register("password")}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setShowPassword((visible) => !visible)}
                disabled={isSubmitting}
                aria-label={showPassword ? t("hide") : t("show")}
                aria-controls="reset-password"
                aria-pressed={showPassword}
                className="absolute top-1/2 right-1 size-11 -translate-y-1/2 active:not-aria-[haspopup]:-translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <PasswordVisibilityIcon visible={showPassword} />
              </Button>
            </div>
            {!errors.password && (
              <p
                id="reset-password-help"
                className="text-xs text-muted-foreground"
              >
                {t("help")}
              </p>
            )}
            {errors.password && (
              <p
                id="reset-password-error"
                role="alert"
                className="t-error-msg text-xs font-medium text-destructive"
              >
                {errors.password.message}
              </p>
            )}
          </div>
          <div
            className={`t-input-wrap space-y-1.5 ${errors.confirmPassword ? "is-error" : ""}`}
          >
            <label
              htmlFor="reset-confirm-password"
              className="block text-xs font-semibold text-muted-foreground"
            >
              {t("confirm")}
            </label>
            <div className="relative">
              <Input
                id="reset-confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                disabled={isSubmitting}
                aria-invalid={!!errors.confirmPassword}
                aria-describedby={
                  errors.confirmPassword
                    ? "reset-confirm-password-error"
                    : undefined
                }
                data-auth-input
                className={`t-input h-11 rounded-xl bg-card px-3.5 pr-12 text-sm shadow-2xs sm:h-12 ${errors.confirmPassword ? "is-error" : ""}`}
                {...register("confirmPassword")}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setShowConfirmPassword((visible) => !visible)}
                disabled={isSubmitting}
                aria-label={
                  showConfirmPassword ? t("hideConfirm") : t("showConfirm")
                }
                aria-controls="reset-confirm-password"
                aria-pressed={showConfirmPassword}
                className="absolute top-1/2 right-1 size-11 -translate-y-1/2 active:not-aria-[haspopup]:-translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <PasswordVisibilityIcon visible={showConfirmPassword} />
              </Button>
            </div>
            {errors.confirmPassword && (
              <p
                id="reset-confirm-password-error"
                role="alert"
                className="t-error-msg text-xs font-medium text-destructive"
              >
                {errors.confirmPassword.message}
              </p>
            )}
          </div>
          {message && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-tone-rose-soft p-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>{message}</p>
            </div>
          )}
          <Button
            type="submit"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="h-11 w-full sm:h-12"
          >
            {isSubmitting && (
              <LoaderCircle className="animate-spin" aria-hidden />
            )}
            {isSubmitting ? t("updating") : t("update")}
          </Button>
        </form>
      )}
      {!complete && (
        <p className="mt-5 text-center text-sm text-muted-foreground">
          <Link
            href={routes.forgotPassword}
            className="rounded-sm font-semibold text-brand-primary-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t("request")}
          </Link>
        </p>
      )}
    </div>
  );
}
