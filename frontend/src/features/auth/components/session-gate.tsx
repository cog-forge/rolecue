"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { routes } from "@/config/routes";
import { meSchema, type SessionUser } from "../schemas/session-schema";
export type { SessionUser } from "../schemas/session-schema";
import { apiClient } from "@/lib/api/client";
import {
  reauthenticationHref,
  sessionExpiredHref,
} from "../utils/auth-navigation";
import { hadSignIn, rememberSignIn } from "../utils/session-memory";
import { ErrorState } from "@/components/ui/error-state";
import { ShellSkeleton } from "@/components/layout/shell-skeleton";
import { authClient } from "@/lib/auth/client";
import { VerificationNotice } from "./verification-notice";
import { SignOutButton } from "./sign-out-button";
import { gooeyToast } from "@/components/ui/goey-toaster";

const SessionContext = createContext<SessionUser | null>(null);

export function useSessionUser() {
  const user = useContext(SessionContext);
  if (!user) throw new Error("Session user requires a validated SessionGate");
  return user;
}

// The API restarting or the network dropping says nothing about the session, so those are asked again.
// An answer such as 401 or 403, or one that cannot be read, is final.
const RETRY_DELAYS = [1_000, 2_000, 4_000, 5_000];
const RECOVERY_INTERVAL = 5_000;
function isTemporary(error: unknown) {
  if (!isAxiosError(error)) return false;
  const status = error.response?.status;
  return !status || status >= 500 || status === 408 || status === 429;
}

export function SessionGate({ children }: { children: React.ReactNode }) {
  const t = useTranslations("common.shell.session");
  const router = useRouter();
  const cache = useQueryClient();
  const session = useQuery({
    queryKey: ["auth", "me"],
    queryFn: async ({ signal }) => {
      const me = meSchema.parse(
        (await apiClient.get("/auth/me", { signal })).data,
      ).data;
      rememberSignIn();
      return me;
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: (count, error) => isTemporary(error) && count < RETRY_DELAYS.length,
    retryDelay: (count) => RETRY_DELAYS[count] ?? RECOVERY_INTERVAL,
    // Leaves the error screen by itself once the API answers again.
    refetchInterval: (query) =>
      isTemporary(query.state.error) ? RECOVERY_INTERVAL : false,
  });
  // A recheck after a first failure clears the error; the screen must not jump back to loading for it.
  const recovering = session.isPending && session.errorUpdateCount > 0;
  // Revalidate cached data on entry without destroying mounted page state on
  // every background focus check. Any failed recheck still hides the content.
  const [initialSessionUpdates] = useState(
    () => cache.getQueryState(["auth", "me"])?.dataUpdateCount ?? 0,
  );
  const checkingEntry =
    session.isFetching &&
    (cache.getQueryState(["auth", "me"])?.dataUpdateCount ?? 0) <=
      initialSessionUpdates;
  const unauthorized =
    isAxiosError(session.error) && session.error.response?.status === 401;
  const forbidden =
    isAxiosError(session.error) && session.error.response?.status === 403;
  // SDK session data explains a denied request; Go still owns access to content.
  const account = useQuery({
    queryKey: ["auth", "verification"],
    enabled: forbidden,
    queryFn: async () => {
      const result = await authClient.getSession({
        query: { disableCookieCache: true },
      });
      if (result.error) throw new Error("Unable to check email verification");
      return result.data;
    },
    staleTime: 0,
    retry: false,
  });
  const retry = () => {
    void session.refetch();
    if (forbidden) void account.refetch();
  };
  useEffect(() => {
    if (unauthorized) {
      const { pathname, search } = window.location;
      const params = new URLSearchParams(search);
      // A broken verification link lands here with the failure in the URL: say so where a new one can be sent.
      if (params.get("auth") === "email-verified" && params.has("error")) {
        router.replace(routes.verificationFailed);
        return;
      }
      // A guest has no session to lose: send them to sign in without saying one ended.
      router.replace(
        hadSignIn()
          ? sessionExpiredHref(pathname, search)
          : reauthenticationHref(`${pathname}${search}`),
      );
    }
  }, [router, unauthorized]);
  useEffect(() => {
    const validated = session.data && !session.error && !session.isFetching;
    const needsVerification =
      forbidden &&
      !account.error &&
      !account.isFetching &&
      account.data &&
      !account.data.user.emailVerified &&
      !account.data.user.banned;
    const url = new URL(window.location.href);
    const event = url.searchParams.get("auth");
    if (event === "signed-in" && (validated || needsVerification)) {
      url.searchParams.delete("auth");
      window.history.replaceState(
        window.history.state,
        "",
        url.pathname + url.search + url.hash,
      );
      const welcomeDescription = needsVerification
        ? t("signedInVerify")
        : session.data?.role === "recruiter"
          ? t("signedInWelcomeRecruiter")
          : session.data?.role === "admin"
            ? t("signedInWelcomeAdmin")
            : session.data?.role === "candidate"
              ? t("signedInWelcomeCandidate")
              : t("signedInWelcome");
      gooeyToast.success(t("signedInTitle"), {
        description: welcomeDescription,
        id: "auth-sign-in",
      });
    } else if (event === "email-verified" && validated) {
      const failed = url.searchParams.has("error");
      url.searchParams.delete("auth");
      url.searchParams.delete("error");
      window.history.replaceState(
        window.history.state,
        "",
        url.pathname + url.search + url.hash,
      );
      if (failed) {
        gooeyToast.error(t("linkFailedTitle"), {
          description: t("linkFailedDescription"),
          id: "auth-email-verified",
        });
        return;
      }
      gooeyToast.success(t("verifiedTitle"), {
        description: t("verifiedDescription"),
        id: "auth-email-verified",
      });
    }
  }, [
    session.data,
    session.error,
    session.isFetching,
    forbidden,
    account.data,
    account.error,
    account.isFetching,
    t,
  ]);
  if (
    (session.isPending && !recovering) ||
    unauthorized ||
    (!session.error && !recovering && checkingEntry)
  )
    return <ShellSkeleton label={t("checkingSession")} />;
  if (forbidden && account.isPending)
    return <ShellSkeleton label={t("checkingAccount")} />;
  if (
    forbidden &&
    account.data &&
    !account.data.user.emailVerified &&
    !account.data.user.banned
  )
    return (
      <VerificationNotice
        email={account.data.user.email}
        onRetry={retry}
        checking={session.isFetching || account.isFetching}
      />
    );
  // A refused account must still be able to leave, to sign in as someone else.
  if (forbidden && !account.error)
    return (
      <ErrorState
        statusCode={403}
        description={
          account.data?.user.banned ? t("accountLocked") : t("noAccess")
        }
      >
        <SignOutButton />
      </ErrorState>
    );
  // An old successful result must never render protected content after a failed recheck.
  if (session.error || recovering)
    return (
      <ErrorState
        description={t(
          recovering || isTemporary(session.error)
            ? "reconnecting"
            : "checkFailed",
        )}
        onRetry={retry}
        isRetrying={session.isFetching}
        retryLabel={t("retry")}
      />
    );
  if (!session.data) return null;
  return (
    <SessionContext.Provider value={session.data}>
      {children}
    </SessionContext.Provider>
  );
}
