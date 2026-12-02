import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  audioChunks,
  CHUNK_BYTES,
  nearestRank,
  observe,
  readConfig,
  requireBalance,
  runFromEnv,
  verdict,
  type Clock,
} from "./n3-voice-latency";

const profile = "9bbd7874-528f-4084-8bdc-4e82f988f957";
const avatar = "9bbd7874-528f-4084-8bdc-4e82f988f958";
const voice = "9bbd7874-528f-4084-8bdc-4e82f988f959";
const sessionCookie = "fixture.session_token=synthetic-session-marker";
const answerMarker = "synthetic-transcript-marker";
const audioMarker = Buffer.from("fake interviewer audio").toString("base64");

test("nearest rank handles exact boundaries, unsorted samples and empty groups", () => {
  expect(nearestRank([10, 1, 8, 4], 0.5)).toBe(4);
  expect(nearestRank([10, 1, 8, 4], 0.95)).toBe(10);
  expect(nearestRank([], 0.95)).toBeNull();
  expect(
    nearestRank(
      Array.from({ length: 30 }, (_, index) => index + 1),
      0.95,
    ),
  ).toBe(29);
  expect(() => nearestRank([1], 0)).toThrow("Percentile rank");
});

test("a passing result needs at least 30 included turns and p95 at most 4000 ms", () => {
  expect(verdict(Array(29).fill(1), 29)).toBe("FAIL (not enough turns)");
  expect(verdict([...Array(29).fill(4000), 6000], 30)).toBe("PASS");
  expect(verdict([...Array(28).fill(4000), 4001, 4001], 30)).toBe("FAIL");
  expect(verdict(Array(30).fill(1), 31)).toBe("FAIL (not enough turns)");
  expect(verdict(Array(30).fill(1), 30, "interrupted")).toBe(
    "FAIL (run interrupted)",
  );
});

test("classifies recordings and assigns the sample to the next turn's kind", () => {
  const answer = { position: 1, kind: "core" } as const;
  const next = {
    position: 2,
    kind: "follow_up",
    hasAudio: true,
    status: "ready",
    at: 50,
  } as const;
  const row = (turn: Parameters<typeof observe>[4], capped = false) =>
    observe(profile, answer, "fixture.wav", 10, turn, capped);
  expect(row(next)).toMatchObject({
    kind: "follow_up",
    answerKind: "core",
    latency: 40,
    reason: "",
  });
  expect(row({ ...next, hasAudio: false })).toMatchObject({
    t1: null,
    latency: null,
    reason: "missing_audio_payload",
  });
  expect(row({ ...next, status: "no_voice" })).toMatchObject({
    t1: null,
    nextTurnAt: 50,
    reason: "no_voice",
  });
  expect(row({ ...next, status: "unavailable" })).toMatchObject({
    t1: null,
    nextTurnAt: 50,
    reason: "unavailable",
  });
  expect(row({ ...next, at: 9 })).toMatchObject({
    latency: null,
    reason: "timestamp_order",
  });
  expect(row(next, true)).toMatchObject({
    latency: 40,
    reason: "sample_limit_reached",
  });
  expect(row(null)).toMatchObject({
    t1: null,
    status: "no_next_turn",
    kind: null,
    reason: "session_completed",
  });
  expect(row("interrupted")).toMatchObject({
    t1: null,
    status: "interrupted",
    reason: "interrupted",
  });
});

