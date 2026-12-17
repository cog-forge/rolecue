# KAN-394 · Adaptive core questions: a harder or easier variant, the same number of questions

**Status:** draft 2026-12-13, for review. [Jira KAN-394](https://sp26-sep490.atlassian.net/browse/KAN-394).
Implements the "Choosing the next question" part of the [interview policy](SPEC-KAN-391-interview-policy.md)
(read its Difficulty, Choosing the next question, Safeguards and Scenarios sections first; this document does
not repeat them). It consumes the steering signal of KAN-392 and the `core_questions.difficulty` of KAN-412.

## Intent

The interview should meet the Candidate where they are: a Candidate who struggles gets an easier question at
once, a Candidate who is clearly strong is stretched. The plan does not change: the same number of core
questions, the same metric coverage, the same time limit. Only which question fills position *k* may differ
from what the sampler planned.

## Behaviour

- **Position 1** is always the planned question. The session's step starts at its difficulty (medium when it
  has none).
- **Position k ≥ 2** is decided when position k-1 ends (after its last follow-up, or after a skip), once its
  signal is settled and the early stop did not end the session. The step moves by the policy table (weak or
  off focus: one easier; strong on k-1 and on k-2: one harder; anything else, including no signal: unchanged;
  never past `easy` or `hard`). The scenarios in the policy spec are the acceptance table.
- **The question for position k** is the planned one when it already has the step. Otherwise it is a variant,
  found as the policy describes: same posting or role profile, a rubric criterion for every metric of the
  planned question, the step's difficulty, not asked, not planned for a later position, and in practice the
  same Roadmap item. Several qualify: one is picked at random, seeded by the interview id and the position,
  so the same session always makes the same pick. None qualifies: the planned question is asked and the step
  still moves.
- **The choice is final.** It is stored once. A reconnect, a retried call or a signal stored late never
  changes a position that already has a choice, and never changes a question already sent.
- **Admin switch `adaptive_interview` off:** no choice is made, the plan is asked exactly as sampled. The
  switch is read when each question ends, so turning it on or off mid-session applies from the next
  position; a position that already has a choice keeps it.
- **Practice only** (decided 2026-12-16, replaces the 2026-12-13 decision to run it in recruitment too).
  Recruitment asks its plan as sampled. The overall is a flat percentage of each question's own rubric with no
  difficulty calibration, so two Candidates asked different difficulties are not comparable. The early stop
  still applies to recruitment.
- The signal itself is never shown to anyone and never feeds a score (policy spec). Nothing here changes
  grading: a variant is graded like any question, by its own rubric.

## What is stored

Per core position, on `interview_questions` (one row per position already exists; KAN-392 added `signal`
and `signal_source` there):

| Column | Meaning |
|---|---|
| `core_question_id` | The question **asked** at the position. Unchanged meaning for grading, Roadmap, coverage and the report, which all join through it. Rewritten once, when a variant is chosen. |
| `planned_core_question_id` | The question the sampler planned. Written when the session starts. NULL on older rows means "same as `core_question_id`". |
| `difficulty_step` | The session's step after this position's decision. NULL for position 1, for sessions with the switch off, and for positions never decided. It is not the difficulty of the asked question: with no variant the step can be `easy` while a `medium` question is asked. |
| `choice_reason` | `harder`, `easier`, `hold`, `no_variant` or `no_label`. NULL means "no decision was made". |

The current step before a decision is `difficulty_step` of position k-1 when set, otherwise the difficulty
of the question asked at k-1 (this is also how position 2 starts from position 1).

`choice_reason` precedence: `no_variant` when a variant was needed and none exists; else `no_label` when k-1
has no signal; else `harder` or `easier` when the step moved; else `hold`.

Migration 065 adds the three columns with CHECK constraints (the two new text columns are either both set or
both NULL, `choice_reason` in the five values, the step in the three). No new table, no backfill.

## Report

- Each graded question in the report carries `difficulty`: the difficulty of the question that was asked
  (`easy`, `medium`, `hard`). The Recruiter result and the practice report read it from the same field. The
  practice PDF export prints it next to each question. A position that was never asked shows its planned
  question's difficulty and the status it already has.
- The reason and the step are audit data, not shown in the UI. The history list never carried questions, so
  it has nothing to change.

## Comparability gate (recruitment)

Kept as the record of the 2026-12-13 gate. It shows that scoring ignores difficulty, not that unequal difficulty
ranks Candidates fairly, which is why recruitment no longer adapts:

1. A fixture test shows the scoring path takes no difficulty as input: the same criterion points give the
   same question metric and the same session metric for an easy, a medium and a hard variant of one metric.
2. The grading prompt for a question contains no difficulty (a test on the prompt builder).
3. A live check on the configured grading model (approved by the user on 2026-12-13, Azure Foundry quota):
   the same three canned answer qualities (strong, partial, weak) graded against one easy, one medium and one
   hard variant of a metric. The points per criterion may differ by at most one step between variants of the
   same answer quality. The output is kept in `spec/EVIDENCE-KAN-394-comparability.md` and linked from the PR.

## Edge cases

| Case | Result |
|---|---|
| Question k-1 skipped | Its stored weak signal drives the choice, like any weak answer. |
| Signal model fails or times out | No signal: the step holds, reason `no_label`. A later retry of the label never re-decides. |
| Session stops early or the time runs out | No further choice. Positions not yet decided keep the plan. |
| Last position | Nothing to choose after it. |
| Bank has no variant at the step | The planned question is asked, reason `no_variant`; the step is kept for the next position. |
| Two positions would pick the same variant | The second skips it: asked questions and the plan of later positions are excluded. |
| Time limit | Unchanged. The choice runs when a question ends, before the next question is delivered, and starts no clock. |

## Out of scope

Linking variants by hand, a bank coverage screen for "no harder variant for metric X" (policy spec: later),
changing how the sampler picks the plan, showing the reason or the signal to anyone, early-stop rules
(KAN-392).
