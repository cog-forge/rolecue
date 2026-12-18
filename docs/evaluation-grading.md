# Interview grading flow

How a finished interview gets its scores, and when the model is called. Spec:
[KAN-393](../spec/SPEC-KAN-393-grading-speed.md); grading rules: KAN-334 (rubric grading), KAN-383 (per-call
retry), KAN-298 (redaction), KAN-279 (one question per call).

## While the session runs

1. A core question **ends** when the interview service settles it (`settleCoreQuestion`): its follow-ups are
   done, declined, off, or a follow-up was skipped. Its answer is final then (retakes and confirms happen on the
   draft, before the answer is stored).
2. The interview service calls `Scoring.PrepareGrades(interviewID)` before the early-stop decision. It returns at
   once.
3. In the background, `PrepareGrades` reads the session, builds the same plan `Evaluate` builds
   (`planGrading`), and grades every planned question that has no grade yet, one model call per question with the
   KAN-383 retry. Its context is detached from the websocket, bounded by 2 minutes and tagged with the interview
   for AI usage.
4. At most 8 early calls run at once in the process. When full, the question is dropped (not queued) and graded
   at the end.
5. A grade is kept in the in-process grade cache, keyed by interview, position and a SHA-256 digest of the
   whole grading input. An early failure (provider, invalid output, timeout, panic) is only logged by class; it
   never changes the evaluation status.

A skipped core question has no call: it counts 0.

## When the session ends

`Complete` claims the evaluation once and runs `Scoring.Evaluate` in the background (2 minute bound), as before.
For each planned question `gradeAll` (4 at once):

- uses a cached grade of the same digest;
- else waits for a call still running for the same digest (normally only the last question);
- else grades the question itself.

Then the calculator builds question, metric and overall scores and everything is saved in one transaction. The
scores are the same as grading everything at the end: the same inputs, grader, validation and calculator.

## Failure and restart

- A missing grade at the end fails the evaluation, and the claim-and-retry path runs it again, as before.
- The cache lives in the API process: TTL 6 hours, at most 4096 entries, dropped for a session once its
  evaluation is saved. After a restart, or on another API instance, the end grades every question, as before.
  Prod runs one API task.

## Cost

Normally the same number of grading calls, only earlier. Extra calls happen only when an early grade is lost (a
failure, the limit, a restart) and the end grades the question again. An invalid early grade gets a second try at
the end, where before it failed the evaluation. The LLM budget is unchanged: the calls belong to the first
evaluation run, paid when the session started.

## Measuring

`RC_GRADING_LATENCY=1 go test ./internal/features/evaluation/service -run TestGradingLatencyReport -v` (from
`api/`) prints p50/p95 of session end → evaluation saved with a fake grader, before and after. Knobs:
`RC_GRADING_LATENCY_N`, `_RUNS`, `_CALL`, `_JITTER`, `_GAP`, `_SCALE`.
