import type { DeviceReason } from "../transport/protocol";
import {
  reconcile,
  transition,
  type InterviewState,
} from "../machine/interview-machine";
import {
  answerAudioMessages,
  type RecordedAnswer,
} from "../answer/answer-audio";
import type {
  ConnectionStatus,
  InterviewTransport,
  TransportEnd,
} from "../transport/interview-transport";
import { readApiError } from "@/lib/i18n/api-errors";
import type { EndedSession } from "../api/leave-interview";
import {
  MAX_ANSWER_TEXT_LENGTH,
  newCommandId,
  type AnswerMode,
  type ClientMessage,
  type EndReason,
  type EvaluationStatus,
  type InterviewerTurn,
  type ServerMessage,
} from "../transport/protocol";

/** Only real runtime captions: the interviewer's question text and the Candidate's own answers. */
export type TranscriptEntry = {
  id: string;
  speaker: "interviewer" | "candidate";
  text: string;
  partial?: boolean;
};
/** The spoken answer to the open question as it was heard, waiting for the Candidate (§4). */
export type AnswerDraft = {
  position: number;
  transcript: string;
  /** Numbers the recordings of this draft, from 1. */
  take: number;
  /** Speech the draft holds; 0 when the server does not know. */
  durationMs: number;
  lowConfidence: boolean;
};
/** The repeat the Candidate asked for: out to the server, or being said now. */
export type RepeatStatus = "idle" | "requested" | "playing";
/** The line over silence (KAN-411), the same way. */
export type NudgeStatus = RepeatStatus;
/** Where the words of a clarification come from (KAN-414): a model rephrasing (practice), the text the recruiter
 * approved (recruitment) or the question again. */
export type ClarifyMode = "rephrased" | "approved" | "original";
export const MAX_NUDGES = 3;
export interface InterviewSessionView {
  phase: InterviewState;
  connection: ConnectionStatus;
  end: TransportEnd | null;
  sessionType: "practice" | "recruitment" | null;
  position: number | null;
  /** The core question of the open turn (§4.1): progress is "question N of questionCount". */
  questionNumber: number | null;
  questionCount: number | null;
  answeredCount: number;
  turn: InterviewerTurn | null;
  transcript: readonly TranscriptEntry[];
  draft: AnswerDraft | null;
  recovery:
    "accepted" | "retrying" | "draft" | "unreceived" | "latestLost" | null;
  /** Server error code of the last answer, for localized retry copy. */
  issue: string | null;
  /** An answer is out and the server has not taken it yet. */
  sending: boolean;
  /** The last answer failed on the server side (INTERNAL_ERROR) and can be sent again as is. */
  canResend: boolean;
  /** A repeat or a clarification, out to the server or being said: one aside at a time. */
  repeat: RepeatStatus;
  /** The aside in progress is a clarification, not a repeat. */
  clarifying: boolean;
  /** The last clarification, for its caption; it never replaces the question and is not in the transcript. */
  clarifyLine: { position: number; mode: ClarifyMode; text: string } | null;
  /** The last repeated line, for its caption; cleared on new turn or clarification. */
  repeatLine: { position: number; text: string } | null;
  /** Remaining model clarifications for the current question in practice (null before first clarify or recruitment). */
  clarifyRemaining: number | null;
  /** Status of the last clarification request for the current question. */
  clarifyStatus: "idle" | "exhausted" | "failed";
  /** KAN-419: the server offers voice interruption for this session (practice, Admin switch, Voice Live). */
  voiceInterrupt: boolean;
  /** The interviewer speech the room may listen over right now: an open core question or follow-up, its
   * repeat or its clarification, while it plays. Null otherwise. */
  voiceTurn: InterviewerTurn | null;
  deviceReason?: DeviceReason;
  deviceLine?: string;
  nudge: NudgeStatus;
  /** The last line said over silence, for its caption; it never replaces the question. */
  nudgeLine: { position: number; attempt: number; text: string } | null;
  evaluationStatus: EvaluationStatus | null;
  /** How the session ended (§3.1), once the server said so; null while it runs. */
  endReason: EndReason | null;
  /** Only a live server ending gets the farewell. */
  completionSource?: "sync" | "leave";
  /** §3.2 recruitment time limit in seconds; null without one (always null in practice). */
  timeLimitSeconds: number | null;
  /** When the time runs out, in this browser's clock (ms since epoch), corrected by the server's
   * `server_time`; null without a limit and before the first question starts the clock. */
  deadlineAt: number | null;
  /** Leave ends the interview (no pause): submitting while the end request runs, failed when it did
   * not reach the server and the Candidate may try again. */
  leaving: "idle" | "submitting" | "failed";
  /** §4.4: the closing line the interviewer says as the session ends. It plays through `session.completed`;
   * `done` once it ended, was skipped or hit the cap; null when the session had none. */
  closing: "playing" | "done" | null;
}
interface PlaybackPort {
  play(turn: InterviewerTurn, onDone: () => void): void;
  stop(): void;
}
export interface TurnTelemetryInput {
  clientThinkingMs?: number;
  wasHeld?: boolean;
}

