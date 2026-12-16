"use client";
import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  RotateCcw,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { useFormatters } from "@/lib/i18n/use-formatters";
import type { UploadSnapshot } from "../recording/recording-upload";
import type { SessionRecorderSnapshot } from "../recording/session-recorder";
import { RecordingDisclosure } from "./recording-disclosure";
import { Banner } from "./room-status";

const ghost =
  "cursor-pointer text-(--rolecue-on-dark) hover:bg-white/10 hover:text-(--rolecue-on-dark)";

/** Before a recruitment interview starts: the disclosure, the camera request and its recovery. */
export function RecordingGate({
  recorder,
  onRetry,
}: {
  recorder: SessionRecorderSnapshot;
  onRetry: () => void;
}) {
  const t = useTranslations("candidate.interviewRoom.recording");
  const error = recorder.status === "error" ? recorder.error : null;
  return (
    <Banner role={error ? "alert" : "status"} title={t("gate.title")}>
      <p>{t("gate.text")}</p>
      <RecordingDisclosure />
      {error ? (
        <>
          <p>{t(`error.${error}`)}</p>
          <Button variant="secondary" onClick={onRetry}>
            <RotateCcw aria-hidden />
            {t("gate.retry")}
          </Button>
        </>
      ) : (
        <p className="flex items-center gap-2">
          <LoaderCircle
            aria-hidden
            className="size-4 shrink-0 motion-safe:animate-spin"
          />
          {t("gate.requesting")}
        </p>
      )}
    </Banner>
  );
}

/** During the interview: the recording stopped (device lost) or reached its size limit. */
export function RecordingNotice({
  recorder,
  onResume,
}: {
  recorder: SessionRecorderSnapshot;
  onResume: () => void;
}) {
  const t = useTranslations("candidate.interviewRoom.recording");
  if (recorder.limitReached)
    return (
      <Banner role="status">
        <p>{t("limit")}</p>
      </Banner>
    );
  if (recorder.status === "requesting")
    return (
      <Banner role="status">
        <p className="flex items-center gap-2">
          <LoaderCircle
            aria-hidden
            className="size-4 shrink-0 motion-safe:animate-spin"
          />
          {t("gate.requesting")}
        </p>
      </Banner>
    );
  const error = recorder.status === "error" ? recorder.error : null;
  if (!error) return null;
  return (
    <Banner role="alert" title={t("interrupted.title")}>
      <p>{t(`error.${error}`)}</p>
      <p className="text-white/75">{t("interrupted.note")}</p>
      <Button variant="secondary" onClick={onResume}>
        <Video aria-hidden />
        {t("interrupted.resume")}
      </Button>
    </Banner>
  );
}

