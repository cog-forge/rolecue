# Review and Confirm the Spoken Answer (KAN-389) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A spoken answer becomes a draft the Candidate confirms, records again or adds to, before it is stored and scored.

**Architecture:** One row per interview in `answer_drafts`. The engine saves each transcription there and sends `answer.draft`; `answer.confirm` turns the row into a `conversation_turns` row. The service's one end path stores the draft on a time limit and drops it otherwise.

**Tech Stack:** Go + gorilla/websocket + sqlc + Postgres (`api/internal/features/interview`), Next.js + React, zod, next-intl, Vitest, Playwright.

**Spec:** `spec/SPEC-KAN-389-confirm-answer.md`

## Global Constraints

- Branch `feature/KAN-389-confirm-answer`, based on `main` at `50cea433`. Migration number is `000046`.
- Extra recordings per question: default `2`, env `INTERVIEW_ANSWER_RETAKE_LIMIT`, range 0 to 5, shared by replace and append.
- Whole answer: at most 3 minutes of speech (plus the existing 5 s grace) and 8000 characters.
- A failed recording keeps the draft and does not count. No extra coin, slot or question count.
- Only confirmed text reaches `conversation_turns`. No audio or replaced text is stored. Never log a transcript.
- Practice and recruitment, core and follow-up questions alike. Typed answers store at once, as today.
- UI copy goes in both `en` and `vi` message files. Interview speech is English.
- Use `/usr/bin/git`. Every commit runs with `GIT_AUTHOR_NAME` / `GIT_COMMITTER_NAME` = `namdang-fdp` and both emails = `172965731+namdang-fdp@users.noreply.github.com` on the same command line. **No** `Co-Authored-By` or "Generated with" lines.
- Read `frontend/AGENTS.md` before touching `frontend/`.
- Integration tests run against a disposable Postgres, never the shared one.
- Do not run tests tagged `ai_live`, `llm_smoke`, `tts`, `stt` or `storage`, and do not turn on real Azure speech, without asking the user first.

## Review Focus

1. A recording resent after a reconnect or an API restart: it is applied once, an appended part never appears twice. Task 3.
2. The recruitment time runs out while the Candidate records again: that recording is stored once, with no review. Task 3.
3. The time-limit job and a confirm race: one stored turn, the later one gets `INTERVIEW_COMPLETED`. Task 1.
4. A confirm for an old recording number (second tab, double click): `DRAFT_OUT_OF_DATE` or a duplicate, never a second answer. Task 3.
5. Transcription fails on a retake: the old draft stays confirmable and the microphone does not start by itself over it. Tasks 3 and 5.

---

### Task 1: Draft rules, table and repository

**Files:**
- Create: `api/migrations/000046_answer_drafts.up.sql`, `api/migrations/000046_answer_drafts.down.sql`
- Create: `api/internal/features/interview/domain/draft.go`, `domain/draft_test.go`
- Modify: `domain/live.go` (`Delivery`), `repository/query/interview.sql`, `repository/repository.go`, generated `repository/*.sql.go`
- Modify: `service/validation.go` (use `domain.MaxAnswerLength`)
- Test: `api/internal/features/interview/tests/draft_integration_test.go` (`//go:build integration`)

**Interfaces — Produces:**

```go
// domain
const MaxAnswerLength = 8000
type AnswerDraft struct {
	Position    int32
	Kind        TurnKind
	Question    string
	AskedAt     time.Time
	Transcript  string
	Audio       time.Duration
	Take        int32 // 1 for the first recording
	RetakesLeft int32 // set by the service, not stored
}
type Take struct {
	Text   string
	Audio  time.Duration
	Append bool
	Base   int32 // the draft's Take this recording builds on; 0 without a draft
}
var ErrDraftOutOfDate = errors.New("the answer draft changed")
var ErrRetakeLimit = errors.New("no more recordings for this question")
func NextDraft(stored *AnswerDraft, question AskedQuestion, take Take, retakeLimit int32) (AnswerDraft, error)
func RetakesLeft(take, retakeLimit int32) int32
// Delivery gains: Draft *AnswerDraft

// repository
func (r *Repository) SaveDraft(ctx context.Context, candidateID, id uuid.UUID, question domain.AskedQuestion, take domain.Take, retakeLimit int32) (domain.AnswerDraft, error)
func (r *Repository) ConfirmDraft(ctx context.Context, candidateID, id uuid.UUID, position, take int32) (domain.Session, error)
func (r *Repository) DeleteStaleDrafts(ctx context.Context, before time.Time) (int64, error)
```

