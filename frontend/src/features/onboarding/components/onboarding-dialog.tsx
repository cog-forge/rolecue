"use client";
import { ErrorState } from "@/components/ui/error-state";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { isAxiosError } from "axios";
import {
  ArrowRight,
  BriefcaseBusiness,
  Check,
  CircleAlert,
  LoaderCircle,
  LogOut,
  UserRound,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StepBar } from "@/components/ui/step-bar";
import { OnboardingFrame } from "./onboarding-frame";
import {
  getMyProfile,
  updateMyProfile,
  profileKeys,
} from "@/features/profile/api/profile";
import type { SessionUser } from "@/features/auth/schemas/session-schema";
import { useSignOut } from "@/features/auth/hooks/use-sign-out";
import { workspaceHome } from "@/config/navigation";
import {
  isDefaultWorkspaceHome,
  workspaceReturnTo,
} from "@/features/auth/utils/auth-navigation";
import { cn } from "@/lib/utils";
import { selectOnboardingRole, onboardingError } from "../api/onboarding";
import type { OnboardingRole } from "../schemas/onboarding-schema";
import { OnboardingForm } from "./onboarding-form";
import { useTranslations } from "next-intl";

export function OnboardingDialog({ user }: { user: SessionUser }) {
  const t = useTranslations("auth.onboarding");
  const errorsT = useTranslations("errors");
  const cache = useQueryClient();
  const router = useRouter();
  const signOut = useSignOut();
  const [role, setRole] = useState<OnboardingRole | null>(null);
  const [confirmingRole, setConfirmingRole] = useState(false);
  const selected = user.onboarding_role_selected;
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (selected) headingRef.current?.focus({ preventScroll: true });
  }, [selected]);
  const profile = useQuery({
    queryKey: profileKeys.me(user.id),
    queryFn: ({ signal }) => getMyProfile(signal),
    enabled: selected,
    staleTime: 0,
    retry: false,
  });
  const reconcile = useCallback(
    async (error: unknown) => {
      if (
        isAxiosError(error) &&
        [401, 403, 409].includes(error.response?.status ?? 0)
      )
        await cache.invalidateQueries({ queryKey: ["auth", "me"] });
    },
    [cache],
  );
  useEffect(() => {
    if (profile.error) void reconcile(profile.error);
  }, [profile.error, reconcile]);
  const choose = useMutation({
    mutationFn: selectOnboardingRole,
    onSuccess: (updated) => {
      cache.setQueryData(["auth", "me"], updated);
      void cache.invalidateQueries({ queryKey: profileKeys.me(user.id) });
    },
    onError: reconcile,
  });
  const save = useMutation({
    mutationFn: updateMyProfile,
    onSuccess: async (updated) => {
      cache.setQueryData(profileKeys.me(user.id), updated);
      await cache.invalidateQueries({ queryKey: ["auth", "me"] });
      const current = workspaceReturnTo(
        `${window.location.pathname}${window.location.search}`,
      );
      // Preserve deep links opened before onboarding; otherwise go to the role's home.
      if (!current || isDefaultWorkspaceHome(current)) {
        router.replace(workspaceHome(updated.role));
      }
    },
    onError: reconcile,
  });
  return (
    <main className="min-h-svh bg-transparent">
      <Dialog open>
        <DialogContent
          showCloseButton={false}
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          overlayClassName="bg-foreground/25 dark:bg-background/70 backdrop-blur-xs supports-backdrop-filter:backdrop-blur-xs"
          className="max-h-[calc(100dvh-1.5rem)] max-w-[calc(100%_-_1.5rem)] gap-0 overflow-y-auto rounded-2xl border-0 bg-transparent p-0 shadow-none sm:max-w-[640px]"
        >
          <OnboardingFrame
            topBar={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void signOut.signOut()}
                disabled={signOut.pending}
                aria-busy={signOut.pending}
                className="h-9 rounded-full border-border bg-card/90 px-3 text-foreground shadow-sm backdrop-blur-md hover:bg-card"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                {signOut.pending ? t("signingOut") : t("signOut")}
              </Button>
            }
            progress={
              // The role is fixed once chosen, so the first step is a mark, not a way back.
              <StepBar
                label={t("progress")}
                className="mx-auto mb-5 max-w-md sm:mb-6"
                steps={[
                  {
                    id: "role",
                    label: t("choose"),
                    state: selected ? "done" : "current",
                  },
                  {
                    id: "details",
                    label: t("details"),
                    state: selected ? "current" : "upcoming",
                  },
                ]}
              />
            }
            heading={
              <DialogTitle
                ref={headingRef}
                tabIndex={-1}
                className="rounded-md text-2xl leading-tight font-semibold tracking-tight text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-3xl"
              >
                {selected ? t("selectedHeading") : t("welcome")}
              </DialogTitle>
            }
            description={
              <DialogDescription className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground">
                {selected
                  ? t("selectedDescription", {
                      role: t(user.role),
                    })
                  : t("description")}
              </DialogDescription>
            }
          >
            {!selected ? (
              <form
                aria-label={t("choose")}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!role || choose.isPending) return;
                  if (!confirmingRole) {
                    setConfirmingRole(true);
                    return;
                  }
                  choose.mutate(role);
                }}
                className="space-y-5"
              >
                <fieldset
                  disabled={choose.isPending}
                  className="grid gap-3 sm:grid-cols-2"
                >
                  <legend className="sr-only">{t("role")}</legend>
                  {(["candidate", "recruiter"] as const).map((value) => {
                    const Icon =
                      value === "candidate" ? UserRound : BriefcaseBusiness;
                    const checked = role === value;
                    return (
                      <label key={value} className="relative cursor-pointer">
                        <input
                          type="radio"
                          className="peer sr-only"
                          name="role"
                          value={value}
                          checked={checked}
                          onChange={() => {
                            setRole(value);
                            setConfirmingRole(false);
                          }}
                        />
                        <span className="flex h-full flex-col rounded-xl border border-border bg-card p-5 text-left transition-[border-color,background-color,box-shadow] duration-(--duration-quick) hover:border-brand-primary/50 hover:bg-muted/40 peer-checked:border-brand-primary peer-checked:bg-accent peer-checked:ring-1 peer-checked:ring-brand-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-card motion-reduce:transition-none">
                          <span className="mb-4 flex items-center justify-between gap-2">
                            <Icon
                              className="size-6 text-brand-primary-ink"
                              aria-hidden="true"
                            />
                            <span
                              aria-hidden="true"
                              className={cn(
                                "grid size-5 place-items-center rounded-full border",
                                checked
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-card",
                              )}
                            >
                              {checked && <Check className="size-3" />}
                            </span>
                          </span>
                          <span className="font-semibold capitalize text-foreground">
                            {t(value)}
                          </span>
                          <span className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                            {value === "candidate"
                              ? t("candidateDescription")
                              : t("recruiterDescription")}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
                {choose.isError && (
                  <p
                    role="alert"
                    className="flex items-start gap-2 rounded-lg bg-tone-rose-soft p-3 text-sm text-destructive"
                  >
                    <CircleAlert
                      className="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      {onboardingError(choose.error, errorsT, t("saveError"))}
                    </span>
                  </p>
                )}
                {confirmingRole && role ? (
                  <div className="space-y-3 rounded-xl border border-tone-sun/35 bg-tone-sun-soft/60 p-4 text-left">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">
                        {t("confirmRoleTitle")}
                      </p>
                      <p className="text-sm leading-relaxed text-muted-foreground">
                        {t("confirmRoleBody", { role: t(role) })}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={choose.isPending}
                        onClick={() => setConfirmingRole(false)}
                        className="h-11 flex-1 text-sm font-semibold"
                      >
                        {t("confirmRoleBack")}
                      </Button>
                      <Button
                        type="submit"
                        disabled={choose.isPending}
                        aria-busy={choose.isPending}
                        className="h-11 flex-1 text-sm font-semibold"
                      >
                        {choose.isPending ? (
                          <LoaderCircle
                            className="size-4 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                        ) : (
                          <Check className="size-4" aria-hidden="true" />
                        )}
                        {t("confirmRoleSubmit", { role: t(role) })}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <Button
                      type="submit"
                      size="lg"
                      disabled={!role || choose.isPending}
                      aria-busy={choose.isPending}
                      className="h-11 w-full text-sm font-semibold"
                    >
                      {choose.isPending ? (
                        <LoaderCircle
                          className="size-4 animate-spin motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                      ) : (
                        <ArrowRight className="size-4" aria-hidden="true" />
                      )}
                      {role
                        ? t("continueAs", { role: t(role) })
                        : t("continue")}
                    </Button>
                  </div>
                )}
              </form>
            ) : profile.isPending ? (
              <div role="status" aria-busy="true" className="space-y-5 py-1">
                <span className="sr-only">{t("loading")}</span>
                <div className="flex items-center gap-4">
                  <Skeleton className="size-16 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-3 w-56" />
                  </div>
                </div>
                <div className="space-y-2">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-11 w-full rounded-xl" />
                </div>
                <Skeleton className="h-11 w-full rounded-xl" />
              </div>
            ) : profile.error ? (
              <ErrorState
                variant="inline"
                description={t("loadError")}
                onRetry={() => void profile.refetch()}
                isRetrying={profile.isFetching}
                retryLabel={t("retry")}
              />
            ) : (
              <OnboardingForm
                key={user.id + user.role}
                profile={profile.data}
                saving={save.isPending}
                serverError={save.error}
                error={
                  save.error
                    ? onboardingError(save.error, errorsT, t("saveError"))
                    : null
                }
                onSave={async (patch, photo) => {
                  try {
                    await save.mutateAsync({ patch, photo });
                  } catch {
                    /* Mutation owns the error and keeps the form draft. */
                  }
                }}
              />
            )}
            {signOut.error && (
              <p
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-lg bg-tone-rose-soft p-3 text-sm text-destructive"
              >
                <CircleAlert
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{t("signOutError")}</span>
              </p>
            )}
          </OnboardingFrame>
        </DialogContent>
      </Dialog>
    </main>
  );
}
