"use client";
import { PracticeFocus } from "@/features/roadmap/components/practice-focus";
import { ErrorState } from "@/components/ui/error-state";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { voiceMismatch } from "@/features/avatar/lib/voice-mismatch";
import { Controller, useForm, useWatch } from "react-hook-form";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleDashed,
  LoaderCircle,
  UserRound,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { SlidingTabs, type SlidingTab } from "@/components/ui/sliding-tabs";
import { routes } from "@/config/routes";
import { roomBackgrounds } from "@/features/interview/components/room-backgrounds";
import { cn } from "@/lib/utils";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  avatarKeys,
  avatarPageSize,
  listAvatars,
} from "@/features/avatar/api/inventory";
import {
  draftOf,
  useSavedSetup,
  useSaveSetup,
  type SavedSetup,
  type SetupDraft,
  type SetupTarget,
} from "../api/saved-setup";
import {
  interviewSetupKeys,
  listActiveVoices,
  useUnfinishedPractice,
} from "../api/setup-catalog";
import { ENVIRONMENT_ANCHOR } from "../lib/setup-blockers";
import { setupHref } from "../lib/setup-params";
import { AvatarPortrait } from "./avatar-portrait";
import { EnvironmentPicker } from "./environment-picker";
import { SaveStatus } from "./save-status";
import { PracticeProgress, ResumeCallout } from "./resume-callout";
import { SetupHeader } from "./setup-header";
import { VoicePicker } from "./voice-picker";

type InterviewerForm = SetupDraft;

type SetupTab = "avatar" | "voice" | "environment";

// The anchors a "fix this" link points at (the readiness blockers and older links), each mapped to the
// tab that holds it.
const hashTabs: Record<string, SetupTab> = {
  "setup-avatar": "avatar",
  "setup-voice": "voice",
  [ENVIRONMENT_ANCHOR]: "environment",
};

function subscribeToHash(notify: () => void) {
  window.addEventListener("hashchange", notify);
  window.addEventListener("popstate", notify);
  return () => {
    window.removeEventListener("hashchange", notify);
    window.removeEventListener("popstate", notify);
  };
}

const cardClass =
  "group relative flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl border bg-card transition-[border-color,background-color,box-shadow,translate] duration-(--duration-fast) ease-(--ease-smooth-out) hover:-translate-y-0.5 hover:border-foreground/30 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-data-[state=checked]:border-brand-primary has-data-[state=checked]:bg-brand-primary/5 has-data-[state=checked]:shadow-[inset_0_0_0_1px_var(--brand-primary),var(--card-shadow)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 shadow-card";

// Step 2: who interviews the Candidate, how they sound and the room they sit in. Every choice is
// saved to the setup API as it is made (a full replace of the three values), so leaving and coming
// back, or reloading, finds it again.
//
// Where the choices come from: the saved setup wins. The avatarId and voiceId in the URL only seed
// a setup that was never saved (an older link, or a choice made before this screen saved anything).
export function InterviewerPicker({
  roleProfileId,
  focusItemId,
  avatarId,
  voiceId,
}: {
  roleProfileId?: string;
  focusItemId?: string;
  avatarId?: string;
  voiceId?: string;
}) {
  const t = useTranslations("candidate.setup");
  if (!roleProfileId)
    return (
      <section className="space-y-6">
        <SetupHeader
          title={t("interviewer.needProfile.title")}
          description={t("interviewer.needProfile.description")}
        />
        <Button asChild className="h-auto min-h-11 whitespace-normal py-2">
          <Link href={routes.interviews.new.setup}>
            {t("interviewer.needProfile.action")}
          </Link>
        </Button>
      </section>
    );
  return (
    <InterviewerStep
      roleProfileId={roleProfileId}
      focusItemId={focusItemId}
      avatarId={avatarId}
      voiceId={voiceId}
    />
  );
}

