"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useTranslations } from "next-intl";
import { z } from "zod";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  Eye,
  ExternalLink,
  LoaderCircle,
  Lock,
  MicOff,
  Mic,
  X,
} from "lucide-react";
import { AvatarViewer } from "@/components/avatar-viewer/avatar-viewer";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FileUpload } from "@/components/ui/file-upload";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  avatarKeys,
  getInventory,
  inventoryFailure,
  isAccessDenied,
  uploadVrmAvatar,
  vrmRefusalReason,
} from "../api/inventory";
import {
  inspectVrmFile,
  knownVrmReason,
  vrmMaxBytes,
  type VrmPreviewInfo,
} from "../lib/vrm-file";
import {
  createAvatarMetadataSchema,
  type Avatar,
  type AvatarMetadata,
} from "../schemas/avatar-schema";
import { personalities } from "./avatar-details-form";

export function VrmUpload() {
  const user = useSessionUser();
  if (user.role === "admin") return null; // RoleGate redirects Admin first.
  // Identity changes discard the chosen file and the draft.
  return <PersonalVrmUpload key={`${user.id}:${user.role}`} userId={user.id} />;
}

// choose: no file yet. ready: a VRM 1.0 was read, details are being filled. uploading: bytes go to storage.
// checking: stored, the API reads it back and creates the avatar. unknown: that last step may have committed.
type Stage =
  | "choose"
  | "ready"
  | "uploading"
  | "checking"
  | "success"
  | "failed"
  | "unknown";

