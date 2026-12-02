import { constants } from "node:fs";
import { access, readdir, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const LOCAL_APP = "http://localhost:3810";
const LOCAL_API = "http://localhost:8710";
const PROTOCOL = "rolecue.interview.v1";
const MIN_TURNS = 30;
const LIMIT_MS = 4000;
const SESSION_COINS = 5;
const MESSAGE_GAP_MS = 60; // Stay below the engine's 20 messages/s per-socket limit.
const FRAME_TIMEOUT_MS = 90_000;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
export const CHUNK_BYTES = 256 * 1024;

type Env = Readonly<Record<string, string | undefined>>;
type ObjectData = Record<string, unknown>;
type Kind = "core" | "follow_up";
type AudioStatus = "ready" | "unavailable" | "no_voice";

type Configuration = {
  app: URL;
  api: URL;
  email: string;
  password: string;
  profileId: string;
  avatarId?: string;
  voiceId?: string;
  fixtureDir: string;
  outDir: string;
  turns: number;
  maxSessions: number;
};

export type Clock = {
  timeOrigin: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

const realClock: Clock = {
  timeOrigin: performance.timeOrigin,
  now: () => performance.now(),
  sleep: (ms) => Bun.sleep(ms),
};

class HarnessError extends Error {}

function fail(message: string): never {
  throw new HarnessError(message);
}

function safeError(error: unknown): string {
  return error instanceof HarnessError
    ? error.message
    : "Unexpected harness error";
}

function required(env: Env, name: string): string {
  return env[name] || fail(`${name} is required`);
}

function origin(value: string, name: string): URL {
  const url = URL.parse(value);
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    fail(
      `${name} must be an HTTP(S) origin without credentials, path or query`,
    );
  }
  if (
    url.protocol !== "https:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  ) {
    fail(`${name} must use HTTPS outside loopback`);
  }
  return url;
}

function positiveInteger(env: Env, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1) {
    fail(`${name} must be a positive integer`);
  }
  return value;
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value)
  );
}

function readUuid(
  env: Env,
  name: string,
  optional = false,
): string | undefined {
  const value = env[name];
  if (optional && value === undefined) return undefined;
  if (!isUuid(value)) fail(`${name} must be a UUID`);
  return value.toLowerCase();
}

export function readConfig(
  env: Env,
  log: (message: string) => void,
): Configuration {
  const app = origin(env.BASE_URL ?? LOCAL_APP, "BASE_URL");
  const api = origin(
    env.API_BASE_URL ?? (app.origin === LOCAL_APP ? LOCAL_API : app.origin),
    "API_BASE_URL",
  );
  log(`N-3 target app: ${app.host}; API: ${api.host}`);
  if (env.CONFIRM_TARGET !== app.host)
    fail("CONFIRM_TARGET must exactly match the printed app host");
  if (app.host !== api.host && env.CONFIRM_API_TARGET !== api.host) {
    fail("CONFIRM_API_TARGET must exactly match the printed API host");
  }
  const maxSessions = positiveInteger(env, "MAX_SESSIONS", 5);
  if (!Number.isSafeInteger(maxSessions * SESSION_COINS))
    fail("MAX_SESSIONS exceeds the supported budget");
  return {
    app,
    api,
    maxSessions,
    email: required(env, "ACCOUNT_EMAIL"),
    password: required(env, "ACCOUNT_PASSWORD"),
    profileId: readUuid(env, "ROLE_PROFILE_ID")!,
    avatarId: readUuid(env, "AVATAR_ID", true),
    voiceId: readUuid(env, "VOICE_ID", true),
    fixtureDir: env.FIXTURE_DIR ?? join(import.meta.dir, "fixtures"),
    outDir: env.OUT_DIR ?? join(import.meta.dir, "n3-output"),
    turns: positiveInteger(env, "TURNS", MIN_TURNS),
  };
}

export type AudioChunk = {
  position: number;
  chunk: number;
  final: boolean;
  mime_type?: string;
  audio: string;
};

export function audioChunks(data: Buffer, position: number): AudioChunk[] {
  if (data.length === 0 || data.length > MAX_AUDIO_BYTES)
    fail("Answer audio exceeds the WebSocket audio limits");
  const count = Math.ceil(data.length / CHUNK_BYTES);
  return Array.from({ length: count }, (_, index) => ({
    position,
    chunk: index,
    final: index === count - 1,
    ...(index === 0 ? { mime_type: "audio/wav" } : {}),
    audio: data
      .subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES)
      .toString("base64"),
  }));
}

