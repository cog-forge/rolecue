"use client";
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { createPortal } from "react-dom";
import {
  AudioLines,
  CircleAlert,
  LoaderCircle,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
} from "lucide-react";
import { Toolbar } from "radix-ui";
import { AIVoiceInput } from "@/components/ui/ai-voice-input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
  type AnswerMode,
} from "../transport/protocol";
import { roomGlass } from "./room-control-button";
import { RoomEditor } from "./room-editor";
import { RoomHelp, RoomStop } from "./room-help";
import { RoomReverseDone } from "./room-reverse";
import { RoomSkip } from "./room-skip";
import { RoomSubtitle } from "./room-subtitle";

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

/** The button that moves the interview on. There is never more than one. */
function Main({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Toolbar.Button asChild>
      <Button
        type="button"
        className={cn(
          "h-11 min-w-28 shrink-0 cursor-pointer justify-center px-5 sm:min-w-32 max-[26rem]:min-w-20 max-[26rem]:px-3",
          className,
        )}
        {...props}
      />
    </Toolbar.Button>
  );
}

/** Another way on, next to the main button. */
function Other({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Toolbar.Button asChild>
      <Button
        type="button"
        variant="ghost"
        className={cn(
          "h-11 min-w-11 cursor-pointer px-3 text-(--rolecue-on-dark)/90 hover:bg-white/12 hover:text-(--rolecue-on-dark) sm:px-4",
          className,
        )}
        {...props}
      />
    </Toolbar.Button>
  );
}

/**
 * Answering the current question: the words above the bar (`above`), and in the bar the state, the main
 * button and the help menu.
 */
export function RoomAnswer({
  onHeard,
  view,
  session,
  microphone,
  cameraStream,
  cameraDisconnected,
  typing,
  onTypingChange,
  above,
  quiet,
}: {
  onHeard?: (words: string) => void;
  /** The Candidate types instead of speaking. It lasts over several questions. */
  typing: boolean;
  onTypingChange: (typing: boolean) => void;
  /** Where the words go: over the bar, outside the toolbar. */
  above: HTMLElement | null;
  /** The conversation is open and shows the question already. */
  quiet: boolean;
  cameraStream?: MediaStream | null;
  cameraDisconnected?: boolean;
  view: InterviewSessionView;
  session: InterviewSession;
  microphone: ReturnType<typeof useMicrophone>;
}) {
  const t = useTranslations("candidate.interviewRoom");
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
  // The opening greeting takes no answer: the Candidate starts the first question themselves.
  if (
    view.turn?.kind === "greeting" &&
    view.position === 0 &&
    (view.phase === "INTERVIEWER_SPEAKING" || view.phase === "LISTENING")
  )
    return (
      <>
        {!quiet &&
          above &&
          createPortal(<RoomSubtitle question={view.turn.text} />, above)}
        <RoomStop view={view} session={session} />
        <Main data-testid="greeting-ready" onClick={() => session.ready()}>
          {t("greeting.ready")}
        </Main>
      </>
    );
  // A new question starts with a fresh recorder, draft and notices.
  return (
    <AnswerTurn
      onHeard={onHeard}
      cameraLost={cameraLost}
      history={history}
      key={view.turn ? turnKey(view.turn) : "none"}
      view={view}
      session={session}
      microphone={microphone}
      typing={typing}
      onTypingChange={onTypingChange}
      above={above}
      quiet={quiet}
    />
  );
}

