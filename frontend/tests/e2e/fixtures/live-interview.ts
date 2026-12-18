import type { Page, WebSocketRoute } from "@playwright/test";

/** A scripted stand-in for the live interview server (docs/interview-ws-protocol.md). */
export const liveUrl = /\/interviews\/[^/]+\/live$/;

export type ClientFrame = {
  v: number;
  id?: string;
  type: string;
  data: Record<string, unknown>;
};
/** A core question; `followUp` adds one follow-up turn after it (KAN-56). */
type Question = { text: string; audio?: string; followUp?: string };

/** A short silent WAV, base64. Real enough for the browser to play and fire `ended`. */
export function silentWav(seconds = 0.4, rate = 8000) {
  const samples = Math.round(seconds * rate);
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples * 2, 40);
  return buffer.toString("base64");
}

export const nudgeLine = "Take your time. Start whenever you're ready.";
/** What the scripted interviewer says to clarify a question (KAN-414). */
export const clarifyLine =
  "Sure, let me put it another way. What is this question asking you to describe?";

export async function mockLiveServer(
  page: Page,
  {
    sessionId,
    questions,
    sessionType = "practice",
    dropWhenListeningAt,
    lowConfidenceOnFirstTake = false,
    greeting,
  }: {
    sessionId: string;
    questions: readonly Question[];
    sessionType?: "practice" | "recruitment";
    /** Close the first socket with 1011 once the server listens at this position. */
    dropWhenListeningAt?: number;
    lowConfidenceOnFirstTake?: boolean;
    greeting?: string;
  },
) {
  // The conversation: each core question, then its follow-up when it has one.
  const turns = questions.flatMap((question, index) => [
    { ...question, kind: "core", questionNumber: index + 1 },
    ...(question.followUp
      ? [
          {
            text: question.followUp,
            audio: question.audio,
            kind: "follow_up",
            questionNumber: index + 1,
          },
        ]
      : []),
  ]);
  let activeSocket: WebSocketRoute | null = null;
  const server = {
    connections: 0,
    async dropConnection() {
      await activeSocket?.close({
        code: 1011,
        reason: "e2e: engine restarted",
      });
    },
    frames: [] as ClientFrame[][],
    position: greeting ? 0 : 1,
    completed: false,
  };
  let seq = 0;
  let dropped = false;
  // The draft of the open spoken answer (KAN-389): its take, 0 without one.
  const spoken = "Spoken answer from the e2e server.";
  let take = 0;
  // Like the engine, accepted command ids are remembered for the whole stream, across reconnects.
  const accepted = new Set<string>();
  await page.routeWebSocket(liveUrl, (ws: WebSocketRoute) => {
    const frames: ClientFrame[] = [];
    server.frames.push(frames);
    server.connections++;
    activeSocket = ws;
    let state = "interviewer_speaking";
    const send = (type: string, data: unknown, replyTo?: string) =>
      ws.send(
        JSON.stringify({
          v: 1,
          stream: "e2e-stream",
          seq: ++seq,
          type,
          ...(replyTo ? { reply_to: replyTo } : {}),
          data,
        }),
      );
    const setState = (next: string, replyTo?: string) => {
      state = next;
      send(
        "state",
        {
          state: next,
          position: ["transitioning", "completed"].includes(next)
            ? null
            : server.position,
        },
        replyTo,
      );
    };
    const turn = () => {
      const question =
        server.position === 0
          ? {
              text: greeting,
              kind: "greeting",
              questionNumber: 0,
              audio: undefined,
            }
          : turns[server.position - 1];
      send("interviewer.turn", {
        position: server.position,
        question_number: question.questionNumber,
        kind: question.kind,
        question_count: questions.length,
        text: question.text,
        audio: question.audio
          ? { mime_type: "audio/wav", data: question.audio }
          : null,
        audio_status: question.audio ? "ready" : "unavailable",
        visemes: [],
        blend_shapes: [],
        words: [],
        cues: [],
      });
    };
    const draft = (id: string) => {
      accepted.add(id);
      setState("processing", id);
      take++;
      send(
        "answer.draft",
        {
          position: server.position,
          transcript: spoken,
          take,
          duration_ms: 1_000,
          ...(lowConfidenceOnFirstTake &&
            take === 1 && { low_confidence: true }),
        },
        id,
      );
      setState("listening");
    };
    const answered = (id: string, transcript: string) => {
      accepted.add(id);
      take = 0;
      setState("processing", id);
      send(
        "answer.accepted",
        {
          position: server.position,
          answered_count: server.position,
          duplicate: false,
          transcript,
        },
        id,
      );
      setState("transitioning");
      if (server.position - 1 === turns.length - 1) {
        server.completed = true;
        setState("completed");
        send("session.completed", { evaluation_status: "pending" });
        void ws.close({ code: 1000, reason: "interview completed" });
        return;
      }
      server.position++;
      setState("interviewer_speaking");
      turn();
    };
    send("session.sync", {
      session_id: sessionId,
      session_type: sessionType,
      state,
      question_count: questions.length,
      answered_count: Math.max(0, server.position - 1),
      position: server.position,
      question_number:
        server.position === 0 ? 0 : turns[server.position - 1].questionNumber,
      resumed: server.connections > 1,
      restored_question: server.connections > 1,
      evaluation_status: null,
      server_time: new Date().toISOString(),
    });
    turn();
    if (take > 0)
      send("answer.draft", {
        position: server.position,
        transcript: spoken,
        take,
        duration_ms: 1_000,
      });
    ws.onMessage((raw) => {
      const frame = JSON.parse(String(raw)) as ClientFrame;
      frames.push(frame);
      const position = frame.data.position;
      if (frame.type === "ping") return send("pong", {}, frame.id);
      if (frame.id && accepted.has(frame.id))
        return send("ack", { duplicate: true }, frame.id);
      if (
        frame.type === "ready" &&
        server.position === 0 &&
        state === "listening"
      ) {
        setState("transitioning", frame.id);
        server.position = 1;
        setState("interviewer_speaking");
        turn();
        return;
      }
      if (frame.type === "turn.played") {
        if (state !== "interviewer_speaking" || position !== server.position)
          return send("ack", { duplicate: true }, frame.id);
        if (frame.id) accepted.add(frame.id);
        setState("listening", frame.id);
        if (dropWhenListeningAt === server.position && !dropped) {
          dropped = true;
          void server.dropConnection();
        }
        return;
      }
      if (state !== "listening" || position !== server.position) return;
      if (frame.type === "nudge")
        send(
          "interviewer.nudge",
          {
            position: server.position,
            question_number:
              server.position === 0
                ? 0
                : turns[server.position - 1].questionNumber,
            kind: turns[server.position - 1].kind,
            question_count: questions.length,
            text:
              frame.data.reason === "mic-off"
                ? "Please turn on your microphone when you're ready to answer."
                : nudgeLine,
            audio: { mime_type: "audio/wav", data: silentWav() },
            audio_status: "ready",
            visemes: [],
            blend_shapes: [],
            words: [],
            cues: [],
            attempt: 1,
          },
          frame.id,
        );
      if (frame.type === "clarify")
        send(
          "interviewer.clarify",
          {
            position: server.position,
            question_number: turns[server.position - 1].questionNumber,
            kind: turns[server.position - 1].kind,
            question_count: questions.length,
            text: clarifyLine,
            audio: { mime_type: "audio/wav", data: silentWav() },
            audio_status: "ready",
            visemes: [],
            blend_shapes: [],
            words: [],
            cues: [],
            mode: "rephrased",
          },
          frame.id,
        );
      if (frame.type === "answer.text")
        answered(String(frame.id), String(frame.data.text));
      if (frame.type === "answer.audio" && frame.data.final === true)
        draft(String(frame.id));
      if (frame.type === "answer.confirm" && frame.data.take === take)
        answered(String(frame.id), spoken);
    });
  });
  return server;
}