function validateWav(data: Buffer, name: string): void {
  const invalid = () =>
    fail(`Fixture ${name} must be mono 16 kHz 16-bit PCM WAV within 4 MiB`);
  if (
    data.length < 44 ||
    data.length > MAX_AUDIO_BYTES ||
    data.toString("ascii", 0, 4) !== "RIFF" ||
    data.toString("ascii", 8, 12) !== "WAVE" ||
    data.readUInt32LE(4) + 8 !== data.length
  )
    invalid();
  let pcmFormat = false;
  let hasSamples = false;
  let offset = 12;
  for (; offset + 8 <= data.length;) {
    const tag = data.toString("ascii", offset, offset + 4);
    const size = data.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > data.length) invalid();
    if (tag === "fmt ") {
      pcmFormat =
        size >= 16 &&
        data.readUInt16LE(start) === 1 &&
        data.readUInt16LE(start + 2) === 1 &&
        data.readUInt32LE(start + 4) === 16000 &&
        data.readUInt32LE(start + 8) === 32000 &&
        data.readUInt16LE(start + 12) === 2 &&
        data.readUInt16LE(start + 14) === 16;
    }
    if (tag === "data") hasSamples = size > 0 && size % 2 === 0;
    offset = start + size + (size % 2);
  }
  if (offset !== data.length || !pcmFormat || !hasSamples) invalid();
}

type Fixture = { name: string; data: Buffer };

async function loadFixtures(directory: string): Promise<Fixture[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() =>
    fail("Cannot read FIXTURE_DIR"),
  );
  const names = entries
    .filter((entry) => entry.isFile() && /\.wav$/i.test(entry.name))
    .map(({ name }) => name)
    .sort();
  if (names.length === 0) fail("FIXTURE_DIR has no WAV files");
  const fixtures: Fixture[] = [];
  for (const name of names) {
    if (!/^[a-z\d][a-z\d._-]*\.wav$/i.test(name))
      fail("Use letter- or digit-prefixed WAV names with no spaces");
    const file = Bun.file(join(directory, name));
    if (file.size > MAX_AUDIO_BYTES) fail(`Fixture ${name} exceeds 4 MiB`);
    const data = Buffer.from(
      await file.arrayBuffer().catch(() => fail(`Cannot read fixture ${name}`)),
    );
    validateWav(data, name);
    fixtures.push({ name, data });
  }
  return fixtures;
}

function object(value: unknown): ObjectData {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as ObjectData)
    : {};
}

function errorCode(value: unknown): string {
  return typeof value === "string" && /^[A-Z][A-Z\d_]{1,63}$/.test(value)
    ? value
    : "UNKNOWN_ERROR";
}

async function request(url: URL, init: RequestInit): Promise<Response> {
  return fetch(url, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => fail("HTTP request failed or timed out"));
}

async function signIn(config: Configuration): Promise<string> {
  const response = await request(
    new URL("/api/auth/sign-in/email", config.app),
    {
      method: "POST",
      headers: {
        Origin: config.app.origin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: config.email, password: config.password }),
    },
  );
  if (response.status === 429)
    fail(
      "Sign-in returned HTTP 429. Wait for the login bucket to reset before a new run.",
    );
  if (response.status !== 200) fail(`Sign-in failed (HTTP ${response.status})`);
  for (const line of response.headers.getSetCookie()) {
    const [pair, ...attrs] = line.split(";");
    if (!/^(?:__Secure-)?[\w-]+\.session_token=[^\s;]+$/.test(pair)) continue;
    const options = new Headers();
    for (const attr of attrs) {
      const [key, ...value] = attr.trim().split("=");
      options.set(key, value.join("="));
    }
    const domain = options.get("domain")?.toLowerCase().replace(/^\./, "");
    const matches = (host: string) =>
      domain
        ? host === domain || host.endsWith(`.${domain}`)
        : host === config.app.hostname;
    if (
      matches(config.app.hostname) &&
      matches(config.api.hostname) &&
      (!options.has("secure") || config.api.protocol === "https:") &&
      (!options.has("path") || options.get("path") === "/")
    )
      return pair;
  }
  return fail(
    "Sign-in did not issue a session cookie valid for the API origin",
  );
}

