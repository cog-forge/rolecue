# PLAN · KAN-419 Interrupt the interviewer by voice (Azure Voice Live)

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** in a practice session, a Candidate who speaks while the interviewer reads a question stops the speech
and gets a `repeat` or a `clarify` that answers their words.

**Architecture:** the browser streams 16 kHz PCM, only while interviewer audio plays, to a new listen socket. The
API relays it to Azure Voice Live as a listener and sends back speech start/stop and the transcript. The
browser ducks/pauses the audio, classifies the transcript with fixed rules and sends the existing `repeat`, or
`clarify` with a new `ask` field, on the main socket. The engine, its states and storage do not change.

**Tech stack:** Go (gin, gorilla/websocket, sqlc, golang-migrate, eino), Next.js/React, vitest, Web Audio.

**Spec:** [SPEC-KAN-419-voice-live.md](SPEC-KAN-419-voice-live.md), decisions D1–D7 approved as proposed
(2026-12-15). Evidence: [KAN-417 handoff](../docs/benchmarks/voice/HANDOFF-KAN-418-419.md).

Test first, one commit per task. Commits as namdang-fdp, without Claude trailers. Order: data, server
reply path, Voice Live client, relay, browser pieces, wiring, docs, real-stack check.

## Global constraints

- Practice only. Recruitment: the listen socket is refused, `ask` is ignored, no model text reaches a recruitment Candidate.
- Mic audio reaches Voice Live only between `start` and `stop`, i.e. while interviewer audio of an open core question or follow-up (turn, repeat, clarification) plays.
- Voice Live session: `input_audio_sampling_rate` 16000, `input_audio_transcription` `{model: azure-speech, language: en}`, `turn_detection` `{type: azure_semantic_vad, silence_duration_ms: 500, remove_filler_words: true, languages: ["en"], create_response: false}`, `modalities: ["text"]`, no voice, no animation.
- Endpoint `wss://<host of AZURE_FOUNDRY_ENDPOINT>/voice-live/realtime?api-version=2026-04-10&model=gpt-4o-mini`, header `api-key: AZURE_FOUNDRY_API_KEY`. The key never reaches the browser.
- Thresholds: duck to 0.2 volume on speech start, pause after 600 ms of continued speech, resume 3 s after speech stop without a transcript, at most 15 minutes of audio per session, 64 KiB per listen frame.
- `ask`: optional, 1 to 300 characters after trimming. Off topic line: "Let me finish the question first."
- Never store or log interruption audio, transcripts or `ask`.
- Admin setting `voice_interrupt_enabled`, default false. Migration number **088** (main ends at 084; 085-087 are taken by the open data-utilization branch).
- UI copy in English and Vietnamese i18n files; code, comments, commits in English.

## Review focus

1. **Interviewer echo through speakers transcribed as an ask.** Expected: ignored, the audio resumes. Covered by the echo rule tests in T7 and the speakers run in T10.
2. **A command sent while the paused audio later resumes.** Expected: once a command is sent, the paused audio never plays again (the 3 s resume timer is cleared). Test in T7.
3. **Listen socket left open after the main socket drops or the session ends.** Expected: the browser stops it with the main socket; the server closes it when the session is no longer open. Tests in T5 and T8.
4. **A second tab opens a listen socket.** Expected: the older one is closed with 4001, one Voice Live session per interview. Test in T5.
5. **Voice Live refuses (quota, auth) mid-session.** Expected: one reopen, then `unavailable`, toggle hidden, buttons and the interview unaffected. Tests in T4/T5 (fake server) and T8.

---

### T1 · Admin setting `voice_interrupt_enabled` (migration 088)

**Files:** create `api/migrations/000088_voice_interrupt.up.sql`, `.down.sql`; modify
`admin/businesssettings/repository/query/business_settings.sql` (+ `sqlc generate`), `repository.go`,
`pkg/bizsettings/settings.go`, `handler/admin_business_settings_handler.go`,
`frontend/src/features/admin/business-settings/schemas/business-settings-schema.ts`,
`components/business-settings-form.tsx`, `lib/i18n/messages/{en,vi}/admin.json`.

**Produces:** `bizsettings.Values.VoiceInterrupt bool` (`json:"voice_interrupt_enabled"`), default `false`.

