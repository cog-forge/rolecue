# KAN-391 · Adaptive difficulty and early stop: the interview policy

**Status:** approved 2026-12-12. [Jira KAN-391](https://sp26-sep490.atlassian.net/browse/KAN-391).
Part of the [interview realism spec](SPEC-KAN-388-interview-realism.md). Builds on
[KAN-410 skip](SPEC-KAN-410-skip-question.md) and [KAN-408 repeat](SPEC-KAN-408-repeat-question.md).
Contract: [WebSocket protocol](../docs/interview-ws-protocol.md).

## Intent

The defense committee asked for a policy on how many questions an interview asks: when it stops and when it
gets harder. Today the core questions are sampled once at start, asked in order, and graded after the
session. A Candidate who answers well gets the same questions as one who struggles, and one who cannot
answer anything is asked every question.

The policy has one main behaviour and one small branch:

- **Adaptive difficulty (main).** Each core question after the first is the planned one, or a variant of it
  that is harder or easier, chosen from how the previous answers went.
- **Early stop (branch).** Three core questions in a row that are weak or off focus end the session.

Both are how the system works, in practice and recruitment, not an option per posting. Admin has one switch
to turn them off in an incident.

## Two layers, the final score does not change

| | Final grading (unchanged) | Steering signal (new) |
|---|---|---|
| Purpose | The score in the report | Pick the next question, decide whether to stop |
| When | After the session, one grading call per core question | Right after each core question ends |
| Output | Rubric points, metrics, overall; complete / partial / withheld | One label per core question |
| Seen by | Candidate and Recruiter, as today | Nobody. Stored for audit only |

The steering signal never feeds the score. A question picked because of a label is graded like any other.

## The steering signal

One label per core question, taken when the question ends: after its last follow-up, or when the decider
decides not to ask one.

| Label | Meaning |
|---|---|
| `strong` | Answers what was asked, correct, with concrete specifics such as tools, numbers or trade-offs. |
| `adequate` | On topic and mostly correct, but thin. |
| `weak` | Says they do not know, or is mostly wrong or empty on the substance. A confirmed skip (KAN-410) is `weak` without a model call. |
| `off_focus` | Talks about something other than what was asked, after the question was clarified once (see safeguards). |
| no label | The model failed or timed out, the answer was lost to a speech-to-text failure, or the session ended inside the question. |

**Source.** One label-only call per core question, when it ends, on the JSON chat model path of the
follow-up route (`EinoSignaler`, task `interview_signal`). It answers `{"signal": "<label>"}` and nothing
else. (Decided while writing KAN-392: the first plan put the label on the follow-up decision call, but with
the default of one follow-up the limit is reached right after the follow-up answer, so no decision call runs
then, and when the Clef decider says no, no chat call runs at all. A dedicated call costs about the same,
is simpler, and keeps rubric names out of the prompt that words the follow-up.) It is charged to the
Candidate's AI budget like a follow-up decision, and skipped when the budget is spent.

**Input.** The core question, its exchanges (core answer and follow-ups), the job requirements and the
names of the question's rubric criteria, so "strong" means the same as in grading. The expected answer is
not passed. All of it goes in the user message as untrusted data, cleaned and redacted as for the decider.

**Content only.** Fluency, hesitation, filler words, speaking rate, accent and STT confidence never make a
label. They are used, as today, to wait, ask to clarify or offer a re-recording.

**Timeout.** The label call uses the follow-up timeout. A timeout or an unreadable answer gives no label;
the session goes on with the planned question.

## Rules

### Difficulty

Difficulty has three steps: `easy`, `medium`, `hard`. The session keeps one current step. It starts at the
difficulty of the planned first question (a question without one counts as `medium`).

After each core question:

- `weak` or `off_focus`: one step easier.
- `strong` on this question and on the previous one: one step harder.
- Anything else, including no label: no change.

Easier reacts to one answer, harder needs two. A Candidate who struggles gets help at once; one lucky answer
does not jump them up. A step never goes past `easy` or `hard`.

Question 1 is always the planned question. From question 2 on, each core question is chosen at the current
step (below).

### Early stop

The session ends early when **three core questions in a row** are `weak` or `off_focus`.

- The run must be unbroken. A question with no label, or with `strong` or `adequate`, resets it. A system
  failure can never move a Candidate toward a stop.
- Because the first weak answer already makes the next question easier, a stop means the Candidate also
  failed the easier questions.
- The earliest stop is after question 3. With 4 core questions (the production setting today) that saves one
  question. That is accepted: the rule is there for fairness, not for time.
- A stop is checked when a core question ends, never in the middle of an answer or a follow-up.

## Choosing the next question

The plan stays. The sampler (KAN-333) still picks the session's core questions at start, so metric coverage
holds. What changes is that from question 2 on each position may be filled by a **variant** of its planned
question.

A variant for position *k* is a core question from the same source (the posting's bank in recruitment, the
generated set in practice) that:

- has rubric criteria for every metric the planned question covers (more is fine),
- has the current difficulty step,
- has not been asked and is not planned for a later position,
- in practice, belongs to the same Roadmap item as the planned question.

If the planned question already has the current step, it is asked. If several variants qualify, one is
picked at random, seeded by the session, so a reconnect gets the same pick. If none qualifies, the planned
question is asked.

The number of core questions does not change, except when the session stops early. Variants are not linked
by hand: they are found by metrics and difficulty, so a bank needs questions at several steps per metric to
adapt at all. Coverage screens can later show "no harder variant for metric X" as a bank hint.

The choice for position *k* is made and stored when position *k-1* ends. A label that arrives late, a retry
or a reconnect never changes a question that was already chosen or sent.

## Safeguards against bias

These are rules of the feature, not advice.

| Risk | Rule |
|---|---|
| A Vietnamese accent makes STT wrong and reads as weak | Labels judge content only. An answer lost to STT gives no label, which resets the run. |
| `off_focus` because the English question was misunderstood | The first off-focus answer to a core question gets a clarifying follow-up, not a label. Only an answer still off focus after that counts. The Candidate can also use repeat (KAN-408). |
| One bad question decides the session | A stop needs three in a row. One weak answer only makes the next question easier. |
| An early stop reads as a rejection | It is not a verdict. The Application moves exactly as after a completed session. The report marks it for the Recruiter to review. Nothing rejects automatically. |
| A strong Candidate is graded down for getting a harder question | See the comparability gate below. |
| Nobody can check afterwards | Every core position stores its label, the planned and the asked question, the step, and why it was chosen. |

**Comparability gate (recruitment).** Two Candidates for the same posting may get different variants. Before
adaptive questions run in recruitment, KAN-394 has to show on fixtures that the same answer quality gets
the same metric score across easy, medium and hard variants of a metric. Practice runs the policy first.
Early stop does not depend on this gate: it uses no variant score.

**Calibration.** The label prompt is checked on fixtures before it ships: accented speech with correct
content, hesitant but correct, fluent but wrong, off topic, "I don't know", a skip.

## Ending, score and report

- New end reason `stopped_early`, next to `completed`, `left`, `abandoned` and `timed_out`. Whatever ending
  happens first wins: a time limit reached before the third weak question ends ends the session as
  `timed_out`.
- The answered questions are graded as today. Unasked questions are left out, never counted as 0. A skip
  still scores 0 (KAN-410).
- The overall follows the current policy with no new rule: partial when the answered questions still cover
  every weighted metric, otherwise withheld with `missing_metric_coverage`.
- Coins and slots: charged as for a completed session. No refund, no extra charge.
- Candidate: the interviewer closes neutrally, the same way as after the last question. In practice the
  report says the session ended early after three weak or off-topic answers in a row, so the learner knows
  why. In recruitment the Candidate sees status only, as today.
- Recruiter: the report shows "ended early after 3 of 4 planned questions", the questions not asked, and the
  difficulty each question was asked at.

## Scenarios

Four planned core questions, planned difficulty `medium` throughout, follow-up limit 1.

| # | Labels in order | Questions asked at | Ends as | Overall |
|---|---|---|---|---|
| 1 | weak, weak, weak | medium, easy, easy | `stopped_early` after 3 of 4 | partial if the 3 cover every weighted metric, else withheld |
| 2 | weak, strong, strong, — | medium, easy, easy, medium | `completed` | as today |
| 3 | strong, strong, strong, strong | medium, medium, hard, hard | `completed` | as today |
| 4 | adequate, weak, time runs out in Q3 (recruitment) | medium, medium, easy | `timed_out` | as today |
| 5 | weak, no label (STT failed), weak, weak | medium, easy, easy, easy | `completed` (the run was reset at Q2) | as today |
| 6 | skip, skip, skip | medium, easy, easy | `stopped_early` after 3 of 4 | skipped questions score 0 |
| 7 | off focus, clarified, still off focus; then weak, weak | medium, easy, easy | `stopped_early` after 3 of 4 | as in 1 |
| 8 | strong, strong, but no hard variant exists for Q3 | medium, medium, medium | goes on with the planned Q3 | as today |

## Data and settings

- `core_questions.difficulty` (`easy`, `medium`, `hard`), matching `reusable_questions.difficulty`. Practice
  generated questions get it too. (KAN-412)
- Per core position: label, label source (model or skip), planned question, asked question, step, reason
  (`harder`, `easier`, `hold`, `no_variant`, `no_label`). (KAN-392 for the label, KAN-394 for the rest: columns, rules and the
  recruitment gate are in [SPEC-KAN-394-adaptive-questions.md](SPEC-KAN-394-adaptive-questions.md))
- `end_reason` gains `stopped_early`. (KAN-392)
- Business setting `adaptive_interview` (boolean, default on), the one Admin switch. Off: the plan is asked as
  sampled, nothing stops early, labels are still stored. It is stored in the database, so it takes effect
  without a deploy. (KAN-392)
- Follow-ups can no longer be turned off: `business_settings.follow_ups_per_question` and the guideline's
  `follow_up_max` become 1 to 3 instead of 0 to 3. The follow-up is a core part of the product. Saved rows
  are history and are not rewritten (the check is added `NOT VALID`); a stored 0 is read as 1. (KAN-392)
- Decided while writing KAN-392: a skipped core question is stored as `weak` with source `skip` in the same
  transaction as the skip. A skipped follow-up ends its core question, which is then labelled by the model
  on what was answered before it.

## Changes to the downstream tickets

The tickets were written before this policy. They are updated to match it:

| Ticket | Was | Becomes |
|---|---|---|
| KAN-392 (3A) | Quick grading with a small model; stop after the first N weak questions; on/off switch, recruitment off by default | The steering label (above), early stop with three in a row anywhere in the session, `stopped_early`, the Admin switch, follow-ups 1 to 3, stop messages for Candidate and Recruiter |
| KAN-393 (3B) | Grade each answer right after it | Not needed: steering uses the label, not the grade. Out of the stage 2 chain |
| KAN-412 | Difficulty for core questions, variants with fitting rubrics | Unchanged in scope; variants are found by metrics and difficulty, not linked by hand |
| KAN-394 (3C) | Drop the fixed core set; the bank becomes a pool; variable count between min and max; switch, recruitment off | Keep the plan, swap each position for a variant at the current step; the count stays fixed; the comparability gate before recruitment |

KAN-395 (3D, report and UI) is folded into KAN-392 (early stop) and KAN-394 (difficulty per question), as noted on the ticket.

Order: KAN-392, then KAN-412, then KAN-394, then the RAG trial (KAN-413), which needs variants to choose from.

## Open

- The calibration fixtures need real answers; we record or write them before KAN-392 ships.

## Acceptance (for the implementing tickets)

- Every scenario in the table above, as unit tests on the policy and integration tests on the session.
- An accented recording with correct content gets the same label as the typed text.
- A reconnect after position *k* was chosen asks the same question.
- With the Admin switch off, a session behaves as before this policy.
- Checked once on a real stack with a real voice and the real decision model (ask before spending quota).
