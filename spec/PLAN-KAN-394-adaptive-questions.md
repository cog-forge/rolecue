# KAN-394 Adaptive Core Questions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From question 2, a core position may be filled by an easier or harder variant of its planned question, chosen by the steering signal, with the question count, metric coverage and time limit unchanged.

**Architecture:** A pure domain function computes the step and picks the variant. When a core question ends, the interview service asks the repository to decide the next position under the session lock and rewrite `interview_questions.core_question_id` once; everything that already joins through that column (delivery, grading, Roadmap, coverage) follows with no change. The report gains the asked question's difficulty.

**Tech Stack:** Go, Gin, PostgreSQL 18, sqlc 1.31.1, golang-migrate, Next.js, Bun tests, Playwright.

**Spec:** [SPEC-KAN-394-adaptive-questions.md](SPEC-KAN-394-adaptive-questions.md), on top of [SPEC-KAN-391-interview-policy.md](SPEC-KAN-391-interview-policy.md)

## Global Constraints

- Migration number is 000065. Re-check open PRs for a collision before the first commit.
- Steps are `easy`, `medium`, `hard`; reasons are `harder`, `easier`, `hold`, `no_variant`, `no_label`; signals are the KAN-392 vocabulary.
- Position 1 is never changed. A position that has a `choice_reason` is never changed again.
- The seed of a pick is derived from the interview id and the position only.
- Practice and recruitment both run the policy, but only after the comparability gate passes (Task 6). If the live check fails, stop and report to the user; do not ship recruitment on silently.
- A failure while choosing never fails the interview: log it with `logger.Cause`, keep the plan. No answer, prompt or signal text in logs.
- Code, UI copy and docs are English, plus the Vietnamese message file for UI copy.
- Commit as `namdang-fdp` with no `Co-Authored-By` and no Claude footer, only when the user asks. No `ai_live`, `llm_smoke`, `tts`, `stt` or `storage` test without asking. No subagent without asking. Never `git stash pop`.

## Review Focus

- Reconnect after the choice, before the question is delivered: the same question comes back. Test in Task 3.
- Signal stored after the choice (a late or retried label): the position keeps its question. Test in Task 3.
- Bank where the only hard variant is already planned for a later position: it is not taken. Test in Task 1.
- A skipped question k-1 (stored weak, no model call): drives the choice and the early stop. Test in Task 3.
- Switch turned off between two positions: decided positions keep their choice, later ones ask the plan. Test in Task 3.

---

### Task 1: Step and variant rules (pure domain)

**Files:**
- Create: `api/internal/features/interview/domain/adaptive.go`
- Test: `api/internal/features/interview/domain/adaptive_test.go`

**Interfaces produced:**
- `type Step string` with `StepEasy`, `StepMedium`, `StepHard`; `ParseStep(text string) Step` (anything unknown is `StepMedium`); `(Step).Easier() Step`, `(Step).Harder() Step` (clamped)
- `type ChoiceReason string` with `ReasonHarder`, `ReasonEasier`, `ReasonHold`, `ReasonNoVariant`, `ReasonNoLabel`
- `NextStep(current Step, last, previous Signal) Step`: `last.Poor()` is one easier; `last` and `previous` both `SignalStrong` is one harder; otherwise `current`
- `type VariantCandidate struct { ID uuid.UUID; Step Step; MetricIDs []uuid.UUID; RoadmapItemID *uuid.UUID }`
- `type ChoiceInput struct { Planned VariantCandidate; Current Step; Last, Previous Signal; Excluded map[uuid.UUID]bool; Bank []VariantCandidate; SameRoadmapItem bool; Seed uint64 }`
- `type QuestionChoice struct { QuestionID uuid.UUID; Step Step; Reason ChoiceReason }`
- `ChooseQuestion(in ChoiceInput) QuestionChoice`
- `ChoiceSeed(interviewID uuid.UUID, position int32) uint64`