test("splits complete WAV bytes at 256 KiB and sets MIME only on chunk zero", () => {
  const bytes = Buffer.alloc(2 * CHUNK_BYTES + 3, 42);
  const chunks = audioChunks(bytes, 9);
  expect(
    chunks.map(({ position, chunk, final, mime_type }) => [
      position,
      chunk,
      final,
      mime_type,
    ]),
  ).toEqual([
    [9, 0, false, "audio/wav"],
    [9, 1, false, undefined],
    [9, 2, true, undefined],
  ]);
  const decoded = chunks.map(({ audio }) => Buffer.from(audio, "base64"));
  expect(decoded.map(({ length }) => length)).toEqual([
    CHUNK_BYTES,
    CHUNK_BYTES,
    3,
  ]);
  expect(Buffer.concat(decoded).equals(bytes)).toBe(true);
  expect(audioChunks(Buffer.alloc(CHUNK_BYTES), 1)).toHaveLength(1);
  expect(audioChunks(Buffer.alloc(CHUNK_BYTES), 1)[0].final).toBe(true);
  expect(() => audioChunks(Buffer.alloc(16 * CHUNK_BYTES + 1), 1)).toThrow(
    "audio limits",
  );
});

test("requires an exact printed target confirmation before processing credentials", () => {
  const lines: string[] = [];
  const log = (line: string) => lines.push(line);
  expect(() => readConfig({ CONFIRM_TARGET: "localhost" }, log)).toThrow(
    "CONFIRM_TARGET must exactly match",
  );
  expect(lines).toEqual([
    "N-3 target app: localhost:3810; API: localhost:8710",
  ]);
  expect(() =>
    readConfig(
      {
        CONFIRM_TARGET: "localhost:3810",
        CONFIRM_API_TARGET: "localhost:8711",
      },
      log,
    ),
  ).toThrow("CONFIRM_API_TARGET must exactly match");
  expect(() =>
    readConfig({ BASE_URL: "https://user:secret@example.test" }, log),
  ).toThrow("must be an HTTP(S) origin");
  expect(() => readConfig({ BASE_URL: "http://example.test" }, log)).toThrow(
    "must use HTTPS outside loopback",
  );
});

test("practice admission requires five coins per planned session", () => {
  expect(() => requireBalance(14, 3)).toThrow(
    "14 coins available, 15 required",
  );
  expect(() => requireBalance(15, 3)).not.toThrow();
  expect(() => requireBalance("15", 3)).toThrow("no valid balance");
});