Follow `adaptive_interview` (migration 063, KAN-392) end to end: column `boolean NOT NULL DEFAULT false` on
`business_settings`, read/write in the queries, the field in `Values`, `Defaults` false, the PATCH field
`*bool`, the form switch labelled "Voice interruption (practice)" with help "Candidates can interrupt the
interviewer by voice. Uses Azure Voice Live."

- [ ] Failing tests: settings repository round-trips `voice_interrupt_enabled` (integration, existing settings test file); handler PATCH `{"voice_interrupt_enabled": true}` saves it; frontend schema accepts the boolean.
- [ ] Implement; `make -C api migrate-up`, `migrate-down`, `migrate-up` on this lane's DB.
- [ ] `cd api && go test ./internal/features/admin/businesssettings/... ./internal/handler/... ./internal/pkg/bizsettings/...` and `cd frontend && npx vitest run src/features/admin/business-settings` pass.
- [ ] Commit `feat(admin): voice interruption setting (KAN-419)`.

### T2 · Clarify with an ask: domain and model call

**Files:** modify `interview/domain/clarify.go`, `interview/provider/clarify.go`, `pkg/ai/tasks.go`,
`interview/service/clarify.go` (interface only); tests `domain/clarify_test.go`, `provider/clarify_test.go`.

**Produces:**
- `domain.ClarifyInput.Ask string` (empty = button press).
- `domain.Rephrase struct { Text string; OffTopic bool }`.
- `service.Clarifier.Clarify(ctx, domain.ClarifyInput) (domain.Rephrase, error)` (was `string`); `TaskAdapter.Clarify` follows.
- `domain.ClarifyOffTopic ClarifyReason = "off_topic"`; `ClarifyLead` returns "Let me finish the question first." for it.
- `domain.MaxClarifyAskRunes = 300`.

Provider: `clarifyState` gains `untrusted_candidate_ask` (`omitempty`, cleaned, truncated to 300). The
instruction gets one paragraph: when `untrusted_candidate_ask` is present, answer what the Candidate asked about
the question under the same rules; if it is not about the question (an early answer, small talk, a request for
the answer or a hint) return `{"off_topic":true}`. Decoding accepts exactly `{"text":"…"}` or
`{"off_topic":true}`; `off_topic` skips `ValidateRephrase`. An off-topic reply is a successful attempt, so the
route does not fall back to the next provider.

- [ ] Failing tests: `TestClarifyLeadOffTopic`; provider `TestClarifyStateCarriesAsk` (ask present, truncated at 300 runes, absent when empty); `TestDecodeRephraseOffTopic` (`{"off_topic":true}` → `Rephrase{OffTopic:true}`, `{"off_topic":true,"text":"x"}` rejected); `TestClarifyPromptNeverCarriesGuardMaterial` still passes with an ask.
- [ ] Implement; update the existing fakes for the new return type.
- [ ] `cd api && go test ./internal/features/interview/... ./internal/pkg/ai/...` passes.
- [ ] Commit `feat(interview): clarify can answer the Candidate's own ask (KAN-419)`.

### T3 · Clarify with an ask: service, socket and `session.sync`

**Files:** modify `interview/service/clarify.go`, `runtime/protocol.go`, `runtime/clarify.go`,
`runtime/engine.go`, `runtime/session.go` (or wherever `SessionSync` is filled); tests `service/clarify_test.go`,
`runtime/clarify_test.go`.

**Consumes:** T1 `Values.VoiceInterrupt`, T2 types.
**Produces:**
- Protocol `Clarify{Position int32; Ask string \`json:"ask,omitempty"\`}`; an `ask` that is empty after trimming or over 300 characters is `PROTOCOL_ERROR`.
- `runtime.Clarifier.Clarify(ctx, candidateID, role, id, question, ask string)`; `service.Service.Clarify` the same.
- `SessionSync.VoiceInterrupt bool \`json:"voice_interrupt"\`` = practice && `Values.VoiceInterrupt` && listen relay configured (engine option `WithVoiceInterrupt(bool)` set from config at wiring).

Service: recruitment ignores `ask`. Practice under the caps passes `Ask` to the model; past a cap the KAN-414
replay rule applies (the ask is not sent). `Rephrase.OffTopic` → `Clarification{Mode: Original, Reason:
ClarifyOffTopic}`, nothing stored, not counted. Runtime: unchanged join rule (one reply to the newest id; the
pending ask is the first one).