function apiClient(config: Configuration, cookie: string) {
  return async (
    path: string,
    method = "GET",
    body?: ObjectData,
  ): Promise<{ status: number; data: ObjectData }> => {
    const headers = new Headers({ Cookie: cookie, Origin: config.app.origin });
    if (body) {
      headers.set("Content-Type", "application/json");
      headers.set("Idempotency-Key", crypto.randomUUID());
    }
    const response = await request(new URL(path, config.api), {
      method,
      headers,
      body: body && JSON.stringify(body),
    });
    const output = object(await response.json().catch(() => null));
    if (!response.ok || output.success !== true) {
      fail(
        `${method} ${path} failed (HTTP ${response.status}, ${errorCode(object(output.error).code)})`,
      );
    }
    return { status: response.status, data: object(output.data) };
  };
}

export function requireBalance(balance: unknown, sessions: number): void {
  if (
    typeof balance !== "number" ||
    !Number.isSafeInteger(balance) ||
    balance < 0
  )
    fail("Wallet response has no valid balance");
  const cost = sessions * SESSION_COINS;
  if (balance < cost)
    fail(
      `Insufficient balance: ${balance} coins available, ${cost} required for up to ${sessions} practice session(s)`,
    );
}

type Frame = { type: string; replyTo: unknown; data: ObjectData; at: number };

class LiveSocket {
  private ws: WebSocket;
  private frames: Frame[] = [];
  private wake?: () => void;
  private problem?: HarnessError;
  private lastSend = -Infinity;
  private seq = 0;
  private stream?: string;

  constructor(
    config: Configuration,
    sessionId: string,
    cookie: string,
    private clock: Clock,
  ) {
    const url = new URL(`/interviews/${sessionId}/live`, config.api);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    this.ws = new WebSocket(url, {
      protocols: [PROTOCOL],
      headers: { Cookie: cookie, Origin: config.app.origin },
    });
    this.ws.addEventListener("message", (event) => {
      const at = this.clock.now();
      this.receive(event.data, at);
    });
    this.ws.addEventListener("error", () =>
      this.reject("WebSocket connection or transport failed"),
    );
    this.ws.addEventListener("close", (event) =>
      this.reject(`WebSocket closed (${event.code})`),
    );
  }

  private reject(message: string): void {
    this.problem ??= new HarnessError(message);
    this.wake?.();
  }

  private receive(raw: unknown, at: number): void {
    try {
      const value = object(typeof raw === "string" ? JSON.parse(raw) : null);
      if (
        this.ws.protocol !== PROTOCOL ||
        value.v !== 1 ||
        typeof value.type !== "string" ||
        typeof value.stream !== "string" ||
        !value.stream ||
        (this.stream && value.stream !== this.stream) ||
        value.seq !== this.seq + 1
      )
        fail("Unexpected WebSocket protocol, stream or message sequence");
      this.seq++;
      this.stream = value.stream;
      const data = object(value.data);
      // Keep only control fields. Never retain the transcript, text or audio payload in the queue.
      const audio = object(data.audio);
      const safeData = {
        position: data.position,
        state: data.state,
        session_id: data.session_id,
        session_type: data.session_type,
        answered_count: data.answered_count,
        kind: data.kind,
        duplicate: data.duplicate,
        code: data.code,
        audio_status: data.audio_status,
        hasAudio:
          typeof audio.data === "string" &&
          audio.data.length > 0 &&
          typeof audio.mime_type === "string" &&
          audio.mime_type.length > 0,
      };
      this.frames.push({
        type: value.type,
        replyTo: value.reply_to,
        data: safeData,
        at,
      });
      this.wake?.();
    } catch (error) {
      this.reject(
        error instanceof HarnessError
          ? error.message
          : "Invalid WebSocket frame",
      );
    }
  }

