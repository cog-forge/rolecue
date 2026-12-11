# KAN-410 · Skip a question on purpose, and keep it apart from a recording failure

**Status:** behaviour approved 2026-12-11. [Jira KAN-410](https://sp26-sep490.atlassian.net/browse/KAN-410).
Part of the [interview realism spec](SPEC-KAN-388-interview-realism.md). Contract:
[WebSocket protocol](../docs/interview-ws-protocol.md).

## Intent

A Candidate who does not know an answer can only say "I don't know" (recorded, reviewed, graded and often
probed with a follow-up) or leave the interview. They need to say so once and move on, and the report must
tell a deliberate skip apart from a question lost to a speech-to-text failure or to the time limit.

## Behaviour

**Skip** (practice and recruitment, core and follow-up questions):

- Offered while it is the Candidate's turn: listening, recording or reviewing a draft. Not during the
  greeting or while the interviewer speaks.
- It asks for confirmation. A recording pauses while the dialog is open and resumes on cancel. Confirming
  drops the recording and the draft and cannot be undone. No reason is picked.
- The session moves to the next core question. No follow-up is asked for a skipped answer. Skipping a
  follow-up keeps the core answer and ends the follow-ups of that question.
- Skipping the last question completes the session (`completed`, not `left`).
- A skipped question is not asked again after a reconnect.
- No coin, slot or refund.

**"I don't know" said or typed** stays an ordinary answer and is graded, but the follow-up decider is told not
to probe it. This is a model judgement, not a guarantee.

**Speech-to-text failure:** when a recording of a core question cannot be turned into text (`STT_FAILED`,
`STT_NO_SPEECH`, `AUDIO_FORMAT_UNSUPPORTED`), the question is marked. The mark only matters if the question
ends without an answer.

## Score and report

| Core question ends as | Report says | Overall score | Roadmap (practice) |
|---|---|---|---|
| Skipped | Skipped | 0 on every criterion | 0 |
| Unanswered after a recording failure | Recording failed | left out | left out |
| Open when the time ran out | Time ran out | left out | 0, as today |
| Open when the Candidate left | Not answered | left out | 0, as today |
| Never asked | not in the question list; the recruiter's grading list shows "Not answered", as today | left out | left out |

- A skip wins over an earlier recording failure.
- A skipped core question with a rubric is a graded question: its criteria get 0 points without a model
  call. So its metrics count as assessed, and a session where everything is skipped scores 0. A question
  without a rubric cannot be scored, as today.
- This replaces "an unscored question is never counted as zero" (settled 11/11) **for explicit skips only**.
  It stops a Candidate from raising the score by skipping the hard questions.
- A skipped follow-up changes no score: the core question is graded on its answers.
- The labels appear in the report's question list, which shows once the evaluation completed, as today.

## Data

One migration (000062):

- `conversation_turns.skipped boolean NOT NULL DEFAULT false`, with `skipped` implying `answer IS NULL`. A
  skip stores a turn like any answer, which keeps question order and reconnect as they are. The column is
  needed because an answer also becomes NULL when transcript retention expires.
- `interview_questions.stt_failed_at timestamptz`.

## Approaches

| Approach | Trade-off |
|---|---|
| **A skipped turn (picked)** | Position, `NextCore`, reconnect and end reason work unchanged. Every reader of turns must know a turn can be a skip. |
| A flag on the assigned question only | Readers of turns are untouched, but the next question is derived from the turn count, so that rule would have to change, and a follow-up skip has nowhere to go. |
| Store the text "I don't know" as the answer | No migration, but the report cannot tell it from a real answer and the grader decides the score. |

## Decided while writing

- Confirming a skip after the time limit is accepted like a typed answer: it is the Candidate's action. A
  draft left unconfirmed at zero is still stored, as today.
- `answered_count` (session, history, admin) counts passed questions, skipped ones included: it drives
  progress and completion. The report's "answered X of Y" notice counts only real answers.
- Recordings rejected before transcription (too large, chunk order, longer than 3 minutes) and microphone
  problems the browser never sends are not marked.
- Silence recorded on purpose is marked as a failure. It gains nothing in the score, only keeps one practice
  question out of the Roadmap.

## Not in this ticket

Silence and thinking time (KAN-411), stopping early on weak answers (KAN-391/392), STT confidence hints
(KAN-390), a recruiter setting to forbid skipping.

## Acceptance

- Practice: skip question 2, finish. The report shows Skipped with 0, the transcript has no answer for it,
  the Roadmap topic takes a 0, and no follow-up was asked.
- Recruitment: skipping a hard question does not raise the overall above answering it badly.
- Skip a follow-up: the next core question comes and the core score is unchanged.
- Skip while recording: the recording is dropped and nothing is transcribed. Cancel keeps recording.
- Drop the network around a skip: it is stored once and the room shows the next question.
- A recording that fails, then the time runs out: the report says the recording failed, not skipped.
- Checked once on a real stack with a real voice and a real follow-up model (ask before spending quota).