- [ ] Write `TestNextStep` (table: weak and off_focus lower; one strong holds; two strong raise; strong then adequate holds; no signal holds; clamps at both ends) and `TestChooseQuestion`: planned already at the target step is asked with reason `hold`/`harder`/`easier` by step movement; a variant needs every planned metric (extra metrics allowed) and the target step; an excluded id, an already asked id and, with `SameRoadmapItem`, a variant of another item are never taken; no match gives the planned id with `ReasonNoVariant` and the moved step; no signal and a match gives `ReasonNoLabel`; the same seed picks the same variant from several, different seeds reach every candidate.
- [ ] Write `TestPolicyScenarios` replaying scenarios 1-8 of the policy spec over a fixture bank (4 planned medium questions, easy and hard variants for the metrics), asserting the "Questions asked at" column. Run `go test ./internal/features/interview/domain -run 'Step|Choose|Policy'`, see it fail.
- [ ] Implement. `ChooseQuestion` filters the bank, sorts by id, and picks with `math/rand/v2` `rand.New(rand.NewPCG(seed, 0))`; `ChoiceSeed` hashes the 16 id bytes and the position with FNV-64a. Reason precedence is the one in the spec.
- [ ] Run the domain tests, see them pass.

### Task 2: Migration, queries and repository

**Files:**
- Create: `api/migrations/000065_adaptive_questions.{up,down}.sql`, `api/internal/features/interview/repository/query/adaptive.sql`, `repository/adaptive.go`
- Modify: `repository/query/interview.sql` (`InsertInterviewQuestion` also writes `planned_core_question_id`), then regenerate sqlc
- Test: `api/internal/features/interview/tests/adaptive_integration_test.go` (tag `integration`)

