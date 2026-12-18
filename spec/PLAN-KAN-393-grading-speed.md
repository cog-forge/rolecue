# KAN-393 Grade Each Question As It Ends Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grade each core question in the background when it ends, so session end only grades what is missing and aggregates.

**Architecture:** `gradeCache` gains in-flight entries that a caller can join. `Scoring.PrepareGrades` plans the session like `Evaluate` and grades uncached inputs off the hot path under a process-wide limit. The interview service calls it through an optional `GradePreparer` seam from `settleCoreQuestion`.

**Tech Stack:** Go 1.27, existing `llmerr`, `aiusage`, `logger` packages.

**Spec:** [SPEC-KAN-393-grading-speed.md](SPEC-KAN-393-grading-speed.md)

## Global Constraints

- No migration, no API/websocket/report shape change, no change to `planGrading`, `ValidateQuestionGrade`, `buildEvaluation` or the calculator.
- Early grading: detached context, 2 minute bound, `aiusage.WithInterview`, process-wide limit 8, dropped (not queued) when full.
- Cache: TTL 6 h, max 4096 entries, digest of the full `QuestionGradeInput`.
- An early failure never calls `MarkInterviewEvaluationFailed`.
- Never call a real AI provider. Fakes only.
- Lane rules: no commit, stage, stash, push or PR; the user reviews the uncommitted diff.

## Review Focus

1. Last question: its early grade is in flight when `Evaluate` starts → graded once (Task 2).
2. Early call fails after `Evaluate` joined it → `Evaluate` grades the question itself, evaluation completes (Task 2).
3. Prepare runs after the evaluation is saved → nothing cached, no call (Task 3).
4. Limit of 8 reached → prepare returns at once, the interview is not delayed (Task 3).
5. Grader ignores ctx / panics during an early grade → goroutine ends at the bound, no crash, status untouched (Task 3).

---

### Task 1: Baseline measurement (before any change)

**Files:**
- Create: `api/internal/features/evaluation/service/latency_bench_test.go`

**Interfaces:**
- Produces: `func simulateSession(t testing.TB, s *Scoring, n int, latency, jitter, gap time.Duration, early bool) time.Duration` returning session-end → `SaveInterviewEvaluation` time; `sleepGrader` (fake `Grader` that sleeps `latency ± jitter`, honours ctx, returns a valid grade from `pointsGrader` data).

- [ ] **Step 1:** Write `TestGradingLatencyReport` gated by `RC_GRADING_LATENCY=1` (skipped otherwise, with a `t.Skip` message, so `make test` stays fast). Defaults: N = 8, latency 6 s, jitter ±2 s, gap between question ends 30 s, 20 runs; scale all durations by `RC_GRADING_LATENCY_SCALE` (default 0.05) so a run takes seconds. It logs p50/p95 (unscaled) for `early=false`.
- [ ] **Step 2:** Run `RC_GRADING_LATENCY=1 go test ./internal/features/evaluation/service -run TestGradingLatencyReport -v` and record the numbers in the spec under "Today". Expected p50 ≈ 12–16 s.

### Task 2: Joinable grade cache

**Files:**
- Modify: `api/internal/features/evaluation/service/grading_retry.go`, `api/internal/features/evaluation/service/score.go` (`gradeAll` only)
- Test: `api/internal/features/evaluation/service/grading_retry_test.go`, `api/internal/features/evaluation/service/early_grading_test.go` (new)

**Interfaces:**
- Produces on `*gradeCache`:
  - `begin(interview uuid.UUID, in domain.QuestionGradeInput) (finish func(domain.QuestionGrade, error), started bool)` — marks the key+digest in flight; `started=false` when a finished or in-flight entry with the same digest exists.
  - `wait(ctx context.Context, interview uuid.UUID, in domain.QuestionGradeInput) (domain.QuestionGrade, bool)` — returns a cached grade, or waits for an in-flight one with the same digest; `false` when none, when it failed, or when ctx ends.
  - `gradeCacheTTL = 6 * time.Hour`, `gradeCacheMax = 4096`. Eviction never drops in-flight entries.

- [ ] **Step 1: Failing tests**
  - `TestGradeCacheWaitJoinsInFlight`: `begin` then `wait` in a goroutine; `finish(grade, nil)` → wait returns `grade, true`.
  - `TestGradeCacheWaitFailedInFlight`: `finish(_, err)` → wait returns `false`; a later `begin` returns `started=true`.
  - `TestGradeCacheDigestMismatchIgnored`: in-flight for input A, `wait` with input A' (one answer changed) returns `false` immediately.
  - `TestEvaluateJoinsInFlightEarlyGrade` (early_grading_test.go): start a slow grade for the last position through `begin`/grader, call `Evaluate`; assert `fakeGrader.calls()` counts that position once.
  - `TestEvaluateRegradesWhenJoinedGradeFails`: the in-flight grade fails → `Evaluate` completes and the grader was called twice for that position.
- [ ] **Step 2:** Run `go test ./internal/features/evaluation/service -run 'GradeCache|Joins|Regrades'` → FAIL (undefined).
- [ ] **Step 3:** Implement. In `gradeAll`, replace the `get` lookup with `wait(ctx, …)`; on a miss, `begin` and call the grader as today, then `finish`. The KAN-383 retry and cancel rules are unchanged.
- [ ] **Step 4:** Run the evaluation service package tests → PASS (existing `grading_retry_test.go` must stay green).