  async next(): Promise<Frame> {
    if (!this.frames.length && !this.problem) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(
          () => this.reject("Timed out waiting for a WebSocket message"),
          FRAME_TIMEOUT_MS,
        );
        this.wake = () => {
          clearTimeout(timer);
          this.wake = undefined;
          resolve();
        };
      });
    }
    const frame = this.frames.shift();
    if (!frame)
      throw this.problem ?? new HarnessError("No WebSocket message available");
    if (frame.type === "error")
      fail(`Live interview refused a command (${errorCode(frame.data.code)})`);
    return frame;
  }

  async expect(type: string): Promise<Frame> {
    const frame = await this.next();
    if (frame.type !== type) fail(`Expected ${type} from the live interview`);
    return frame;
  }

  async state(state: string, position: number): Promise<void> {
    const frame = await this.expect("state");
    if (frame.data.state !== state || frame.data.position !== position)
      fail(`Expected ${state} at position ${position}`);
  }

  async send(
    type: string,
    data: ObjectData,
    id = crypto.randomUUID(),
  ): Promise<number> {
    const frame = JSON.stringify({ v: 1, type, id, data });
    const wait = MESSAGE_GAP_MS - (this.clock.now() - this.lastSend);
    if (wait > 0) await this.clock.sleep(wait);
    if (this.problem) throw this.problem;
    if (this.ws.readyState !== WebSocket.OPEN)
      fail("WebSocket is unavailable while sending a command");
    this.ws.send(frame);
    this.lastSend = this.clock.now();
    // Bun exposes the queued byte count, so observe the first empty queue after the send.
    const deadline = this.lastSend + 10_000;
    while (this.ws.bufferedAmount > 0) {
      if (this.ws.readyState !== WebSocket.OPEN || this.clock.now() >= deadline)
        fail("WebSocket send queue did not drain");
      await this.clock.sleep(1);
    }
    return this.clock.now();
  }

  close(): void {
    this.ws.close();
  }
}

type Turn = {
  position: number;
  kind: Kind | "greeting";
  status: AudioStatus;
  hasAudio: boolean;
  at: number;
};

function readTurn(frame: Frame, position: number): Turn {
  const { kind, audio_status: status, hasAudio } = frame.data;
  if (
    frame.type !== "interviewer.turn" ||
    frame.data.position !== position ||
    (position === 0
      ? kind !== "greeting"
      : kind !== "core" && kind !== "follow_up") ||
    (status !== "ready" && status !== "unavailable" && status !== "no_voice")
  ) {
    return fail(`Unexpected interviewer turn at position ${position}`);
  }
  return {
    position,
    kind: kind as Turn["kind"],
    status,
    hasAudio: hasAudio === true,
    at: frame.at,
  };
}

async function nextTurnFrame(socket: LiveSocket): Promise<Frame> {
  let frame = await socket.next();
  while (frame.type === "state") frame = await socket.next();
  return frame;
}

export type Observation = {
  sessionId: string;
  position: number;
  answerKind: Kind;
  kind: Kind | null;
  t0: number;
  t1: number | null;
  latency: number | null;
  nextTurnAt: number | null;
  status: AudioStatus | "no_next_turn" | "interrupted";
  fixture: string;
  reason: string;
};

export function observe(
  sessionId: string,
  answer: { position: number; kind: Kind },
  fixture: string,
  t0: number,
  next: Turn | "interrupted" | null,
  limitReached = false,
): Observation {
  const status =
    next === "interrupted" ? "interrupted" : (next?.status ?? "no_next_turn");
  const nextTurn = next === "interrupted" ? null : next;
  const kind = nextTurn?.kind === "greeting" ? null : (nextTurn?.kind ?? null);
  const at = nextTurn?.at ?? null;
  const t1 = status === "ready" && nextTurn?.hasAudio ? at : null;
  const latency = t1 === null || t1 < t0 ? null : t1 - t0;
  let reason = "";
  if (status === "no_next_turn") reason = "session_completed";
  else if (status !== "ready") reason = status;
  else if (t1 === null) reason = "missing_audio_payload";
  else if (latency === null) reason = "timestamp_order";
  else if (limitReached) reason = "sample_limit_reached";
  return {
    sessionId,
    position: answer.position,
    answerKind: answer.kind,
    kind,
    t0,
    t1,
    latency,
    nextTurnAt: at,
    status,
    fixture,
    reason,
  };
}