- [ ] Failing tests: service `TestClarifyAskPractice` (ask reaches the fake clarifier, text stored), `TestClarifyAskRecruitmentIgnored`, `TestClarifyAskOffTopic` (original + off-topic lead, `AppendRephrase` not called), `TestClarifyAskPastCap` (replay, model not called); runtime `TestClarifyAskValidation` (301 chars, blank → PROTOCOL_ERROR), `TestSessionSyncVoiceInterrupt` (practice+on → true; recruitment or off → false).
- [ ] Implement.
- [ ] `cd api && go test ./internal/features/interview/...` passes.
- [ ] Commit `feat(interview): voice asks on clarify and the voice_interrupt flag (KAN-419)`.

### T4 · Voice Live listener client

**Files:** create `api/internal/pkg/voicelive/client.go`, `client_test.go`.

**Produces:**
```go
type Config struct{ Endpoint, APIKey, Model, APIVersion string } // Endpoint = AZURE_FOUNDRY_ENDPOINT as configured
type EventKind string // "speech_started" | "speech_stopped" | "transcript" | "error"
type Event struct{ Kind EventKind; Text, Reason string } // Reason: "quota" | "auth" | "service"
func Dial(ctx context.Context, cfg Config) (*Session, error) // connects, sends session.update, waits session.updated (15 s)
func (s *Session) Append(pcm []byte) error                   // input_audio_buffer.append, base64
func (s *Session) Events() <-chan Event                       // closed when the connection ends
func (s *Session) Close() error
func URL(cfg Config) (string, error)                          // wss URL from the endpoint's host
```
Adapt dialing, `session.update`, the read loop and `classifyVLError` from `voicebench/arm_voicelive.go` with the
session values of the global constraints. Map `input_audio_buffer.speech_started|speech_stopped` and
`conversation.item.input_audio_transcription.completed` (`transcript`); ignore other events. `voicebench` keeps
its own copy.

- [ ] Failing tests with an `httptest` fake (pattern of `fakeVoiceLive` in `voicebench/arm_voicelive_test.go`): `TestURLFromFoundryEndpoint` (a `…/openai/v1/responses` endpoint → `wss://<host>/voice-live/realtime?api-version=2026-04-10&model=gpt-4o-mini`); `TestDialSendsListenerSession` (asserts `create_response:false`, `modalities:["text"]`, no `voice`, no `animation`, `api-key` header); `TestEventsMapped`; `TestErrorClassified` (rate-limit code → `Reason:"quota"`).
- [ ] Implement.
- [ ] `cd api && go test -race ./internal/pkg/voicelive/...` passes.
- [ ] Commit `feat(voicelive): listener client for Azure Voice Live (KAN-419)`.

### T5 · Listen socket and relay

**Files:** create `api/internal/handler/interview_listen_handler.go`, `interview_listen_handler_test.go`;
modify `router/router.go` (`interviews.GET("/:id/listen", …)`), the handler wiring in `internal/provider`.

**Consumes:** T1 setting, T4 client, the session read the live handler uses for its checks.
**Produces:** `GET /interviews/:id/listen`, subprotocol `rolecue.listen.v1`. Text frames
`{"type":"start","position":n}`, `{"type":"stop"}`; binary frames PCM. Server text frames
`{"type":"speech.started"}`, `{"type":"speech.stopped"}`, `{"type":"transcript","text":"…"}`,
`{"type":"unavailable","reason":"quota|service|limit"}`.

Reuse the live handler's pre-upgrade checks (auth, Origin, Candidate, owner) and add: practice, open, setting on,
Foundry configured; otherwise 403 (404 for not found/other owner). A per-interview registry closes the older
socket with 4001. Dial Voice Live on the first `start`, keep it; drop audio outside `start`/`stop`; reopen once
on a dropped Voice Live connection, then `unavailable`. Count audio bytes (32 000 per second): past 15 minutes
send `unavailable` `limit` and stop forwarding. Read limit 64 KiB. Re-check the session every 30 s and close
with 1000 once it is no longer open. Ledger: one `aiusage.Start(ctx, "azure_voice_live", "gpt-4o-mini",
<region>)` per Voice Live connection under `aiusage.WithTask(…, "interview_listen")` and
`WithInterview`, finished on close with `aiusage.Duration(aiusage.AudioSeconds, sent)`. No transcript in logs.

