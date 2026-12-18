# KAN-393 · Grade each question as it ends

**Status:** approved 2026-12-18 (in-memory cache, no migration). [Jira KAN-393](https://sp26-sep490.atlassian.net/browse/KAN-393).
Related: [KAN-391 interview policy](SPEC-KAN-391-interview-policy.md) (final grading unchanged),
KAN-334 (rubric grading), KAN-383 (per-call retry).

## Intent

Shorten the time from "session ended" to "report ready". Today every core question is graded after the session
ends. After this change each core question is graded in the background as soon as it ends (its follow-ups are
done), so at the end only the questions still missing a grade are graded, and the rest is aggregation.

**Not goals:** changing how an answer is graded (prompt, rubric, validation, redaction, anti-injection), how
criteria roll up into metrics and the overall (lane `recruiter-results` owns that), the report API, the LLM
route or its budget.

## Today (measured from the code, origin/main 485fcd8e)

1. The live engine calls `Complete`; the interview repository claims the evaluation once
   (`StartEvaluation`); `startEvaluation` runs `Scoring.Evaluate` in a goroutine bounded by 2 minutes.
2. `Evaluate` reads the record, turns, questions and weights, builds one grading input per answered gradable
   core question (`planGrading`) and calls `gradeAll`.
3. `gradeAll` runs at most 4 grading calls at once (`gradingConcurrency`). Each call has the per-call retry of
   KAN-383 (2 retries on transient failures, 1 s → 4 s backoff, needs 15 s left). One missing grade fails the
   evaluation; finished grades stay in the in-process `gradeCache` (TTL 30 min, 512 entries, keyed by
   interview + position + digest of the input) for the next claim.
4. The calculator builds question, metric and overall scores and everything is saved in one transaction.

With 8 questions and about 6 s per call, the end-to-end time is about 2 waves plus the slowest call of each.

## Measured (fake grader, never a real provider)

`TestGradingLatencyReport` (`RC_GRADING_LATENCY=1`), 8 core questions, 20 runs each, session end → evaluation
saved. Durations are run scaled down and reported unscaled.

| Call latency | Gap between question ends | Before p50 / p95 | After p50 / p95 |
|---|---|---|---|
| 6 s ± 2 s | 10 s | 14.65 s / 15.53 s (baseline on main) | 6.38 s / 7.73 s |
| 6 s ± 2 s | 3 s | 13.61 s / 15.44 s | 5.69 s / 7.91 s |
| 15 s ± 5 s | 60 s | 33.54 s / 38.05 s | 15.77 s / 19.28 s |

After the change the end waits for one call (the last question), whatever the number of questions. Not
measured here: real provider latency and rate limits (user's E2E), and more than one API instance.

## Behaviour

### When a question is graded early

- A core question is **ended** when `settleCoreQuestion` runs for it (the follow-up limit is reached, the decider
  declined or failed, follow-ups are off, or a follow-up was skipped). The answer is final then: a retake or a
  confirm (KAN-389) happens on the draft before the answer is stored, and no later turn joins that question
  (reverse questions and clarifications are stored elsewhere).
- At that point the interview service asks the evaluation service to **prepare grades** for the session. It builds
  the same plan `Evaluate` would build (`planGrading` with the same redaction names) and grades every input that
  has no cached or in-flight grade yet. In practice that is the question that just ended.
- Preparing does nothing for a session whose evaluation is already completed (so nothing is cached after
  `forget`). A session that has just ended but is not yet evaluated is still prepared.
- A skipped core question needs no call (it counts 0), so the skip path does not prepare anything.
- Preparing is fire-and-forget. It is started before the early-stop decision, so a session that stops early
  already has its last question in flight.

### Off the hot path

- The early grade runs in its own goroutine with a context detached from the websocket request, bounded by the
  same 2 minute limit as an evaluation, and carrying `aiusage.WithInterview` for cost attribution.
- A process-wide limit of **8** early grading calls at once. When it is full the preparation is dropped (the
  end path grades that question), never queued in front of the interview.
- It never delays the next question: `settleCoreQuestion` returns without waiting.

### At the end

- `Evaluate` is unchanged in what it computes. `gradeAll` takes a grade in this order: a cached grade with the
  same digest; a grade **in flight** for the same digest (it waits for it, within its own context); otherwise it
  calls the grader as today.
- If the joined in-flight call fails, the end path grades that question itself, with the usual retry.

### Correctness rules

- A grade is used only for a byte-identical input (digest of the whole `QuestionGradeInput`). If anything in the
  input differs at the end, the early grade is ignored and the question is graded again.
- An early failure (transient, invalid output, panic, timeout) is only logged (counts and reason, never text).
  It never marks the evaluation failed and never touches the session; the end path grades the question.
- The cache keeps a session's grades until its evaluation is saved (`forget`) or for **6 hours**, at most
  **4096** entries. Eviction only costs a regrade.
- After an API restart the cache is empty, so the end path grades everything, as today. The claim / stale-claim
  path is unchanged.
- Prod runs one API task (`infra/aws/prod/ecs.tf`, `desired_count` 1), so an in-process cache is enough. With
  more API instances an early grade made on another instance is simply regraded at the end.

### Cost

- Normal session: the same number of grading calls as today, only earlier.
- Extra calls only when an early grade is wasted: the input changed (not expected, see above), the early call
  failed and the end path repeats it, or the cache was evicted/restarted. An invalid early grade now gets one more
  chance at the end, where today it failed the evaluation; this is a small, intended change.
- No LLM budget change: the early calls belong to the first evaluation run, which is paid when the session starts.

## Interfaces

- Evaluation: `func (s *Scoring) PrepareGrades(ctx context.Context, interviewID uuid.UUID)`. No error result.
- Interview service: optional seam `GradePreparer { PrepareGrades(ctx context.Context, interviewID uuid.UUID) }`,
  set with `SetGradePreparer`; nil keeps today's behaviour. Wired in `internal/provider/interview.go`.
- No migration, no API, websocket or report shape change.

## Acceptance

1. Equivalence: on the same fixture, the saved evaluation with early grades equals the one without (criteria,
   question totals, metric scores, overall, feedback, summary, flags).
2. With early grades, `Evaluate` makes no grading call for a question graded early, and one call for a question
   whose early grade is missing, failed or has a different digest.
3. The last question in flight when the session ends is graded once, not twice.
4. An early failure leaves the evaluation status untouched and the report is still produced.
5. Before/after p50/p95 of session-end → report-ready with a fake grader (6 s per call, N = 8, jittered). The
   real-provider number is measured by the user in the E2E; no real AI provider is called in this lane.
6. `docs/evaluation-grading.md` describes the new flow.
