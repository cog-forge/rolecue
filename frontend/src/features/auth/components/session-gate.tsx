"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { meSchema, type SessionUser } from "../schemas/session-schema";
export type { SessionUser } from "../schemas/session-schema";
import { apiClient } from "@/lib/api/client";
import { sessionExpiredHref } from "../utils/auth-navigation";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingMorph } from "@/components/ui/loading-morph";
import { authClient } from "@/lib/auth/client";
import { VerificationNotice } from "./verification-notice";
import { gooeyToast } from "@/components/ui/goey-toaster";

const SessionContext = createContext<SessionUser | null>(null);

export function useSessionUser() {
  const user = useContext(SessionContext);
  if (!user) throw new Error("Session user requires a validated SessionGate");
  return user;
}

export function SessionGate({ children }: { children: React.ReactNode }) {
  const t = useTranslations("common.shell.session");
  const router = useRouter();
  const cache = useQueryClient();
  const session = useQuery({
    queryKey: ["auth", "me"],
    queryFn: async ({ signal }) =>
      meSchema.parse((await apiClient.get("/auth/me", { signal })).data).data,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: (count, error) =>
      !(
        isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)
      ) && count < 1,
  });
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
      router.replace(
        sessionExpiredHref(window.location.pathname, window.location.search),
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
      gooeyToast.success(t("signedInTitle"), {
        description: needsVerification
          ? t("signedInVerify")
          : t("signedInWelcome"),
        id: "auth-sign-in",
      });
    } else if (event === "email-verified" && validated) {
      url.searchParams.delete("auth");
      window.history.replaceState(
        window.history.state,
        "",
        url.pathname + url.search + url.hash,
      );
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
  if (session.isPending || unauthorized || (!session.error && checkingEntry))
    return (
      <LoadingMorph label={t("checkingSession")} className="min-h-[60vh]" />
    );
  if (forbidden && account.isPending)
    return (
      <LoadingMorph label={t("checkingAccount")} className="min-h-[60vh]" />
    );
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
  if (forbidden && !account.error)
    return <ErrorState statusCode={403} description={t("noAccess")} />;
  // An old successful result must never render protected content after a failed recheck.
  if (session.error)
    return (
      <ErrorState
        description={t("checkFailed")}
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