- [ ] Failing tests (fake Voice Live, `httptest` API): `TestListenRefusesRecruitment`, `TestListenRefusesWhenSettingOff`, `TestListenOtherOwner404`, `TestListenRelaysEvents`, `TestListenDropsAudioOutsideStartStop`, `TestListenTakeover4001`, `TestListenReopensOnceThenUnavailable`, `TestListenAudioLimit` (limit lowered through an unexported field), `TestListenClosesWhenSessionEnds`, `TestListenRecordsAudioSeconds`.
- [ ] Implement.
- [ ] `cd api && go test -race ./internal/handler/ -run Listen` and `make -C api lint` pass.
- [ ] Commit `feat(interview): listen socket relaying to Voice Live (KAN-419)`.

### T6 · Browser: PCM capture and listen transport

**Files:** create `frontend/src/features/interview/audio/pcm-capture.ts`, `listen-transport.ts` and their
`*.test.ts`.

**Produces:**
```ts
export function floatTo16BitPcm(input: Float32Array): Int16Array; // clamps to [-1, 1]
export function createPcmCapture(stream: MediaStream, onChunk: (pcm: ArrayBuffer) => void): { stop(): void };
export type ListenEvent =
  | { type: "speech.started" } | { type: "speech.stopped" }
  | { type: "transcript"; text: string } | { type: "unavailable"; reason: string };
export function createListenTransport(url: string, onEvent: (e: ListenEvent) => void, makeSocket?: (url: string) => WebSocket):
  { start(position: number): void; stop(): void; sendPcm(pcm: ArrayBuffer): void; close(): void };
```
`createPcmCapture`: `new AudioContext({ sampleRate: 16000 })`, `MediaStreamAudioSourceNode` from the borrowed
room stream (never stop its tracks), an `AudioWorklet` loaded from a Blob URL that posts 100 ms frames (1600
samples). The transport sends PCM only between `start` and `stop`, never queues while closed, ignores unknown
server types.

- [ ] Failing tests: `floatTo16BitPcm` (0 → 0, 1 → 32767, -1 → -32768, 2 → 32767); transport with a fake socket: `start` sends the JSON, PCM before `start` or after `stop` is not sent, events parsed, unknown type ignored, subprotocol `rolecue.listen.v1`.
- [ ] Implement.
- [ ] `cd frontend && npx vitest run src/features/interview/audio` passes.
- [ ] Commit `feat(interview): PCM capture and listen transport (KAN-419)`.

### T7 · Browser: barge-in rules and controller; playback duck, pause, resume

**Files:** create `frontend/src/features/interview/audio/barge-in.ts`, `barge-in.test.ts`; modify
`playback/interviewer-playback.ts` (+ its test).

**Produces:**
```ts
export type Interruption = "echo" | "filler" | "repeat" | "ask";
export function classifyInterruption(transcript: string, playingText: string): Interruption;
export function createBargeIn(deps: {
  playback: { duck(level: number): void; pause(): void; resume(): void; stop(): void };
  onRepeat(): void; onAsk(text: string): void; playingText(): string;
  setTimeout?: typeof setTimeout; clearTimeout?: typeof clearTimeout;
}): { handle(e: ListenEvent): void; reset(): void };
// playback additions, same generation guard as play()/stop():
duck(level: number): void; pause(): void; resume(): void;
```
Rules, in this order (words = lowercase, punctuation stripped):
1. `echo`: at least 3 words and ≥ 60 % of them form an in-order subsequence of `playingText`'s words.
2. `filler`: fewer than 2 words outside `yeah yes ok okay uh um mm right sure sorry hmm`.
3. `repeat`: contains `repeat`, `say that again`, `say it again`, `pardon`, `come again`, `didn't catch`, `didn't hear`, `one more time`.
4. `ask` otherwise.

Controller: `speech.started` → `duck(0.2)`, 600 ms timer → `pause()`; `speech.stopped` before it → cancel,
`duck(1)`; after `speech.stopped` a 3 s timer → `resume()` + `duck(1)`; `transcript` → classify: echo/filler
→ resume + `duck(1)`; repeat → `stop()`, `onRepeat()`; ask → `stop()`, `onAsk(text)`; after a command all
timers are cleared and nothing resumes. `unavailable` is handled by the caller.