function PersonalVrmUpload({ userId }: { userId: string }) {
  const t = useTranslations("candidate.avatarUpload");
  const errorsT = useTranslations("errors");
  const fmt = useFormatters();
  const cache = useQueryClient();
  const [stage, setStage] = useState<Stage>("choose");
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<VrmPreviewInfo | null>(null);
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState<Avatar | null>(null);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const capacity = useQuery({
    queryKey: avatarKeys.summary(userId),
    queryFn: ({ signal }) => getInventory(signal),
    retry: false,
    refetchOnMount: "always",
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (isAccessDenied(capacity.error))
      void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [capacity.error, cache]);
  useEffect(() => {
    if (["success", "unknown"].includes(stage))
      heading.current?.focus({ preventScroll: true });
  }, [stage]);

  // Leaving now loses the upload, or the result of a save that may still finish.
  const busy = stage === "uploading" || stage === "checking";
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  // The viewer takes the bytes already in memory: nothing is uploaded to look at the model.
  const source = useMemo(
    () => (bytes ? ({ kind: "listing-preview", bytes } as const) : null),
    [bytes],
  );
  const full =
    !!capacity.data && (capacity.data.is_full || capacity.data.available <= 0);

  const reset = () => {
    setFile(null);
    setInfo(null);
    setBytes(null);
    setRefusal(null);
    setFailure(null);
    setStage("choose");
  };

  const pick = async (picked: File | undefined) => {
    if (!picked) return;
    setFailure(null);
    const inspected = await inspectVrmFile(picked);
    if (!mounted.current) return;
    if (!inspected.ok) {
      setFile(null);
      setInfo(null);
      setBytes(null);
      setRefusal(inspected.reason);
      setStage("choose");
      return;
    }
    const buffer = await picked.arrayBuffer();
    if (!mounted.current) return;
    setRefusal(null);
    setFile(picked);
    setInfo(inspected.info);
    setBytes(buffer);
    setStage("ready");
  };

  const save = async (details: VrmDetails) => {
    if (!file) return;
    const abort = new AbortController();
    controller.current = abort;
    let stored = false;
    setFailure(null);
    setProgress(0);
    setStage("uploading");
    try {
      const avatar = await uploadVrmAvatar(file, details, {
        onProgress: setProgress,
        onUploaded: () => {
          stored = true;
          setStage("checking");
        },
        signal: abort.signal,
      });
      if (!mounted.current) return;
      setSaved(avatar);
      setStage("success");
    } catch (cause) {
      if (!mounted.current) return;
      if (abort.signal.aborted) {
        setStage("ready");
        return;
      }
      const outcome = inventoryFailure(cause, "create");
      if (outcome.denied)
        void cache.invalidateQueries({ queryKey: ["auth", "me"] });
      if (stored && !outcome.confirmed) {
        // Never resend after an unconfirmed outcome: the first request may have saved it.
        setStage("unknown");
      } else {
        const reason = vrmRefusalReason(cause);
        setFailure(
          reason
            ? t(`reasons.${knownVrmReason(reason)}`)
            : apiErrorMessage(errorsT, cause),
        );
        setStage("failed");
      }
    } finally {
      controller.current = null;
      void cache.invalidateQueries({ queryKey: avatarKeys.all(userId) });
    }
  };

  const refusalText = refusal ? t(`reasons.${knownVrmReason(refusal)}`) : null;
  return (
    <section className="mx-auto w-full max-w-6xl space-y-6">
      <Button asChild variant="ghost" className="-ml-3 h-11 px-3">
        <Link href={routes.avatarStudio}>
          <ArrowLeft aria-hidden /> {t("back")}
        </Link>
      </Button>
      <header className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem] sm:leading-tight">
          {t("title")}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {t("intro")}
        </p>
      </header>
      {full && stage !== "success" && stage !== "unknown" && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm"
        >
          <CircleAlert
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
          />
          <div className="space-y-1">
            <p>{t("inventoryFull")}</p>
            <Link
              href={routes.avatarStudio}
              className="rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("manage")}
            </Link>
          </div>
        </div>
      )}
      {failure && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-destructive/25 bg-destructive/5 p-4 text-sm leading-relaxed sm:flex-row sm:items-start"
        >
          <CircleAlert
            aria-hidden
            className="mt-0.5 size-5 shrink-0 text-destructive"
          />
          <p className="flex-1">{failure}</p>
        </div>
      )}

      {stage === "choose" ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="space-y-3 rounded-2xl border bg-card p-6 sm:p-8">
            <FileUpload
              inputId="vrm-file"
              variant="centered"
              value={[]}
              accept=".vrm"
              multiple={false}
              disabled={full}
              title={t("dropHere")}
              description={t("hint", {
                max: fmt.number(vrmMaxBytes / 1024 / 1024),
              })}
              browseLabel={t("choose")}
              progressLabel={t("progressLabel")}
              removeLabel={t("remove")}
              onFilesAdded={(_, [picked]) => void pick(picked)}
              describedBy={refusalText ? "vrm-file-error" : undefined}
            />
            {refusalText && (
              <p
                id="vrm-file-error"
                role="alert"
                className="flex items-start gap-2 text-sm text-destructive"
              >
                <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                {refusalText}
              </p>
            )}
          </div>
          <aside
            aria-label={t("rules.label")}
            className="space-y-4 rounded-2xl border bg-card p-6"
          >
            <h2 className="text-base font-semibold">{t("rules.title")}</h2>
            <ul className="space-y-3 text-sm leading-relaxed text-muted-foreground">
              <li className="flex gap-2">
                <Check
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                />
                {t("rules.format")}
              </li>
              <li className="flex gap-2">
                <Check
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                />
                {t("rules.lipSync")}
              </li>
              <li className="flex gap-2">
                <Lock
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-brand-primary-ink"
                />
                {t("rules.private")}
              </li>
            </ul>
          </aside>
        </div>
      ) : stage === "uploading" || stage === "checking" ? (
        <div
          role="status"
          className="flex min-h-80 flex-col items-center justify-center gap-4 rounded-2xl border bg-card px-6 py-12 text-center"
        >
          <LoaderCircle
            aria-hidden
            className="size-8 animate-spin text-rolecue-brand motion-reduce:animate-none"
          />
          <h2 className="text-xl font-semibold tracking-tight">
            {stage === "uploading" ? t("uploading.title") : t("checking.title")}
          </h2>
          <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
            {stage === "uploading"
              ? t("uploading.body", { name: file?.name ?? "" })
              : t("checking.body")}
          </p>
          <Progress
            aria-label={t("progressLabel")}
            value={stage === "uploading" ? progress : 100}
            className="h-2 w-full max-w-sm"
            indicatorClassName="bg-rolecue-brand"
          />
          <p className="text-xs text-muted-foreground tabular-nums">
            {stage === "uploading"
              ? t("uploading.percent", { percent: progress })
              : t("checking.hint")}
          </p>
          {stage === "uploading" ? (
            <Button
              variant="outline"
              className="min-h-11 px-4"
              onClick={() => controller.current?.abort()}
            >
              <X aria-hidden /> {t("cancel")}
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t("checking.keepOpen")}
            </p>
          )}
        </div>
      ) : stage === "success" && saved ? (
        <div className="rounded-2xl border bg-card p-6 sm:p-10">
          <div role="status" className="space-y-4">
            <span
              aria-hidden
              className="flex size-14 items-center justify-center rounded-2xl border bg-rolecue-brand/10"
            >
              <Check className="size-6 text-rolecue-brand" />
            </span>
            <h2
              ref={heading}
              tabIndex={-1}
              className="text-2xl font-semibold break-words tracking-tight outline-none"
            >
              {t("success.title", { name: saved.name })}
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
              {t("success.body")}
            </p>
          </div>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button className="min-h-11 px-4" asChild>
              <Link href={routes.avatarStudioPreview(saved.id)}>
                <Eye aria-hidden /> {t("success.preview")}
              </Link>
            </Button>
            <Button className="min-h-11 px-4" variant="outline" asChild>
              <Link href={routes.avatarStudio}>{t("success.back")}</Link>
            </Button>
            <Button
              className="min-h-11 px-4"
              variant="ghost"
              onClick={() => {
                setSaved(null);
                reset();
              }}
            >
              {t("success.another")}
            </Button>
          </div>
        </div>
      ) : stage === "unknown" ? (
        <div className="space-y-3 rounded-2xl border bg-card p-6 sm:p-8">
          <h2
            ref={heading}
            tabIndex={-1}
            className="text-xl font-semibold outline-none"
          >
            {t("unknown.title")}
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
            {t("unknown.body")}
          </p>
          <Button className="mt-2 min-h-11 px-4" variant="outline" asChild>
            <Link href={routes.avatarStudio}>{t("unknown.check")}</Link>
          </Button>
        </div>
      ) : (
        file &&
        info && (
          <ReadyStep
            file={file}
            info={info}
            source={source}
            disabled={full}
            onSave={save}
            onChooseAnother={reset}
          />
        )
      )}
    </section>
  );
}

