# KAN-410 Skip a Question Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Candidate can skip the open question on purpose, and the report keeps a skip apart from a recording failure and the time limit.

**Architecture:** A skip stores a conversation turn flagged `skipped` (no answer), so question order and reconnect are unchanged. A recording failure marks the assigned question. Scoring, report and Roadmap read the two marks.

**Tech Stack:** Go, Gin, PostgreSQL 18, sqlc 1.31.1, Next.js, Bun tests.

**Spec:** [SPEC-KAN-410-skip-question.md](SPEC-KAN-410-skip-question.md)

## Global Constraints

- Migration number is 000062. `skipped` implies `answer IS NULL`.
- Wire command: `answer.skip` `{position}`; reply `answer.accepted` with `skipped: true`.
- Skipped core with a rubric: every criterion 0, no model call. No follow-up after a skip.
- Recording failure marks core questions only, on `STT_FAILED`, `STT_NO_SPEECH`, `AUDIO_FORMAT_UNSUPPORTED`.
- Code, UI copy and docs are English, plus the Vietnamese message file for UI copy.
- No commit unless the user asks. No live LLM/STT call without asking.

## Review Focus

- Skip sent twice (reconnect resend): one turn, second reply is a duplicate. Test in Task 2.
- Skip arriving while a recording's chunks are half received: the recording is dropped. Test in Task 2.
- Every question skipped: overall 0, not "no answers". Test in Task 3.
- Transcript retention clears answers: an answered question never turns into a skip. Test in Task 4.
- Skip confirmation open when the recorder starts by itself: nothing records behind the dialog. Test in Task 6.

---

### Task 1: Migration, turn rules and storage

**Files:**
- Create: `api/migrations/000062_skip_question.{up,down}.sql`
- Modify: `api/internal/features/interview/repository/query/interview.sql` (`ListInterviewTurns`, `InsertInterviewTurn`, new `MarkQuestionSTTFailed`), `repository/repository.go`, `domain/rules.go`, `domain/session.go` (`Turn.Skipped bool json:"skipped"`), `service/service.go`
- Test: `api/internal/features/interview/tests/skip_integration_test.go`, `domain` unit test

**Interfaces produced:**
- `domain.ClassifySkip(turns []Turn, position int32) (unchanged bool, err error)`
- `Repository.SkipTurn(ctx, candidateID, id uuid.UUID, question domain.AskedQuestion, followUpLimit int32) (domain.Session, error)`
- `Repository.MarkSTTFailed(ctx, candidateID, id uuid.UUID, questionNumber int32) error`
- `Service.Skip(ctx, candidateID uuid.UUID, role string, id uuid.UUID, question domain.AskedQuestion) (domain.Session, error)`
- `Service.MarkSTTFailed(ctx, candidateID uuid.UUID, role string, id uuid.UUID, questionNumber int32) error`

- [ ] Write integration tests: skip stores one turn (`answer IS NULL`, `skipped`), drops the draft, a repeated skip changes nothing, an answer at that position is a conflict, skipping the last question ends as `completed`, skipping an open follow-up keeps the core answer.
- [ ] Run against a disposable Postgres, see them fail, implement, see them pass.

### Task 2: Live protocol and engine

**Files:**
- Modify: `runtime/protocol.go` (`TypeAnswerSkip = "answer.skip"`, `AnswerSkip{Position}`, `AnswerAccepted.Skipped bool json:"skipped,omitempty"`), `runtime/engine.go` (`Sessions` gains `Skip`, `MarkSTTFailed`), `runtime/fakes_test.go`, `docs/interview-ws-protocol.md`
- Test: `runtime/skip_test.go`

- [ ] Tests: skip while listening moves to the next question without a follow-up decision; skip while the turn is still playing is `INVALID_STATE`; resent skip is `duplicate`; half-sent recording is dropped; `STT_FAILED`/`STT_NO_SPEECH` mark the core question, a follow-up recording failure and `ANSWER_TOO_LONG` do not.
- [ ] Implement `conn.skip(ctx, id, AnswerSkip) bool`: `answerAllowed`, turn lock, `Skip`, `answer.accepted`, `advance(ctx, false)`. Mark failures in `draftAnswer`; a failed mark is logged and never blocks the retry.

### Task 3: Scoring and report

**Files:**
- Modify: `evaluation/repository/query/interview_evaluation.sql` (`ListEvaluationTurns` gains `skipped`; new `ListUnansweredDelivered`), `evaluation/repository/interview.go`, `evaluation/domain/report.go` (`QuestionSkipped = "skipped"`, `ReportQuestion.Skipped`, `Report.UnansweredQuestion *ReportUnanswered{QuestionNumber, Question, Reason}`; reasons `recording_failed`, `timed_out`, `not_answered`), `domain/model.go` or `coverage.go` where `TurnRecord` lives, `service/score.go` (`gradingPlan.zeros []domain.QuestionGrade`), `service/report.go`
- Test: `service/score_test.go`, `service/report_test.go`

- [ ] Tests: skipped core gets 0 on every criterion without a grader call; all skipped scores 0; skipped without rubric stays unscored; a skipped follow-up leaves the core graded on its answers; report status `skipped`; the unanswered reason table of the spec.
- [ ] Implement.

### Task 4: Roadmap

**Files:**
- Modify: `roadmap/domain/practice_result.go` (`CoreFacts.Skipped`, `.RecordingFailed`, outcome `recording_failed`), `roadmap/repository/query/roadmap_read.sql`, `roadmap_catchup.sql`, `evaluation/repository/query/practice_result.sql`, their mappers
- Test: `roadmap/domain` unit tests, `evaluation/tests/core_result_facts_integration_test.go`

- [ ] Tests: skipped is `skipped` with 0 even with a stored score and has no question text; recording failure is not counted; cleared answer text stays answered.
- [ ] Implement, run `make sqlc`.

### Task 5: No follow-up on "I don't know"

**Files:** `interview/provider/eino.go` (`followUpDecideRule`), `provider/decision.go` (`decisionNo`), tests beside them.

- [ ] Test that both texts name the rule; add "Do not ask a follow-up when the last answer only says that the candidate does not know or cannot answer." to the rule and the same meaning to `decisionNo`.

### Task 6: Room and report UI

**Files:**
- Modify: `frontend/src/features/interview/transport/protocol.ts`, `transport/scripted-transport.ts`, `session/interview-session.ts` (`skipQuestion(): boolean`, pending kind `skip`), `components/room-answer.tsx`; create `components/room-skip.tsx`
- Modify: `features/report/schemas/report-schema.ts`, `components/report-body.tsx`, `components/report-scoring.tsx`, `utils/report-pdf.ts`, `utils/report-text.ts`, the two message files
- Test: `frontend/tests/unit` or `tests/bun`, beside the existing session and report tests

- [ ] Tests: `skipQuestion` sends one `answer.skip`, resends it after a reconnect, is refused while speaking; the button asks for confirmation, pauses and then cancels the recording; the report shows Skipped, Recording failed, Time ran out.
- [ ] Implement.

### Task 7: Verify

- [ ] `make -C api fmt-check vet test build lint swagger`, `make -C api test-integration`
- [ ] `bun run lint && bun run typecheck && bun run test` in `frontend`
- [ ] Run the app with fake speech, walk the acceptance list in a browser. The real-voice and real-model check waits for the user's go-ahead.