/** The answer and the turn it answers (`turnKey`): a position alone can be reused (see `turnKey`). */
type PendingAnswer = {
  id: string;
  position: number;
  turn: string | null;
  /** The socket took it at least once. A held answer that was never sent cannot be on the server. */
  sent?: boolean;
} & (
  | {
      kind: "text";
      text: string;
      clientThinkingMs?: number;
      wasHeld?: boolean;
    }
  | {
      kind: "audio";
      audio: RecordedAnswer;
      mode: AnswerMode;
      baseTake: number;
      baseText?: string;
      clientThinkingMs?: number;
      wasHeld?: boolean;
    }
  | { kind: "confirm"; take: number; transcript: string; text?: string }
  | { kind: "skip" }
);
/** The room never holds the report back longer than this for the closing line (spec KAN-415). */
export const CLOSING_CAP_MS = 15_000;
/** Errors after which the Candidate answers again; the server is back in listening. */
const answerAgainCodes = new Set([
  "STT_NO_SPEECH",
  "STT_FAILED",
  "ANSWER_TOO_LONG",
  "AUDIO_FORMAT_UNSUPPORTED",
  "AUDIO_TOO_LARGE",
  "AUDIO_CHUNK_ORDER",
  "VALIDATION_ERROR",
  "INVALID_STATE",
  "INTERVIEW_TURN_CONFLICT",
  "DRAFT_OUT_OF_DATE",
]);
const INITIAL: InterviewSessionView = {
  phase: "IDLE",
  connection: "disconnected",
  end: null,
  sessionType: null,
  position: null,
  questionNumber: null,
  questionCount: null,
  answeredCount: 0,
  turn: null,
  transcript: [],
  draft: null,
  recovery: null,
  issue: null,
  sending: false,
  canResend: false,
  repeat: "idle",
  clarifying: false,
  clarifyLine: null,
  repeatLine: null,
  clarifyRemaining: null,
  clarifyStatus: "idle",
  voiceInterrupt: false,
  voiceTurn: null,
  nudge: "idle",
  deviceLine: undefined,
  deviceReason: undefined,
  nudgeLine: null,
  evaluationStatus: null,
  endReason: null,
  timeLimitSeconds: null,
  deadlineAt: null,
  leaving: "idle",
  closing: null,
};

/** Identifies the question across reconnects, including when an older server reuses a position. */
export function turnKey(turn: InterviewerTurn) {
  return `${turn.position}:${turn.kind}:${turn.question_number}`;
}

function pendingMessages(pending: PendingAnswer): ClientMessage[] {
  const { id, position } = pending;
  switch (pending.kind) {
    case "text":
      return [
        {
          id,
          type: "answer.text",
          data: {
            position,
            text: pending.text,
            ...(typeof pending.clientThinkingMs === "number"
              ? { client_thinking_ms: pending.clientThinkingMs }
              : {}),
            ...(pending.wasHeld ? { was_held: true } : {}),
          },
        },
      ];
    case "skip":
      return [{ id, type: "answer.skip", data: { position } }];
    case "confirm":
      return [
        {
          id,
          type: "answer.confirm",
          data: {
            position,
            take: pending.take,
            ...(pending.text ? { text: pending.text } : {}),
          },
        },
      ];
    case "audio":
      return answerAudioMessages(id, position, pending.audio, {
        mode: pending.mode,
        base_take: pending.baseTake,
        ...(pending.baseText ? { base_text: pending.baseText } : {}),
        ...(typeof pending.clientThinkingMs === "number"
          ? { client_thinking_ms: pending.clientThinkingMs }
          : {}),
        ...(pending.wasHeld ? { was_held: true } : {}),
      });
  }
}

