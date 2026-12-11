# KAN-411 Thinking Time, Silence and Microphone Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Candidate can pause the answer timer, is reassured by the avatar after 15 s of silence, and sees microphone problems without losing the answer.

**Architecture:** Pause is a browser-only hold on the existing `MediaRecorder` wrapper. The silence timer runs in the browser from the existing voice activity meter and asks the server for the line with a `nudge` command, answered by `interviewer.nudge`, the same shape as `repeat`/`interviewer.repeat` (KAN-408).

**Tech Stack:** Go 1.27 (gorilla/websocket), Next.js/React, zod, vitest, Playwright.

**Spec:** [SPEC-KAN-411-thinking-time.md](SPEC-KAN-411-thinking-time.md)

## Global Constraints

- 15 000 ms of continuous silence; at most 3 nudges per question; "started speaking" = 1 000 ms of voice in total.
- Nudge lines are English only and copied verbatim from the spec; UI strings go in both `en` and `vi`.
- A nudge and a pause write nothing: no answer, no activity for the abandonment timeout, no coin, no slot.
- No database migration. No new dependency.
- The recording runs only when nothing holds it: not paused by the Candidate, no repeat, no nudge playing, microphone on.
- Commits only when the user asks.

## Review Focus

1. Repeat or a nudge ending while the Candidate has paused: the recording stays paused (Task 4).
2. The Candidate speaks while the nudge is still being prepared: the nudge is dropped and nothing is cut (Task 4).
3. The recruitment time runs out while paused: recording continues and Pause disappears (Task 4).
4. The socket drops while a nudge is requested or playing: no stuck hold (Task 3).
5. After a reload the server refuses a fourth nudge: the client stops asking for that question (Task 3).

---

### Task 1: Paused time is not part of the recording

**Files:** throwaway script in the session scratchpad only.

- [ ] **Step 1:** With the repo's Playwright Chromium and `--use-fake-device-for-media-stream`, record `audio/webm;codecs=opus`: 10 s, `pause()`, 240 s, `resume()`, 10 s, `stop()`.
- [ ] **Step 2:** Measure with `ffprobe -show_entries packet=pts_time` (last timestamp) and with the decoded sample count (`ffmpeg -i a.webm -f s16le -ac 1 -ar 16000 -`, bytes / 32000).

Expected: both about 20 s. If either is about 260 s, stop: the pause design needs `stop`/restart parts instead, and the user decides.

### Task 2: Server `nudge` command

**Files:**
- Create: `api/internal/features/interview/domain/nudge.go`
- Modify: `api/internal/features/interview/runtime/{protocol.go,hub.go,engine.go}`, `docs/interview-ws-protocol.md`
- Test: `api/internal/features/interview/runtime/nudge_test.go`

**Interfaces — produces:**
- `domain.MaxNudges = 3`, `domain.NudgeLine(attempt, n int) string` (attempt from 1; `n` rotates inside the group)
- `TypeNudge = "nudge"` with `Nudge{Position int32 \`json:"position"\`}`
- `TypeInterviewerNudge = "interviewer.nudge"` with `InterviewerNudge{InterviewerTurn; Attempt int \`json:"attempt"\`}`: `position`, `question_number`, `kind`, `question_count` of the open question, `text` = the line
- `sessionStream.nudges map[int32]int` (per position) and `sessionStream.nudgeTurns [domain.MaxNudges]int` (rotation), both under `turn`

- [ ] **Step 1: Failing tests** in `nudge_test.go`, using `newHarness`, `listen`, `draft`, `recorded` as `repeat_test.go` does:
  - `TestNudgeSpeaksALineAndChangesNothing`: three nudges on position 1 give `attempt` 1, 2, 3, each `text` the first line of its group, `audio_status` ready, cues friendly + listen; then `answers+appends+completes == 0` and `deliverCalls == 1`; a typed answer is still accepted.
  - `TestNudgeRotatesLinesAcrossQuestions`: attempt 1 on question 2 says the second line of group 1.
  - `TestFourthNudgeIsRefused` also after `reconnect()`: `CodeInvalidState`.
  - `TestNudgeIsRefusedOutsideAnOpenAnswer`: greeting, while `interviewer_speaking`, wrong position, open draft → `CodeInvalidState`; unknown data and missing id → `CodeProtocolError`; same id twice → duplicate `ack`.
  - `TestNudgeWithoutSpeechIsText`: failing synthesizer → `audio_status` unavailable, `text` set, no cues.
- [ ] **Step 2:** `cd api && go test ./internal/features/interview/runtime/ -run Nudge` → FAIL (undefined).
- [ ] **Step 3:** Implement. `(*conn).nudge(ctx, id string, asked Nudge)` follows `repeat`: lock `stream.turn`; refuse unless `current` is a core or follow-up question at that position, `state == StateListening`, `draft == nil` and the count is below 3; speak a copy of the question whose `Text` is the line through `performTurn(ctx, delivery, "", domain.ReactionNeutral)`; replace the cues of ready audio with friendly + listen. Add `TypeNudge` to the command switch.
- [ ] **Step 4:** Same command → PASS. Then `make -C api fmt-check vet test`.
- [ ] **Step 5:** Protocol doc: `interviewer.nudge` under §4, `nudge` under §5, one sentence in §6 that a pause is not activity.

### Task 3: Client protocol and session

**Files:**
- Modify: `frontend/src/features/interview/transport/{protocol.ts,scripted-transport.ts}`, `session/interview-session.ts`
- Test: `frontend/tests/unit/features/interview/session/interview-session.test.ts`

