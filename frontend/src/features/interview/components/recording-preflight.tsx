"use client";
import { useEffect, useId, useRef } from "react";
import { useTranslations } from "next-intl";
import {
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  ShieldCheck,
  Video,
  VideoOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCamera } from "../video/use-camera";
import { RecordingConsentBoxes } from "./recording-consent-boxes";

const card =
  "space-y-5 rounded-2xl bg-card p-4 shadow-card ring-1 ring-border/70 sm:p-6";
const iconTile = "grid size-10 shrink-0 place-items-center rounded-xl";

/**
 * The camera check of a recruitment preflight. Start waits until the camera is live here; the room
 * then opens the recording itself. The preview is released when the Candidate leaves the page.
 */
export function RecordingPreflight({
  onReadyChange,
  onConsentChange,
}: {
  onReadyChange?: (ready: boolean) => void;
  /** The consent boxes (KAN-297). Start stays off until every one is ticked. */
  onConsentChange?: (accepted: boolean) => void;
}) {
  const t = useTranslations("candidate.interviewRoom.recording");
  const ids = useId();
  const camera = useCamera();
  const state = camera.snapshot;
  const ready = state.status === "active";
  useEffect(() => {
    onReadyChange?.(ready);
  }, [onReadyChange, ready]);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.srcObject = state.stream;
    return () => {
      element.srcObject = null;
    };
  }, [state.stream]);
  return (
    <>
      <section aria-labelledby={`${ids}-heading`} className={card}>
        <div className="flex items-start gap-3">
          <div
            className={`${iconTile} ${
              ready
                ? "bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)"
                : "bg-rolecue-hero-surface/70 text-rolecue-brand"
            }`}
            aria-hidden="true"
          >
            {ready ? (
              <Video className="size-5" />
            ) : (
              <VideoOff className="size-5" />
            )}
          </div>
          <div className="space-y-1">
            <h2
              id={`${ids}-heading`}
              className="text-xl leading-tight font-bold"
            >
              {t("preflight.title")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("preflight.intro")}
            </p>
          </div>
        </div>
        <div className="aspect-video w-full max-w-sm overflow-hidden rounded-lg border bg-muted">
          {state.stream ? (
            <video
              ref={video}
              aria-label={t("preflight.previewLabel")}
              autoPlay
              playsInline
              muted
              className="size-full -scale-x-100 object-cover"
            />
          ) : (
            <div className="grid size-full place-items-center">
              <VideoOff aria-hidden className="size-6 text-muted-foreground" />
            </div>
          )}
        </div>
        <p
          role="status"
          className="flex items-center gap-2 text-sm font-medium"
        >
          {state.status === "requesting" ? (
            <LoaderCircle
              className="size-4 shrink-0 motion-safe:animate-spin"
              aria-hidden="true"
            />
          ) : ready ? (
            <CheckCircle2
              className="size-4 shrink-0 text-(--rolecue-status-on-ink)"
              aria-hidden="true"
            />
          ) : (
            <VideoOff
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          )}
          <span>
            {state.status === "requesting"
              ? t("preflight.checking")
              : ready
                ? t("preflight.ready")
                : t("preflight.idle")}
          </span>
        </p>
        {state.code && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
          >
            <CircleAlert
              className="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{t(`error.${state.code}`)}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {ready ? (
            <Button
              className="h-auto min-h-11 cursor-pointer whitespace-normal py-2"
              variant="outline"
              onClick={camera.stop}
            >
              {t("preflight.stop")}
            </Button>
          ) : (
            <Button
              className="h-auto min-h-11 cursor-pointer whitespace-normal py-2"
              disabled={state.requestPending}
              onClick={() => void camera.start()}
            >
              {state.status === "requesting"
                ? t("preflight.checking")
                : state.code
                  ? t("preflight.retry")
                  : t("preflight.test")}
            </Button>
          )}
        </div>
      </section>
      <section aria-labelledby={`${ids}-consent`} className={card}>
        <div className="flex items-center gap-3">
          <div
            className={`${iconTile} bg-rolecue-hero-surface/70 text-rolecue-brand`}
            aria-hidden="true"
          >
            <ShieldCheck className="size-5" />
          </div>
          <h2 id={`${ids}-consent`} className="text-xl leading-tight font-bold">
            {t("preflight.consent.label")}
          </h2>
        </div>
        <RecordingConsentBoxes onChange={onConsentChange} />
      </section>
    </>
  );
}
