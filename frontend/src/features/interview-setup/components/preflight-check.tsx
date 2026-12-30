"use client";

import { cn } from "@/lib/utils";
import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import {
  AudioLines,
  CheckCircle2,
  LoaderCircle,
  Mic,
  MicOff,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { Cue } from "@/components/cue/cue";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { MorphButton, type MorphPhase } from "@/components/ui/morph-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getBrowserCapabilities } from "@/features/interview/audio/browser-capabilities";
import type { MicrophoneSnapshot } from "@/features/interview/audio/microphone-capture";
import { useMicrophone } from "@/features/interview/audio/use-microphone";
import { microphoneMessage } from "../lib/microphone-messages";
import { useMicrophoneGranted } from "../lib/use-microphone-granted";
import { useSpeechTest } from "../lib/use-speech-test";

// What the interview cannot run without. Camera and Web Audio are not needed to answer, so a browser
// lacking them is not warned about.
const requiredCapabilities = [
  "microphone",
  "mediaRecorder",
  "webGL",
  "online",
] as const satisfies readonly (keyof ReturnType<
  typeof getBrowserCapabilities
>)[];

const subscribeNothing = () => () => {};

function missingCapabilities() {
  const found = getBrowserCapabilities();
  return requiredCapabilities.filter((name) => !found[name]);
}

export type MicrophoneReadiness = MicrophoneSnapshot["readiness"];

// The whole readiness check in one card: the microphone, then a real speech test that sends a few
// seconds to the same speech-to-text engine the interview uses. onReadinessChange tells the start
// panel whether the microphone is usable; Start needs "ready", which the browser's permission is
// enough for. The speech test is advice, never a gate: a speech service that is down must not stop practice.
export function PreflightCheck({
  onReadinessChange,
}: {
  onReadinessChange?: (readiness: MicrophoneReadiness) => void;
} = {}) {
  const t = useTranslations("candidate.setup.preflight");
  const microphone = useMicrophone();
  const state = microphone.snapshot;
  const speech = useSpeechTest(state.stream);
  // One click is the whole test: the browser asks for permission, and the speech test starts by itself as soon as the
  // microphone is live. Only a click arms it, so choosing another input or unmuting never records on its own.
  const speechWanted = useRef(false);
  const live = state.stream !== null && state.readiness === "ready";
  const startSpeech = speech.start;
  useEffect(() => {
    if (!live || !speechWanted.current) return;
    speechWanted.current = false;
    startSpeech();
  }, [live, startSpeech]);
  const test = () => {
    speechWanted.current = true;
    void (state.error || state.stream
      ? microphone.retry()
      : microphone.start());
  };
  const stop = () => {
    speechWanted.current = false;
    microphone.stop();
  };
  // Start needs the browser's permission, not a live check: once the microphone is allowed, stopping or
  // muting the check leaves Start available, because the interview room opens its own capture. A real
  // fault (error, interrupted) still blocks, and so does a denied permission.
  const granted = useMicrophoneGranted(state.stream !== null);
  const startReadiness: MicrophoneReadiness =
    granted && (state.readiness === "not-ready" || state.readiness === "muted")
      ? "ready"
      : state.readiness;
  useEffect(() => {
    onReadinessChange?.(startReadiness);
  }, [onReadinessChange, startReadiness]);
  const inputId = useId();
  const helpId = useId();
  // What the browser lacks is read once, in the browser; the server render shows no warning. A string
  // keeps the snapshot stable, and the cache stops the WebGL probe from running on every level update.
  const probed = useRef<string | null>(null);
  const missingKey = useSyncExternalStore(
    subscribeNothing,
    () => (probed.current ??= missingCapabilities().join(",")),
    () => "",
  );
  const missing = missingKey ? missingKey.split(",") : [];
  const status =
    state.status === "requesting"
      ? t("status.requesting")
      : state.readiness === "ready"
        ? t("status.ready")
        : state.readiness === "muted"
          ? t("status.muted")
          : state.readiness === "interrupted"
            ? t("status.interrupted")
            : state.readiness === "error"
              ? t("status.error")
              : state.status === "stopped"
                ? t("status.stopped")
                : t("status.idle");
  const activity =
    state.activity === "speaking"
      ? t("activity.speaking")
      : state.activity === "silent"
        ? t("activity.silent")
        : state.activity === "unavailable"
          ? t("activity.unavailable")
          : null;
  const selectedMissing =
    state.selectedDeviceId !== "default" &&
    !state.devices.some((d) => d.deviceId === state.selectedDeviceId);
  const failedSpeech =
    speech.state === "no_speech" ||
    speech.state === "unavailable" ||
    speech.state === "error";
  const speechPhase: MorphPhase =
    speech.state === "listening" || speech.state === "checking"
      ? "busy"
      : speech.state === "ok"
        ? "done"
        : failedSpeech
          ? "error"
          : "idle";
  const speechMessage =
    speech.state === "listening"
      ? t("speech.listening")
      : speech.state === "checking"
        ? t("speech.checking")
        : speech.state === "ok"
          ? t("speech.heard", { text: speech.text ?? "" })
          : speech.state === "no_speech"
            ? t("speech.noSpeech")
            : speech.state === "unavailable"
              ? t("speech.unavailable")
              : speech.state === "error"
                ? t("speech.error")
                : t("speech.hint");
  const testButton = !(state.stream && state.readiness !== "interrupted");

  return (
    <section
      aria-labelledby={`${inputId}-heading`}
      className="flex min-w-0 flex-col gap-3.5"
    >
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-rolecue-hero-surface/70 text-rolecue-brand">
          <Mic aria-hidden="true" className="size-5" />
        </span>
        <h2
          id={`${inputId}-heading`}
          className="text-xl leading-tight font-bold"
        >
          {t("title")}
        </h2>
        <Cue mood="listen" className="-my-6 ml-auto w-20 shrink-0" />
      </div>

      <div className="space-y-1.5">
        <label htmlFor={inputId} className="text-sm font-medium">
          {t("inputLabel")}
        </label>
        <Select
          value={state.selectedDeviceId}
          onValueChange={(id) => {
            void microphone.selectDevice(id);
          }}
          disabled={state.requestPending}
        >
          <SelectTrigger
            id={inputId}
            aria-describedby={helpId}
            className="w-full min-w-0 data-[size=default]:h-11"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default">{t("systemDefault")}</SelectItem>
            {selectedMissing && (
              <SelectItem value={state.selectedDeviceId} disabled>
                {t("selectedMissing")}
              </SelectItem>
            )}
            {state.devices
              .filter((d) => d.deviceId !== "default")
              .map((device) => (
                <SelectItem key={device.deviceId} value={device.deviceId}>
                  {device.label}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <p
          id={helpId}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          {state.actualDeviceLabel
            ? t("currentInput", { label: state.actualDeviceLabel })
            : t("inputsHint")}
        </p>
      </div>

      <div className="space-y-2 rounded-xl bg-rolecue-hero-surface/40 px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p
            role="status"
            className="flex items-center gap-2 text-sm font-medium"
          >
            {state.status === "requesting" ? (
              <LoaderCircle
                aria-hidden="true"
                className="size-4 text-rolecue-brand motion-safe:animate-spin"
              />
            ) : state.muted ? (
              <MicOff
                aria-hidden="true"
                className="size-4 text-muted-foreground"
              />
            ) : state.readiness === "ready" ? (
              <CheckCircle2
                aria-hidden="true"
                className="size-4 text-(--rolecue-cue-green)"
              />
            ) : state.readiness === "error" ||
              state.readiness === "interrupted" ? (
              <TriangleAlert
                aria-hidden="true"
                className="size-4 text-destructive"
              />
            ) : (
              <Mic
                aria-hidden="true"
                className="size-4 text-muted-foreground"
              />
            )}
            {status}
          </p>
          {state.stream && activity && speechPhase !== "busy" && (
            <span className="text-xs text-muted-foreground">{activity}</span>
          )}
        </div>
        <Progress
          aria-label={t("meterLabel")}
          value={Math.round(state.level * 100)}
          className="h-2"
          indicatorClassName="bg-(--rolecue-cue-green) duration-(--duration-quick)"
        />
      </div>

      {state.error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-tone-rose-soft p-3 text-sm text-destructive"
        >
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0"
          />
          <span>{microphoneMessage(state.error.message, t)}</span>
        </p>
      )}
      {state.readiness === "interrupted" && (
        <p className="text-sm text-muted-foreground">{t("interrupted")}</p>
      )}
      {state.requestPending && state.status === "stopped" && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("cancelled")}
        </p>
      )}
      {state.deviceWarning && (
        <div className="space-y-2">
          <p role="status" className="text-sm text-muted-foreground">
            {microphoneMessage(state.deviceWarning, t)}
          </p>
          <Button
            className="h-auto min-h-11 whitespace-normal py-2"
            variant="outline"
            onClick={() => {
              void microphone.refreshDevices();
            }}
          >
            {t("refreshInputs")}
          </Button>
        </div>
      )}
      {state.analysisWarning && (
        <div className="space-y-2">
          <p role="status" className="text-sm text-muted-foreground">
            {microphoneMessage(state.analysisWarning, t)}
          </p>
          <Button
            className="h-auto min-h-11 whitespace-normal py-2"
            variant="outline"
            onClick={microphone.retryAnalysis}
          >
            {t("retryAudio")}
          </Button>
        </div>
      )}

      <div className="mt-auto flex flex-wrap gap-2">
        {testButton && (
          <MorphButton
            variant="outline"
            className="min-w-0 flex-1"
            icon={
              state.error || state.readiness === "interrupted" ? RefreshCw : Mic
            }
            label={
              state.error || state.readiness === "interrupted"
                ? t("button.retry")
                : t("button.test")
            }
            busyLabel={t("button.checking")}
            phase={state.status === "requesting" ? "busy" : "idle"}
            disabled={state.requestPending && state.status !== "requesting"}
            onClick={test}
          />
        )}
        {state.stream && (
          <>
            {speech.supported && (
              <MorphButton
                variant="outline"
                // A heard sentence reads as success: green, at the same size.
                className={cn(
                  "min-w-0 basis-full",
                  speech.state === "ok" &&
                    "border-tone-mint/40 bg-tone-mint-soft text-tone-mint hover:bg-tone-mint-soft hover:text-tone-mint",
                )}
                icon={AudioLines}
                label={failedSpeech ? t("speech.retry") : t("speech.button")}
                busyLabel={
                  speech.state === "checking"
                    ? t("speech.checkingLabel")
                    : t("speech.listeningLabel")
                }
                doneLabel={t("speech.done")}
                phase={speechPhase}
                disabled={state.readiness !== "ready"}
                onClick={speech.start}
              />
            )}
            <MorphButton
              variant="ghost"
              icon={state.muted ? Mic : MicOff}
              label={state.muted ? t("button.unmute") : t("button.mute")}
              aria-pressed={state.muted}
              onClick={() => microphone.setMuted(!state.muted)}
            />
            <Button
              className="h-auto min-h-11 whitespace-normal py-2"
              variant="ghost"
              onClick={stop}
            >
              {t("button.stop")}
            </Button>
          </>
        )}
        {state.status === "requesting" && (
          <Button
            className="h-auto min-h-11 whitespace-normal py-2"
            variant="outline"
            onClick={stop}
          >
            {t("button.cancel")}
          </Button>
        )}
      </div>

      {state.stream && speech.supported && (
        <p role="status" className="text-sm text-muted-foreground">
          {state.readiness === "muted"
            ? t("speech.unmuteFirst")
            : speechMessage}
        </p>
      )}

      {missing.length > 0 && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-destructive"
          />
          {t("missing", {
            items: missing
              .map((name) =>
                t(
                  `capabilities.name.${name as (typeof requiredCapabilities)[number]}`,
                ),
              )
              .join(", "),
          })}
        </p>
      )}
    </section>
  );
}