- [ ] **Step 1: Write the failing domain tests**

`TestNextDraft` as a table, with `retakeLimit` 2 and a core question at position 1:

| stored | take | want |
|---|---|---|
| nil | `{Text:"a", Audio:2s, Base:0}` | take 1, `"a"`, 2s, question fields copied |
| nil | `Base:1` | `ErrDraftOutOfDate` |
| take 1 `"a"` 2s | replace `"b"` 3s, base 1 | take 2, `"b"`, 3s |
| take 1 `"a"` 2s | append `"b"` 3s, base 1 | take 2, `"a b"`, 5s |
| take 1 | base 0 | `ErrDraftOutOfDate` |
| take 3 | base 3 | `ErrRetakeLimit` |
| draft of position 2, or of the other kind | base 0 | take 1, new text |
| take 1 with 7999 characters | append `"bb"` | `apperror` code `VALIDATION_ERROR` |

Plus `RetakesLeft(1,2)==2`, `RetakesLeft(3,2)==0`, `RetakesLeft(4,2)==0`, `RetakesLeft(1,0)==0`.

- [ ] **Step 2: Run and see them fail**

Run: `cd api && go test ./internal/features/interview/domain/ -run 'TestNextDraft|TestRetakesLeft'`
Expected: build failure, `undefined: NextDraft`.

- [ ] **Step 3: Implement `domain/draft.go`** and move the 8000 limit to `domain.MaxAnswerLength`. Run Step 2 again: PASS.

- [ ] **Step 4: Write the migration**

```sql
BEGIN;
CREATE TABLE public.answer_drafts (
    interview_id uuid PRIMARY KEY REFERENCES public.interviews (id) ON DELETE CASCADE,
    position integer NOT NULL CHECK (position >= 1),
    kind text NOT NULL CHECK (kind IN ('core', 'follow_up')),
    question text NOT NULL,
    asked_at timestamptz NOT NULL,
    transcript text NOT NULL,
    audio_ms bigint NOT NULL DEFAULT 0 CHECK (audio_ms >= 0),
    take integer NOT NULL CHECK (take >= 1),
    updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
COMMIT;
```

Down: `DROP TABLE public.answer_drafts;` in a transaction.

- [ ] **Step 5: Write the failing integration tests**

Use `openPool`, `newSeed`, `lifecycleService` and `s.timedRecruitment` as in `time_limit_integration_test.go`; deliver the first question, then drive `repository.NewRepository(pool)` directly.

- `TestDraftIsSavedReplacedAndConfirmed`: save, save again with `Base:1`; `Deliver` returns `Draft` with take 2; `ConfirmDraft(…,1,2)` stores one turn with the second text and the draft row is gone; the same confirm again returns no error and still one turn.
- `TestConfirmRefusesAStaleDraft`: after take 2, `ConfirmDraft(…,1,1)` is `ErrDraftOutOfDate`, no turn.
- `TestEndForTimeLimitStoresTheDraft`: `End{Cause: domain.EndTimeLimit}` gives one turn with the draft text, `end_reason` from `domain.ReasonFor`; a following `ConfirmDraft` is `ErrInterviewCompleted`, still one turn.
- `TestEndForLeaveDropsTheDraft`: `End{Cause: domain.EndByCandidate}` gives no turn and no draft row.
- `TestFollowUpDraftIsDeliveredAgain`: answer core 1, save a draft for a follow-up at position 2; `Deliver` returns that follow-up text, `Kind` `follow_up`, `QuestionNumber` 1, and core question 2 still has `asked_at IS NULL`.
- `TestDraftCountsAsActivity`: with `started_at` and `asked_at` moved back an hour, a fresh draft keeps the session out of `ListAbandoned`.
- `TestTypedAnswerAndStaleCleanup`: `AppendTurn` removes the draft; `DeleteStaleDrafts(now)` removes a draft whose `updated_at` is old.

