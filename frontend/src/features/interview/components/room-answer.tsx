"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  AudioLines,
  CircleAlert,
  Keyboard,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Send,
  Square,
} from "lucide-react";
import { Toolbar } from "radix-ui";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { encodeAnswerAudio } from "../answer/answer-audio";
import { useAnswerRecorder } from "../answer/use-answer-recorder";
import { useLiveCaption } from "../answer/use-live-caption";
import {
  useCameraLost,
  useDeviceReminder,
} from "../answer/use-device-reminder";
import type { DeviceReason } from "../transport/protocol";
import { useSilenceNudge } from "../answer/use-silence-nudge";
import { useInterviewerPlaybackStatus } from "../playback/interviewer-playback";
import type { useMicrophone } from "../audio/use-microphone";
import {
  MAX_NUDGES,
  turnKey,
  type InterviewSession,
  type InterviewSessionView,
} from "../session/interview-session";
import {
  MAX_ANSWER_AUDIO_BYTES,
  MAX_ANSWER_DURATION_MS,
  MAX_ANSWER_TEXT_LENGTH,
  type AnswerMode,
} from "../transport/protocol";
import { RoomControlButton, roomGlass } from "./room-control-button";
import { RoomDraft } from "./room-draft";
import { RoomLiveCaption } from "./room-live-caption";
import { RoomSkip } from "./room-skip";
import { RoomReverseDone } from "./room-reverse";
import { RoomSpeechControls } from "./room-speech-controls";

type Notice = "timeLimit" | "audio" | "rejected" | null;
type IssueKey =
  | "STT_NO_SPEECH"
  | "STT_FAILED"
  | "ANSWER_TOO_LONG"
  | "AUDIO"
  | "VALIDATION_ERROR"
  | "INTERNAL_ERROR"
  | "DRAFT_OUT_OF_DATE"
  | "generic";
const issueKeys: Partial<Record<string, IssueKey>> = {
  STT_NO_SPEECH: "STT_NO_SPEECH",
  STT_FAILED: "STT_FAILED",
  ANSWER_TOO_LONG: "ANSWER_TOO_LONG",
  AUDIO_FORMAT_UNSUPPORTED: "AUDIO",
  AUDIO_TOO_LARGE: "AUDIO",
  AUDIO_CHUNK_ORDER: "AUDIO",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  DRAFT_OUT_OF_DATE: "DRAFT_OUT_OF_DATE",
};
/** Localized copy is chosen by the server's error code, never its message. */
const issueKey = (code: string): IssueKey => issueKeys[code] ?? "generic";

