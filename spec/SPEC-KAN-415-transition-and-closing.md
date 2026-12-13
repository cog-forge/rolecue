# KAN-415 · Topic-transition lines and a closing that fits how the session ended

**Status:** approved 2026-12-13 with four decisions (see Decisions). [Jira KAN-415](https://sp26-sep490.atlassian.net/browse/KAN-415).
Part of the [interview realism spec](SPEC-KAN-388-interview-realism.md) (row "Mở đầu và chuyển chủ đề" and
row "Hết giờ hoặc kết thúc sớm"). Builds on the opening greeting (protocol §4.3), the reaction before the next
turn (§4.2.1), the time limit ([protocol §3.2](../docs/interview-ws-protocol.md)) and the early stop of
[KAN-392](SPEC-KAN-391-interview-policy.md). Contract: [WebSocket protocol](../docs/interview-ws-protocol.md).

## Intent

A real interviewer does two things the room does not do yet:

1. When the conversation moves to a different subject, they say so before asking ("Alright, let's turn to a
   different area."). Today the avatar jumps from one core question to an unrelated one.
2. When the interview ends, they close it in a way that fits what happened: a normal thank-you when every
   question was asked, "that's all the time we have" when the clock ran out, a neutral thank-you when the
   session stopped early. Today the room goes silent and opens the report the moment the last answer is stored.

Both lines are **fixed English phrase pools, no model call, no cost**. They are spoken, never stored, never
graded. They are what the interviewer *says*, not a question and not an answer.

## Behaviour

| Moment | What the Candidate hears | Rule |
|---|---|---|
| First core question | Greeting only (existing). | No transition: there is no previous topic. |
| Core question *k* ≥ 2, same topic as the last core question | The question (with the usual reaction, §4.2.1). | Unchanged. |
| Core question *k* ≥ 2, **different** topic | One transition line, then the question. | Replaces the reaction for this turn (one lead-in per turn). |
| Follow-up | Unchanged. | A follow-up shares its core question's topic: never a transition. |
| Topic of either question unknown | One transition line, then the question. | Decision 1: when we cannot tell, treat it as a change and say a neutral line. |
| Last answer stored → `completed` | Closing line "completed", then the room ends. | |
| Recruitment time limit ran out → `timed_out` | Closing line "time up". | After the answer in progress is stored (protocol §3.2). |
| Three weak core questions → `stopped_early` | Closing line "neutral", no reason given. | Never says the Candidate did badly (KAN-391: "khép lại trung tính"). |
| Candidate leaves → `left`, or `abandoned` | **No spoken line.** | Decision 2 below. |

- **Not a question, not an answer.** Transition and closing are never stored, never counted in
  `question_count` or `answered_count`, never graded, and feed nothing into scores, the adaptive step
  (KAN-394), the steering signal, the early-stop rule or the time limit's clock. The server writes nothing
  to the database for them.
- **Practice and recruitment both get them.** The lines are neutral wording, not content (recruitment only
  plays recruiter-approved *content*; this is the same kind of line as the greeting and the reaction).
  The closing never mentions a score, a report, feedback, an outcome or a hiring decision.
- **Same mechanism as the reaction, no second one.** The transition is a new reaction state
  (`ReactionTransition`) in the existing pools (`domain/reaction.go`), picked by `PickReaction`: fixed
  English lines, random pick, never the same line twice in a row within a stream, no silence draw. It travels
  as the lead of the same `interviewer.turn` (text, audio, visemes, words and cues cover the line and then the
  question) exactly like a reaction, so **the protocol does not change for transitions**.
- **Closing is one new small thing**, because nothing is spoken after the last answer today:
  a `closing` turn, below.

### Topic: when "the subject changed"

A core question's **topic key**, read when the next core question is delivered, no migration:

| Session | Topic key | Source |
|---|---|---|
| Practice | the question's primary Roadmap topic | `core_questions.roadmap_item_id` (migration 035; NULL = not mapped) |
| Recruitment | the Question Bank topic the posting question was copied from | `core_questions.source_bank_question_id` → `reusable_questions.topic_id` (NULL when the question was written for the posting, not copied) |

A transition is spoken when the keys **differ or either one is unknown** (NULL). It is skipped only when both
keys are known and equal. The previous core question is the last *core* question asked (follow-ups share their core's topic).
The comparison uses the question actually **asked** (KAN-394 may have swapped in a variant), read from
`interview_questions.core_question_id`. A practice session focused on one Roadmap topic
(`interviews.focus_item_id`) never has a change. The line never names the topic and is worded so that it reads right whether the topic really changed or is
merely unknown ("the next area", not "a different subject"); no recruiter-written or generated text is ever
echoed.

### Pools (fixed English, no question mark, no praise, no score; a transition is one short sentence, a closing at most two short sentences and 16 words)

Transition (new state, 8 lines; each reads on its own because it replaces the reaction):

1. "Alright, let's move on to the next area."
2. "Thanks. Let's turn to another topic."
3. "Okay, I'd like to switch gears now."
4. "Alright, let's look at something new."
5. "Thank you. Now for the next topic."
6. "Alright, changing direction a little."
7. "Okay, let's shift to another subject."
8. "Thanks for that. Moving on to the next area."

Closing, one pool per end reason (4 lines each; same pools for practice and recruitment):

| Reason | Lines |
|---|---|
| `completed` | "That was my last question. Thank you for your time today." · "That brings us to the end. Thank you for talking with me." · "That's everything I wanted to ask. Thank you for your time." · "We've covered all the questions. It was nice talking with you." |
| `timed_out` | "We've run out of time, so we'll stop here. Thank you for your time." · "That's all the time we have. Thank you for talking with me." · "Our time is up, so let's end here. Thank you for joining me." · "We're out of time for today. Thank you for your answers." |
| `stopped_early` | "Thank you for your time today. I have what I need, so we'll wrap up here." · "That's all I need for now. Thank you for talking with me." · "I think we've covered enough, so we'll end here. Thank you for your time." · "Thank you for joining me today. We'll wrap up here." |

A test checks every pool, as whole words, against these banned words: `correct`, `incorrect`, `wrong`, `right`,
`great`, `excellent`, `good`, `score`, `report`, `result`, `hired`, `offer`, `fail`, `weak`, `unfortunately`
("Alright" is not the word "right").

## Closing turn: protocol change (append-only)

Today the end is `session.sync(completed)` → `session.completed` → close 1000, and the client stops playback
on `session.completed` and leaves for the report. The closing line needs a turn the client plays first.

| | Value |
|---|---|
| Message | `interviewer.turn` with `kind: "closing"` (new value next to `greeting`, `core`, `follow_up`) |
| `position` / `question_number` | `answered_count + 1` / `0`. It takes no answer and is never the open turn: the server closes the socket right after `session.completed`, so no command can target it. |
| Content | `text`, audio, visemes, blend shapes, words and cues like any turn. Cues: `friendly` + a nod for `completed` and `stopped_early`; `neutral` + nod for `timed_out`. Text-only (no voice or failed synthesis) when speech fails, never blocks the end. |
| Order | `interviewer.turn(closing)` → `session.sync(completed)` → `session.completed` → close 1000. |

Key point: **the session is already ended and evaluation already started before the closing is sent.** The
closing is presentation only. A server crash, a dropped socket or a failed synthesis loses the line and nothing
else. The server bounds the synthesis (reuse the engine's speech timeout) and sends text-only on failure.

Client (append-only changes to the shared hotspots):

- `transport/protocol.ts`: `kind` enum gains `closing`.
- `session/interview-session.ts`: on `session.completed`, if the open turn is a `closing` turn that is still
  playing, do not call `playback.stop()`; the phase still becomes `COMPLETED`. A `closing` turn is not an open
  question: no answer UI, no `turn.played` wait.
- `components/interview-room.tsx`: the redirect to the report waits until the closing finished playing, the
  Candidate skips it, or a cap of 15 s passes (the existing `REPORT_REDIRECT_MS` timer, plus the recording
  upload for recruitment, still apply). The caption shows the closing text like any turn.
- **Skip button** (client only, no message to the server: the session is already ended): while a closing plays
  the room shows a "Skip" control; one tap stops the closing audio and releases the redirect at once. Style and
  placement follow the existing room controls (`room-speech-controls.tsx`); label under
  `candidate.interviewRoom.closing.skip`.
- i18n (`en` and `vi` catalogs): only `candidate.interviewRoom.closing.skip` (the lines themselves come from the server).

Rollout: **deploy the frontend first**, then the API. An old client would fail to parse the unknown `kind`;
a new client with an old API simply never sees a closing.

## Reconnect and "never play a line twice"

| Case | Result |
|---|---|
| Reconnect while a question that opened with a transition is open | The turn is re-sent **without** the transition (same rule as the reaction, protocol §8). A line already played is never replayed. |
| Reconnect before the transition was heard | The line is lost, the question is asked plain. Better than replaying. |
| Connect to a session that already ended (any reason) | `session.sync(completed)`, `session.completed`, 1000. **No closing**, ever: the closing plays only on the socket that ended the session in-stream, right after an answer. |
| Connect after time ran out and this connect ends the session | No closing (connect path). The Candidate goes to the report. |
| Another tab took over the stream | The superseded socket stops before the turn; only the active socket speaks the closing. |
| Leave (REST) or abandonment ends the session while a socket is open | `endedElsewhere`: sync + completed + 1000, no closing. |

## Edge cases

| Case | Result |
|---|---|
| Time runs out while the transition turn is being prepared | The existing check before sending (`timeRanOut` → `EndIfTimeUp`) ends the session as `timed_out`; the question and its transition are dropped, the `timed_out` closing is spoken. |
| Time runs out during the last answer | Answer stored, session ends `timed_out` (protocol §3.2), closing is `timed_out`, not `completed`. |
| Early stop and last position coincide | The reason on the stored session wins (`completed` if the last answer ended it, else `stopped_early`); the closing follows the stored `end_reason`, never a guess. |
| Closing synthesis slow or failing | Text-only closing after the speech timeout; the end is not delayed past it. |
| No voice configured | Text-only turns, as for every other line. |
| Question with unknown topic (practice unmapped, recruitment written for the posting) | A transition line, as for a change. Decision 1. A session of only such questions therefore opens every core question after the first with a transition line and has no clear-reaction there; follow-ups keep their `probe` reaction. |
| One-question session | No transition possible; closing only. |
| TTS cache | Pool lines repeat across sessions and hit the existing `(voice, text)` cache. |

## What is stored

Nothing. No table, column or migration (079 stays free). `Delivery` (in-memory) gains one field,
`TopicChanged bool`, set by the repository when it delivers a core question after a stored answer. The
repository reads the two topic keys in the query that already loads the question.

## Decisions (confirmed by the user 2026-12-13)

1. **Unknown topic is treated as a change**: one neutral line. The wording avoids claiming a different subject.
2. **`left` and `abandoned` get no spoken closing.** Leave is a REST call and the room opens the report right
   after it; for `abandoned` nobody is there. (Jira lists completed, time up and stopped early only.)
3. **The closing can be skipped** with a button, so a Candidate never has to listen to it. The 15 s cap stays
   as a safety net.
4. **Wording is the implementer's call**; the pools above are final unless the user edits them later.
5. One lead-in per turn: a transition replaces the reaction instead of stacking on it.
6. Random pick, not a per-session seed: the reaction already picks randomly with a no-repeat guard and the
   closing plays once.

## Test plan

Backend (test first, `cd api`):

- `domain`: pools are non-empty; every line is one sentence, no `?`, within 14 words, free of the banned words;
  every closing reason has a pool and `left`/`abandoned` have none; `PickReaction(ReactionTransition, …)`
  never returns the previous line and never draws silence.
- `domain`: topic comparison table: both known and equal (no line), known and different, one NULL, both NULL (line), follow-up in between (compares core to core).
- `runtime` (fakes): transition replaces the reaction on a changed-topic core turn; absent on same known topic,
  first question and follow-up; present for a different or unknown topic; cues of the turn cover lead then question; the stored question text is
  unchanged; a reconnect re-sends the open turn without the lead.
- `runtime`: closing is sent exactly once before `session.sync(completed)` for `completed`, `timed_out` (answer
  stored then time up, and time up while preparing the turn) and `stopped_early`; not sent for `left`,
  `abandoned`, a connect to an ended session, or a superseded socket; text-only when synthesis fails or the
  session has no voice; the end is not delayed past the speech timeout.
- `runtime`: the closing never becomes the open turn (`c.current` stays nil) and the socket closes with 1000 right after `session.completed`.
- Integration (`go test -tags=integration -count=1 ./internal/features/interview/tests -run …`, one package at a
  time): after a full session with transitions and a closing, `conversation_turns`, `interview_questions`
  (`asked_at`, `core_question_id`, `difficulty_step`, `choice_reason`), `answered_count`, the deadline and the
  evaluation inputs are identical to a run with both features off.

Frontend (`cd frontend`): `bun run typecheck`, `bun run lint`, `bun run test`.

- Schema accepts `kind: closing`; the session keeps playing a closing turn through `session.completed` and
  ends in `COMPLETED`; the redirect waits for the end of playback, the skip tap or the 15 s cap; the Skip
  control shows only while a closing plays and stops it; no answer UI for it.
- `scripted-transport`: a scripted session ending with a closing for each of the three reasons.

Real-stack check (required, `bash ~/.cache/kan415-dev/start.sh`, http://localhost:4160): practice session over
at least two Roadmap topics (transition between topics, none within one); complete; early stop with three weak
answers; recruitment with a 1-minute limit for time up; leave; reconnect right after a transition turn and
right after the closing. **This uses real TTS for a few short lines, so the run waits for the user's go**
(rule: ask before quota tests).

Quality gate: `cd api && make check`, then `make test-race` and `GOTOOLCHAIN=go1.27.N make vuln` as CI does.

## Out of scope

Naming the topic in the line or generating the line with a model (option C of the reaction plan); lines that
react to answer quality; a closing for `left` and `abandoned`; per-posting or per-recruiter custom lines;
Vietnamese lines (interviews are English only); a server-side skip message; changing the greeting, the reaction pools or their silence
rate; the report, the history list or the final-score screen; a new env switch (greeting and reactions are
always on in `provider/interview_live.go`, these follow them); a migration.

## Open questions

None. Raise anything new in the PR.