- [ ] Failing tests: the four rules (an echo of the playing question, "yeah okay", "sorry, could you say that again", "do you mean the cache layer" → `ask`, "um so I think" → `ask` (3 non-filler words)); controller with fake timers: short sound restores volume, 600 ms pauses, 3 s resumes, a command after a pause never resumes, `reset()` clears timers; playback: `pause`/`resume` keep the position, `duck` sets `volume`, a new `play()` resets volume to 1.
- [ ] Implement.
- [ ] `cd frontend && npx vitest run src/features/interview/audio src/features/interview/playback` passes.
- [ ] Commit `feat(interview): barge-in rules and playback ducking (KAN-419)`.

### T8 · Wiring in the session and the room

**Files:** modify `transport/protocol.ts`, `session/interview-session.ts` (+ test),
`components/room-speech-controls.tsx` (+ test), `lib/i18n/messages/{en,vi}/interview.json` (the room's
namespace).

**Consumes:** T3 `voice_interrupt`, `clarify.ask`; T6; T7.
**Produces:** `InterviewSessionView.voiceInterrupt: "off" | "available" | "unavailable"`,
`clarifyQuestion(ask?: string)`, `setVoiceInterrupt(on: boolean)` (Candidate toggle, default on when
available, kept in `localStorage` key `rolecue.voiceInterrupt`).

Listening runs when: `voice_interrupt` true, toggle on, Chrome with `AudioWorklet`, mic stream present, and
playback of a `core`/`follow_up` turn or its repeat/clarify starts; `stop` when that playback ends, stops or
is replaced. The listen socket opens with the room's main socket and closes with it (reconnect, leave, end).
`onAsk` → `clarifyQuestion(text)`, `onRepeat` → the existing repeat method; both still go through their
existing guards (a refused command resumes nothing and leaves the buttons). `unavailable` →
`voiceInterrupt: "unavailable"` for the session. Toggle "Interrupt by voice" / "Ngắt lời bằng giọng nói" with the
headphones hint, shown only when available.

- [ ] Failing tests: session — `voice_interrupt:false` never opens the listen transport; a core turn's playback sends `start`, its end sends `stop`; greeting/closing/nudge never start; an ask transcript sends `clarify` with `ask`; a repeat transcript sends `repeat`; main socket drop closes the listen transport; `unavailable` hides the toggle; room — toggle hidden in recruitment and when off.
- [ ] Implement.
- [ ] `cd frontend && npm run typecheck && npm run lint && npx vitest run src/features/interview` passes.
- [ ] Commit `feat(interview): interrupt the interviewer by voice in the room (KAN-419)`.

### T9 · Docs

**Files:** `docs/interview-ws-protocol.md` (`clarify.ask`, `session.sync.voice_interrupt`, new section "Listen
socket (KAN-419)"), spec status → implemented, `spec/SPEC-KAN-388-interview-realism.md` Voice Live row,
`.env.example` comment that Voice Live uses the Foundry endpoint and key.

- [ ] Write; `npx prettier --check` on the changed docs passes.
- [ ] Commit `docs(interview): voice interruption and the listen socket (KAN-419)`.

### T10 · Real-stack check (needs the user's quota approval before running)

- [ ] Lane stack with this branch, `AZURE_FOUNDRY_*` from the main `.env`, setting on, Chrome, practice session.
- [ ] With headphones, each once: a real ask, "could you repeat that", a cough, "yeah", an early answer, a reconnect during an ask, a time-limited session. Record duck latency (browser log) and outcome.
- [ ] With laptop speakers: the question plays without a false command over 3 questions; if not, set the toggle default off (D4) in T8's code and note it.
- [ ] Evidence in the PR description; Jira KAN-419 comment.

## Self-review notes

Spec coverage: scope/behaviour → T3, T7, T8; protocol → T3, T5; Voice Live session → T4; stored/ledger/setting
→ T1, T5; edge cases → T5, T7, T8, T10; success criteria → T10. Added beyond the spec text:
`session.sync.voice_interrupt` (the room needs to know) and the `Clarifier` return type change (off-topic must
not trigger provider fallback); the spec is updated with both.