### Task 3: `Scoring.PrepareGrades`

**Files:**
- Create: `api/internal/features/evaluation/service/early_grading.go`
- Test: `api/internal/features/evaluation/service/early_grading_test.go`

**Interfaces:**
- Consumes: Task 2 `begin`/`finish`; existing `planGrading`, `redactionNames`, `endReason`, `s.retry`.
- Produces: `func (s *Scoring) PrepareGrades(ctx context.Context, interviewID uuid.UUID)`; constants `earlyGradingLimit = 8`, `earlyGradingTimeout = 2 * time.Minute`; field `early chan struct{}` (semaphore, built in `NewScoring`).

- [ ] **Step 1: Failing tests**
  - `TestPrepareGradesThenEvaluateEquivalent`: fixture of 4 gradable questions (`gradedQuestions(4)`, `answeredTurns()` style, one with a follow-up, one skipped). Path A: `Evaluate` on a fresh `Scoring`. Path B: fresh `Scoring`, `PrepareGrades` with the record not yet completed, wait until the grader saw every input, then complete the record and `Evaluate`. `reflect.DeepEqual` on the two saved `domain.Evaluation`; path B makes 0 calls inside `Evaluate`.
  - `TestPrepareGradesSkipsCompletedEvaluation`: `EvaluationStatus = completed` → no grader call.
  - `TestPrepareGradesFailureDoesNotMarkFailed`: grader returns an invalid grade → `MarkInterviewEvaluationFailed` never called; a later `Evaluate` with a good grader completes.
  - `TestPrepareGradesDropsWhenLimitFull`: fill the semaphore, call `PrepareGrades`, assert it returns within 50 ms and the grader was not called.
  - `TestPrepareGradesSurvivesPanic`: panicking grader → no crash, no failure write.
- [ ] **Step 2:** Run them → FAIL.
- [ ] **Step 3:** Implement. Read record (skip if evaluation completed), turns, questions; `planGrading(turns, questions, redactionNames(record), endReason(record))`; a plan error is logged and dropped. For each input: `begin`; if started, take a semaphore slot without blocking (drop + `finish(_, errDropped)` when full) and grade in a goroutine with `context.WithTimeout(aiusage.WithInterview(context.WithoutCancel(ctx), id), earlyGradingTimeout)`, `llmerr.Do` with `s.retry`, `recover` like `gradeAll`. Log `evaluation.prepare` with interview id, position, outcome, reason, duration only.
- [ ] **Step 4:** Run the package tests → PASS.

### Task 4: Interview hook and wiring

**Files:**
- Modify: `api/internal/features/interview/service/service.go` (field + `GradePreparer` + `SetGradePreparer`), `api/internal/features/interview/service/signal.go` (`settleCoreQuestion`), `api/internal/provider/interview.go`, `api/internal/provider/interview_evaluation.go` (compile-time assertion)
- Test: `api/internal/features/interview/service/grade_prepare_test.go` (new)

**Interfaces:**
- Produces: `type GradePreparer interface { PrepareGrades(ctx context.Context, interviewID uuid.UUID) }`, `func (s *Service) SetGradePreparer(p GradePreparer)`.

- [ ] **Step 1: Failing tests**
  - `TestSettleCoreQuestionPreparesGrades`: fake preparer records calls; `FollowUp` with follow-ups off → one `PrepareGrades(id)` call, made before the early-stop check (assert order with a fake repository that records `Get`).
  - `TestSettleCoreQuestionDoesNotWaitForPreparer`: preparer blocks forever → `FollowUp` returns within 100 ms.
  - `TestSkipCoreQuestionDoesNotPrepare`: skipping a core question → no call; skipping a follow-up → one call.
  - `TestNilPreparerKeepsBehaviour`: existing tests pass with no preparer set.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement: at the top of `settleCoreQuestion`, `if s.preparer != nil { s.preparer.PrepareGrades(ctx, id) }` (PrepareGrades returns at once; its own goroutines detach). Wire `svc.SetGradePreparer(scoring)` next to `SetEvaluator`.
- [ ] **Step 4:** Run `go test ./internal/features/interview/... ./internal/provider/...` → PASS.

### Task 5: After numbers, docs and checks

**Files:**
- Modify: `api/internal/features/evaluation/service/latency_bench_test.go` (add `early=true` run), `spec/SPEC-KAN-393-grading-speed.md` (numbers)
- Create: `docs/evaluation-grading.md` (no evaluation doc exists yet: today's flow, the new flow, cache/restart story, cost notes, how to rerun the latency report)

- [ ] **Step 1:** Run the latency report for `early=false` and `early=true`; record p50/p95 in the spec. Expected after: p50 ≈ one call (~6 s) since only the last question remains.
- [ ] **Step 2:** From `api/`: `make fmt-check vet test lint build` → all pass; `set -a; . ../.env; set +a; make test-integration` → pass (lane DB only). Run `make vuln` with `GOTOOLCHAIN=go1.27.N` if touched dependencies (none expected).
- [ ] **Step 3:** Report in Vietnamese per the lane prompt: before/after p50/p95 (fake latency), tests added, what could not be measured (real provider latency, multi-instance), extra-cost cases. No commit.