async function playSession(
  config: Configuration,
  sessionId: string,
  cookie: string,
  clock: Clock,
  nextFixture: () => Fixture,
  add: (row: Observation) => void,
  limitReached: () => boolean,
): Promise<void> {
  const socket = new LiveSocket(config, sessionId, cookie, clock);
  try {
    const { data } = await socket.expect("session.sync");
    if (
      data.session_id !== sessionId ||
      data.session_type !== "practice" ||
      data.answered_count !== 0 ||
      data.state !== "interviewer_speaking" ||
      (data.position !== 0 && data.position !== 1)
    ) {
      fail("Live socket did not start a fresh practice interview");
    }
    let turn = readTurn(await socket.expect("interviewer.turn"), data.position);
    if (turn.kind === "greeting") {
      await socket.send("turn.played", { position: 0 });
      await socket.state("listening", 0);
      await socket.send("ready", {});
      turn = readTurn(await nextTurnFrame(socket), 1);
    }
    for (;;) {
      const { position, kind } = turn;
      if (kind === "greeting")
        fail("Unexpected greeting after the interview started");
      await socket.send("turn.played", { position });
      await socket.state("listening", position);
      const fixture = nextFixture();
      const id = crypto.randomUUID();
      let t0 = 0;
      for (const chunk of audioChunks(fixture.data, position))
        t0 = await socket.send("answer.audio", chunk, id);
      const answer = { position, kind };
      let next: Turn | null;
      try {
        await socket.state("processing", position);
        const accepted = await socket.expect("answer.accepted");
        if (
          accepted.replyTo !== id ||
          accepted.data.position !== position ||
          accepted.data.duplicate !== false
        ) {
          fail(`Unexpected acknowledgement for answer at position ${position}`);
        }
        const frame = await nextTurnFrame(socket);
        next =
          frame.type === "session.completed"
            ? null
            : readTurn(frame, position + 1);
      } catch (error) {
        add(observe(sessionId, answer, fixture.name, t0, "interrupted"));
        throw error;
      }
      add(observe(sessionId, answer, fixture.name, t0, next, limitReached()));
      if (!next) return;
      turn = next;
    }
  } finally {
    socket.close();
  }
}

export function nearestRank(
  values: readonly number[],
  percentile: number,
): number | null {
  if (percentile <= 0 || percentile > 1)
    fail("Percentile rank must be within (0, 1]");
  if (!values.length) return null;
  return [...values].sort((left, right) => left - right)[
    Math.ceil(values.length * percentile) - 1
  ];
}

export function verdict(
  samples: readonly number[],
  target: number,
  failure?: string,
): string {
  if (samples.length < Math.max(MIN_TURNS, target))
    return "FAIL (not enough turns)";
  if (failure) return "FAIL (run interrupted)";
  return nearestRank(samples, 0.95)! <= LIMIT_MS ? "PASS" : "FAIL";
}

function renderSummary(
  rows: Observation[],
  config: Configuration,
  sessions: number,
  fixtureCount: number,
  failure?: string,
): string {
  const included = rows.filter((row) => !row.reason).map((row) => row.latency!);
  const result = verdict(included, config.turns, failure);
  const grouped = new Map<string, number>();
  for (const row of rows)
    if (row.reason) grouped.set(row.reason, (grouped.get(row.reason) ?? 0) + 1);
  const ms = (value: number | null) =>
    value === null ? "—" : value.toFixed(3);
  const statRow = (name: string, samples: number[]) =>
    `| ${name} | ${samples.length} | ${ms(nearestRank(samples, 0.5))} | ${ms(nearestRank(samples, 0.95))} | ${ms(nearestRank(samples, 1))} |`;
  return [
    "# N-3 voice response time",
    "",
    `**${result}** — ${included.length} included turns against the ${LIMIT_MS} ms p95 threshold.`,
    "",
    `Sessions completed: ${sessions}/${config.maxSessions}. Answers logged: ${rows.length}. Excluded: ${rows.length - included.length}.`,
    `Sample target: ${config.turns} ready turns. The N-3 verdict requires at least ${MIN_TURNS} included turns.`,
    `Fixtures available: ${fixtureCount}. ${rows.length > fixtureCount ? "Fixtures cycled, so answer content repeated." : "No fixture cycles in the logged answers."}`,
    failure ? `Run stopped: ${failure}.` : "",
    "",
    "| Next turn kind | Count | p50 (ms) | p95 (ms) | Max (ms) |",
    "| --- | ---: | ---: | ---: | ---: |",
    statRow("All", included),
    ...(["core", "follow_up"] as const).map((kind) =>
      statRow(
        kind,
        rows
          .filter((row) => !row.reason && row.kind === kind)
          .map((row) => row.latency!),
      ),
    ),
    "",
    `Excluded by reason: ${[...grouped].map(([reason, count]) => `${reason}=${count}`).join(", ") || "none"}.`,
    "",
    "Percentiles use nearest rank: sort ascending and select the value at 1-based index ceil(p × n).",
    "The latency runs from the final answer chunk leaving the client send queue to receipt of the next complete audio-ready turn frame.",
    "",
  ].join("\n");
}

