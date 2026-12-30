import { z } from "zod";
import type { ParseResult } from "./interview-transport";

/** Live interview protocol v1. The contract is docs/interview-ws-protocol.md (KAN-52, follow-ups KAN-56); nothing here is invented. */
export const INTERVIEW_SUBPROTOCOL = "rolecue.interview.v1";
export const PROTOCOL_VERSION = 1;
/** §6: one decoded audio chunk. */
export const MAX_AUDIO_CHUNK_BYTES = 256 * 1024;
/** §6: one answer, decoded. */
export const MAX_ANSWER_AUDIO_BYTES = 4 * 1024 * 1024;
export const MAX_ANSWER_TEXT_LENGTH = 8000;
/** §6: product rule, 3 minutes per spoken answer. */
export const MAX_ANSWER_DURATION_MS = 3 * 60 * 1000;

const count = z.number().int().nonnegative();
const position = z.number().int().positive();
/** §4.1: an open turn's place; the opening greeting sits at 0 before the first question. */
const turnPosition = z.number().int().nonnegative();
const offset = z.number().int().nonnegative();

export const serverStateSchema = z.enum([
  "interviewer_speaking",
  "listening",
  "processing",
  "transitioning",
  "completed",
]);
export const evaluationStatusSchema = z.enum([
  "pending",
  "completed",
  "failed",
]);

/** §3.1: how a session ended. An unknown future reason reads as null instead of rejecting the frame. */
export const endReasonSchema = z.enum([
  "completed",
  "left",
  "abandoned",
  "timed_out",
  "stopped_early",
]);
export type EndReason = z.infer<typeof endReasonSchema>;
/** §3.2: an RFC 3339 deadline; anything unreadable is treated as no deadline. */
const deadline = z.string().nullish().catch(null);

const sessionSyncSchema = z.object({
  session_id: z.uuid(),
  session_type: z.enum(["practice", "recruitment"]),
  state: serverStateSchema,
  question_count: count,
  answered_count: count,
  position: turnPosition.nullable(),
  question_number: turnPosition.nullable(),
  resumed: z.boolean(),
  restored_question: z.boolean().optional(),
  evaluation_status: evaluationStatusSchema.nullable(),
  server_time: z.string(),
  // §3.2 time limit (recruitment only). Optional so an older server still parses.
  time_limit_seconds: z.number().int().positive().nullish().catch(null),
  deadline,
  // KAN-419: the Candidate may interrupt the interviewer by voice. Optional so an older server still parses.
  voice_interrupt: z.boolean().optional().catch(false),
});
const stateChangeSchema = z.object({
  state: serverStateSchema,
  position: turnPosition.nullable(),
});
// §4.1: `position` is the turn's place in the conversation (answers name it); `question_number` is the
// core question it belongs to, which a follow-up shares. Progress counts core questions.
export const interviewerTurnSchema = z.object({
  position: turnPosition,
  question_number: turnPosition,
  // "closing" (§4.4, KAN-415) is the line said just before the session ends; it takes no answer.
  // "reverse" (§4.5, KAN-416) is the interviewer's turn in the reverse-question phase.
  kind: z.enum(["greeting", "core", "follow_up", "closing", "reverse"]),
  question_count: count,
  text: z.string(),
  audio: z
    .object({ mime_type: z.string().min(1), data: z.base64() })
    .nullable(),
  audio_status: z.enum(["ready", "unavailable", "no_voice"]),
  visemes: z.array(z.object({ offset_ms: offset, id: z.number().int() })),
  blend_shapes: z.array(
    z.object({ offset_ms: offset, values: z.array(z.number()) }),
  ),
  words: z.array(
    z.object({ offset_ms: offset, duration_ms: offset, text: z.string() }),
  ),
  // §4 cues (KAN-250): the client performs only the names it knows; others are ignored, never fatal.
  cues: z.array(
    z.object({
      offset_ms: offset,
      kind: z.enum(["emotion", "gesture"]),
      name: z.string().min(1),
    }),
  ),
  deadline,
  // §4.4 (KAN-416): set on a `reverse` turn. `final` is the last reply: the session completes once it is played.
  reverse: z
    .object({ index: count, limit: count, final: z.boolean() })
    .optional(),
});
const answerAcceptedSchema = z.object({
  position,
  answered_count: count,
  duplicate: z.boolean(),
  transcript: z.string().optional(),
  /** The acknowledged command was `answer.skip`. */
  skipped: z.boolean().optional(),
  /** The acknowledged answer was a reverse question (KAN-416): `answered_count` does not move. */
  reverse: z.boolean().optional(),
});
/** What speech-to-text heard, before the Candidate confirms it (KAN-389). */
const answerDraftSchema = z.object({
  position,
  transcript: z.string(),
  take: z.number().int().positive(),
  duration_ms: count,
  low_confidence: z.boolean().optional(),
});
const sessionCompletedSchema = z.object({
  evaluation_status: evaluationStatusSchema,
  end_reason: endReasonSchema.nullish().catch(null),
});
const ackSchema = z.object({ duplicate: z.boolean() });
const errorSchema = z.object({
  code: z.string().min(1),
  message: z.string(),
  retryable: z.boolean(),
  fatal: z.boolean(),
});