const MAX_ASK_CHARS = 300;

function voiceAsk(position: number, ask: string | undefined) {
  const trimmed = ask?.trim().slice(0, MAX_ASK_CHARS);
  return trimmed ? { position, ask: trimmed } : { position };
}

/** Drives one room from the server's messages. The server decides every phase; this only
 * renders it, plays turns, and reports `turn.played`, and sends answers with ids that are reused only to retry the same answer.
 */
export function createInterviewSession({
  transport,
  playback,
  endSession,
  newId = newCommandId,
  now = Date.now,
}: {
  transport: InterviewTransport<ServerMessage, ClientMessage>;
  playback: PlaybackPort;
  /** Ends the session on the server (POST /interviews/{id}/complete); the room's Leave calls it. */
  endSession: () => Promise<EndedSession>;
  newId?: () => string;
  /** The browser clock; tests replace it. */
  now?: () => number;
}) {
  let view = INITIAL;
  const listeners = new Set<() => void>();
  // Turns (`turnKey`) that finished playing. Each delivery of a turn is reported with a fresh id: the
  // server remembers accepted ids for the whole stream, so an id reused after a reconnect would only
  // be acknowledged as a duplicate and the session would never move to listening.
  const played = new Set<string>();
  let pending: PendingAnswer | null = null;
  // The pending answer may not have reached the server (send failed or the socket dropped).
  let unconfirmed = false;
  let unsubscribe: (() => void) | null = null;
  // True once stop() ran. A session that never started (the camera gate or the intro keeps it from
  // connecting) is not disposed, so leaving it still has to show the end.
  let disposed = false;
  // The command id of the repeat in progress; an answer to any other id is stale and never plays.
  let repeatId: string | null = null;
  // The same for the nudge, and the position the server said has no more of them.
  let nudgeId: string | null = null;
  let deviceRequests = 0;
  let nudgesSpent: number | null = null;
  // Server clock minus this browser's clock, measured at the last session.sync (§3.2): a deadline is
  // shown in the browser's clock without trusting it.
  let clockOffset = 0;

  function localDeadline(deadline: string | null | undefined) {
    if (!deadline) return null;
    const at = Date.parse(deadline);
    return Number.isNaN(at) ? null : at - clockOffset;
  }

  function publish(patch: Partial<InterviewSessionView>) {
    view = { ...view, ...patch };
    listeners.forEach((listener) => listener());
  }
  function addEntry(entry: TranscriptEntry) {
    if (view.transcript.some((item) => item.id === entry.id)) return;
    publish({ transcript: [...view.transcript, entry] });
  }
  function sendAll(messages: ClientMessage[]) {
    return messages.every((message) => transport.send(message));
  }
  /** Silences the interviewer; nothing is left to listen over. */
  function silence() {
    playback.stop();
    if (view.voiceTurn) publish({ voiceTurn: null });
  }
  /** Plays interviewer speech; `listenable` speech may be interrupted by voice while it plays (KAN-419). */
  function speak(
    turn: InterviewerTurn,
    listenable: boolean,
    onDone: () => void,
  ) {
    publish({ voiceTurn: listenable ? turn : null });
    playback.play(turn, () => {
      if (view.voiceTurn === turn) publish({ voiceTurn: null });
      onDone();
    });
  }
  const listenable = (turn: InterviewerTurn) =>
    turn.kind === "core" || turn.kind === "follow_up";
  /** Forgets the repeat in progress. The caller decides what happens to the audio. */
  function cancelRepeat() {
    repeatId = null;
    if (view.repeat !== "idle" || view.clarifying)
      publish({ repeat: "idle", clarifying: false });
  }
  function cancelNudge() {
    nudgeId = null;
    if (view.nudge !== "idle") publish({ nudge: "idle" });
  }
  /** A repeat or a nudge: speech that is not a turn. */
  function cancelAside() {
    cancelRepeat();
    cancelNudge();
  }
  let closingTimer: ReturnType<typeof setTimeout> | null = null;
  /** Silences playback, except the closing line: the end of the session (state, session.completed and the
   * close that follow it at once) must not cut it. Skip and the cap end it through finishClosing. */
  function stopPlayback() {
    if (view.closing === "playing") return;
    silence();
  }
  function finishClosing() {
    if (closingTimer !== null) {
      clearTimeout(closingTimer);
      closingTimer = null;
    }
    if (view.closing === "playing") publish({ closing: "done" });
  }
  function startClosing(turn: InterviewerTurn) {
    cancelAside();
    addEntry({
      id: `question-${turnKey(turn)}`,
      speaker: "interviewer",
      text: turn.text,
    });
    publish({
      turn,
      draft: null,
      deviceLine: undefined,
      deviceReason: undefined,
      nudgeLine: null,
      closing: "playing",
      phase: transition(view.phase, "ASSETS_READY"),
    });
    closingTimer = setTimeout(() => {
      silence();
      finishClosing();
    }, CLOSING_CAP_MS);
    // It takes no answer, so there is no turn.played: the end of the speech only ends the closing.
    speak(turn, false, finishClosing);
  }
  /** The interviewer finished (or was stopped): an open turn not yet reported as played is now. */
  function finishSpeaking() {
    cancelAside();
    if (
      view.phase === "INTERVIEWER_SPEAKING" &&
      view.turn &&
      view.turn.position === view.position
    )
      reportPlayed(view.turn);
  }
  /** The text of the open draft after an edit, undefined when it says the same or nothing. */
  function changed(edited: string | undefined) {
    const text = edited?.trim();
    return text && text !== openDraft()?.transcript ? text : undefined;
  }
  function sendPending() {
    if (!pending) return;
    // Answering silences a repeat or a nudge that is still being said.
    if (repeatId !== null || nudgeId !== null) {
      silence();
      cancelAside();
    }
    const messages = pendingMessages(pending);
    // While reconnecting the answer waits; it goes out when the server listens again.
    unconfirmed = view.phase !== "LISTENING" || !sendAll(messages);
    if (!unconfirmed) pending.sent = true;
    publish({
      sending: true,
      canResend: false,
      issue: null,
      recovery: view.recovery === "retrying" ? "retrying" : null,
    });
  }
  function clearPending(issue: string | null = null) {
    pending = null;
    unconfirmed = false;
    publish({ sending: false, canResend: false, issue });
  }
  function reportPlayed(turn: InterviewerTurn) {
    played.add(turnKey(turn));
    transport.send({
      id: newId(),
      type: "turn.played",
      data: { position: turn.position },
    });
  }
  function enterServerState(
    state: Parameters<typeof reconcile>[1],
    position: number | null,
  ) {
    const phase = reconcile(view.phase, state);
    if (state !== "interviewer_speaking") stopPlayback();
    // A repeat asked as the first play ended is still on its way when the server starts listening.
    if (state !== "interviewer_speaking" && state !== "listening")
      cancelAside();
    if (pending && position !== null && pending.position !== position)
      clearPending();
    publish({ phase, position: position ?? view.position });
    if (state === "listening" && pending && unconfirmed) sendPending();
  }
  function handle(message: ServerMessage) {
    // While leaving, only the end itself matters: no new turn plays and no answer goes out.
    if (view.leaving === "submitting" && message.type !== "session.completed")
      return;
    switch (message.type) {
      case "session.sync": {
        const data = message.data;
        let { recovery } = view;
        if (!message.reply_to) {
          const previous = pending?.position ?? view.position;
          if (previous && data.answered_count >= previous)
            // The question was answered without an input that never left: the server kept a draft.
            recovery =
              pending && pending.kind !== "confirm" && !pending.sent
                ? "latestLost"
                : "accepted";
          else if (pending && data.state !== "completed") recovery = "retrying";
          else if (
            (previous || data.restored_question) &&
            (data.state === "completed" || (data.position ?? 0) > 0)
          )
            recovery = "unreceived";
          else if (data.answered_count > 0) recovery = "accepted";
        }
        if (
          pending &&
          (data.answered_count >= pending.position ||
            data.state === "completed")
        )
          clearPending();

        const serverNow = Date.parse(data.server_time);
        if (!Number.isNaN(serverNow)) clockOffset = serverNow - now();
        publish({
          completionSource: data.state === "completed" ? "sync" : undefined,
          timeLimitSeconds: data.time_limit_seconds ?? null,
          deadlineAt: localDeadline(data.deadline) ?? view.deadlineAt,
          sessionType: data.session_type,
          questionNumber: data.question_number ?? view.questionNumber,
          questionCount: data.question_count,
          answeredCount: data.answered_count,
          recovery,
          evaluationStatus: data.evaluation_status,
          voiceInterrupt: data.voice_interrupt === true,
        });
        enterServerState(data.state, data.position);
        return;
      }
      case "state":
        if (message.data.state === "transitioning") publish({ sending: false });
        enterServerState(message.data.state, message.data.position);
        return;
      case "interviewer.turn": {
        const turn = message.data;
        if (turn.kind === "closing") {
          startClosing(turn);
          return;
        }
        // Reconcile the question before any pending answer can be sent again.
        if (pending && pending.turn !== turnKey(turn)) {
          clearPending();
          publish({ recovery: "unreceived" });
        }
        cancelAside();
        addEntry({
          id: `question-${turnKey(turn)}`,
          speaker: "interviewer",
          text: turn.text,
        });
        publish({
          turn,
          // The server sends the draft of this turn right after it, when there is one.
          draft: null,
          deviceLine: undefined,
          deviceReason: undefined,
          nudgeLine: null,
          clarifyLine: null,
          repeatLine: null,
          clarifyRemaining: null,
          clarifyStatus: "idle",
          deadlineAt: localDeadline(turn.deadline) ?? view.deadlineAt,
          position: turn.position,
          questionNumber: turn.question_number,
          questionCount: turn.question_count,
          phase: transition(view.phase, "ASSETS_READY"),
        });
        // A turn re-sent after a reconnect that already played is acknowledged without replaying it.
        if (played.has(turnKey(turn))) reportPlayed(turn);
        else speak(turn, listenable(turn), () => reportPlayed(turn));
        return;
      }
      case "interviewer.repeat": {
        if (message.reply_to !== repeatId) return;
        // Speech that failed on the server falls back to the audio the turn already has.
        const spoken =
          message.data.audio_status === "ready" ? message.data : view.turn;
        if (!spoken) return;
        // Published first: a turn without audio ends inside play().
        publish({
          repeat: "playing",
          clarifyLine: null,
          repeatLine: { position: spoken.position, text: spoken.text },
        });
        speak(spoken, listenable(spoken), finishSpeaking);
        return;
      }
      case "interviewer.clarify": {
        if (message.reply_to !== repeatId) return;
        const { position, mode, text, audio_status, reason, remaining } =
          message.data;
        const clarifyRemaining = remaining ?? view.clarifyRemaining;
        const clarifyStatus =
          reason === "cap_reached" || remaining === 0
            ? "exhausted"
            : reason === "model_unavailable"
              ? "failed"
              : "idle";
        publish({
          clarifyLine: { position, mode, text },
          repeatLine: null,
          clarifyRemaining,
          clarifyStatus,
        });
        if (audio_status !== "ready") {
          // The turn's own audio is no stand-in: it would not say the new words. The text stays shown.
          finishSpeaking();
          return;
        }
        // Published first: a turn without audio ends inside play().
        publish({ repeat: "playing" });
        speak(message.data, listenable(message.data), finishSpeaking);
        return;
      }
      case "interviewer.nudge": {
        if (message.reply_to !== nudgeId) return;
        const { position, attempt, text, audio_status } = message.data;
        const spoken = audio_status === "ready";
        publish({
          nudge: spoken ? "playing" : "idle",
          ...(view.deviceReason
            ? { deviceLine: text }
            : {
                nudgeLine: { position, attempt, text },
                deviceLine: undefined,
              }),
        });
        if (spoken) speak(message.data, false, finishSpeaking);
        else nudgeId = null;
        return;
      }
      case "answer.accepted": {
        const data = message.data;
        if (data.transcript !== undefined)
          addEntry({
            id: `answer-${data.position}`,
            speaker: "candidate",
            text: data.transcript,
          });
        if (pending?.position === data.position) clearPending();
        if (view.recovery === "retrying") publish({ recovery: "accepted" });
        if (view.draft?.position === data.position) publish({ draft: null });
        publish({
          answeredCount: Math.max(view.answeredCount, data.answered_count),
        });
        return;
      }
      case "answer.draft": {
        const data = message.data;
        if (
          data.position !== view.position ||
          view.turn?.position !== data.position
        )
          return;
        const restored = !message.reply_to && view.recovery !== null;
        publish({
          draft: {
            position: data.position,
            transcript: data.transcript,
            take: data.take,
            durationMs: data.duration_ms,
            lowConfidence: data.low_confidence === true,
          },
        });
        // A restored take can settle an interrupted recording or invalidate an old confirmation.
        if (
          pending?.kind === "confirm" &&
          restored &&
          (pending.take !== data.take || pending.transcript !== data.transcript)
        ) {
          clearPending("DRAFT_OUT_OF_DATE");
        } else if (
          pending &&
          (message.reply_to === pending.id ||
            (restored &&
              pending.kind === "audio" &&
              data.take > pending.baseTake))
        ) {
          clearPending();
        }
        if ((restored || view.recovery === "retrying") && !pending)
          publish({ recovery: "draft" });
        return;
      }
      case "session.completed":
        stopPlayback();
        cancelAside();
        if (pending) clearPending();
        publish({
          draft: null,
          evaluationStatus: message.data.evaluation_status,
          endReason: message.data.end_reason ?? null,
          phase: reconcile(view.phase, "completed"),
        });
        return;
      case "ack":
        // A remembered command may have saved an answer or a recording for review.
        if (pending && message.reply_to === pending.id) {
          if (view.recovery === "retrying") {
            const recovery =
              pending.kind !== "audio"
                ? "accepted"
                : openDraft()
                  ? "draft"
                  : "unreceived";
            publish({ recovery });
          }
          clearPending();
        }
        return;
      case "error": {
        const { code, fatal } = message.data;
        if (repeatId !== null && message.reply_to === repeatId) {
          finishSpeaking();
          return;
        }
        // A refused nudge is nothing the Candidate did: say nothing and stop asking for this question.
        if (nudgeId !== null && message.reply_to === nudgeId) {
          if (!view.deviceReason) nudgesSpent = view.position;
          cancelNudge();
          return;
        }
        if (fatal || !pending || message.reply_to !== pending.id) return;
        if (code === "INTERNAL_ERROR") {
          unconfirmed = false;
          publish({ sending: false, canResend: true, issue: code });
        } else if (answerAgainCodes.has(code)) {
          clearPending(code);
          if (view.recovery === "retrying")
            publish({ recovery: openDraft() ? "draft" : "unreceived" });
        }
        return;
      }
      case "pong":
        return;
    }
  }
  function onStatus(connection: ConnectionStatus) {
    const lost = view.connection === "connected" && connection !== "connected";
    publish({ connection });
    if (!lost) return;
    stopPlayback();
    cancelAside();
    if (pending) unconfirmed = true;
    publish({ phase: transition(view.phase, "CONNECTION_LOST") });
  }
  function onEnd(end: TransportEnd) {
    stopPlayback();
    cancelAside();
    const phase =
      end.reason === "completed"
        ? reconcile(view.phase, "completed")
        : end.reason === "superseded" || end.reason === "not-eligible"
          ? transition(view.phase, "TERMINATE")
          : transition(view.phase, "FAIL");
    if (end.reason === "completed" && pending) clearPending();
    publish({ end, phase, sending: false });
  }
  /** An answer is taken while listening, and held through a reconnect of the same question. */
  function answerable() {
    return (
      !pending &&
      view.leaving !== "submitting" &&
      view.position !== null &&
      view.turn?.position === view.position &&
      !greeting() &&
      (view.phase === "LISTENING" || view.phase === "RECONNECTING")
    );
  }
  /** The draft of the open question, if there is one. */
  function openDraft() {
    return view.draft?.position === view.position ? view.draft : null;
  }
  /** The opening greeting is the open turn: it takes no answer, only `ready`. */
  function greeting() {
    return view.turn?.kind === "greeting" && view.position === 0;
  }
  function connect() {
    publish({ phase: transition(view.phase, "START") });
    void transport.connect();
  }

  return {
    getSnapshot: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      if (unsubscribe) return;
      disposed = false;
      const subscriptions = [
        transport.subscribe(handle),
        transport.subscribeStatus(onStatus),
        transport.subscribeEnd(onEnd),
      ];
      unsubscribe = () => subscriptions.forEach((stop) => stop());
      connect();
    },
    /** Manual reconnect after an end that does not reconnect by itself (4001, gave up, …). */
    retry() {
      if (!view.end || view.end.reason === "completed") return;
      publish({
        end: null,
        issue: null,
        phase: transition(view.phase, "RESET"),
      });
      connect();
    },
    submitText(text: string, telemetry?: TurnTelemetryInput) {
      const trimmed = text.trim();
      if (!answerable() || !trimmed || trimmed.length > MAX_ANSWER_TEXT_LENGTH)
        return false;
      if (view.position === null) return false;
      pending = {
        id: newId(),
        position: view.position,
        turn: view.turn && turnKey(view.turn),
        kind: "text",
        text: trimmed,
        clientThinkingMs: telemetry?.clientThinkingMs,
        wasHeld: telemetry?.wasHeld,
      };
      sendPending();
      return true;
    },
    /**
     * Sends one recording: it becomes the draft, replaces it or is appended to it. `edited` is the draft
     * as the Candidate changed it, which an appended recording builds on.
     */
    submitAudio(
      audio: RecordedAnswer,
      mode: AnswerMode = "replace",
      telemetry?: TurnTelemetryInput,
      edited?: string,
    ) {
      if (!answerable() || view.position === null || audio.chunks.length === 0)
        return false;
      pending = {
        id: newId(),
        position: view.position,
        turn: view.turn && turnKey(view.turn),
        kind: "audio",
        audio,
        mode,
        baseTake: openDraft()?.take ?? 0,
        baseText: mode === "append" ? changed(edited) : undefined,
        clientThinkingMs: telemetry?.clientThinkingMs,
        wasHeld: telemetry?.wasHeld,
      };
      sendPending();
      return true;
    },
    /** Confirms the draft shown now as the answer, with the text the Candidate made of it. */
    confirmDraft(edited?: string) {
      const draft = openDraft();
      if (!answerable() || view.position === null || !draft) return false;
      pending = {
        id: newId(),
        position: view.position,
        turn: view.turn && turnKey(view.turn),
        kind: "confirm",
        take: draft.take,
        transcript: changed(edited) ?? draft.transcript,
        text: changed(edited),
      };
      sendPending();
      return true;
    },
    /** Passes the open question on purpose: no answer is stored and any draft is dropped. */
    skipQuestion() {
      if (
        !answerable() ||
        view.position === null ||
        view.turn?.kind === "reverse"
      )
        return false;
      pending = {
        id: newId(),
        position: view.position,
        turn: view.turn && turnKey(view.turn),
        kind: "skip",
      };
      sendPending();
      return true;
    },
    /** "No more questions" in the reverse-question phase (KAN-416): the session completes on the server. */
    finishReverse() {
      const turn = view.turn;
      if (
        !turn ||
        turn.kind !== "reverse" ||
        turn.position !== view.position ||
        view.connection !== "connected" ||
        view.leaving === "submitting" ||
        view.phase === "COMPLETED"
      )
        return false;
      return transport.send({
        id: newId(),
        type: "reverse.done",
        data: { position: turn.position },
      });
    },
    /** Leaves: ends the session on the server now. The answers stored so far are evaluated and the rest
     * count as 0; the room then shows the end and opens the report. An answer still in flight is
     * dropped. Resolves true once the session ended. */
    async leave() {
      if (view.leaving === "submitting" || view.phase === "COMPLETED")
        return false;
      pending = null;
      unconfirmed = false;
      silence();
      cancelAside();
      // The draft stays: the server drops it only if the session really ends.
      publish({
        leaving: "submitting",
        sending: false,
        canResend: false,
        issue: null,
      });
      let ended: EndedSession;
      try {
        ended = await endSession();
      } catch (error) {
        if (disposed) return false;
        // The recruitment window closed meanwhile: the session cannot be ended or continued.
        if (readApiError(error).code === "APPLICATION_NOT_ELIGIBLE") {
          publish({
            leaving: "idle",
            end: { reason: "not-eligible" },
            phase: transition(view.phase, "TERMINATE"),
          });
          transport.disconnect();
          return false;
        }
        publish({ leaving: "failed" });
        return false;
      }
      if (disposed) return false;
      publish({
        leaving: "idle",
        draft: null,
        phase: "COMPLETED",
        end: { reason: "completed" },
        evaluationStatus: ended.evaluation_status,
        completionSource: "leave",
        endReason: ended.end_reason,
      });
      transport.disconnect();
      return true;
    },
    /** Ends the opening greeting, while it plays or after: the server then asks the first question. A
     * second ready is harmless (the server acknowledges it as a duplicate). */
    ready() {
      if (!greeting() || view.leaving === "submitting") return false;
      if (view.phase !== "INTERVIEWER_SPEAKING" && view.phase !== "LISTENING")
        return false;
      return transport.send({ id: newId(), type: "ready", data: {} });
    },
    /** Asks for the open question to be said again. A turn still playing starts over. */
    repeatQuestion() {
      const turn = view.turn;
      if (
        !turn ||
        turn.kind === "greeting" ||
        turn.position !== view.position ||
        (view.phase !== "INTERVIEWER_SPEAKING" && view.phase !== "LISTENING") ||
        view.connection !== "connected" ||
        view.sending ||
        view.canResend ||
        view.leaving === "submitting" ||
        view.repeat !== "idle"
      )
        return false;
      const id = newId();
      if (
        !transport.send({
          id,
          type: "repeat",
          data: { position: turn.position },
        })
      )
        return false;
      silence();
      cancelNudge();
      repeatId = id;
      publish({ repeat: "requested", clarifyLine: null, repeatLine: null });
      return true;
    },
    /** Asks for the open question to be explained: the Candidate did not understand it (KAN-414). `ask` is
     * what they said when they interrupted by voice (KAN-419). */
    clarifyQuestion(ask?: string) {
      const turn = view.turn;
      if (
        !turn ||
        turn.kind === "greeting" ||
        turn.kind === "reverse" ||
        turn.position !== view.position ||
        (view.phase !== "INTERVIEWER_SPEAKING" && view.phase !== "LISTENING") ||
        view.connection !== "connected" ||
        view.sending ||
        view.canResend ||
        view.leaving === "submitting" ||
        view.repeat !== "idle" ||
        view.clarifyStatus === "exhausted"
      )
        return false;
      const id = newId();
      if (
        !transport.send({
          id,
          type: "clarify",
          data: voiceAsk(turn.position, ask),
        })
      )
        return false;
      silence();
      cancelNudge();
      repeatId = id;
      publish({ repeat: "requested", clarifying: true });
      return true;
    },
    /** Asks for a short line because the Candidate has not started answering. */
    nudge(reason?: DeviceReason) {
      if (reason && deviceRequests >= 3) return false;
      const turn = view.turn;
      if (
        !turn ||
        turn.kind === "greeting" ||
        turn.position !== view.position ||
        view.phase !== "LISTENING" ||
        view.connection !== "connected" ||
        view.draft ||
        view.sending ||
        view.canResend ||
        view.leaving === "submitting" ||
        view.repeat !== "idle" ||
        view.nudge !== "idle" ||
        (!reason &&
          (nudgesSpent === turn.position ||
            (view.nudgeLine?.position === turn.position &&
              view.nudgeLine.attempt >= MAX_NUDGES)))
      )
        return false;
      const id = newId();
      if (
        !transport.send({
          id,
          type: "nudge",
          data: { position: turn.position, ...(reason ? { reason } : {}) },
        })
      )
        return false;
      if (reason) deviceRequests++;
      nudgeId = id;
      publish({
        nudge: "requested",
        deviceReason: reason,
        deviceLine: undefined,
      });
      return true;
    },
    clearDeviceLine() {
      if (view.deviceLine) publish({ deviceLine: undefined });
    },
    /** Drops a nudge that has not arrived: the Candidate started speaking. */
    cancelNudge() {
      if (view.nudge === "requested") cancelNudge();
    },
    /** Silences the interviewer: the greeting, a question or its repeat. The text stays shown. */
    stopSpeaking() {
      silence();
      finishSpeaking();
      finishClosing();
    },
    /** Skips the closing line: it stops at once and the room may open the report. */
    skipClosing() {
      if (view.closing !== "playing") return;
      silence();
      finishClosing();
    },
    /** Sends the failed answer again with the same id (allowed: failed commands are not remembered). */
    resend() {
      if (pending && view.canResend && view.phase === "LISTENING")
        sendPending();
    },
    stop() {
      if (closingTimer !== null) {
        clearTimeout(closingTimer);
        closingTimer = null;
      }
      unsubscribe?.();
      unsubscribe = null;
      disposed = true;
      transport.disconnect();
      silence();
      pending = null;
      unconfirmed = false;
      repeatId = null;
      nudgeId = null;
      nudgesSpent = null;
      view = INITIAL;
    },
  };
}
export type InterviewSession = ReturnType<typeof createInterviewSession>;