- [ ] **Step 6: Run and see them fail**

Run: `make -C api test-integration`
Expected: build failure, `SaveDraft` undefined.

- [ ] **Step 7: Implement queries and repository**

- Queries: `GetAnswerDraft`, `UpsertAnswerDraft`, `DeleteAnswerDraft`, `DeleteStaleAnswerDrafts :execrows`. Add `max(d.updated_at)` to the `GREATEST` of both `InterviewLastActivity` and `ListAbandonedInterviews`. Regenerate with `make -C api sqlc`; the diff must stay inside this feature.
- `SaveDraft`: under `lockSession`; refuses a completed session, a closed window, and a position other than `len(turns)+1` (`ErrTurnConflict`); then `NextDraft` and upsert.
- `ConfirmDraft`: through `appendAnswer`. Position already stored: no-op. No draft, another position or another take: `ErrDraftOutOfDate`. Else insert the turn straight from the draft row (its question and `asked_at`).
- `insertTurn` deletes the draft, so every stored answer drops it.
- `End`, before `ReasonFor`: with `EndTimeLimit` and a draft at `len(turns)+1`, insert it; in every other ending delete the draft.
- `deliver`: attach `Delivery.Draft` when its position is `len(turns)+1`. For a follow-up draft, return its question and mark no core question as asked.

- [ ] **Step 8: Run** `make -C api test-integration` and `make -C api vet test`: PASS.

- [ ] **Step 9: Commit** `feat(interview): store a draft of the spoken answer`

---

### Task 2: Service and configuration

**Files:**
- Modify: `service/service.go`, `config/config.go`, `configs/config.yaml`, `provider/interview.go`
- Modify (fakes): `service/service_test.go`, `runtime/followup_test.go`
- Test: `service/draft_test.go`, `config` test next to the follow-up limit's

**Interfaces — Consumes:** Task 1. **Produces:**

```go
// service.Settings gains: RetakeLimit int32 (0: review and confirm only)
// Repository interface gains the three methods of Task 1
func (s *Service) SaveDraft(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, question domain.AskedQuestion, take domain.Take) (domain.AnswerDraft, error)
func (s *Service) ConfirmDraft(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, position, take int32) (domain.Session, error)
// config.InterviewConfig gains: AnswerRetakeLimit int `mapstructure:"answer_retake_limit"`
```

- [ ] **Step 1: Write the failing tests**

- `TestSaveDraftNormalisesAndReportsRetakesLeft`: text `"  hi​  "` is saved as `"hi"`; with `RetakeLimit: 2` the draft says `RetakesLeft == 2`; empty text is `VALIDATION_ERROR`; a non-candidate role is `FORBIDDEN`.
- `TestConfirmDraftEndsATimedOutSession`: recruitment past its deadline: the answer is stored, then the session is completed with `timed_out`.
- `TestDeliverSetsRetakesLeft`: a delivery with a take 2 draft and limit 2 has `RetakesLeft == 1`.
- `TestAbandonIdleRemovesStaleDrafts`: the repository gets `DeleteStaleDrafts(now-24h)`, also with the abandonment timeout at 0.
- Config: default 2; `INTERVIEW_ANSWER_RETAKE_LIMIT=6` and `-1` fail validation.

- [ ] **Step 2: Run** `cd api && go test ./internal/features/interview/service/ ./internal/config/`: FAIL, undefined.

- [ ] **Step 3: Implement.** `ConfirmDraft` follows `AppendTurn` (log without the text, `endAfterAnswerIfTimeUp`, `presentSession`). Add the fakes' methods; the in-memory repository in `followup_test.go` applies `domain.NextDraft`.

- [ ] **Step 4: Run** `make -C api vet test`: PASS.

- [ ] **Step 5: Commit** `feat(interview): add draft and confirm to the interview service`

---

### Task 3: Engine and protocol