const envelope = {
  v: z.literal(PROTOCOL_VERSION),
  stream: z.string().min(1),
  seq: z.number().int().positive(),
  reply_to: z.string().optional(),
};
export const serverMessageSchema = z.discriminatedUnion("type", [
  z.object({
    ...envelope,
    type: z.literal("session.sync"),
    data: sessionSyncSchema,
  }),
  z.object({ ...envelope, type: z.literal("state"), data: stateChangeSchema }),
  z.object({
    ...envelope,
    type: z.literal("interviewer.turn"),
    data: interviewerTurnSchema,
  }),
  z.object({
    ...envelope,
    type: z.literal("interviewer.repeat"),
    data: interviewerTurnSchema,
  }),
  z.object({
    ...envelope,
    type: z.literal("interviewer.clarify"),
    data: interviewerTurnSchema.extend({
      mode: z.enum(["rephrased", "approved", "original"]),
      reason: z
        .enum(["cap_reached", "model_unavailable", "no_text", "off_topic"])
        .optional(),
      remaining: z.number().int().min(0).optional(),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal("interviewer.nudge"),
    data: interviewerTurnSchema.extend({
      attempt: z.number().int().min(1).max(3),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal("answer.accepted"),
    data: answerAcceptedSchema,
  }),
  z.object({
    ...envelope,
    type: z.literal("answer.draft"),
    data: answerDraftSchema,
  }),
  z.object({
    ...envelope,
    type: z.literal("session.completed"),
    data: sessionCompletedSchema,
  }),
  z.object({ ...envelope, type: z.literal("ack"), data: ackSchema }),
  z.object({ ...envelope, type: z.literal("error"), data: errorSchema }),
  z.object({ ...envelope, type: z.literal("pong"), data: z.object({}) }),
]);

export type ServerState = z.infer<typeof serverStateSchema>;
export type EvaluationStatus = z.infer<typeof evaluationStatusSchema>;
export type ServerMessage = z.infer<typeof serverMessageSchema>;
export type SessionSync = z.infer<typeof sessionSyncSchema>;
export type InterviewerTurn = z.infer<typeof interviewerTurnSchema>;
export type AnswerAccepted = z.infer<typeof answerAcceptedSchema>;
export type ServerError = z.infer<typeof errorSchema>;

/** How a recording applies to an open draft (§5). */
export type AnswerMode = "replace" | "append";

/** Client commands (§5). `id` is required except on ping; repeat it to retry the same command. */
export type DeviceReason = "mic-off" | "mic-lost" | "camera-lost";

export type ClientMessage =
  | { id: string; type: "turn.played"; data: { position: number } }
  | {
      id: string;
      type: "answer.text";
      data: {
        position: number;
        text: string;
        client_thinking_ms?: number;
        was_held?: boolean;
      };
    }
  | {
      id: string;
      type: "answer.audio";
      data: {
        position: number;
        chunk: number;
        final: boolean;
        mime_type?: string;
        mode?: AnswerMode;
        base_take?: number;
        /** The draft as the Candidate edited it, which an appended recording builds on. */
        base_text?: string;
        client_thinking_ms?: number;
        was_held?: boolean;
        audio: string;
      };
    }
  | { id: string; type: "answer.skip"; data: { position: number } }
  | {
      id: string;
      type: "answer.confirm";
      data: { position: number; take: number; text?: string };
    }
  | { id: string; type: "ready"; data: Record<string, never> }
  | { id: string; type: "repeat"; data: { position: number } }
  | {
      id: string;
      type: "nudge";
      data: {
        position: number;
        reason?: DeviceReason;
      };
    }
  | { id: string; type: "clarify"; data: { position: number; ask?: string } }
  | { id: string; type: "reverse.done"; data: { position: number } }
  | { id?: string; type: "ping"; data: Record<string, never> };

/** Decodes one text frame. Anything that is not JSON or not a v1 server message is rejected. */
export function parseServerMessage(raw: unknown): ParseResult<ServerMessage> {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { success: false, error: "Frame is not JSON." };
    }
  }
  const result = serverMessageSchema.safeParse(value);
  return result.success
    ? { success: true, message: result.data }
    : { success: false, error: z.prettifyError(result.error) };
}

export function encodeClientMessage(message: ClientMessage) {
  return JSON.stringify({ v: PROTOCOL_VERSION, ...message });
}

/** §2: 1 to 64 characters of A-Z a-z 0-9 _ -. A UUID fits. */
export function newCommandId() {
  return crypto.randomUUID();
}

/** `seq` grows by one per message on a stream; a new stream restarts it. Older or repeated messages are dropped. */
export function createStreamOrder() {
  let stream: string | null = null;
  let last = 0;
  return {
    accept(message: { stream: string; seq: number }) {
      if (message.stream !== stream) {
        stream = message.stream;
        last = message.seq;
        return true;
      }
      if (message.seq <= last) return false;
      last = message.seq;
      return true;
    },
  };
}