export function formatCountdown(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Answering controls for the current question. The typed answer is always offered. */
export function RoomAnswer({
  view,
  session,
  microphone,
  cameraStream,
  cameraDisconnected,
}: {
  cameraStream?: MediaStream | null;
  cameraDisconnected?: boolean;
  view: InterviewSessionView;
  session: InterviewSession;
  microphone: ReturnType<typeof useMicrophone>;
}) {
  const [history] = useState(() => new Set<string>());
  const unavailable = useCameraLost(cameraStream?.getVideoTracks()[0]);
  const cameraLost = unavailable || !!cameraDisconnected;
  const ready = microphone.snapshot.readiness === "ready";
  useEffect(() => {
    if (ready) {
      history.delete("mic-off");
      history.delete("mic-lost");
    }
    if (!cameraLost) history.delete("camera-lost");
  }, [ready, cameraLost, history]);
  const [typing, setTyping] = useState(false);
  // The opening greeting takes no answer: the Candidate starts the first question themselves.
  if (
    view.turn?.kind === "greeting" &&
    view.position === 0 &&
    (view.phase === "INTERVIEWER_SPEAKING" || view.phase === "LISTENING")
  )
    return <GreetingReady view={view} session={session} />;
  // A new question starts with a fresh recorder, draft and notices.
  return (
    <AnswerTurn
      cameraLost={cameraLost}
      history={history}
      key={view.turn ? turnKey(view.turn) : "none"}
      view={view}
      session={session}
      microphone={microphone}
      typing={typing}
      onTypingChange={setTyping}
    />
  );
}

/** Shown while the interviewer greets, and after: the first question waits for this button. It also
 * works while the greeting still plays, to skip it. */
function GreetingReady({
  view,
  session,
}: {
  view: InterviewSessionView;
  session: InterviewSession;
}) {
  const t = useTranslations("candidate.interviewRoom.greeting");
  return (
    <div className="flex max-w-full flex-wrap items-center justify-center gap-1">
      <RoomSpeechControls view={view} session={session} />
      <Toolbar.Button asChild>
        <Button
          type="button"
          className="h-11 rounded-xl"
          data-testid="greeting-ready"
          onClick={() => session.ready()}
        >
          <Play aria-hidden />
          {t("ready")}
        </Button>
      </Toolbar.Button>
    </div>
  );
}

function AnswerTurn({
  cameraLost,
  history,
  view,
  session,
  microphone,
  typing,
  onTypingChange,
}: {
  view: InterviewSessionView;
  session: InterviewSession;
  microphone: ReturnType<typeof useMicrophone>;
  cameraLost: boolean;
  history: Set<string>;
  typing: boolean;
  onTypingChange: (typing: boolean) => void;
}) {
  const t = useTranslations("candidate.interviewRoom");
  const textId = useId();
  const [text, setText] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  // The skip confirmation is open: the recording waits and nothing starts by itself.
  const [skipping, setSkipping] = useState(false);
  // How the next recording applies to the draft, and how long it may run.
  const mode = useRef<AnswerMode>("replace");
  const [limitMs, setLimitMs] = useState(MAX_ANSWER_DURATION_MS);
  // Client-side turn telemetry (H1): measure thinking time from listening start to first speech/typing,
  // and flag whether the turn was ever held/paused so backend P50 reflex analytics can exclude held turns.
  const listeningAtRef = useRef<number | null>(null);
  const firstInputAtRef = useRef<number | null>(null);
  const wasHeldRef = useRef(false);
  const buildTelemetry = () => ({
    clientThinkingMs:
      listeningAtRef.current !== null && firstInputAtRef.current !== null
        ? Math.min(
            60_000,
            Math.max(0, firstInputAtRef.current - listeningAtRef.current),
          )
        : undefined,
    wasHeld: wasHeldRef.current || undefined,
  });

  // A finished recording is being read: it is not sent yet, but the draft on screen is already old.
  const [preparing, setPreparing] = useState(false);
  const { snapshot: recorded, recorder } = useAnswerRecorder((recording) => {
    const question = view.turn && turnKey(view.turn);
    const currentQuestion = () => {
      const { turn, position } = session.getSnapshot();
      return turn && turn.position === position && turnKey(turn) === question;
    };
    setPreparing(true);
    void encodeAnswerAudio(recording.blob, recording.mimeType)
      .then(
        (answer) => {
          if (!currentQuestion()) return;
          if (answer.bytes > MAX_ANSWER_AUDIO_BYTES) setNotice("audio");
          else if (session.submitAudio(answer, mode.current, buildTelemetry()))
            setNotice(recording.reason === "time-limit" ? "timeLimit" : null);
          // The question moved on or an earlier answer is still pending: say so, never drop it silently.
          else setNotice("rejected");
        },
        () => {
          if (currentQuestion()) setNotice("audio");
        },
      )
      .finally(() => {
        if (currentQuestion()) setPreparing(false);
      });
  });
  const mic = microphone.snapshot;
  const listening = view.phase === "LISTENING";
  const repeating = view.repeat !== "idle";
  const answerable =
    (listening || view.phase === "RECONNECTING") &&
    !view.sending &&
    !view.canResend &&
    !preparing &&
    view.leaving !== "submitting";
  const recording = recorded.status !== "idle";
  const micReady = mic.readiness === "ready" && mic.stream !== null;
  const ended =
    view.phase === "COMPLETED" ||
    view.phase === "TERMINATED_EARLY" ||
    view.phase === "FATAL_ERROR";
  /** The open question's draft: what was heard, waiting for the Candidate. */
  const draft = view.draft?.position === view.position ? view.draft : null;

  // With the microphone on, the answer starts recording when the server listens; again after a
  // retryable failure. "Answer by voice" re-arms it.
  const armed = useRef(true);
  // Set when the Candidate asked to record again or add more: a draft never records by itself.
  const retake = useRef(false);
  const wasSending = useRef(view.sending);
  useEffect(() => {
    // Not after INTERNAL_ERROR: that answer is still pending and is sent again as is.
    if (wasSending.current && !view.sending && !view.canResend)
      armed.current = true;
    wasSending.current = view.sending;
  }, [view.sending, view.canResend]);
  useEffect(() => {
    // Not while the question is said again: the interviewer's voice would be part of the answer.
    if (!armed.current || !listening || typing || view.sending || repeating)
      return;
    if (skipping) return;
    if (view.canResend || (draft && !retake.current)) return;
    if (!micReady || recording || !mic.stream) return;
    armed.current = false;
    retake.current = false;
    recorder.start(mic.stream, { maxMs: limitMs });
  }, [
    listening,
    typing,
    view.sending,
    view.canResend,
    repeating,
    micReady,
    recording,
    mic.stream,
    recorder,
    draft,
    limitMs,
    skipping,
  ]);
  // The Candidate holding the countdown to think. It ends with the recording, and when the interview
  // time is up.
  const [paused, setPaused] = useState(false);
  const [expired, setExpired] = useState<number | null>(null);
  useEffect(() => {
    const deadline = view.deadlineAt;
    if (deadline === null) return;
    const timer = setTimeout(
      () => setExpired(deadline),
      Math.max(0, deadline - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [view.deadlineAt]);
  const timeUp = view.deadlineAt !== null && expired === view.deadlineAt;
  if (paused && (!recording || timeUp)) setPaused(false);
  const playbackStatus = useInterviewerPlaybackStatus();
  // The recording runs only while nothing holds it.
  const held =
    paused ||
    skipping ||
    repeating ||
    (view.nudge === "playing" && !view.deviceReason) ||
    !micReady;
  const caption = useLiveCaption(recorded.status, held);
  useEffect(() => {
    if (held) recorder.pause();
    else recorder.resume();
  }, [held, recording, recorder]);

  const speaking = mic.activity === "speaking";
  useEffect(() => {
    if (listening && listeningAtRef.current === null) {
      listeningAtRef.current = Date.now();
    }
  }, [listening]);
  useEffect(() => {
    if (
      listeningAtRef.current !== null &&
      firstInputAtRef.current === null &&
      (speaking || text.trim().length > 0)
    ) {
      firstInputAtRef.current = Date.now();
    }
  }, [speaking, text]);
  useEffect(() => {
    // Only flag deliberate pause or repeat as held — never !micReady, skipping, or nudge (avoids survivorship bias).
    if (listening && (paused || repeating)) {
      wasHeldRef.current = true;
    }
  }, [listening, paused, repeating]);
  // The Candidate is on a recording they could start talking into: only then is a nudge wanted.
  const silentTurn =
    listening &&
    recorded.status === "recording" &&
    micReady &&
    !paused &&
    !skipping &&
    !repeating &&
    !typing &&
    !draft &&
    !timeUp &&
    !view.sending &&
    view.connection === "connected";
  const available =
    listening &&
    answerable &&
    !paused &&
    !skipping &&
    !repeating &&
    !draft &&
    !timeUp &&
    !speaking &&
    view.connection === "connected" &&
    !view.clarifying;
  const reason: DeviceReason | null =
    !typing && !micReady && !mic.requestPending && !(recording && mic.muted)
      ? mic.readiness === "interrupted" || mic.error?.code === "device-lost"
        ? "mic-lost"
        : "mic-off"
      : cameraLost
        ? "camera-lost"
        : null;
  useDeviceReminder(
    reason,
    available && view.nudge === "idle",
    history,
    session.nudge,
  );
  const deviceCurrent = available && !!reason && view.deviceReason === reason;
  const counting =
    silentTurn && mic.activity !== "unavailable" && view.nudge === "idle";
  // The raw signal, not `speaking`: its release tail would count silence as voice.
  const { spoken } = useSilenceNudge({
    counting,
    voice: counting && mic.sound,
    onSilence: () => session.nudge(),
  });
  useEffect(() => {
    // A nudge still on its way is dropped once it is no longer wanted.
    if (
      view.nudge === "requested" &&
      (view.deviceReason ? !deviceCurrent : !silentTurn || speaking)
    )
      session.cancelNudge();
    if (view.deviceLine && view.deviceReason !== reason)
      session.clearDeviceLine();
    // Speech the browser will not play must not hold the recording: the text stays, and Repeat asks
    // again from a tap. Nor may a nudge outlive the interview time.
    const unheard =
      playbackStatus === "blocked" &&
      (view.nudge === "playing" || (view.repeat === "playing" && listening));
    if (
      unheard ||
      (view.nudge === "playing" &&
        (timeUp || (view.deviceReason && !deviceCurrent)))
    )
      session.stopSpeaking();
  }, [
    view.nudge,
    view.deviceReason,
    view.deviceLine,
    reason,
    deviceCurrent,
    view.repeat,
    listening,
    silentTurn,
    speaking,
    playbackStatus,
    timeUp,
    session,
  ]);
  useEffect(() => {
    if (ended) recorder.cancel();
  }, [ended, recorder]);

  // The time is up with a draft open: confirm it, once per take. A recording in progress is sent first
  // and the server stores it; a Leave in flight may still fail, so it is waited for.
  const autoConfirmed = useRef<number | null>(null);
  useEffect(() => {
    if (!draft || !listening || recording || view.sending || view.canResend)
      return;
    if (preparing || view.leaving === "submitting") return;
    if (view.deadlineAt === null || autoConfirmed.current === draft.take)
      return;
    const timer = setTimeout(
      () => {
        autoConfirmed.current = draft.take;
        session.confirmDraft();
      },
      Math.max(0, view.deadlineAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [
    draft,
    listening,
    recording,
    view.sending,
    view.canResend,
    view.deadlineAt,
    view.leaving,
    preparing,
    session,
  ]);

  function answerByVoice(next: AnswerMode = "replace") {
    const maxMs =
      draft && next === "append"
        ? MAX_ANSWER_DURATION_MS - draft.durationMs
        : MAX_ANSWER_DURATION_MS;
    mode.current = next;
    setLimitMs(maxMs);
    retake.current = draft !== null;
    armed.current = true;
    setNotice(null);
    onTypingChange(false);
    if (mic.stream && mic.readiness === "muted") microphone.setMuted(false);
    else if (!mic.stream) void microphone.start();
    else if (micReady && listening && !recording && !repeating) {
      armed.current = false;
      retake.current = false;
      recorder.start(mic.stream, { maxMs });
    }
  }
  function confirmSkip() {
    setSkipping(false);
    armed.current = false;
    recorder.cancel();
    setNotice(session.skipQuestion() ? null : "rejected");
  }
  function changeEditor(open: boolean) {
    if (open) recorder.cancel();
    else armed.current = false;
    onTypingChange(open);
  }
  function sendText() {
    if (session.submitText(text, buildTelemetry())) setText("");
  }

  // Only input that was here when the connection dropped can be continued: after a reload the recording
  // and the text are gone, whatever is recorded or typed next.
  const hasInput = recording || preparing || text.trim() !== "";
  const reconnecting = view.phase === "RECONNECTING";
  const [drop, setDrop] = useState({ active: false, hadInput: false });
  if (drop.active !== reconnecting)
    setDrop({
      active: reconnecting,
      hadInput: reconnecting ? hasInput : drop.hadInput,
    });
  if (ended || view.phase === "IDLE" || view.phase === "CONNECTING")
    return null;
  const status = view.sending
    ? view.phase === "RECONNECTING"
      ? t("answer.held")
      : view.phase === "PROCESSING_ANSWER"
        ? t("answer.processing")
        : t("answer.sending")
    : view.issue
      ? t(`issue.${issueKey(view.issue)}`)
      : notice === "timeLimit"
        ? t("answer.timeLimit")
        : notice === "audio"
          ? t("issue.AUDIO")
          : notice === "rejected"
            ? t("issue.generic")
            : recorded.error === "unsupported"
              ? t("answer.recorderUnsupported")
              : recorded.error === "failed"
                ? t("answer.recorderFailed")
                : null;
  const remaining = limitMs - recorded.elapsedMs;
  const nudgeLine =
    view.nudgeLine?.position === view.position &&
    !spoken &&
    !draft &&
    !view.sending
      ? view.nudgeLine
      : null;
  // The last clarification, as the interviewer said it; it never replaces the question.
  const clarifyLine =
    view.clarifyLine?.position === view.position && !draft && !view.sending
      ? view.clarifyLine
      : null;
  const micOff = recording && !micReady && mic.stream !== null;
  const trimmed = text.trim();
  const recovery =
    view.recovery === "unreceived" && drop.hadInput && hasInput
      ? "continue"
      : view.recovery;

  return (
    <>
      {recovery && view.phase !== "RECONNECTING" && !view.canResend && (
        <p role="status" className="text-center text-xs text-white/85">
          {t(`recovery.${recovery}`)}
        </p>
      )}
      {listening && !view.sending && (
        <p
          role="status"
          className="sr-only xl:not-sr-only xl:text-xs xl:text-white/75"
        >
          {t("answer.yourTurn")}
        </p>
      )}
      {clarifyLine && (
        <div
          role="status"
          className="max-w-full basis-full px-2 text-center text-sm text-white"
        >
          <p className="text-xs font-medium text-white/75">
            {t("answer.clarification")}
          </p>
          <p>{clarifyLine.text}</p>
        </div>
      )}
      {deviceCurrent && view.deviceLine ? (
        <p
          role="status"
          aria-atomic="true"
          className="max-w-full basis-full px-2 text-center text-sm font-medium text-amber-200"
        >
          {view.deviceLine}
        </p>
      ) : (
        nudgeLine && (
          <div
            role="status"
            className="max-w-full basis-full px-2 text-center text-sm text-white"
          >
            <p>{nudgeLine.text}</p>
            {nudgeLine.attempt >= MAX_NUDGES && (
              <p className="text-xs text-white/75">{t("answer.micHint")}</p>
            )}
          </div>
        )
      )}
      {(micOff || paused) && (
        <p
          role="status"
          className="basis-full px-2 text-center text-xs text-white/85"
        >
          {t(micOff ? "answer.micOff" : "answer.paused")}
        </p>
      )}
      {caption.available &&
        caption.text !== "" &&
        !typing &&
        (recording || preparing || view.sending) && (
          <RoomLiveCaption text={caption.text} />
        )}
      {draft && !recording && (
        <RoomDraft
          transcript={draft.transcript}
          lowConfidence={draft.lowConfidence}
          canAddMore={draft.durationMs < MAX_ANSWER_DURATION_MS}
          disabled={!answerable || repeating || mic.requestPending}
          onConfirm={() => session.confirmDraft()}
          onReplace={() => answerByVoice("replace")}
          onAppend={() => answerByVoice("append")}
        />
      )}
      <div className="flex max-w-full flex-wrap items-center justify-center gap-1">
        <RoomSpeechControls view={view} session={session} />
        {view.canResend && (
          <RoomControlButton
            icon={RotateCcw}
            label={t("answer.resend")}
            onClick={() => session.resend()}
          />
        )}
        {recording && !typing ? (
          <>
            <span className="sr-only">{t("answer.recording")}</span>
            <span
              role="timer"
              aria-label={t("answer.timerLabel")}
              className="flex h-8 items-center gap-1.5 rounded-full border border-destructive/40 bg-destructive/20 px-2.5 text-xs font-medium text-(--rolecue-on-dark) tabular-nums"
            >
              <span
                aria-hidden
                className={`size-1.5 rounded-full bg-destructive ${held ? "" : "motion-safe:animate-pulse"}`}
              />
              {t("answer.timeLeft", { time: formatCountdown(remaining) })}
            </span>
            {!timeUp && (
              // Words, not only an icon: the nudge tells the Candidate to pause the timer.
              <Toolbar.Button asChild>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-11 min-w-11 rounded-xl"
                  onClick={() => setPaused(!paused)}
                >
                  {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
                  <span className={paused ? undefined : "max-lg:sr-only"}>
                    {t(paused ? "answer.resume" : "answer.pause")}
                  </span>
                </Button>
              </Toolbar.Button>
            )}
            <Toolbar.Button asChild>
              <Button
                type="button"
                className="h-11 min-w-11 rounded-xl"
                onClick={() => recorder.finish()}
              >
                <Square aria-hidden />
                <span className="max-lg:sr-only">{t("answer.done")}</span>
              </Button>
            </Toolbar.Button>
          </>
        ) : (
          !typing &&
          !draft && (
            <RoomControlButton
              icon={AudioLines}
              label={t("answer.startVoice")}
              disabled={!answerable || repeating || mic.requestPending}
              onClick={() => answerByVoice()}
            />
          )
        )}
        {view.turn?.kind === "reverse" ? (
          <RoomReverseDone
            sessionType={view.sessionType}
            disabled={view.connection !== "connected"}
            onDone={() =>
              setNotice(session.finishReverse() ? null : "rejected")
            }
          />
        ) : (
          <RoomSkip
            open={skipping}
            followUp={view.turn?.kind === "follow_up"}
            discards={recording || draft !== null}
            disabled={!answerable || repeating}
            onOpenChange={setSkipping}
            onConfirm={confirmSkip}
          />
        )}
        <Popover open={typing} onOpenChange={changeEditor}>
          <PopoverTrigger asChild>
            <RoomControlButton
              icon={Keyboard}
              label={t(typing ? "answer.closeEditor" : "answer.typeInstead")}
              aria-pressed={typing}
            />
          </PopoverTrigger>
          <PopoverContent
            aria-label={t("answer.typeInstead")}
            side="top"
            sideOffset={12}
            collisionPadding={12}
            className={`max-h-(--radix-popover-content-available-height) w-[min(26rem,calc(100vw-24px))] overflow-y-auto rounded-2xl motion-reduce:animate-none! ${roomGlass}`}
          >
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                sendText();
              }}
            >
              <label htmlFor={textId} className="sr-only">
                {t("answer.textLabel")}
              </label>
              <Textarea
                id={textId}
                value={text}
                maxLength={MAX_ANSWER_TEXT_LENGTH}
                placeholder={t("answer.textPlaceholder")}
                onChange={(event) => setText(event.target.value)}
                className="max-h-40 min-h-20 border-white/15 bg-(--rolecue-surface-dark)/50 text-(--rolecue-on-dark) placeholder:text-(--rolecue-on-dark-muted)"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-(--rolecue-on-dark-muted) tabular-nums">
                  {t("answer.textHint", {
                    count: text.length,
                    max: MAX_ANSWER_TEXT_LENGTH,
                  })}
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => answerByVoice()}
                    className="text-white hover:bg-white/10 hover:text-white"
                  >
                    <Mic aria-hidden />
                    {t("answer.startVoice")}
                  </Button>
                  <Button type="submit" disabled={!answerable || !trimmed}>
                    <Send aria-hidden />
                    {t("answer.send")}
                  </Button>
                </div>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      </div>
      {status && (
        <p
          role={view.issue || notice || recorded.error ? "alert" : "status"}
          className="flex basis-full items-center justify-center gap-1.5 px-2 pb-1 text-center text-xs leading-relaxed text-(--rolecue-on-dark)"
        >
          {(view.issue || notice || recorded.error) && (
            <CircleAlert
              aria-hidden="true"
              className="size-3.5 shrink-0 text-destructive"
            />
          )}
          <span>{status}</span>
        </p>
      )}
    </>
  );
}
