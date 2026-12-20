"use client";
import { QuotaDialog } from "@/features/quota/quota-dialog";
import { ErrorState } from "@/components/ui/error-state";

import { useCallback, useEffect } from "react";
import { isAxiosError } from "axios";
import { CircleAlert } from "lucide-react";
import {
  useQuery,
  useMutation,
  useQueryClient,
  useIsFetching,
} from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useSessionUser,
  type SessionUser,
} from "@/features/auth/components/session-gate";
import { getMyProfile, updateMyProfile, profileKeys } from "../api/profile";
import { ProfileForm } from "./profile-form";
import { ProfileSummary } from "./profile-summary";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { useTranslations } from "next-intl";

function denied(error: unknown) {
  return (
    isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)
  );
}
export function ProfileOverview() {
  const errorsT = useTranslations("errors");
  const t = useTranslations("common.profile");
  const user = useSessionUser();
  const cache = useQueryClient();
  const key = profileKeys.me(user.id);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getMyProfile(signal),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: updateMyProfile,
    retry: false,
    onSuccess: async (profile) => {
      await cache.cancelQueries({ queryKey: key });
      cache.setQueryData(key, profile);
      cache.setQueryData<SessionUser>(
        ["auth", "me"],
        (current) =>
          current && {
            ...current,
            full_name: profile.full_name,
            image: profile.image,
          },
      );
      void cache.invalidateQueries({ queryKey: ["auth", "me"] });
    },
  });
  const { refetch } = query;
  const { reset } = mutation;
  const checkingSession = useIsFetching({ queryKey: ["auth", "me"] }) > 0;
  const accessDenied = denied(query.error) || denied(mutation.error);
  const refreshAccess = useCallback(async () => {
    await cache.invalidateQueries({ queryKey: ["auth", "me"] });
    const session = cache.getQueryState<SessionUser>(["auth", "me"]);
    // Cached identity alone is insufficient: the auth gate must have completed
    // a successful recheck before the rejected profile flow can resume.
    if (
      session?.status !== "success" ||
      session.isInvalidated ||
      session.fetchStatus !== "idle" ||
      session.data?.id !== user.id
    )
      return;
    const fresh = await refetch();
    if (fresh.isSuccess) reset();
  }, [cache, refetch, reset, user.id]);
  useEffect(() => {
    if (accessDenied) void refreshAccess();
  }, [accessDenied, refreshAccess]);
  let saveError: string | null = null;
  if (mutation.error) {
    saveError = apiErrorMessage(errorsT, mutation.error, t("saveFailed"));
  }
  return (
    <section className="mx-auto w-full max-w-5xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem] sm:leading-tight">
            {t("header.title")}
          </h1>
          <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
            {t("header.description")}
          </p>
        </div>
        {user.role !== "admin" && (
          <div className="shrink-0">
            <QuotaDialog />
          </div>
        )}
      </header>
      {accessDenied ? (
        <div className="space-y-4 rounded-xl border border-destructive/25 bg-destructive/5 p-6">
          <div className="flex items-start gap-3">
            <CircleAlert
              aria-hidden
              className="mt-0.5 size-5 shrink-0 text-destructive"
            />
            <p role="status" className="text-sm leading-relaxed">
              {checkingSession || query.isFetching
                ? t("access.checking")
                : t("access.failed")}
            </p>
          </div>
          <Button
            variant="outline"
            disabled={checkingSession || query.isFetching}
            onClick={() => void refreshAccess()}
          >
            {t("access.retry")}
          </Button>
        </div>
      ) : query.isPending ? (
        <div
          role="status"
          aria-label={t("loadingLabel")}
          className="grid gap-6 md:grid-cols-[minmax(0,280px)_minmax(0,1fr)]"
        >
          <Skeleton className="h-80 rounded-xl" />
          <div className="space-y-6">
            <Skeleton className="h-64 rounded-xl" />
            <Skeleton className="h-12" />
          </div>
          <span className="sr-only">{t("loading")}</span>
        </div>
      ) : !query.data ? (
        <ErrorState
          title={t("loadFailed.title")}
          description={t("loadFailed.description")}
          onRetry={() => void query.refetch()}
          retryLabel={t("loadFailed.retry")}
          isRetrying={query.isFetching}
        ></ErrorState>
      ) : (
        <div className="grid items-start gap-6 md:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
          <ProfileSummary profile={query.data} />
          <div className="min-w-0 space-y-4">
            {query.error && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/25 bg-destructive/5 p-4 text-sm text-destructive"
              >
                <CircleAlert aria-hidden className="size-4 shrink-0" />
                <span>{t("refreshFailed")}</span>
                <Button
                  variant="link"
                  className="h-auto p-0"
                  disabled={query.isFetching}
                  onClick={() => void query.refetch()}
                >
                  {t("refreshRetry")}
                </Button>
              </div>
            )}
            <ProfileForm
              profile={query.data}
              saving={mutation.isPending}
              error={saveError}
              serverError={mutation.error}
              saved={mutation.isSuccess}
              savedProfile={mutation.data}
              onSave={async (patch, photo) => {
                try {
                  await mutation.mutateAsync({ patch, photo });
                  return true;
                } catch {
                  return false;
                }
              }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
