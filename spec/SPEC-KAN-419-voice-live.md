# KAN-419 · Interrupt the interviewer by voice (Azure Voice Live)

**Status:** implemented 2026-12-15 (real-stack check pending), option A (Azure Voice Live, kept narrow), D1–D7 as proposed. Plan:
[PLAN-KAN-419-voice-live.md](PLAN-KAN-419-voice-live.md).
[Jira KAN-419](https://sp26-sep490.atlassian.net/browse/KAN-419). Part of the
[interview realism spec](SPEC-KAN-388-interview-realism.md) (Azure Voice Live). Builds on
[KAN-414 Clarify](SPEC-KAN-414-clarify-question.md) and [KAN-408 Repeat](SPEC-KAN-408-repeat-question.md).
Evidence: [KAN-417 benchmark](../docs/benchmarks/voice/2026-12-14-japaneast-01/report.md) and its
[handoff](../docs/benchmarks/voice/HANDOFF-KAN-418-419.md). Contract: [WebSocket protocol](../docs/interview-ws-protocol.md).

## Intent

In a real interview a Candidate who does not follow a question cuts in: "Sorry, do you mean the database or the
cache?" The interviewer stops and answers. Today the Candidate has to wait for the question to end and press
**Repeat** or **Clarify**. This ticket lets the Candidate say it: while the interviewer is speaking, a voice
interruption stops the speech and the interviewer answers the ask.

What already exists and is reused: the `repeat` command (KAN-408), the `clarify` command, its model rephrasing,
its leak guards and its caps (KAN-414). What is new: hearing the interruption, stopping the audio at the right
moment, and giving the clarification the Candidate's own words.

**Voice Live is only the ear.** It detects the start and end of speech and transcribes the interruption. It
never speaks, never writes a reply and never decides anything: RoleCue picks the reply through the existing
`repeat` / `clarify` path, keeps the open question, the stored answers and the deadline. This follows the
benchmark: Voice Live detects speech in a median 254 ms (Speech SDK 1278 ms), but its turn-taking closed 7 of 21
answers early and 3 of 6 distractors triggered it, so it must not own turns, and its visemes end 0.31 s early,
so the avatar keeps today's speech and lip-sync.

```
interviewer speaking  ██████████████▏ duck  ▏ stop ▏             ▏ reply (clarify / repeat)
Candidate                           ▏"sorry, do you mean the cache?"▏
Voice Live                     speech.started      speech.stopped ─► transcript
browser                        duck volume  ─► pause after 600 ms ─► classify ─► command
```

## Scope

| In | Out |
|---|---|
| Practice sessions | Recruitment (unchanged: buttons only) |
| While the interviewer speaks a core question or a follow-up, including its repeat and clarification | The greeting, transitions, nudges, the closing line, reverse questions |
| Interruption → repeat or clarify with the Candidate's words | Interrupting the Candidate, Voice Live as the answer transcriber (Fast Transcription stays, KAN-389) |
| Chrome (the demo browser) | Other browsers: feature hidden, buttons as today |
| Voice Live as a listener | Voice Live speech, voice or visemes |

## Behaviour

**When the mic listens.** Only while interviewer audio of an open core question or follow-up is playing (a
turn, a repeat or a clarification), in a practice session, with the feature on (Admin) and the Candidate's
toggle on. Outside that window nothing is sent to Voice Live. While the Candidate answers (`listening`) the mic
goes to the answer recorder only, as today.

**What the browser does with the events.**

| Event | Browser action |
|---|---|
| `speech.started` | Duck the interviewer audio to 20 % volume. Start a 600 ms timer. |
| `speech.stopped` before 600 ms | Restore the volume, nothing else (a cough, "yeah", a knock). |
| Speech still going at 600 ms | Pause the interviewer audio (the avatar goes idle, listening pose). |
| `transcript` | Classify it (below). |
| No transcript 3 s after `speech.stopped` | Resume the paused audio where it stopped, restore volume. |

**Classifying the transcript** (in the browser, plain rules, unit tested):

1. **Echo.** At least 3 words and 60 % or more of them appear in order in the text being played: it is the
   interviewer's own voice through the speakers. Ignore, resume.
2. **Filler.** Fewer than 2 words outside a fixed filler list (`yeah`, `yes`, `ok`, `okay`, `uh`, `um`, `mm`,
   `right`, `sure`, `sorry`, `hmm`): ignore, resume.
3. **Repeat.** Matches a fixed phrase list (`repeat`, `say that again`, `say it again`, `pardon`, `come again`,
   `didn't catch`, `didn't hear`, `one more time`): stop the audio, send `repeat`.
4. **Otherwise:** stop the audio, send `clarify` with `ask` set to the transcript.

The paused audio is never resumed after a command is sent: the reply replaces it (one audio source at a time).
The reply finishes like a button-triggered one today.

**Clarify with an ask (server, practice).** `clarify` gains an optional `ask`. With an `ask`, the model also
gets `untrusted_candidate_ask` and is told to answer the Candidate's ask about the question, under the same
rules: explain what is asked, at most 45 words, no hint of the answer, no requirement added or dropped. It
returns `{"text": "…"}`, or `{"off_topic": true}` when the ask is not about the question (an early answer, small
talk, a request for the answer). Off topic is spoken as `mode: original` with a new fixed line, "Let me finish
the question first.", then the question word for word. The KAN-414 guards after the call are unchanged, the
caps count a voice ask like a button press, and past a cap the KAN-414 rule applies (last rephrasing or the
question again). Recruitment ignores `ask` and keeps the approved text, so no model text reaches a recruitment
Candidate.

**Candidate toggle.** "Interrupt by voice" in the room's speech controls, practice only, shown when the
feature is available. A short hint: "Use headphones so the interviewer's voice is not picked up." The buttons
stay; voice is an extra way in.

## Protocol

**Main socket (`rolecue.interview.v1`):** one change, `clarify` data `{ "position": 4, "ask": "…" }`. `ask` is
optional, 1 to 300 characters after trimming, practice only (ignored in recruitment). `session.sync` gains
`voice_interrupt` (true when the session is practice, the Admin setting is on and Voice Live is configured), so the
room knows whether to offer the toggle. No other message changes; binary frames stay a protocol error there.

**New listen socket.** Audio never goes through the main socket, so the engine and its protocol stay as they
are.

```
GET {NEXT_PUBLIC_API_BASE_URL}/interviews/{id}/listen
Sec-WebSocket-Protocol: rolecue.listen.v1
```

- Same checks as the main socket before the upgrade (auth, Origin, Candidate, owner) plus: the session is a
  practice session, still open, and the feature is on; otherwise 403 or 404. One listen socket per session, a
  newer one takes over (`4001`).
- Client → server: binary frames of 16 kHz mono PCM16, 20 to 100 ms each; text frames
  `{"type":"start","position":4}` and `{"type":"stop"}` around each interviewer speech.
- Server → client: `{"type":"speech.started"}`, `{"type":"speech.stopped"}`,
  `{"type":"transcript","text":"…"}`, `{"type":"unavailable","reason":"quota|service|limit"}`.
- The API opens one Voice Live session on the first `start` and keeps it for the socket's life (setup is 0.3
  to 2 s, too slow per turn). Audio outside `start`/`stop` is dropped. A dropped Voice Live connection is
  reopened once; a second failure sends `unavailable` and the browser hides the toggle for the session.