function InterviewerStep({
  roleProfileId,
  focusItemId,
  avatarId,
  voiceId,
}: {
  roleProfileId: string;
  focusItemId?: string;
  avatarId?: string;
  voiceId?: string;
}) {
  const t = useTranslations("candidate.setup");
  const user = useSessionUser();
  const [page, setPage] = useState(1);
  const unfinished = useUnfinishedPractice(user.id);
  const avatars = useQuery({
    queryKey: avatarKeys.list(user.id, page),
    queryFn: ({ signal }) => listAvatars(page, signal),
    // Avatars are made in the Avatar Studio, often in another tab: refresh on return.
    refetchOnWindowFocus: true,
    retry: false,
  });
  const voices = useQuery({
    queryKey: interviewSetupKeys.voices(user.id),
    queryFn: ({ signal }) => listActiveVoices(signal),
    retry: false,
  });
  const saved = useSavedSetup(user.id, { mode: "practice", roleProfileId });

  const resume = unfinished.data?.get(roleProfileId);
  if (resume)
    return (
      <section className="space-y-8">
        <SetupHeader
          title={t("interviewer.alreadySet.title")}
          description={t("interviewer.alreadySet.description")}
        />
        <PracticeFocus
          profileId={roleProfileId}
          focusItemId={resume.focusItemId}
          requestedFocusId={focusItemId}
          resumed
        />
        <ResumeCallout
          title={t("resume.title")}
          details={<PracticeProgress session={resume} />}
          note={t("resume.note")}
        >
          <Button
            asChild
            className="h-auto min-h-11 whitespace-normal py-2 w-full sm:w-auto"
          >
            <Link
              href={setupHref(routes.interviews.new.preflight, {
                roleProfileId,
                focusItemId,
              })}
            >
              {t("resume.action")} <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </ResumeCallout>
      </section>
    );

  // Wait for this visit's own read: a cached answer may predate a change made elsewhere.
  if (saved.isError || !saved.isFetchedAfterMount || !saved.data)
    return (
      <section className="space-y-8">
        <SetupHeader title={t("interviewer.title")} />
        {!saved.isError ? (
          <div role="status" className="space-y-3">
            <Skeleton className="h-40 rounded-xl" />
            <span className="sr-only">
              {t("interviewer.loadSaved.loading")}
            </span>
          </div>
        ) : (
          <ErrorState
            description={t("interviewer.loadSaved.error")}
            onRetry={() => void saved.refetch()}
            retryLabel={t("tryAgain")}
            isRetrying={saved.isFetching}
          ></ErrorState>
        )}
      </section>
    );

  return (
    <InterviewerChoices
      key={roleProfileId}
      roleProfileId={roleProfileId}
      focusItemId={focusItemId}
      saved={saved.data}
      urlAvatarId={avatarId}
      urlVoiceId={voiceId}
      avatars={avatars}
      voices={voices}
      page={page}
      setPage={setPage}
    />
  );
}

type AvatarsQuery = ReturnType<
  typeof useQuery<Awaited<ReturnType<typeof listAvatars>>>
>;
type VoicesQuery = ReturnType<
  typeof useQuery<Awaited<ReturnType<typeof listActiveVoices>>>
>;