async function writeOutputs(
  rows: Observation[],
  config: Configuration,
  clock: Clock,
  summary: string,
): Promise<void> {
  const iso = (value: number | null) =>
    value === null ? "" : new Date(clock.timeOrigin + value).toISOString();
  const csv =
    [
      "session_id,position,answer_kind,kind,t0,t1,latency_ms,audio_status,fixture,included,excluded_reason,next_turn_at,next_turn_elapsed_ms",
      ...rows.map((row) =>
        [
          row.sessionId,
          row.position,
          row.answerKind,
          row.kind,
          iso(row.t0),
          iso(row.t1),
          row.latency?.toFixed(3),
          row.status,
          row.fixture,
          !row.reason,
          row.reason,
          iso(row.nextTurnAt),
          row.nextTurnAt === null ? null : (row.nextTurnAt - row.t0).toFixed(3),
        ].join(","),
      ),
    ].join("\n") + "\n";
  await writeFile(join(config.outDir, "n3-turns.csv"), csv, { mode: 0o600 });
  await writeFile(join(config.outDir, "n3-summary.md"), summary, {
    mode: 0o600,
  });
}

export async function runFromEnv(
  env: Env,
  log = console.log,
  clock = realClock,
) {
  const config = readConfig(env, log);
  const fixtures = await loadFixtures(config.fixtureDir);
  try {
    await mkdir(config.outDir, { recursive: true });
    await access(config.outDir, constants.W_OK);
  } catch {
    fail("OUT_DIR must be a writable directory");
  }
  const rows: Observation[] = [];
  let included = 0;
  let sessions = 0;
  let failure: string | undefined;
  try {
    const cookie = await signIn(config);
    const api = apiClient(config, cookie);
    const wallet = await api("/wallet");
    // The number of eligible turns is unknown until the run, so reserve the configured session ceiling.
    requireBalance(wallet.data.balance, config.maxSessions);
    const setup = await api(`/interview-setups/practice/${config.profileId}`);
    if (setup.data.ready !== true || setup.data.saved !== true)
      fail("Save a ready practice setup before starting N-3");
    if (
      (config.avatarId && object(setup.data.avatar).id !== config.avatarId) ||
      (config.voiceId && object(setup.data.voice).id !== config.voiceId)
    ) {
      fail("AVATAR_ID and VOICE_ID must match the saved practice setup");
    }
    log(
      `N-3 budget: up to ${config.maxSessions} sessions at ${SESSION_COINS} coins each`,
    );
    let fixtureIndex = 0;
    while (sessions < config.maxSessions && included < config.turns) {
      if (sessions > 0)
        requireBalance(
          (await api("/wallet")).data.balance,
          config.maxSessions - sessions,
        );
      const start = await api("/interviews", "POST", {
        type: "practice",
        role_profile_id: config.profileId,
        avatar_id: config.avatarId,
        voice_id: config.voiceId,
      });
      const id = start.data.id;
      if (!isUuid(id)) fail("Practice start did not identify its session");
      if (start.status !== 201 || start.data.resumed === true)
        fail(
          `Practice start returned an existing session (${id}); finish it before a repeat run`,
        );
      await playSession(
        config,
        id,
        cookie,
        clock,
        () => fixtures[fixtureIndex++ % fixtures.length],
        (row) => {
          rows.push(row);
          if (!row.reason) included++;
        },
        () => included >= config.turns,
      );
      const completed = await api(`/interviews/${id}`);
      if (completed.data.end_reason !== "completed")
        fail(`Session ${id} ended before all questions were answered`);
      sessions++;
    }
  } catch (error) {
    failure = safeError(error);
  }
  const summary = renderSummary(
    rows,
    config,
    sessions,
    fixtures.length,
    failure,
  );
  await writeOutputs(rows, config, clock, summary);
  const result = verdict(
    rows.filter((row) => !row.reason).map((row) => row.latency!),
    config.turns,
    failure,
  );
  log(
    `N-3: ${result}, ${included} included, ${rows.length - included} excluded, ${sessions} completed session(s)`,
  );
  if (failure) log(`N-3 stopped: ${failure}`);
  return { result, rows, sessions, failure };
}

if (import.meta.main) {
  try {
    const result = await runFromEnv(process.env);
    process.exitCode = result.failure ? 1 : result.result === "PASS" ? 0 : 2;
  } catch (error) {
    console.error(`N-3 stopped: ${safeError(error)}`);
    process.exitCode = 1;
  }
}