**Files:**
- Modify: `runtime/protocol.go`, `runtime/engine.go`, `docs/interview-ws-protocol.md`
- Modify (tests that expect `answer.accepted` after audio): `runtime/engine_test.go`, `runtime/usage_test.go`, `runtime/fakes_test.go`, `tests/live_integration_test.go`
- Test: `runtime/draft_test.go`

**Interfaces — Consumes:** Task 2. **Produces (wire):**

```go
TypeAnswerDraft = "answer.draft"; TypeAnswerConfirm = "answer.confirm"
CodeDraftOutOfDate = "DRAFT_OUT_OF_DATE"; CodeRetakeLimit = "RETAKE_LIMIT_REACHED"
// AnswerAudio gains, read on chunk 0: Mode string `json:"mode,omitempty"` ("replace" default, "append"),
// BaseTake int32 `json:"base_take,omitempty"`
type AnswerConfirm struct { Position int32 `json:"position"`; Take int32 `json:"take"` }
type AnswerDraft struct {
	Position    int32  `json:"position"`
	Transcript  string `json:"transcript"`
	Take        int32  `json:"take"`
	RetakesLeft int32  `json:"retakes_left"`
	DurationMs  int64  `json:"duration_ms"`
}
// Sessions interface gains SaveDraft and ConfirmDraft with the Task 2 signatures.
```

Test helpers in `fakes_test.go`: `func (c *client) draft(id string) AnswerDraft` reads `state(processing)`, `answer.draft` (reply_to `id`) and `state(listening)`; `func (c *client) confirm(id string, position, take int32) AnswerAccepted` sends the command and reads `state(processing)` and `answer.accepted`.

- [ ] **Step 1: Write the failing tests** in `runtime/draft_test.go`

- `TestSpokenAnswerIsStoredOnlyOnConfirm`: after the draft, `counts()` shows 0 answers; confirm stores the transcript, `answer.accepted` carries it, then `transitioning` and the next turn.
- `TestRecordAgainAndAddMore`: replace then append give takes 2 and 3, `retakes_left` 1 then 0, text `"second third"`; a fourth recording is `RETAKE_LIMIT_REACHED` and calls no transcriber; take 3 still confirms.
- `TestResentRecordingIsAppliedOnce`: an append resent with the same `base_take` and a new id gets the current `answer.draft`, no transcriber call, text unchanged; the same id gets `ack`.
- `TestFailedRetakeKeepsTheDraft`: transcriber returns `ErrNoSpeech`, then a duration pushing the total past 3 min 5 s: `STT_NO_SPEECH`, `ANSWER_TOO_LONG`, state `listening`, take 1 confirms, `retakes_left` was untouched.
- `TestConfirmGuards`: wrong take: `DRAFT_OUT_OF_DATE` then `answer.draft`; no draft: `INVALID_STATE`; confirm twice: `answer.accepted` with `duplicate: true`, one answer.
- `TestTypedAnswerDropsTheDraft`: `answer.text` during review stores the typed text.
- `TestDraftReturnsAfterReconnect`: drop the socket; the new one gets `session.sync`, `interviewer.turn`, then `answer.draft` without `reply_to`; with the greeting on and a fresh hub it gets no greeting. Over the real service, a follow-up with a draft returns with the same text.
- `TestRecordingAfterTheDeadlineIsStoredWithoutReview` (with `timedRepository`): a draft exists, the deadline passes, the next recording yields `answer.accepted`, `session.completed` `timed_out`, one turn.

- [ ] **Step 2: Run** `cd api && go test ./internal/features/interview/runtime/`: FAIL.

- [ ] **Step 3: Implement**