// The avatar's details plus the owner's confirmation that they may use the model.
type VrmDetails = AvatarMetadata & { rights_confirmed: boolean };

function ReadyStep({
  file,
  info,
  source,
  disabled,
  onSave,
  onChooseAnother,
}: {
  file: File;
  info: VrmPreviewInfo;
  source: {
    readonly kind: "listing-preview";
    readonly bytes: ArrayBuffer;
  } | null;
  disabled: boolean;
  onSave: (details: VrmDetails) => Promise<void>;
  onChooseAnother: () => void;
}) {
  const t = useTranslations("candidate.avatarUpload");
  const details = useTranslations("candidate.avatarStudio.details");
  const v = useTranslations("candidate.avatars.validation");
  const fmt = useFormatters();
  const schema = useMemo(
    () =>
      createAvatarMetadataSchema(v).extend({
        rights_confirmed: z.boolean().refine((ticked) => ticked, {
          message: t("rights.required"),
        }),
      }),
    [v, t],
  );
  const {
    register,
    control,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<VrmDetails>({
    resolver: zodResolver(schema),
    defaultValues: {
      rights_confirmed: false,
      name: Array.from(info.name || file.name.replace(/\.vrm$/i, ""))
        .slice(0, 100)
        .join(""),
      personality: "",
    },
  });
  const personality = useWatch({ control, name: "personality" });
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <AvatarViewer
          access={source}
          label={t("viewerLabel", { name: info.name || file.name })}
        />
        <p className="text-xs text-muted-foreground">{t("previewHint")}</p>
      </div>
      <form
        aria-label={t("form.label")}
        className="space-y-6 rounded-2xl border bg-card p-6 sm:p-8"
        noValidate
        onSubmit={handleSubmit(onSave)}
      >
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">{t("model.file")}</dt>
          <dd className="truncate" title={file.name}>
            {file.name}
            <span className="ml-2 text-xs text-muted-foreground tabular-nums">
              {fmt.number(file.size / 1024 / 1024, {
                maximumFractionDigits: 1,
              })}{" "}
              MB
            </span>
          </dd>
          {info.authors.length > 0 && (
            <>
              <dt className="text-muted-foreground">{t("model.authors")}</dt>
              <dd className="[overflow-wrap:anywhere]">
                {info.authors.join(", ")}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">{t("model.license")}</dt>
          <dd>
            {info.licenseUrl ? (
              <a
                href={info.licenseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-sm font-medium text-brand-primary-ink underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("model.viewLicense")}
                <ExternalLink aria-hidden className="size-3.5" />
              </a>
            ) : (
              <span className="text-muted-foreground">
                {t("model.noLicense")}
              </span>
            )}
          </dd>
        </dl>
        {info.lipSync ? (
          <p className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300">
            <Mic aria-hidden className="size-4 shrink-0" />
            {t("lipSync.yes")}
          </p>
        ) : (
          <p
            role="note"
            className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200"
          >
            <MicOff aria-hidden className="mt-0.5 size-4 shrink-0" />
            {t("lipSync.no")}
          </p>
        )}
        <div className="space-y-2">
          <label htmlFor="vrm-name" className="text-sm font-medium">
            {details("nameLabel")}
          </label>
          <Input
            id="vrm-name"
            className="h-11"
            placeholder={details("namePlaceholder")}
            autoComplete="off"
            {...register("name")}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "vrm-name-error" : undefined}
            disabled={disabled || isSubmitting}
          />
          {errors.name && (
            <p
              id="vrm-name-error"
              role="alert"
              className="text-sm text-destructive"
            >
              {errors.name.message}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <label htmlFor="vrm-personality" className="text-sm font-medium">
            {details("personalityLabel")}
          </label>
          <div
            role="group"
            aria-label={details("presetsLabel")}
            className="flex flex-wrap gap-2 py-1"
          >
            {personalities.map((preset) => (
              <Button
                key={preset.label}
                type="button"
                variant="outline"
                className="min-h-11 px-3 text-xs aria-pressed:border-rolecue-brand aria-pressed:bg-rolecue-brand/10"
                aria-pressed={personality === preset.value}
                disabled={disabled || isSubmitting}
                onClick={() =>
                  setValue("personality", preset.value, {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
              >
                {details(preset.label)}
              </Button>
            ))}
          </div>
          <Textarea
            id="vrm-personality"
            rows={4}
            placeholder={details("personalityPlaceholder")}
            {...register("personality")}
            aria-invalid={!!errors.personality}
            aria-describedby={
              errors.personality ? "vrm-personality-error" : undefined
            }
            disabled={disabled || isSubmitting}
          />
          {errors.personality && (
            <p
              id="vrm-personality-error"
              role="alert"
              className="text-sm text-destructive"
            >
              {errors.personality.message}
            </p>
          )}
        </div>
        <div className="space-y-2">
          {info.authorOnly && (
            <p
              id="vrm-rights-note"
              className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200"
            >
              <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t("rights.authorOnly")}
            </p>
          )}
          <Controller
            control={control}
            name="rights_confirmed"
            render={({ field }) => (
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border bg-muted/30 p-3 text-sm leading-relaxed has-[[aria-checked=true]]:border-rolecue-brand/40 has-[[aria-checked=true]]:bg-rolecue-brand/10">
                <Checkbox
                  id="vrm-rights"
                  className="mt-0.5"
                  checked={field.value}
                  onCheckedChange={(next) => field.onChange(next === true)}
                  onBlur={field.onBlur}
                  disabled={disabled || isSubmitting}
                  aria-invalid={!!errors.rights_confirmed}
                  aria-describedby={
                    [
                      info.authorOnly ? "vrm-rights-note" : null,
                      errors.rights_confirmed ? "vrm-rights-error" : null,
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                />
                <span>
                  {info.authorOnly
                    ? t("rights.author")
                    : t("rights.rightToUse")}
                </span>
              </label>
            )}
          />
          {errors.rights_confirmed && (
            <p
              id="vrm-rights-error"
              role="alert"
              className="text-sm text-destructive"
            >
              {errors.rights_confirmed.message}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            className="min-h-12 px-6"
            type="submit"
            disabled={disabled || isSubmitting}
            aria-busy={isSubmitting}
          >
            {t("save")}
          </Button>
          <Button
            className="min-h-12 px-4"
            type="button"
            variant="outline"
            onClick={onChooseAnother}
            disabled={isSubmitting}
          >
            {t("chooseAnother")}
          </Button>
        </div>
        <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("rules.private")}
        </p>
      </form>
    </div>
  );
}