/** A small mark in the room header while the camera and microphone are recorded. */
export function RecordingIndicator({ recording }: { recording: boolean }) {
  const t = useTranslations("candidate.interviewRoom.recording");
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${
        recording
          ? "border-destructive/40 bg-destructive/15 text-(--rolecue-on-dark)"
          : "border-white/15 text-(--rolecue-on-dark-muted)"
      }`}
    >
      <span
        aria-hidden
        className={`size-1.5 rounded-full ${recording ? "bg-destructive motion-safe:animate-pulse" : "bg-white/40"}`}
      />
      {recording ? t("indicator") : t("indicatorStopped")}
    </span>
  );
}

/** After a recruitment interview: the upload, its retries, and what the Candidate can do next. */
export function RecordingUploadPanel({
  upload,
  interviewId,
  completionHref,
  openingToApplication = false,
  onRetry,
  onConfirmConsent,
  onGiveUp,
}: {
  upload: UploadSnapshot;
  interviewId: string;
  completionHref?: string;
  openingToApplication?: boolean;
  onRetry: () => void;
  onConfirmConsent?: () => void;
  onGiveUp: () => void;
}) {
  const t = useTranslations("candidate.interviewRoom.recording.upload");
  const tConsent = useTranslations(
    "candidate.interviewRoom.recording.preflight.consent",
  );
  const fmt = useFormatters();
  const [confirming, setConfirming] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const busy =
    upload.status === "idle" ||
    upload.status === "checking" ||
    upload.status === "preparing" ||
    upload.status === "uploading" ||
    upload.status === "retrying";
  const failed = upload.status === "failed";
  const message =
    upload.status === "uploading"
      ? t("uploading", { percent: fmt.percent(upload.progress * 100, 0) })
      : upload.status === "idle"
        ? t("checking")
        : failed
          ? upload.abandoned
            ? t("abandoned")
            : upload.reason === "consent_required"
              ? t("consentRequired")
              : upload.reason === "rejected"
                ? t("rejected")
                : upload.reason === "exhausted"
                  ? t("exhausted")
                  : t("failed")
          : t(upload.status);
  const needsConsent =
    failed &&
    !upload.abandoned &&
    upload.reason === "consent_required" &&
    Boolean(onConfirmConsent);
  const recoverable =
    failed && !upload.abandoned && upload.reason === "network";
  return (
    <Banner role={failed ? "alert" : "status"} title={t("title")}>
      <p className="flex items-center gap-2">
        {busy ? (
          <LoaderCircle
            aria-hidden
            className="size-4 shrink-0 motion-safe:animate-spin"
          />
        ) : failed ? (
          <CircleAlert
            aria-hidden
            className="size-4 shrink-0 text-destructive"
          />
        ) : upload.status === "ready" ? (
          <CheckCircle2
            aria-hidden
            className="size-4 shrink-0 text-(--rolecue-status-on-ink)"
          />
        ) : null}
        {message}
      </p>
      {upload.status === "uploading" && (
        <progress
          aria-label={t("progressLabel")}
          max={1}
          value={upload.progress}
          className="block h-1.5 w-full overflow-hidden rounded-full accent-white"
        />
      )}
      {upload.partial && <p className="text-white/75">{t("partial")}</p>}
      {busy && <p className="text-white/75">{t("keepOpen")}</p>}
      {recoverable && <p className="text-white/75">{t("failedNote")}</p>}
      {needsConsent && onConfirmConsent && (
        <div className="space-y-3 rounded-xl border border-white/15 p-3">
          <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-white/90">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(event) => setConsentChecked(event.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span>{tConsent("label")}</span>
          </label>
          <Button
            variant="secondary"
            disabled={!consentChecked}
            onClick={() => {
              setConsentChecked(false);
              onConfirmConsent();
            }}
          >
            {t("confirmConsentAndUpload")}
          </Button>
        </div>
      )}
      {recoverable && !confirming && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={onRetry}>
            <RotateCcw aria-hidden />
            {t("retry")}
          </Button>
          <Button
            variant="ghost"
            className={ghost}
            onClick={() => setConfirming(true)}
          >
            {t("giveUp")}
          </Button>
        </div>
      )}
      {recoverable && confirming && (
        <div
          role="group"
          aria-labelledby={`${interviewId}-give-up`}
          className="space-y-2 rounded-xl border border-white/15 p-3"
        >
          <p id={`${interviewId}-give-up`} className="font-medium">
            {t("confirmTitle")}
          </p>
          <p className="text-white/75">{t("confirmText")}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="destructive"
              onClick={() => {
                setConfirming(false);
                onGiveUp();
              }}
            >
              {t("confirm")}
            </Button>
            <Button
              variant="ghost"
              className={ghost}
              onClick={() => setConfirming(false)}
            >
              {t("keep")}
            </Button>
          </div>
        </div>
      )}
      {upload.status === "ready" ? (
        <p className="text-white/75">
          {openingToApplication ? t("openingApplication") : t("openingReport")}
        </p>
      ) : (
        !busy &&
        !recoverable &&
        !needsConsent && (
          <Button asChild variant="secondary">
            <Link href={completionHref ?? routes.reports.detail(interviewId)}>
              {openingToApplication ? t("viewApplication") : t("viewReport")}
            </Link>
          </Button>
        )
      )}
    </Banner>
  );
}