**Interfaces produced:**
- `Repository.ChooseNext(ctx, candidateID, id uuid.UUID) (decided bool, err error)`: under the session lock it takes `k = AnsweredCore(turns)+1`, returns `false` when `k` is past the last position, position `k` already has a `choice_reason`, or position `k` was already asked; otherwise it runs `domain.ChooseQuestion`, writes `core_question_id`, `difficulty_step`, `choice_reason`, and returns `true`.
- Queries `ListChoiceState` (position, asked id, planned id, step, reason, signal, asked difficulty, asked_at, per position), `ListVariantBank` (every core question of the session's JD with `difficulty`, metric ids, `roadmap_item_id`; the JD resolved as `COALESCE(rp.jd_id, jp.jd_id)` like `ListInterviewRequirements`), `SetQuestionChoice :execrows` guarded by `choice_reason IS NULL AND asked_at IS NULL`.

- [ ] Migration up: add `planned_core_question_id uuid REFERENCES core_questions(id)`, `difficulty_step text`, `choice_reason text`, CHECKs (step in the three, reason in the five, step and reason both NULL or both set). Down drops them. Comment the file like 000063.
- [ ] Write integration tests on a disposable DB: a session starts with planned = asked on every row; `ChooseNext` after position 1 with a stored `weak` swaps position 2 to the easy variant and stores step `easy`, reason `easier`; a second call returns `false` and changes nothing; with no variant the planned id stays and the reason is `no_variant`; a recruitment session adapts like a practice one; practice picks stay inside the planned question's Roadmap item.
- [ ] Run `make migrate` on the lane DB, then the tests (`go test -tags integration ./internal/features/interview/tests -run Adaptive`), see them fail.
- [ ] Implement queries, `make sqlc`, and `ChooseNext`; the excluded set is every asked id plus the planned ids of later positions. Run the tests, see them pass.

### Task 3: Service wiring and the live flow

**Files:**
- Create: `api/internal/features/interview/service/adaptive.go`
- Modify: `service/signal.go` (`settleCoreQuestion`), `service/skip.go` (`settleSkip`, core branch), `service/service.go` (field), `runtime/fakes_test.go` only if a fake needs the new method
- Test: `service/adaptive_test.go`, `tests/adaptive_integration_test.go`, `runtime/adaptive_test.go`

**Interfaces consumed:** `Repository.ChooseNext` (Task 2), `earlyStopEnabled` (the `adaptive_interview` switch).
**Interfaces produced:** `(*Service).chooseNextQuestion(ctx, candidateID, id uuid.UUID)` which does nothing when the switch is off, logs and swallows any error.

- [ ] Write tests first: through a real session with a scripted `Signaler`, replay policy scenarios 1, 2, 3 and 8 and assert the asked question ids per position; `Deliver` twice after the choice, and after a simulated reconnect, returns the same text; `SaveSignal` after the choice leaves the position as it was; a skipped core question lowers the next one; switch off asks exactly the plan and `signal` is still stored; switch turned off after position 2 keeps the choices made; a time limit still ends the session on schedule and an early stop makes no choice.
- [ ] Run them, see them fail.
- [ ] Implement: `settleCoreQuestion` calls `chooseNextQuestion` only when `stopEarlyIfDue` returned nil; `settleSkip` calls it after `stopEarlyIfDue` for a skipped core question.- [ ] Add a runtime test (`runtime/adaptive_test.go`) that drives answers through the engine with a fake service and checks the question frozen at delivery is the chosen one. Run `go test ./internal/features/interview/...` and the integration run, see them pass.

### Task 4: Report API carries the asked difficulty

**Files:**
- Modify: `api/internal/features/evaluation/repository/query/interview_evaluation.sql` (`ListGradingQuestions` also selects `cq.difficulty`), the grading question record in `evaluation/domain`, `evaluation/domain/report.go` (`ReportGradedQuestion.Difficulty string json:"difficulty" enums:"easy,medium,hard"`), `evaluation/service/report.go`, swagger (`make swagger`)
- Test: `evaluation/service/report_test.go`, the evaluation integration test that reads a report

- [ ] Write a failing test: a report of a session with an adapted position returns the asked question's difficulty for that `question_number`, and the planned question's difficulty for a position never asked.
- [ ] Implement, regenerate sqlc and swagger, run the evaluation tests.

### Task 5: Frontend report, recruiter result and PDF

**Files:**
- Modify: `frontend/src/features/report/schemas/report-schema.ts` (`difficulty: z.enum(["easy","medium","hard"]).nullish()` on `gradedQuestionSchema`), the graded question component used by `report-body.tsx` and by the recruiter `interview-result.tsx`, `report/utils/report-pdf.ts` (`grading()`), `lib/i18n/messages/{en,vi}/candidate.json` (`report.difficulty.easy|medium|hard`)
- Test: schema test next to the existing report schema tests, `report-pdf` test, one Playwright case in `frontend/tests/e2e`

- [ ] Write failing tests: the schema accepts the field and an older response without it; the PDF HTML shows the level beside each question and omits it when absent.
- [ ] Implement a small badge reusing the KAN-412 wording, show it on each graded question in the practice report, the Recruiter result and the PDF.
- [ ] Run `bun test`, lint and typecheck; add the Playwright case (a seeded practice report with one easy and one hard question shows both badges).

### Task 6: Comparability gate for recruitment

**Files:**
- Create: `api/internal/features/evaluation/service/comparability_test.go`, `api/internal/pkg/ai/comparability_live_test.go` (tag `ai_live`), `spec/EVIDENCE-KAN-394-comparability.md`
- Modify: `api/internal/features/evaluation/provider/grader_test.go` (the prompt carries no difficulty)

- [ ] Write the fixture test: for one metric, three rubrics (easy, medium, hard variants) with the same criterion points ratio give the same question metric and the same session metric through the scoring functions; assert the grading request builder never reads `difficulty`.
- [x] Write the live test for the three answer qualities and three variants. The user approved running it on Azure Foundry (2026-12-13); run only this test, once, and record the output in the evidence file.
- [x] If any answer quality differs by more than one step across variants, stop and report to the user. Do not ship recruitment on.

### Task 7: Docs and verification on the real stack

**Files:**
- Modify: `docs/interview-ws-protocol.md` only if the wire changed (it does not; note that in the PR), `spec/SPEC-KAN-391-interview-policy.md` data section (point to this spec), the brain notes if the user asks

- [ ] `make check` in `api`, the integration suite, `bun test`, lint and typecheck in `frontend`.
- [ ] Start the lane stack (`bash ~/.cache/kan394-dev/start.sh`), run a practice session on the cloned posting (Q1 hard, Q10 easy variants exist), answer weakly then strongly, and read `interview_questions` to confirm planned, asked, step and reason per position; open the report and the PDF. Any run that calls the real signal model spends quota: ask first, otherwise use the scripted signaler build.
- [ ] Re-check migration 065 against open PRs; open the PR to `main` with the commands run and their output.