function InterviewerChoices({
  roleProfileId,
  focusItemId,
  saved,
  urlAvatarId,
  urlVoiceId,
  avatars,
  voices,
  page,
  setPage,
}: {
  roleProfileId: string;
  focusItemId?: string;
  saved: SavedSetup;
  urlAvatarId?: string;
  urlVoiceId?: string;
  avatars: AvatarsQuery;
  voices: VoicesQuery;
  page: number;
  setPage: (update: (value: number) => number) => void;
}) {
  const t = useTranslations("candidate.setup");
  const user = useSessionUser();
  const router = useRouter();
  const ids = useId();
  const target: SetupTarget = { mode: "practice", roleProfileId };
  const save = useSaveSetup(user.id, target);
  const form = useForm<InterviewerForm>({
    defaultValues: saved.saved
      ? draftOf(saved)
      : {
          avatarId: urlAvatarId ?? null,
          voiceId: urlVoiceId ?? null,
          environment: saved.environment,
        },
  });

  const avatarPage = avatars.data;
  const allAvatarsLoaded =
    avatarPage !== undefined && avatarPage.pagination.total <= avatarPageSize;
  const pageCount = avatarPage
    ? Math.max(1, Math.ceil(avatarPage.pagination.total / avatarPageSize))
    : 1;
  // A chosen avatar or voice that is gone (deleted, deactivated) falls back to no choice, so the
  // start never sends a reference the API would refuse.
  // With more than one page of avatars the list cannot prove absence, so the API's own verdict on the saved
  // avatar (blocker avatar_unavailable) counts too; otherwise the stale id would block every later save.
  const avatarUnavailable = (value: string | null) =>
    value !== null &&
    saved.avatar?.id === value &&
    saved.blockers.some(
      (blocker) =>
        blocker.code === "avatar_unavailable" && blocker.field === "avatar",
    );
  const avatarGone = (value: string | null) =>
    value !== null &&
    (avatarUnavailable(value) ||
      (allAvatarsLoaded &&
        !avatarPage?.items.some((avatar) => avatar.id === value)));
  const voiceGone = (value: string | null) =>
    value !== null &&
    voices.isSuccess &&
    !voices.data.some((voice) => voice.id === value);
  // A gone avatar or voice is saved as "not chosen": the API would refuse the stale id.
  const current = (patch: Partial<SetupDraft> = {}): SetupDraft => {
    const values = { ...form.getValues(), ...patch };
    return {
      avatarId: avatarGone(values.avatarId) ? null : values.avatarId,
      voiceId: voiceGone(values.voiceId) ? null : values.voiceId,
      environment: values.environment,
    };
  };
  // A role with no questions refuses every save, so say so up front instead of offering a retry.
  const noQuestions =
    saved.blockers.some((b) => b.code === "question_bank_not_ready") ||
    (isAxiosError<{ error?: { code?: string } }>(save.error) &&
      save.error.response?.data.error?.code === "QUESTION_BANK_NOT_READY");
  const persist = (patch: Partial<SetupDraft>) => save.mutate(current(patch));
  const saveState = save.isPending ? "saving" : save.isError ? "error" : "idle";

  const submit = form.handleSubmit(async () => {
    const draft = current();
    if (!draft.avatarId || !draft.voiceId || !draft.environment) return;
    try {
      await save.mutateAsync(draft);
    } catch {
      return; // the status line shows the failure with a retry; stay on this step
    }
    router.push(
      setupHref(routes.interviews.new.preflight, {
        roleProfileId,
        focusItemId,
        avatarId: draft.avatarId ?? undefined,
        voiceId: draft.voiceId ?? undefined,
      }),
    );
  });

  // A link to #setup-voice (and the other anchors) opens the tab that holds it and moves focus there.
  const hash = useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash.slice(1),
    () => "",
  );
  const [tab, setTab] = useState<SetupTab>("avatar");
  const [seenHash, setSeenHash] = useState("");
  if (hash !== seenHash) {
    setSeenHash(hash);
    const linked = hashTabs[hash];
    if (linked) setTab(linked);
  }
  useEffect(() => {
    if (hashTabs[hash]) document.getElementById(hash)?.focus();
  }, [hash]);

  const [avatarValue, voiceValue, environmentValue] = useWatch({
    control: form.control,
    name: ["avatarId", "voiceId", "environment"],
  });
  const chosenAvatar = avatarGone(avatarValue)
    ? undefined
    : avatarPage?.items.find((item) => item.id === avatarValue);
  const chosenVoice = voiceGone(voiceValue)
    ? undefined
    : voices.data?.find((item) => item.id === voiceValue);
  const chosenRoom = roomBackgrounds.find(
    (item) => item.id === environmentValue,
  );
  const missing: SetupTab[] = [];
  if (!avatarValue || avatarGone(avatarValue)) missing.push("avatar");
  if (!voiceValue || voiceGone(voiceValue)) missing.push("voice");
  if (!environmentValue) missing.push("environment");
  const missingHint =
    missing.length === 1
      ? t(`interviewer.missing.${missing[0]}`)
      : missing.length > 1
        ? t("interviewer.missing.multiple", {
            items: missing
              .map((item) => t(`interviewer.missing.items.${item}`))
              .join(", "),
          })
        : null;

  // Every tab keeps showing what is chosen in it, so the whole setup can be read without opening each
  // one, and a tab that still needs a choice says so.
  const tabs: SlidingTab[] = [
    {
      value: "avatar",
      label: (
        <TabLabel
          title={t("interviewer.tabs.avatar")}
          summary={
            chosenAvatar?.name ??
            (avatarValue && !avatarGone(avatarValue)
              ? t("interviewer.tabs.chosen")
              : null)
          }
          empty={t("interviewer.tabs.notChosen")}
        />
      ),
      content: (
        <div className="space-y-6">
          <PracticeFocus profileId={roleProfileId} focusItemId={focusItemId} />
          <fieldset
            id="setup-avatar"
            tabIndex={-1}
            className="scroll-mt-24 space-y-4 outline-none"
          >
            <legend className="font-semibold">{t("interviewer.legend")}</legend>
            <p className="-mt-2 text-sm text-muted-foreground">
              {t.rich("interviewer.inventoryNote", {
                link: (chunks) => (
                  <Link
                    href={routes.avatarStudio}
                    className="rounded-sm font-medium text-rolecue-brand underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    {chunks}
                  </Link>
                ),
              })}
            </p>

            <Controller
              control={form.control}
              name="avatarId"
              render={({ field }) => (
                <>
                  <RadioGroup
                    aria-label={t("interviewer.legend")}
                    value={avatarGone(field.value) ? "" : (field.value ?? "")}
                    onValueChange={(value) => {
                      field.onChange(value);
                      persist({ avatarId: value });
                    }}
                    className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
                  >
                    {avatars.isPending &&
                      [0, 1].map((slot) => (
                        <div
                          key={slot}
                          role="presentation"
                          className="overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70"
                        >
                          <Skeleton className="aspect-[4/5] rounded-none" />
                          <div className="space-y-2 p-3">
                            <Skeleton className="h-4 w-2/3" />
                            <Skeleton className="h-3 w-full" />
                          </div>
                        </div>
                      ))}
                    {avatarPage?.items.map((avatar) => (
                      <label
                        key={avatar.id}
                        htmlFor={`${ids}-${avatar.id}`}
                        className={cardClass}
                      >
                        <AvatarPortrait avatar={avatar} userId={user.id} />
                        <CardText
                          title={avatar.name}
                          detail={avatar.personality}
                        />
                        <RadioGroupItem
                          id={`${ids}-${avatar.id}`}
                          value={avatar.id}
                          className="absolute top-2.5 left-2.5 bg-background"
                        />
                      </label>
                    ))}
                  </RadioGroup>
                  {avatarGone(field.value) && (
                    <p role="status" className="text-sm text-muted-foreground">
                      {t("interviewer.avatarGone")}
                    </p>
                  )}
                </>
              )}
            />

            {pageCount > 1 && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto min-h-11 whitespace-normal py-2"
                  disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  {t("interviewer.previous")}
                </Button>
                <span className="text-muted-foreground tabular-nums">
                  {t("interviewer.page", {
                    page: String(page),
                    pageCount: String(pageCount),
                  })}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto min-h-11 whitespace-normal py-2"
                  disabled={page >= pageCount}
                  onClick={() => setPage((value) => value + 1)}
                >
                  {t("interviewer.next")}
                </Button>
              </div>
            )}
            {avatars.isError && (
              <ErrorState
                description={t("interviewer.loadError")}
                onRetry={() => void avatars.refetch()}
                retryLabel={t("tryAgain")}
                isRetrying={avatars.isFetching}
              ></ErrorState>
            )}
            {avatarPage && avatarPage.pagination.total === 0 && (
              <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                <span className="flex size-11 items-center justify-center rounded-xl border border-border/60 bg-card text-muted-foreground">
                  <UserRound aria-hidden="true" className="size-5" />
                </span>
                <p>
                  {t.rich("interviewer.noAvatars", {
                    link: (chunks) => (
                      <Link
                        href={routes.avatarStudioNew}
                        className="rounded-sm font-medium text-rolecue-brand underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        {chunks}
                      </Link>
                    ),
                  })}
                </p>
              </div>
            )}
          </fieldset>
        </div>
      ),
    },
    {
      value: "voice",
      label: (
        <TabLabel
          title={t("interviewer.tabs.voice")}
          summary={chosenVoice?.name ?? null}
          empty={t("interviewer.tabs.notChosen")}
        />
      ),
      content: (
        <div
          id="setup-voice"
          tabIndex={-1}
          className="scroll-mt-24 space-y-4 outline-none"
        >
          <h2 id={`${ids}-voice-label`} className="font-bold">
            {t("interviewer.voice.label")}
          </h2>
          {voices.isPending && (
            <div role="status" className="space-y-3">
              <Skeleton className="h-11 max-w-md rounded-lg" />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2].map((slot) => (
                  <Skeleton key={slot} className="h-16 rounded-xl" />
                ))}
              </div>
              <span className="sr-only">{t("interviewer.voice.loading")}</span>
            </div>
          )}
          {voices.isSuccess && voices.data.length > 0 && (
            <Controller
              control={form.control}
              name="voiceId"
              render={({ field }) => (
                <VoicePicker
                  voices={voices.data}
                  value={voiceGone(field.value) ? "" : (field.value ?? "")}
                  describedBy={`${ids}-voice-help`}
                  onChange={(value) => {
                    field.onChange(value);
                    persist({ voiceId: value });
                  }}
                />
              )}
            />
          )}
          {voices.isError && (
            <ErrorState
              variant="compact"
              description={t("interviewer.voice.error")}
              onRetry={() => void voices.refetch()}
              retryLabel={t("tryAgain")}
              isRetrying={voices.isFetching}
            />
          )}
          {voices.isSuccess && voices.data.length === 0 && (
            <EmptyState
              variant="dashed"
              icons={[Volume2]}
              title={t("interviewer.voice.none")}
              description=""
              className="min-h-40 p-6"
            />
          )}
          <p
            id={`${ids}-voice-help`}
            className="text-sm text-muted-foreground empty:sr-only"
          >
            {voiceGone(form.getValues("voiceId"))
              ? t("interviewer.voice.gone")
              : null}
          </p>
        </div>
      ),
    },
    {
      value: "environment",
      label: (
        <TabLabel
          title={t("interviewer.tabs.environment")}
          summary={chosenRoom?.title ?? null}
          empty={t("interviewer.tabs.notChosen")}
        />
      ),
      content: (
        <Controller
          control={form.control}
          name="environment"
          render={({ field }) => (
            <EnvironmentPicker
              value={field.value}
              onChange={(value) => {
                field.onChange(value);
                persist({ environment: value });
              }}
            />
          )}
        />
      ),
    },
  ];

  return (
    <form className="space-y-8" onSubmit={(event) => void submit(event)}>
      <SetupHeader title={t("interviewer.title")} />

      {noQuestions && (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-xl bg-tone-rose-soft p-4 text-sm"
        >
          <p>{t("interviewer.noQuestions.message")}</p>
          <Button asChild className="h-auto min-h-11 whitespace-normal py-2">
            <Link href={routes.roleProfiles.roadmap(roleProfileId)}>
              {t("interviewer.noQuestions.action")}
            </Link>
          </Button>
        </div>
      )}

      {voiceMismatch(chosenAvatar?.gender, chosenVoice?.gender) && (
        <p role="status" className="text-sm font-medium text-tone-sun">
          {t("interviewer.voiceMismatch")}
        </p>
      )}

      <SlidingTabs
        aria-label={t("interviewer.tabs.label")}
        tabs={tabs}
        value={tab}
        onValueChange={(next) => setTab(next as SetupTab)}
      />

      {saveState !== "idle" && !noQuestions && (
        <SaveStatus
          state={saveState}
          error={save.error}
          onRetry={() => persist({})}
        />
      )}

      <div className="flex flex-col-reverse gap-3 border-t pt-6 sm:flex-row sm:items-center sm:justify-between">
        <Button
          asChild
          variant="ghost"
          className="h-auto min-h-11 whitespace-normal py-2"
        >
          <Link
            href={setupHref(routes.interviews.new.setup, {
              roleProfileId,
              focusItemId,
            })}
          >
            <ArrowLeft aria-hidden="true" /> {t("interviewer.back")}
          </Link>
        </Button>
        <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
          {missingHint && (
            <button
              id={`${ids}-missing`}
              type="button"
              onClick={() => setTab(missing[0])}
              className="cursor-pointer rounded-sm text-left text-sm font-medium text-brand-primary-ink underline underline-offset-4 outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:text-right"
            >
              {missingHint}
            </button>
          )}
          <Button
            type="submit"
            disabled={form.formState.isSubmitting || missing.length > 0}
            aria-describedby={missingHint ? `${ids}-missing` : undefined}
            className="h-auto min-h-11 whitespace-normal py-2 disabled:cursor-not-allowed"
          >
            {form.formState.isSubmitting && (
              <LoaderCircle
                aria-hidden="true"
                className="size-4 motion-safe:animate-spin"
              />
            )}
            {t("interviewer.continue")}{" "}
            {!form.formState.isSubmitting && <ArrowRight aria-hidden="true" />}
          </Button>
        </div>
      </div>
    </form>
  );
}

// A tab's name above what is chosen in it, or a reminder that nothing is yet.
function TabLabel({
  title,
  summary,
  empty,
}: {
  title: string;
  summary: string | null;
  empty: string;
}) {
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5">
      <span className="text-sm font-semibold">{title}</span>
      <span
        className={cn(
          "flex max-w-full items-center gap-1 text-xs font-normal",
          summary ? "text-tone-mint" : "text-destructive",
        )}
      >
        {summary ? (
          <Check aria-hidden="true" className="size-3 shrink-0" />
        ) : (
          <CircleDashed aria-hidden="true" className="size-3 shrink-0" />
        )}
        <span className="truncate">{summary ?? empty}</span>
      </span>
    </span>
  );
}

function CardText({ title, detail }: { title: string; detail: string }) {
  return (
    <span className="flex flex-1 flex-col gap-1 p-3">
      <span className="truncate text-sm font-semibold" title={title}>
        {title}
      </span>
      <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
        {detail}
      </span>
    </span>
  );
}