function AnswerTurn({
  onHeard,
  cameraLost,
  history,
  view,
  session,
  microphone,
  typing,
  onTypingChange,
  above,
  quiet,
}: {
  onHeard?: (words: string) => void;
  above: HTMLElement | null;
  quiet: boolean;
  view: InterviewSessionView;
  session: InterviewSession;
  microphone: ReturnType<typeof useMicrophone>;
  cameraLost: boolean;
  history: Set<string>;
  typing: boolean;
  onTypingChange: (typing: boolean) => void;
}) {
  const t = useTranslations("candidate.interviewRoom");
  const [text, setText] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  // The draft as the Candidate changed it. A new recording brings a new draft and a clean slate.
  const [edit, setEdit] = useState<{ take: number; text: string } | null>(null);
  const editing = useRef<string | undefined>(undefined);
  // The skip confirmation is open: the recording waits and nothing starts by itself.
  const [skipping, setSkipping] = useState(false);
  // How the next recording applies to the draft, and how long it may run.
  const mode = useRef<AnswerMode>("replace");
  const [adding, setAdding] = useState(false);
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
          else if (
            session.submitAudio(
              answer,
              mode.current,
              buildTelemetry(),
              editing.current,
            )
          )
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
  const words = draft
    ? edit?.take === draft.take
      ? edit.text
      : draft.transcript
    : "";
  useEffect(() => {
    editing.current = draft ? words : undefined;
  }, [draft, words]);
  useEffect(() => {
    if (typing) recorder.cancel();
  }, [typing, recorder]);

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
  const live = useLiveCaption(recorded.status, held);
  // The interviewer listens too: the avatar reacts to the words as they come.
  useEffect(() => {
    onHeard?.(live.text);
  }, [onHeard, live.text]);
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
        session.confirmDraft(editing.current);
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
    setAdding(next === "append");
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
  function sendDraft() {
    if (words.trim()) session.confirmDraft(words);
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
  // The bar says what happens to the answer; what went wrong needs a place of its own.
  const progress = view.sending
    ? view.phase === "RECONNECTING"
      ? t("answer.held")
      : view.phase === "PROCESSING_ANSWER"
        ? t("answer.processing")
        : t("answer.sending")
    : preparing
      ? t("answer.sending")
      : null;
  const trouble = view.sending
    ? null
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
  // The last repeat line when it carries its own spoken lead-in; avoids duplicating the question text itself.
  const repeatLine =
    view.repeatLine?.position === view.position &&
    view.repeatLine.text !== view.turn?.text &&
    !draft &&
    !view.sending
      ? view.repeatLine
      : null;
  const micOff = recording && !micReady && mic.stream !== null;
  const recovery =
    view.recovery === "unreceived" && drop.hadInput && hasInput
      ? "continue"
      : view.recovery;
  const locked = !answerable || repeating;
  // The draft waits for the Candidate. While they add to it, its words stay in front of the new ones.
  const reviewing = draft !== null && !recording && !typing && !progress;
  const caption =
    live.available && !typing && (recording || progress)
      ? [adding && draft ? words : "", live.text].filter(Boolean).join(" ")
      : "";
  const device = deviceCurrent ? view.deviceLine : undefined;
  const aside: ReactNode = device ? (
    <p
      role="status"
      aria-atomic="true"
      className="text-sm font-medium text-amber-200"
    >
      {device}
    </p>
  ) : nudgeLine || clarifyLine || repeatLine ? (
    <div role="status" className="grid gap-1 text-sm text-white/90">
      {clarifyLine && <p>{clarifyLine.text}</p>}
      {repeatLine && <p>{repeatLine.text}</p>}
      {nudgeLine && <p>{nudgeLine.text}</p>}
      {nudgeLine && nudgeLine.attempt >= MAX_NUDGES && (
        <p className="text-white/75">{t("answer.micHint")}</p>
      )}
    </div>
  ) : view.turn?.kind === "reverse" ? (
    <p className="text-sm text-white/75">
      {t(
        view.sessionType === "recruitment"
          ? "reverse.noteRecruitment"
          : "reverse.notePractice",
      )}
    </p>
  ) : null;
  const question = quiet ? undefined : view.turn?.text;
  const news =
    recovery && view.phase !== "RECONNECTING" && !view.canResend
      ? t(`recovery.${recovery}`)
      : micOff
        ? t("answer.micOff")
        : null;

  const clock = (
    <>
      {held ? (
        <Pause aria-hidden className="size-4 fill-current" />
      ) : (
        <span
          aria-hidden
          className="size-2.5 rounded-full bg-destructive brightness-150 motion-safe:animate-pulse"
        />
      )}
      <span
        role="timer"
        aria-label={t("answer.timerLabel")}
        className="font-semibold tabular-nums"
      >
        {formatCountdown(remaining)}
      </span>
    </>
  );

  return (
    <>
      {above &&
        createPortal(
          <>
            {trouble ? (
              <Note alert>{trouble}</Note>
            ) : (
              news && <Note>{news}</Note>
            )}
            <RoomSubtitle
              question={reviewing || typing ? undefined : question}
              aside={aside}
              caption={caption}
            />
            {reviewing && (
              <RoomEditor
                key={draft.take}
                question={question}
                value={words}
                onChange={(next) => setEdit({ take: draft.take, text: next })}
                onSend={sendDraft}
                disabled={locked}
                unsure={draft.lowConfidence}
              />
            )}
            {typing && !progress && (
              <RoomEditor
                typing
                question={question}
                value={text}
                onChange={setText}
                onSend={sendText}
                disabled={view.sending}
              />
            )}
          </>,
          above,
        )}
      {listening && !view.sending && (
        <p role="status" className="sr-only">
          {t("answer.yourTurn")}
        </p>
      )}
      {recording && !typing && (
        <div className="mr-auto flex min-w-0 items-center gap-1">
          <span className="sr-only">{t("answer.recording")}</span>
          {timeUp ? (
            <span className="flex items-center gap-2 px-3 text-sm">
              {clock}
            </span>
          ) : (
            <Toolbar.Button asChild>
              <Button
                type="button"
                variant="ghost"
                className={cn(
                  "h-11 cursor-pointer gap-2 px-3 text-(--rolecue-on-dark) hover:bg-white/12 hover:text-(--rolecue-on-dark)",
                  paused && "bg-white/12",
                )}
                aria-label={t(paused ? "answer.resume" : "answer.pause")}
                title={t(paused ? "answer.resume" : "answer.pause")}
                onClick={() => setPaused(!paused)}
              >
                {clock}
              </Button>
            </Toolbar.Button>
          )}
          <AIVoiceInput
            active={mic.readiness === "ready" && !held}
            level={mic.level}
            className="h-6 w-14 shrink-0 max-sm:hidden"
          />
          {paused && (
            <p role="status" className="sr-only">
              {t("answer.paused")}
            </p>
          )}
        </div>
      )}
      {progress && (
        <p
          role="status"
          className="mr-auto flex min-w-0 items-center gap-2 px-3 text-sm font-medium"
        >
          <LoaderCircle
            aria-hidden
            className="size-4 shrink-0 motion-safe:animate-spin"
          />
          <span className="truncate">{progress}</span>
        </p>
      )}
      <RoomStop view={view} session={session} />
      {view.canResend ? (
        <Main onClick={() => session.resend()}>
          <RotateCcw aria-hidden />
          {t("answer.resend")}
        </Main>
      ) : typing && !progress ? (
        <>
          <Other
            aria-label={t("answer.startVoice")}
            onClick={() => answerByVoice()}
          >
            <Mic aria-hidden />
            <span className="max-sm:sr-only @max-[31rem]:sr-only">
              {t("answer.speak")}
            </span>
          </Other>
          <Main disabled={!answerable || !text.trim()} onClick={sendText}>
            <Send aria-hidden className="max-[26rem]:hidden" />
            {t("answer.send")}
          </Main>
        </>
      ) : recording && paused && !timeUp ? (
        <>
          <Other onClick={() => recorder.finish()}>{t("answer.done")}</Other>
          <Main onClick={() => setPaused(false)}>
            <Play aria-hidden />
            {t("answer.resume")}
          </Main>
        </>
      ) : recording && !typing ? (
        <Main onClick={() => recorder.finish()}>{t("answer.done")}</Main>
      ) : reviewing ? (
        <>
          <Other
            aria-label={t("draft.replace")}
            disabled={locked || mic.requestPending}
            onClick={() => answerByVoice("replace")}
          >
            <RotateCcw aria-hidden />
            <span className="max-sm:sr-only @max-[31rem]:sr-only">
              {t("draft.replace")}
            </span>
          </Other>
          <Other
            aria-label={t("draft.append")}
            disabled={
              locked ||
              mic.requestPending ||
              draft.durationMs >= MAX_ANSWER_DURATION_MS
            }
            onClick={() => answerByVoice("append")}
          >
            <Plus aria-hidden />
            <span className="max-sm:sr-only @max-[31rem]:sr-only">
              {t("draft.append")}
            </span>
          </Other>
          <Main disabled={locked || !words.trim()} onClick={sendDraft}>
            <Send aria-hidden className="max-[26rem]:hidden" />
            {t("draft.confirm")}
          </Main>
        </>
      ) : (
        listening &&
        !progress && (
          <Main
            disabled={locked || mic.requestPending}
            onClick={() => answerByVoice()}
          >
            <AudioLines aria-hidden />
            {t("answer.startVoice")}
          </Main>
        )
      )}
      {view.turn?.kind === "reverse" && (
        <RoomReverseDone
          disabled={view.connection !== "connected"}
          onDone={() => setNotice(session.finishReverse() ? null : "rejected")}
        />
      )}
      <div className="flex shrink-0 items-center gap-1 max-sm:gap-0.5 max-[26rem]:gap-0">
        <RoomHelp
          view={view}
          session={session}
          onSkip={
            view.turn?.kind === "reverse" ? undefined : () => setSkipping(true)
          }
        />
      </div>
      <RoomSkip
        open={skipping}
        followUp={view.turn?.kind === "follow_up"}
        discards={recording || draft !== null}
        disabled={locked}
        onOpenChange={setSkipping}
        onConfirm={confirmSkip}
      />
    </>
  );
}

function Note({ alert, children }: { alert?: boolean; children: ReactNode }) {
  return (
    <p
      role={alert ? "alert" : "status"}
      className={cn(
        "mx-auto flex w-fit max-w-full items-center gap-2 rounded-3xl px-4 py-2.5 text-sm leading-relaxed",
        roomGlass,
      )}
    >
      {alert && (
        <CircleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
      )}
      {children}
    </p>
  );
}