**Interfaces — produces:**
- Message `interviewer.nudge`: `interviewerTurnSchema.extend({ attempt: z.number().int().min(1).max(3) })`
- Command `{ id; type: "nudge"; data: { position: number } }`
- `view.nudge: "idle" | "requested" | "playing"`, `view.nudgeLine: { position: number; attempt: number; text: string } | null`
- `session.nudge(): boolean`, `session.cancelNudge(): void` (drops a nudge that is still `requested`)

- [ ] **Step 1: Failing tests** (`describe("silence nudge")`):
  - asks once in listening and sends `{ position: 1 }`; refused while not listening, with a draft, during a repeat, sending, or while one is already out.
  - `interviewer.nudge` with audio: `nudge` is `playing`, `playback.play` gets the line, `view.turn.text` and the transcript are unchanged, no `turn.played` is added when it ends.
  - without audio: `nudgeLine` set, `nudge` idle, `play` not called.
  - `cancelNudge()` then the late answer plays nothing.
  - answering, `repeatQuestion()`, `stopSpeaking()`, a dropped socket and a new turn each leave `nudge` idle.
  - an `error` for the nudge id leaves `nudge` idle, sets no `issue`, and `nudge()` returns false for that position.
  - after `attempt: 3`, `nudge()` returns false.
- [ ] **Step 2:** `cd frontend && bun run test interview-session` → FAIL.
- [ ] **Step 3:** Implement beside the repeat code; `cancelRepeat` and nudge reset live in one "silence the extra speech" helper. The scripted transport answers `nudge` with the first line, attempt 1.
- [ ] **Step 4:** PASS.

### Task 4: Silence timer, pause and the room

**Files:**
- Create: `frontend/src/features/interview/answer/use-silence-nudge.ts`
- Modify: `components/{room-answer.tsx,room-speech-controls.tsx}`, `lib/i18n/messages/{en,vi}/candidate.json`
- Test: `tests/unit/features/interview/answer/use-silence-nudge.test.ts`, `components/interview-room.test.tsx`

**Interfaces:**
- Consumes: Task 3's `view.nudge`, `view.nudgeLine`, `session.nudge`, `session.cancelNudge`
- Produces: `useSilenceNudge({ counting, voice, onSilence }): { spoken: boolean }`, constants `SILENCE_NUDGE_MS = 15_000`, `SPOKEN_VOICE_MS = 1_000`

- [ ] **Step 1: Failing hook tests** with fake timers: fires at 15 000 ms and not at 14 999; a 400 ms sound restarts the count; 1 000 ms of voice in total sets `spoken` and it never fires again; `counting: false` restarts from zero; does nothing while `counting` is false.
- [ ] **Step 2:** `bun run test use-silence-nudge` → FAIL. Implement: one effect on `[counting, voice, spoken]`; voice time accumulates in a ref. → PASS.
- [ ] **Step 3: Failing room tests** (a fake `AudioContext` whose analyser returns a settable amplitude, next to `installMediaFakes`):
  - Pause timer stops the countdown for 60 s of fake time; "I'm ready" continues from the same value; Done while paused still sends.
  - Paused, then Repeat and Stop: still paused.
  - Mute while recording: countdown frozen, "Your microphone is off. The timer is paused."; unmute continues.
  - Recruitment deadline passes while paused: recording runs, no Pause timer button.
  - 15 s silent: one `nudge` sent; the line shows as caption, the question stays; the third line shows the microphone hint.
  - No `nudge` while paused, typing, muted, after 1 s of voice, or after the deadline.
  - Voice while a nudge is `requested`: it is cancelled.
- [ ] **Step 4:** Implement in `AnswerTurn`:
  - `held = paused || repeating || view.nudge === "playing" || !micReady`; one effect pauses or resumes the recorder from it (replaces the repeat-only effect). `paused` clears when the recording ends and at the deadline.
  - `counting = listening && recorded.status === "recording" && micReady && mic.activity !== "unavailable" && !typing && !draft && !repeating && view.nudge === "idle" && !timeUp && view.connection === "connected" && !view.sending`.
  - Pause button beside the timer: `answer.pause` "Pause timer" / `answer.resume` "I'm ready"; notices `answer.paused` "Timer paused. Take your time.", `answer.micOff`, `answer.micHint` "Check that the right microphone is selected in Audio settings and not muted, or type your answer."
  - Caption while `view.nudgeLine.position === view.position && !spoken`.
  - `RoomSpeechControls` shows Stop while `view.nudge === "playing"`.
- [ ] **Step 5:** `bun run lint && bun run typecheck && bun run test` → PASS.

### Task 5: End to end and wrap up

**Files:**
- Modify: `frontend/tests/e2e/fixtures/live-interview.ts`, `tests/e2e/candidate-interview-live.spec.ts`

- [ ] **Step 1:** The mock server answers `nudge` with `interviewer.nudge`. New test: pause (countdown unchanged after 2 s), resume, mute (notice), unmute, wait 16 s silent → caption visible.
- [ ] **Step 2:** `bun run build && bun run test:e2e candidate-interview` → PASS.
- [ ] **Step 3:** Real stack check (real microphone and speakers, nudge not picked up in the answer, long pause accepted). Needs Azure speech: ask the user before spending quota.
- [ ] **Step 4:** Report; ask whether to commit, open the PR and run a reviewer.