- `conn.draft *domain.AnswerDraft`, set by `apply` from `Delivery.Draft`, cleared after a stored answer. No greeting while a draft exists. `syncAndDeliver` sends `answer.draft` after the turn.
- Chunk 0, after `answerAllowed`: unknown `mode` is a protocol error. `base_take` below the draft's take: remember the id, send the draft with `reply_to`, buffer nothing. Above it: `DRAFT_OUT_OF_DATE` and resend. Equal with `RetakesLeft == 0`: `RETAKE_LIMIT_REACHED`.
- `transcribe` returns the `Transcript`. For audio, `processAnswer` checks the appended total against `MaxAnswerDuration+answerDurationGrace`, calls `SaveDraft`, sends the draft and listens again. If `timeRanOut`, it confirms at once instead. `ErrDraftOutOfDate` and `ErrRetakeLimit` map to the two codes through `errors.Is`.
- `answer.confirm`: `answerAllowed`, then take check, then `ConfirmDraft` under `stream.turn`, then the existing accepted-and-advance path (share it with the typed answer).

- [ ] **Step 4: Update the old audio tests** to read the draft and confirm. Run `make -C api fmt-check vet test build`: PASS. Run `make -C api test-integration`: PASS.

- [ ] **Step 5: Update `docs/interview-ws-protocol.md`**: §2 idempotency (`base_take`, take), §3 flow, §3.1 and §3.2 (draft on endings and time limit), new §4 `answer.draft`, §5 `answer.confirm` and the two new `answer.audio` fields, the two error codes, §8 reconnect, §10 the env var.

- [ ] **Step 6: Commit** `feat(interview): review and confirm the answer over the live socket`

---

### Task 4: Room protocol and session

**Files:**
- Modify: `frontend/src/features/interview/transport/protocol.ts`, `answer/answer-audio.ts`, `session/interview-session.ts`
- Test: `frontend/tests/unit/features/interview/session/interview-session.test.ts`, `answer/answer-audio.test.ts`

**Interfaces — Consumes:** Task 3 wire. **Produces:**

```ts
// InterviewSessionView
draft: { position: number; transcript: string; take: number; retakesLeft: number; durationMs: number } | null;
// InterviewSession
submitAudio(audio: RecordedAnswer, mode?: "replace" | "append"): boolean; // default "replace"
confirmDraft(): boolean;
// answer-audio
answerAudioMessages(id: string, position: number, answer: RecordedAnswer, take: { mode: "replace" | "append"; base_take: number }): ClientMessage[];
```

- [ ] **Step 1: Write the failing tests**

- chunk 0 carries `mode` and `base_take`, later chunks do not.
- `answer.draft` replying to the pending recording: `view.draft` set, `sending` false, no candidate entry in `transcript`.
- `confirmDraft()` sends `{type:"answer.confirm", data:{position, take}}`; `answer.accepted` clears the draft and adds the entry.
- `submitAudio(audio, "append")` with a take 1 draft sends `base_take: 1`.
- Draft kept through a disconnect; `interviewer.turn` clears it and the following `answer.draft` restores it.
- `DRAFT_OUT_OF_DATE` and `RETAKE_LIMIT_REACHED` end `sending` and set `issue`; `INTERNAL_ERROR` on a confirm leaves `canResend`.
- `confirmDraft()` is false with no draft, while sending, and while leaving.

- [ ] **Step 2: Run** `cd frontend && bun run test tests/unit/features/interview`: FAIL.

- [ ] **Step 3: Implement.** zod schema `answer.draft`; client types for `answer.confirm`, `mode`, `base_take`. A `"confirm"` pending kind reuses the resend path. Add both codes to `answerAgainCodes`. `interviewer.turn`, `answer.accepted`, `session.completed` and `leave` clear `draft`.

- [ ] **Step 4: Run** `bun run test tests/unit/features/interview && bun run typecheck`: PASS.

- [ ] **Step 5: Commit** `feat(interview): hold the answer draft in the room session`

---

### Task 5: Review panel in the room

**Files:**
- Create: `frontend/src/features/interview/components/room-draft.tsx`
- Modify: `answer/answer-recorder.ts`, `components/room-answer.tsx`, `components/recording-disclosure.tsx`, `src/lib/i18n/messages/{en,vi}/candidate.json`
- Test: `tests/unit/features/interview/answer/answer-recorder.test.ts`, new `components/room-draft.test.tsx`

**Interfaces — Consumes:** Task 4. **Produces:**

