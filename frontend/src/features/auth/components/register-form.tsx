"use client";

import { RoleCueMark } from "@/components/brand/rolecue-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { routes } from "@/config/routes";
import { getAuthErrorMessage } from "@/features/auth/utils/get-auth-error-message";
import { authClient } from "@/lib/auth/client";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, LoaderCircle, MailCheck } from "lucide-react";
import { PasswordVisibilityIcon } from "@/components/icons/password-visibility-icon";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { gooeyToast } from "goey-toast";
import { useShakeInvalidFields } from "../hooks/use-shake-invalid-fields";
import {
  createRegisterSchema,
  type RegisterFormValues,
} from "../schemas/register-schema";
import { useTranslations } from "next-intl";

// Better Auth requires a name during sign-up; onboarding collects the real name.
const SIGN_UP_PLACEHOLDER_NAME = "New user";

export function RegisterForm() {
  const t = useTranslations("auth.register");
  const v = useTranslations("validation");
  const registerSchema = useMemo(() => createRegisterSchema(v), [v]);
  const te = useTranslations("errors");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [message, setMessage] = useState("");
  const [isResending, setIsResending] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const {
    register,
    handleSubmit,
    getValues,
    trigger,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      email: "",
      password: "",
      confirmPassword: "",
    },
    // Show a field's error as soon as the person leaves it, then keep it current while they type.
    mode: "onTouched",
  });
  useShakeInvalidFields(formRef, submitCount);

  const submit = async ({ email, password }: RegisterFormValues) => {
    setMessage("");
    try {
      const result = await authClient.signUp.email({
        name: SIGN_UP_PLACEHOLDER_NAME,
        email,
        password,
        callbackURL: routes.afterEmailVerification,
      });
      if (result.error) {
        setMessage(getAuthErrorMessage(result.error, t("createFailed"), te));
        gooeyToast.error(t("failedTitle"), {
          description: getAuthErrorMessage(result.error, t("later"), te),
        });
        return;
      }
      setSubmittedEmail(email);
      gooeyToast.success(t("created"), {
        description: t("verifyHint"),
      });
    } catch {
      setMessage(t("connectionError"));
      gooeyToast.error(t("failedTitle"), {
        description: t("connectionHint"),
      });
    }
  };

  const resend = async () => {
    if (isResending) return;
    setIsResending(true);
    try {
      const result = await authClient.sendVerificationEmail({
        email: submittedEmail,
        callbackURL: routes.afterEmailVerification,
      });
      if (result.error) throw new Error("Verification email failed");
      setMessage(t("sentMessage"));
      gooeyToast.success(t("sent"), {
        description: t("inboxHint"),
      });
    } catch {
      setMessage(t("resendFailed"));
      gooeyToast.error(t("emailFailed"), {
        description: t("later"),
      });
    } finally {
      setIsResending(false);
    }
  };

  if (submittedEmail) {
    return (
      <section className="w-full text-center motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-200">
        <RoleCueMark className="mx-auto size-28 object-contain" priority />
        <div
          className="mx-auto mt-3 flex size-11 items-center justify-center rounded-xl bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)"
          aria-hidden
        >
          <MailCheck className="size-5" />
        </div>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-foreground">
          {t("checkEmail")}
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {t.rich("verification", {
            email: submittedEmail,
            emailTag: (chunks) => (
              <strong className="font-semibold text-foreground">
                {chunks}
              </strong>
            ),
          })}
        </p>
        {message && (
          <p
            role="status"
            aria-live="polite"
            className="mt-4 rounded-xl border border-border bg-muted/50 p-3 text-sm text-muted-foreground"
          >
            {message}
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={resend}
          disabled={isResending}
          aria-busy={isResending}
          className="mt-5 h-11 w-full rounded-xl sm:h-12"
        >
          {isResending && <LoaderCircle className="animate-spin" aria-hidden />}
          {isResending ? t("sending") : t("resend")}
        </Button>
        <p className="mt-5 text-sm text-muted-foreground">
          {t("alreadyVerified")}{" "}
          <Link
            href={routes.login}
            className="rounded-sm font-semibold text-brand-primary-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t("signIn")}
          </Link>
        </p>
      </section>
    );
  }

  return (
    <div className="w-full">
      <header className="mb-6 text-center">
        <RoleCueMark className="mx-auto size-28 object-contain" priority />
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
          {t("heading")}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {t("description")}
        </p>
      </header>
      <form
        ref={formRef}
        onSubmit={handleSubmit(submit)}
        noValidate
        className="space-y-4"
      >
        <Field
          id="register-email"
          label={t("email")}
          error={errors.email?.message}
        >
          <Input
            id="register-email"
            type="email"
            autoComplete="email"
            disabled={isSubmitting}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "register-email-error" : undefined}
            data-auth-input
            className={`t-input h-11 rounded-xl bg-card px-3.5 text-sm shadow-2xs sm:h-12 ${errors.email ? "is-error" : ""}`}
            {...register("email")}
          />
        </Field>
        <Field
          id="register-password"
          label={t("password")}
          error={errors.password?.message}
        >
          <div className="relative">
            <Input
              id="register-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              disabled={isSubmitting}
              aria-invalid={!!errors.password}
              aria-describedby={
                errors.password
                  ? "register-password-error"
                  : "register-password-help"
              }
              data-auth-input
              className={`t-input h-11 rounded-xl bg-card px-3.5 pr-12 text-sm shadow-2xs sm:h-12 ${errors.password ? "is-error" : ""}`}
              {...register("password", {
                // The "passwords match" rule belongs to the confirm field, so re-check it when this one
                // changes after the confirmation was already typed.
                onChange: () => {
                  if (getValues("confirmPassword"))
                    void trigger("confirmPassword");
                },
              })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setShowPassword((visible) => !visible)}
              disabled={isSubmitting}
              aria-label={showPassword ? t("hide") : t("show")}
              aria-controls="register-password"
              aria-pressed={showPassword}
              className="absolute top-1/2 right-1 size-11 -translate-y-1/2 active:not-aria-[haspopup]:-translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <PasswordVisibilityIcon visible={showPassword} />
            </Button>
          </div>
          {!errors.password && (
            <p
              id="register-password-help"
              className="text-xs text-muted-foreground"
            >
              {t("passwordHint")}
            </p>
          )}
        </Field>
        <Field
          id="register-confirm-password"
          label={t("confirm")}
          error={errors.confirmPassword?.message}
        >
          <div className="relative">
            <Input
              id="register-confirm-password"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              disabled={isSubmitting}
              aria-invalid={!!errors.confirmPassword}
              aria-describedby={
                errors.confirmPassword
                  ? "register-confirm-password-error"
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
              aria-controls="register-confirm-password"
              aria-pressed={showConfirmPassword}
              className="absolute top-1/2 right-1 size-11 -translate-y-1/2 active:not-aria-[haspopup]:-translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <PasswordVisibilityIcon visible={showConfirmPassword} />
            </Button>
          </div>
        </Field>
        {message && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>{message}</p>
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
          {isSubmitting ? t("creating") : t("create")}
        </Button>
      </form>
      <p className="mt-4 text-center text-xs leading-5 text-muted-foreground">
        {t.rich("consent", {
          terms: (chunks) => (
            <Link
              href={routes.terms}
              className="rounded-sm font-medium text-foreground underline underline-offset-2 hover:text-brand-primary-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {chunks}
            </Link>
          ),
          privacy: (chunks) => (
            <Link
              href={routes.privacy}
              className="rounded-sm font-medium text-foreground underline underline-offset-2 hover:text-brand-primary-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {chunks}
            </Link>
          ),
        })}
      </p>
      <p className="mt-5 text-center text-sm text-muted-foreground">
        {t("alreadyAccount")}{" "}
        <Link
          href={routes.login}
          className="rounded-sm font-semibold text-brand-primary-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t("signIn")}
        </Link>
      </p>
    </div>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`t-input-wrap space-y-1.5 ${error ? "is-error" : ""}`}>
      <label
        htmlFor={id}
        className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
      >
        {label}
      </label>
      {children}
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="t-error-msg text-xs font-medium text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  );
}
