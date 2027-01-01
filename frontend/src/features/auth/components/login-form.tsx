"use client";

import { RoleCueMark } from "@/components/brand/rolecue-mark";
import {
  FacebookIcon,
  GitHubIcon,
  GoogleIcon,
} from "@/components/icons/social-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { routes } from "@/config/routes";
import {
  getAuthErrorMessage,
  isEmailVerificationError,
  isAccountLockedError,
} from "@/features/auth/utils/get-auth-error-message";
import { authClient } from "@/lib/auth/client";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Info,
  LoaderCircle,
  LockKeyhole,
  Mail,
} from "lucide-react";
import { PasswordVisibilityIcon } from "@/components/icons/password-visibility-icon";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { gooeyToast as toast } from "@/components/ui/goey-toaster";
import { useShakeInvalidFields } from "../hooks/use-shake-invalid-fields";
import {
  createLoginSchema,
  type LoginFormValues,
} from "../schemas/login-schema";
import {
  challengeDestination,
  securityReturnTo,
  signedInDestination,
  workspaceReturnTo,
} from "../utils/auth-navigation";
import { providerName, type SocialProvider } from "../utils/social-providers";
import { useTranslations } from "next-intl";
import { useFormatters } from "@/lib/i18n/use-formatters";

const providerOptions: readonly {
  name: string;
  provider: SocialProvider;
  Icon: typeof GoogleIcon;
  className?: string;
}[] = [
  { name: providerName("google"), provider: "google", Icon: GoogleIcon },
  { name: providerName("github"), provider: "github", Icon: GitHubIcon },
  {
    name: providerName("facebook"),
    provider: "facebook",
    Icon: FacebookIcon,
    className: "text-rolecue-brand",
  },
];

type LockInfo = { reason?: string; until?: string; support?: string };

// The extra fields the auth service adds to a locked-account error.
function lockInfo(error: unknown): LockInfo {
  const body = (error ?? {}) as Record<string, unknown>;
  const text = (value: unknown) =>
    typeof value === "string" && value ? value : undefined;
  return {
    reason: text(body.lockReason),
    // The auth client turns ISO strings into Date objects.
    until:
      body.lockExpiresAt instanceof Date
        ? body.lockExpiresAt.toISOString()
        : text(body.lockExpiresAt),
    support: text(body.supportEmail),
  };
}