function silenceWav(): Buffer {
  const data = Buffer.alloc(44 + 3200);
  data.write("RIFF", 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(16000, 24);
  data.writeUInt32LE(32000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(data.length - 44, 40);
  return data;
}

type Connection = {
  id: string;
  seq: number;
  position: number;
  phase: "speaking" | "listening" | "ready";
  chunks: Buffer[];
  commandId?: string;
};

function fakeRoleCue(initialBalance: number) {
  let now = 0;
  const clock: Clock = {
    timeOrigin: Date.UTC(2026, 0, 1),
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
  };
  const calls = {
    signIns: 0,
    walletReads: 0,
    setupReads: 0,
    starts: 0,
    connections: 0,
    completions: 0,
  };
  const completed = new Set<string>();
  const current = new Set<string>();
  const headers = (req: Request, origin: string) =>
    req.headers.get("origin") === origin &&
    req.headers.get("cookie") === sessionCookie;
  const ok = (data: object, status = 200) =>
    Response.json({ success: true, data }, { status });

  function send(
    ws: Bun.ServerWebSocket<Connection>,
    type: string,
    data: object,
    replyTo?: string,
  ) {
    ws.send(
      JSON.stringify({
        v: 1,
        stream: ws.data.id,
        seq: ++ws.data.seq,
        type,
        reply_to: replyTo,
        data,
      }),
    );
  }
  function turn(ws: Bun.ServerWebSocket<Connection>) {
    const { position } = ws.data;
    const status = position === 3 ? "unavailable" : "ready";
    send(ws, "interviewer.turn", {
      position,
      kind: position === 0 ? "greeting" : position === 2 ? "follow_up" : "core",
      audio_status: status,
      audio:
        status === "ready"
          ? { mime_type: "audio/wav", data: audioMarker }
          : null,
    });
  }

  function processMessage(
    ws: Bun.ServerWebSocket<Connection>,
    raw: string | Buffer,
  ) {
    const { type, id, v, data } = JSON.parse(raw.toString()) as {
      type: string;
      id: string;
      v: number;
      data: {
        position?: number;
        chunk?: number;
        mime_type?: string;
        audio?: string;
        final?: boolean;
      };
    };
    const state = ws.data;
    if (v !== 1 || !id) throw new Error();
    if (
      type === "turn.played" &&
      state.phase === "speaking" &&
      data.position === state.position
    ) {
      state.phase = state.position === 0 ? "ready" : "listening";
      send(ws, "state", { state: "listening", position: state.position }, id);
      return;
    }
    if (
      type === "ready" &&
      state.phase === "ready" &&
      Object.keys(data).length === 0
    ) {
      send(ws, "state", { state: "transitioning", position: null }, id);
      state.position = 1;
      state.phase = "speaking";
      send(ws, "state", { state: "interviewer_speaking", position: 1 });
      turn(ws);
      return;
    }
    if (
      type !== "answer.audio" ||
      state.phase !== "listening" ||
      data.position !== state.position ||
      data.chunk !== state.chunks.length ||
      typeof data.audio !== "string"
    )
      throw new Error();
    if (data.chunk === 0) {
      if (data.mime_type !== "audio/wav") throw new Error();
      state.commandId = id;
    } else if (id !== state.commandId || data.mime_type !== undefined)
      throw new Error();
    const bytes = Buffer.from(data.audio, "base64");
    if (bytes.length > CHUNK_BYTES) throw new Error();
    state.chunks.push(bytes);
    if (!data.final) return;
    if (!Buffer.concat(state.chunks).equals(silenceWav())) throw new Error();
    state.chunks = [];
    send(ws, "state", { state: "processing", position: state.position }, id);
    send(
      ws,
      "answer.accepted",
      { position: state.position, duplicate: false, transcript: answerMarker },
      id,
    );
    send(ws, "state", { state: "transitioning", position: null });
    if (state.position === 4) {
      completed.add(state.id);
      calls.completions++;
      send(ws, "state", { state: "completed", position: null });
      send(ws, "session.completed", { evaluation_status: "pending" });
      ws.close(1000);
      return;
    }
    now += [0, 1250, 190, 2200][state.position];
    state.position++;
    state.phase = "speaking";
    send(ws, "state", {
      state: "interviewer_speaking",
      position: state.position,
    });
    turn(ws);
  }

  const server = Bun.serve<Connection>({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req, server) {
      const path = new URL(req.url).pathname;
      if (path === "/api/auth/sign-in/email" && req.method === "POST") {
        calls.signIns++;
        if (req.headers.get("origin") !== server.url.origin)
          return new Response(null, { status: 403 });
        return Response.json(
          { token: "unused-synthetic-token" },
          { headers: { "Set-Cookie": `${sessionCookie}; Path=/; HttpOnly` } },
        );
      }
      if (!headers(req, server.url.origin))
        return new Response(null, { status: 401 });
      if (path === "/wallet") {
        calls.walletReads++;
        return ok({ balance: initialBalance - 5 * calls.starts });
      }
      if (path === `/interview-setups/practice/${profile}`) {
        calls.setupReads++;
        return ok({
          ready: true,
          saved: true,
          avatar: { id: avatar },
          voice: { id: voice },
        });
      }
      if (path === "/interviews" && req.method === "POST") {
        const body = (await req.json()) as Record<string, unknown>;
        if (
          body.type !== "practice" ||
          body.role_profile_id !== profile ||
          body.avatar_id !== avatar ||
          body.voice_id !== voice ||
          !req.headers.has("idempotency-key")
        )
          return new Response(null, { status: 400 });
        calls.starts++;
        const id = crypto.randomUUID();
        current.add(id);
        return ok({ id, resumed: false }, 201);
      }
      const [, , id, mode] = path.split("/");
      if (
        mode === "live" &&
        current.has(id) &&
        req.headers.get("sec-websocket-protocol") === "rolecue.interview.v1"
      ) {
        const upgraded = server.upgrade(req, {
          headers: { "Sec-WebSocket-Protocol": "rolecue.interview.v1" },
          data: { id, seq: 0, position: 0, phase: "speaking", chunks: [] },
        });
        if (upgraded) return;
      }
      if (completed.has(id) && path === `/interviews/${id}`)
        return ok({ end_reason: "completed" });
      return new Response(null, { status: 404 });
    },
    websocket: {
      open(ws) {
        calls.connections++;
        send(ws, "session.sync", {
          session_id: ws.data.id,
          session_type: "practice",
          answered_count: 0,
          state: "interviewer_speaking",
          position: 0,
        });
        turn(ws);
      },
      message(ws, raw) {
        try {
          processMessage(ws, raw);
        } catch {
          ws.close(4000);
        }
      },
    },
  });
  return { server, clock, calls };
}

async function runFake(balance: number) {
  const parent = join(import.meta.dir, "n3-output");
  await mkdir(parent, { recursive: true });
  const scratch = await mkdtemp(join(parent, "test-"));
  const { server, clock, calls } = fakeRoleCue(balance);
  try {
    await writeFile(join(scratch, "silence.wav"), silenceWav());
    const logs: string[] = [];
    const result = await runFromEnv(
      {
        BASE_URL: server.url.origin,
        CONFIRM_TARGET: server.url.host,
        ACCOUNT_EMAIL: "candidate@example.test",
        ACCOUNT_PASSWORD: "synthetic-password-marker",
        ROLE_PROFILE_ID: profile,
        AVATAR_ID: avatar,
        VOICE_ID: voice,
        FIXTURE_DIR: scratch,
        OUT_DIR: scratch,
        TURNS: "3",
        MAX_SESSIONS: "2",
      },
      (line) => logs.push(line),
      clock,
    );
    const csv = await readFile(join(scratch, "n3-turns.csv"), "utf8");
    const summary = await readFile(join(scratch, "n3-summary.md"), "utf8");
    const output = [csv, summary, ...logs].join("\n");
    expect(
      [
        sessionCookie,
        answerMarker,
        audioMarker,
        "synthetic-password-marker",
        "unused-synthetic-token",
      ].some((text) => output.includes(text)),
    ).toBe(false);
    return { result, csv, summary, calls };
  } finally {
    server.stop(true);
    await rm(scratch, { recursive: true, force: true });
  }
}

test("drives two interviews through greeting, follow-up, unavailable audio and completion", async () => {
  const { result, calls, csv, summary } = await runFake(10);
  expect(result.failure).toBeUndefined();
  expect(calls).toEqual({
    signIns: 1,
    walletReads: 2,
    setupReads: 1,
    starts: 2,
    connections: 2,
    completions: 2,
  });
  expect(result.rows.map(({ latency, reason }) => [latency, reason])).toEqual([
    [1250, ""],
    [null, "unavailable"],
    [2200, ""],
    [null, "session_completed"],
    [1250, ""],
    [null, "unavailable"],
    [2200, "sample_limit_reached"],
    [null, "session_completed"],
  ]);
  expect(csv.trimEnd().split("\n")).toHaveLength(9);
  expect(csv).toMatch(/2026-01-01T00:00:\d{2}\.\d{3}Z/);
  expect(summary).toContain("Fixtures cycled");
  expect(summary).toContain("| All | 3 | 1250.000 | 2200.000 | 2200.000 |");
  expect(summary).toContain(
    "| follow_up | 2 | 1250.000 | 1250.000 | 1250.000 |",
  );
  expect(summary).toContain("| core | 1 | 2200.000 | 2200.000 | 2200.000 |");
  expect(summary).toContain("**FAIL (not enough turns)**");
});

test("checks the wallet before any setup read, session start or upgrade", async () => {
  const { result, calls, csv } = await runFake(9);
  expect(result.failure).toContain("9 coins available, 10 required");
  expect(calls).toEqual({
    signIns: 1,
    walletReads: 1,
    setupReads: 0,
    starts: 0,
    connections: 0,
    completions: 0,
  });
  expect(csv.trimEnd().split("\n")).toHaveLength(1);
});