```ts
// answer-recorder
start(stream: MediaStream, options?: { maxMs?: number }): boolean; // default MAX_ANSWER_DURATION_MS
// room-draft
RoomDraft(props: { transcript: string; retakesLeft: number; canAddMore: boolean; disabled: boolean;
  onConfirm(): void; onReplace(): void; onAppend(): void })
```

Copy (`candidate.interviewRoom`):

| key | en | vi |
|---|---|---|
| `draft.title` | What we heard | Hệ thống nghe được |
| `draft.confirm` | Confirm answer | Xác nhận câu trả lời |
| `draft.replace` | Record again | Thu lại |
| `draft.append` | Add more | Bổ sung |
| `draft.left` | {count, plural, =0 {No recordings left} one {# recording left} other {# recordings left}} | {count, plural, =0 {Đã hết lượt thu} other {Còn # lượt thu}} |
| `issue.RETAKE_LIMIT_REACHED` | No recordings left. Confirm your answer or type it. | Đã hết lượt thu. Hãy xác nhận hoặc gõ câu trả lời. |
| `issue.DRAFT_OUT_OF_DATE` | Your answer changed. Check it and confirm again. | Câu trả lời đã thay đổi. Hãy xem lại rồi xác nhận. |
| `recording.disclosure.retakes` | The video keeps everything, including answers you record again. | Video giữ lại toàn bộ, kể cả những câu bạn thu lại. |

- [ ] **Step 1: Write the failing tests**

- Recorder: with `maxMs: 10_000` it stops with reason `time-limit` at 10 s; pause time does not count.
- Panel: shows the transcript and all three buttons; at `retakesLeft: 0` only Confirm is enabled; `canAddMore: false` disables Add more.
- Room: with a draft the microphone does not start by itself, also after a failed retake; Add more records with what is left of 3 minutes and sends `mode: "append"`; with a draft and `deadlineAt` reached, `answer.confirm` is sent once; while recording at the deadline nothing is confirmed.

- [ ] **Step 2: Run** `bun run test tests/unit/features/interview`: FAIL.

- [ ] **Step 3: Implement.** The panel shows when `view.draft` is at `view.position`, the phase is `LISTENING` or `RECONNECTING` and nothing is recording. `canAddMore` is `retakesLeft > 0 && durationMs < MAX_ANSWER_DURATION_MS`. The auto-start effect skips while a draft exists. The time-up confirm is a timeout to `view.deadlineAt` inside `room-answer.tsx`. Follow the room's existing glass style (`roomGlass`) and keep the buttons at `h-11`.

- [ ] **Step 4: Run** `bun run test && bun run lint && bun run typecheck`: PASS.

- [ ] **Step 5: Commit** `feat(interview): show the answer draft to review in the room`

---

### Task 6: End to end and verification

**Files:**
- Modify: `frontend/tests/e2e/fixtures/live-interview.ts`, `frontend/tests/e2e/candidate-interview-live.spec.ts`

**Interfaces — Consumes:** Tasks 3 to 5.

- [ ] **Step 1: Teach the fixture the draft.** A final `answer.audio` sends `state(processing)`, `answer.draft` (reply_to, take 1 up, `retakes_left` 2 down) and `state(listening)`; `answer.confirm` runs the existing `answered()`.

- [ ] **Step 2: Extend the spec.** In Q2: after "Done answering" expect "What we heard", click "Record again", "Done answering", then "Confirm answer"; assert one `answer.confirm` frame with take 2 and the transcript entry.

- [ ] **Step 3: Run** `cd frontend && NEXT_PUBLIC_API_BASE_URL=http://localhost:8080 bun run test:e2e candidate-interview-live`: PASS.

- [ ] **Step 4: Full gate**

```bash
make -C api fmt-check vet test build
make -C api test-integration
(cd frontend && bun run lint && bun run typecheck && bun run test)
```

- [ ] **Step 5: Commit** `test(interview): cover reviewing an answer end to end`

- [ ] **Step 6: Real voice check.** Ask the user first (Azure speech quota). On a real stack run the five acceptance lines of the spec, reading `conversation_turns` and `answer_drafts` after each.