export function LoginForm({
  defaultEmail = "",
  oauthFailed = false,
  oauthError,
  sessionEnded = false,
  verificationFailed = false,
  guest = false,
  returnTo,
  enabledProviders = [],
}: {
  defaultEmail?: string;
  oauthFailed?: boolean;
  oauthError?: string;
  sessionEnded?: boolean;
  /** The verification link that led here was invalid or expired. */
  verificationFailed?: boolean;
  /** Never signed in here: nothing may say "sign in again". */
  guest?: boolean;
  returnTo?: string;
  enabledProviders?: readonly SocialProvider[];
}) {
  const t = useTranslations("auth.login");
  const v = useTranslations("validation");
  const loginSchema = useMemo(() => createLoginSchema(v), [v]);
  const te = useTranslations("errors");
  const [showPassword, setShowPassword] = useState(false);
  const [socialPendingProvider, setSocialPendingProvider] =
    useState<SocialProvider | null>(null);
  const [formError, setFormError] = useState("");
  const [verificationEmail, setVerificationEmail] = useState("");
  const [verificationMessage, setVerificationMessage] = useState("");
  const [isResending, setIsResending] = useState(false);
  const [lockDetail, setLockInfo] = useState<LockInfo | null>(null);
  const fmt = useFormatters();
  const [locked, setLocked] = useState(
    oauthFailed && isAccountLockedError({ code: oauthError }),
  );
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const {
    register,
    handleSubmit,
    getValues,
    trigger,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: defaultEmail, password: "" },
    mode: "onTouched",
  });
  useShakeInvalidFields(formRef, submitCount);
  const credentialsInvalid = formError !== "";
  const pending = isSubmitting || socialPendingProvider !== null;
  const securityDestination = securityReturnTo(returnTo);
  const returnDestination = workspaceReturnTo(returnTo);
  const oauthErrorCallback = `${routes.login}?oauth=failed${
    returnDestination
      ? `&returnTo=${encodeURIComponent(returnDestination)}`
      : ""
  }`;

  // The provider's failure from the URL is old news once the user tries again.
  const [retried, setRetried] = useState(false);
  const submit = async (values: LoginFormValues) => {
    setLocked(false);
    setFormError("");
    setVerificationEmail("");
    setRetried(true);
    try {
      const { data, error } = await authClient.signIn.email({
        ...values,
        callbackURL: signedInDestination(undefined, returnTo),
      });
      if (error) throw error;
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
        router.replace(challengeDestination(returnTo));
        return;
      }
      router.replace(signedInDestination(data?.user?.role, returnTo));
    } catch (error) {
      const accountLocked = isAccountLockedError(error);
      setLocked(accountLocked);
      setLockInfo(accountLocked ? lockInfo(error) : null);
      // The reason shows right under the fields the user just typed in, not in a corner toast.
      // An unverified address has its own box below; a second error box would only repeat it.
      if (!accountLocked && !isEmailVerificationError(error)) {
        setFormError(getAuthErrorMessage(error, t("fallback"), te));
      }
      if (isEmailVerificationError(error)) setVerificationEmail(values.email);
    }
  };

  // `known` is an address the server just called unverified; a typed one may be verified or unknown, and the
  // server answers the same way, so the message must not claim an email went out.
  const resendVerification = async (email: string, known: boolean) => {
    if (isResending) return;
    setIsResending(true);
    try {
      const { error } = await authClient.sendVerificationEmail({
        email,
        callbackURL: routes.afterEmailVerification,
      });
      if (error) throw error;
      if (!known) {
        setVerificationMessage(t("newLinkSent"));
        return;
      }
      setVerificationMessage(t("sentMessage"));
      toast.success(t("sent"), {
        description: t("sentDescription"),
      });
    } catch {
      setVerificationMessage(t("resendFailed"));
      toast.error(t("emailFailed"), {
        description: t("tryLater"),
      });
    } finally {
      setIsResending(false);
    }
  };

  const visibleProviders = providerOptions.filter(({ provider }) =>
    enabledProviders.includes(provider),
  );
  const socialGridCols =
    visibleProviders.length === 1
      ? "grid-cols-1"
      : visibleProviders.length === 2
        ? "grid-cols-1 min-[520px]:grid-cols-2"
        : "grid-cols-1 min-[520px]:grid-cols-3";

  return (
    <div className="w-full">
      <header className="mb-7 text-center">
        <Link
          href={routes.home}
          aria-label={t("home")}
          className="mx-auto block w-fit rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <RoleCueMark className="size-32 object-contain" priority />
        </Link>
        <h1 className="mt-2 text-3xl leading-tight font-extrabold text-foreground">
          {t("heading")}
        </h1>
      </header>

      {securityDestination && !guest && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-border bg-muted/50 p-3 text-sm text-muted-foreground"
        >
          <Info
            className="mt-0.5 size-4 shrink-0 text-rolecue-brand"
            aria-hidden
          />
          <p>{t("security")}</p>
        </div>
      )}
      {locked ? (
        <div
          role="alert"
          className="mb-4 rounded-xl bg-tone-rose-soft p-4 text-sm"
        >
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <LockKeyhole
              className="size-4 shrink-0 text-destructive"
              aria-hidden
            />
            {t("locked")}
          </div>
          <p className="mt-2 leading-relaxed text-muted-foreground">
            {te("auth.accountLocked")}
          </p>
          {lockDetail?.reason && (
            <p className="mt-2 [overflow-wrap:anywhere]">
              {t("lockReason", { reason: lockDetail.reason })}
            </p>
          )}
          {lockDetail?.until && (
            <p className="mt-1">
              {t("lockUntil", { date: fmt.date(lockDetail.until, "moment") })}
            </p>
          )}
          {lockDetail?.support && (
            <p className="mt-1">
              <a
                className="font-medium underline underline-offset-4"
                href={`mailto:${lockDetail.support}`}
              >
                {t("lockSupport", { email: lockDetail.support })}
              </a>
            </p>
          )}
        </div>
      ) : oauthFailed && !retried ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-xl bg-tone-rose-soft p-3 text-sm text-foreground"
        >
          <AlertCircle
            className="mt-0.5 size-4 shrink-0 text-destructive"
            aria-hidden
          />
          <p>
            {oauthError === "account_not_linked"
              ? t("unlinked")
              : t("socialFailedMessage")}
          </p>
        </div>
      ) : verificationFailed && !retried ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-xl bg-tone-rose-soft p-3 text-sm text-foreground"
        >
          <AlertCircle
            className="mt-0.5 size-4 shrink-0 text-destructive"
            aria-hidden
          />
          <div className="min-w-0">
            <p>{t("verificationFailed")}</p>
            <Button
              type="button"
              variant="link"
              onClick={async () => {
                if (await trigger("email", { shouldFocus: true }))
                  void resendVerification(getValues("email"), false);
              }}
              disabled={isResending}
              aria-busy={isResending}
              className="mt-1.5 h-auto min-h-6 p-0 text-sm font-semibold text-brand-primary-ink"
            >
              {isResending && (
                <LoaderCircle className="animate-spin" aria-hidden />
              )}
              {isResending ? t("resending") : t("sendNewLink")}
            </Button>
            {verificationMessage && (
              <p role="status" className="mt-1">
                {verificationMessage}
              </p>
            )}
          </div>
        </div>
      ) : sessionEnded ? (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-border bg-muted/50 p-3 text-sm text-muted-foreground"
        >
          <Info
            className="mt-0.5 size-4 shrink-0 text-rolecue-brand"
            aria-hidden
          />
          <p>{t("sessionEnded")}</p>
        </div>
      ) : null}
      {verificationEmail && (
        <div className="mb-4 rounded-xl border border-border bg-card p-3.5 text-sm text-muted-foreground">
          <div className="flex items-start gap-2.5">
            <Mail
              className="mt-0.5 size-4 shrink-0 text-rolecue-brand"
              aria-hidden
            />
            <div className="min-w-0">
              <p>{t("verify")}</p>
              <Button
                type="button"
                variant="link"
                onClick={() => void resendVerification(verificationEmail, true)}
                disabled={isResending}
                aria-busy={isResending}
                className="mt-1.5 h-auto p-0 text-sm font-semibold text-brand-primary-ink"
              >
                {isResending && (
                  <LoaderCircle className="animate-spin" aria-hidden />
                )}
                {isResending ? t("resending") : t("resend")}
              </Button>
              {verificationMessage && (
                <p role="status" className="mt-1 text-foreground">
                  {verificationMessage}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {visibleProviders.length > 0 && (
        <>
          <div className={`grid gap-3 ${socialGridCols}`}>
            {visibleProviders.map(
              ({ name, provider, Icon, className = "" }) => {
                const isConnecting = socialPendingProvider === provider;
                return (
                  <Button
                    key={name}
                    type="button"
                    variant="outline"
                    disabled={pending}
                    aria-label={
                      isConnecting
                        ? undefined
                        : t("continueWith", { provider: name })
                    }
                    onClick={async () => {
                      setLocked(false);
                      setSocialPendingProvider(provider);
                      try {
                        const { error } = await authClient.signIn.social({
                          provider,
                          callbackURL: signedInDestination(undefined, returnTo),
                          errorCallbackURL: oauthErrorCallback,
                        });
                        if (error) throw error;
                      } catch (error) {
                        setLocked(isAccountLockedError(error));
                        toast.error(t("socialFailed"), {
                          description: getAuthErrorMessage(
                            error,
                            t("socialFallback", { provider: name }),
                            te,
                          ),
                        });
                        setSocialPendingProvider(null);
                      }
                    }}
                    aria-busy={isConnecting}
                    className="group h-12 w-full rounded-xl border-border bg-card px-2 text-sm font-medium text-foreground shadow-2xs transition-[border-color,background-color,box-shadow,transform] duration-(--duration-quick) hover:border-foreground/30 hover:bg-muted/60 hover:shadow-sm motion-safe:active:scale-[0.99]"
                  >
                    {isConnecting ? (
                      <LoaderCircle
                        className="size-4 animate-spin"
                        aria-hidden
                      />
                    ) : (
                      <Icon
                        className={`size-4 shrink-0 motion-safe:transition-transform motion-safe:duration-(--duration-quick) motion-safe:group-hover:scale-110 ${className}`}
                      />
                    )}
                    <span>{isConnecting ? t("connecting") : name}</span>
                  </Button>
                );
              },
            )}
          </div>

          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
            <Separator className="flex-1" />
            <span className="select-none font-medium">{t("orEmail")}</span>
            <Separator className="flex-1" />
          </div>
        </>
      )}

      <form
        ref={formRef}
        onSubmit={handleSubmit(submit)}
        noValidate
        aria-label={t("form")}
        className="space-y-4"
      >
        <div
          className={`t-input-wrap space-y-1.5 ${errors.email ? "is-error" : ""}`}
        >
          <label
            htmlFor="login-email"
            className="block text-xs font-semibold text-muted-foreground"
          >
            {t("email")}
          </label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            disabled={pending}
            aria-invalid={!!errors.email || credentialsInvalid}
            aria-describedby={errors.email ? "login-email-error" : undefined}
            data-auth-input
            className={`t-input h-11 rounded-xl bg-card px-3.5 text-sm shadow-2xs sm:h-12 ${errors.email || credentialsInvalid ? "is-error" : ""}`}
            {...register("email", { onChange: () => setFormError("") })}
          />
          {errors.email && (
            <p
              id="login-email-error"
              role="alert"
              className="t-error-msg text-xs font-medium text-destructive"
            >
              {errors.email.message}
            </p>
          )}
        </div>
        <div
          className={`t-input-wrap space-y-1.5 ${errors.password ? "is-error" : ""}`}
        >
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="login-password"
              className="block text-xs font-semibold text-muted-foreground"
            >
              {t("password")}
            </label>
            <Link
              href={routes.forgotPassword}
              className="rounded-sm text-xs font-medium text-brand-primary-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {t("forgot")}
            </Link>
          </div>
          <div className="relative">
            <Input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="••••••••"
              disabled={pending}
              aria-invalid={!!errors.password || credentialsInvalid}
              aria-describedby={
                errors.password
                  ? "login-password-error"
                  : credentialsInvalid
                    ? "login-form-error"
                    : undefined
              }
              data-auth-input
              className={`t-input h-11 rounded-xl bg-card px-3.5 pr-12 text-sm shadow-2xs sm:h-12 ${errors.password || credentialsInvalid ? "is-error" : ""}`}
              {...register("password", { onChange: () => setFormError("") })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? t("hide") : t("show")}
              aria-controls="login-password"
              aria-pressed={showPassword}
              disabled={pending}
              className="absolute top-1/2 right-1 size-11 -translate-y-1/2 active:not-aria-[haspopup]:-translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <PasswordVisibilityIcon visible={showPassword} />
            </Button>
          </div>
          {errors.password && (
            <p
              id="login-password-error"
              role="alert"
              className="t-error-msg text-xs font-medium text-destructive"
            >
              {errors.password.message}
            </p>
          )}
        </div>
        {credentialsInvalid && (
          <p
            id="login-form-error"
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm font-medium text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {formError}
          </p>
        )}
        <Button
          type="submit"
          disabled={pending}
          aria-busy={isSubmitting}
          className="mt-1 h-11 w-full px-4 text-sm font-medium sm:h-12"
        >
          {isSubmitting && (
            <LoaderCircle className="animate-spin" aria-hidden />
          )}
          {isSubmitting ? t("signingIn") : t("signIn")}
        </Button>
      </form>

      <p className="mt-5 text-center text-xs text-muted-foreground sm:text-sm">
        {t("noAccount")}{" "}
        <Link
          href={routes.register}
          className="rounded-sm font-semibold text-brand-primary-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t("register")}
        </Link>
      </p>
      <p className="mt-3.5 text-center text-xs leading-relaxed text-muted-foreground">
        {t.rich("terms", {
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
    </div>
  );
}