- Limits: 64 KiB per frame, audio sent at most 15 minutes per session (`unavailable` `limit` after that),
  closed with the main session.

**Voice Live session** (from the benchmark's working configuration, `arm_voicelive.go`):
`input_audio_sampling_rate` 16000, `input_audio_transcription` `azure-speech` `en`, `turn_detection`
`azure_semantic_vad` with `silence_duration_ms` 500, `remove_filler_words` true, `languages` `["en"]`,
`create_response` false, modalities text only, no voice, no animation. Endpoint from `AZURE_FOUNDRY_ENDPOINT`'s
host: `wss://<host>/voice-live/realtime?api-version=2026-04-10&model=gpt-4o-mini`, key `AZURE_FOUNDRY_API_KEY`.
The key never reaches the browser.

## What is stored

Nothing new about the Candidate. Interruption audio and transcripts are never stored or logged (as for answers,
§9 of the protocol). The `ask` lives only for the one clarify call. Usage is recorded in the AI cost ledger as
`interview_listen` (audio seconds, Voice Live), next to `interview_clarify`. One Admin setting:
`voice_interrupt_enabled`, default off, so production does not change until it is turned on.

## Where the code goes

| Part | Place |
|---|---|
| Voice Live client (dial, session.update, event reading) | `api/internal/pkg/voicelive`, adapted from `voicebench/arm_voicelive.go` |
| Listen socket handler and relay | `api/internal/features/interview/listen` |
| `ask` on `clarify`, prompt and `off_topic` | `runtime/clarify.go`, `service/clarify.go`, `provider/clarify.go`, `domain/clarify.go` |
| Admin setting | `admin/businesssettings` |
| Browser: PCM capture from the existing mic stream, listen transport, barge-in controller and rules | `frontend/src/features/interview/audio/` |
| Duck, pause, resume | `playback/interviewer-playback.ts` |
| Wiring to `repeat` / `clarifyQuestion(ask)` | `session/interview-session.ts` |
| Toggle and hint | `components/room-speech-controls.tsx` |

PCM capture: an `AudioContext({ sampleRate: 16000 })` fed by the mic stream the room already holds (the
browser resamples with a proper filter; the benchmark's box filter cost 9 WER points), with
`echoCancellation: true` on that stream.

## Edge cases

- **Speakers, no headphones.** Browser echo cancellation plus the echo rule. If the echo still triggers in the
  real-mic check, the toggle defaults to off (decision D4).
- **Cough, "yeah", knock.** Under 600 ms: duck and restore. Longer with no words or only fillers: resume.
- **Ask while a repeat or clarification is pending.** The existing rule: one reply to the newest id.
- **Reconnect.** The main socket drops: playback stops (as today), the listen socket closes, a pending ask is
  abandoned (KAN-414). After `session.sync` the turn plays again and listening restarts with it.
- **Time limit.** Unchanged: a clarify of the open question is allowed after the deadline, the clock is never
  touched. When the session ends the listen socket closes.
- **Voice Live down or over quota.** `unavailable`: the toggle hides, the buttons work, the session goes on.
- **The Candidate starts answering during the question.** The model returns `off_topic`: "Let me finish the
  question first." and the question again; then they answer as usual.

## Test plan

- Go: listen handler checks (recruitment refused, other owner, feature off, closed session); relay against the
  benchmark's fake Voice Live server (events forwarded, audio outside start/stop dropped, reopen once, the
  15-minute limit, no text in logs); `clarify` with `ask` (validation, recruitment ignores it, `off_topic` →
  original line, caps, guards, prompt never carries the reference answer or rubric).
- Frontend unit: barge-in controller with a fake clock (duck, 600 ms pause, resume after 3 s, no resume after a
  command) and the classification rules (echo, filler, repeat, ask).
- Real stack, Chrome, practice, **needs quota approval**: with headphones and with speakers, each DoD case once:
  a real ask, a repeat request, a cough, "yeah", the interviewer's echo, an early answer, a reconnect during an
  ask, a time-limited session.

## Success criteria

- Duck within 500 ms of the start of speech (median, measured in the browser in the real-stack check).
- Cough, "yeah" and echo cause no command in the real-stack check (with headphones; with speakers decides D4).
- After an interruption the old audio never plays again; the reply is a `repeat` or a `clarify`, the state, the
  open question, the stored answers and the deadline are unchanged.
- Feature off, recruitment, or another browser: the room behaves exactly as on main.

## Out of scope

Recruitment voice interruption, barge-in during the Candidate's answer, Voice Live speech or visemes for the
avatar, streaming the answer transcript, browsers other than Chrome, Vietnamese speech.

## Decisions (approved 2026-12-15)

| | Question | Proposal |
|---|---|---|
| D1 | Listen only while the interviewer speaks, never during the answer? | Yes |
| D2 | Voice Live as listener only, reply from RoleCue's clarify / repeat (no Voice Live voice or visemes)? | Yes |
| D3 | Practice only for V1? | Yes, the DoD says practice first |
| D4 | Candidate toggle default | On, with the headphones hint; off if echo triggers in the real-mic check |
| D5 | A separate listen socket rather than binary frames on the main socket? | Yes, the engine protocol stays untouched |
| D6 | An ask that is not about the question | "Let me finish the question first." then the question again |
| D7 | Thresholds: duck 20 %, pause at 600 ms, resume after 3 s, 15 min audio per session | As written, tuned in the real-mic check |
