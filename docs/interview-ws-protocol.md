# Live Interview WebSocket Protocol (v1)

This is the authoritative contract between the live interview room (KAN-249) and the interview engine
(KAN-52, bounded follow-ups KAN-56). The server is authoritative: it decides which question is asked,
whether a follow-up is asked, when the session listens, when an answer counts and when the interview ends. The client renders what the server says and reports
two facts only: that the interviewer turn finished playing, and the Candidate's answer. A spoken answer is
first a **draft**: the Candidate confirms it, records it again or adds to it (KAN-389).

Code: `api/internal/features/interview/runtime` (engine, hub, STT boundary) and
`api/internal/handler/interview_live_handler.go` (upgrade). `docs/IMPLEMENTATION_PLAN.md` §2 is stale and
superseded by this document.

## 1. Connection

```
GET {NEXT_PUBLIC_API_BASE_URL}/interviews/{id}/live
Sec-WebSocket-Protocol: rolecue.interview.v1
```

Browser: `new WebSocket(url.replace(/^http/, "ws"), ["rolecue.interview.v1"])`. The session cookie is
sent automatically; there is no token in the URL.

The session must already exist: it is started (and charged, or its recruitment slot consumed) only by
`POST /interviews`. The socket never charges, never consumes a slot and never creates a session, so
connecting, reconnecting and resuming are always free.

Checks before the upgrade, answered as plain HTTP (the browser only sees a failed connection, close code
1006 without an `open` event; call `GET /interviews/{id}` to learn why):

| Status | Cause |
|---|---|
| 400 | The id is not a UUID. |
| 401 | No valid Better Auth session (the same `RequireAuth` middleware as every API route). |
| 403 | `Origin` missing or not in `CORS_ALLOW_ORIGINS` (cross-site WebSocket hijacking guard), onboarding not finished, or the user is not a Candidate. |
| 404 | The session does not exist or belongs to another Candidate. |

After the upgrade the server checks the subprotocol. A client that did not offer
`rolecue.interview.v1` is closed with `4000`.

**One socket per session.** A newer connection to the same session takes over: the older socket is
closed with `4001` (for example a second browser tab). Single API instance only; scaling out needs a
shared hub (KAN-67).

## 2. Envelopes

All frames are UTF-8 JSON text frames. Binary frames are a protocol error.

Server to client:

```json
{ "v": 1, "stream": "8d0b8e2c-…", "seq": 12, "type": "interviewer.turn", "reply_to": "c-17", "data": { } }
```

- `v`: protocol version, always `1`.
- `stream`, `seq`: ordering. `seq` starts at 1 and grows by exactly one for each message the server
  sends for the session. It continues across reconnects for as long as the API process keeps the
  session's stream (30 minutes after the last socket closes). A new `stream` value (API restart, or a
  stream that expired) restarts `seq` at 1.
  - Ignore a message whose `seq` is not greater than the last one seen on the same `stream`.
  - A gap across a reconnect is normal: messages written to a dead socket are lost. The `session.sync`
    that opens every connection is the full state, so nothing has to be replayed.
- `reply_to`: the `id` of the client message this one answers, when there is one.

Client to server:

```json
{ "v": 1, "id": "c-17", "type": "answer.audio", "data": { } }
```

- `v` must be `1`. Unknown fields, unknown types and malformed JSON are protocol errors.
- `id`: client message id, required on `turn.played`, `answer.text`, `answer.audio` and `answer.skip`; optional on
  `ping`. 1 to 64 characters of `A-Z a-z 0-9 _ -`. Use a fresh id per command (a UUID is fine).

### Idempotency

Two independent guards; neither can advance the session twice.

1. **Message id.** The server remembers the ids of the last 256 commands it accepted for the session
   (across reconnects, for the life of the stream). Repeating one gets `ack` with `duplicate: true` and
   has no effect. A command that failed is not remembered, so it may be retried with the same id.
A recording is also guarded by `base_take` (§5): one that builds on an older draft than the stored one was
already applied and is answered with the current `answer.draft`, without transcription. `answer.confirm`
names the draft's `take`, so it never confirms text the Candidate did not review.

2. **Position (durable).** Every answer names the `position` it answers: the turn's place in the
   conversation (§4.1). An answer for a position that is
   already stored is acknowledged with `answer.accepted` and `duplicate: true`, without running STT or
   writing anything. This holds after an API restart too, because it reads the stored turns.
   Repository-level: one stored turn per `(interview_id, position)` (unique constraint).

## 3. States

The server announces each state change with a `state` message, before any content for the new state.
`session.sync` carries the state a connection starts in.

| Server state | Meaning | Frontend machine (`interview-machine.ts`) |
|---|---|---|
| (socket opening) | Handshake in progress. | `CONNECTING` |
| `interviewer_speaking` | A question is out; the client plays it (or shows it as text). | `ASSET_LOADING` on first sync, then `INTERVIEWER_SPEAKING` |
| `listening` | The server accepts an answer for the current position. | `LISTENING` |
| `processing` | The answer arrived; STT or persistence is running. | `PROCESSING_ANSWER` |
| `transitioning` | The answer is stored; the next turn is being prepared, or the session is completing. | `TRANSITIONING` |
| `completed` | The session ended (all answered, the Candidate left, or it was abandoned) and evaluation has started. | `COMPLETED` |
| (socket lost) | Abnormal close or ping timeout. | `RECONNECTING` |
| (close 4001 / 4003 / 4000) | Not recoverable by reconnecting. | `TERMINATED_EARLY` / `FATAL_ERROR` |

```
connect ─► session.sync(interviewer_speaking, position 0) ─► interviewer.turn (kind greeting)
        ─► client: turn.played ─► state(listening, position 0)
        ─► client: ready ─► state(transitioning) ─► state(interviewer_speaking) ─► interviewer.turn (position 1)
        ─► client: turn.played ─► state(listening)
        ─► client: answer.audio … final ─► state(processing) ─► answer.draft ─► state(listening)
        ─► client: answer.confirm ─► state(processing) ─► answer.accepted
        ─► state(transitioning) ─► state(interviewer_speaking) ─► interviewer.turn   (next position)
        … last answer ─► state(transitioning) ─► [interviewer.turn (kind closing), §4.4] ─► state(completed) ─► session.completed ─► close 1000
```

A session with a stored answer skips the greeting lines (§4.3). The next position is a core question or
a follow-up (`kind`); the flow is the same for both. A typed answer has no draft: `answer.text` goes
straight to `answer.accepted`, and so does a skipped question (`answer.skip`, §5). While
`transitioning`, the server may decide a follow-up (§4.2), which is bounded by
`INTERVIEW_FOLLOW_UP_TIMEOUT`.

There is **no pause** (decision 2026-11-03): v1 has no `paused` state and no pause command. Leaving
ends the interview (§3.1).

### 3.1 Leaving and other endings

A session ends in exactly one way on the server: one end path, shared by the four endings below. It
sets `completed_at` and `end_reason` once, moves a recruitment Application from `interview_eligible` to
`interviewed`, and starts the evaluation once. Core questions never answered stay without a turn
(`null` in the report). Nothing is charged, refunded or consumed again: the charge and the slot belong to
the start. The end path is idempotent, so a double click, two tabs or a reconnect racing a leave all see
the first ending.

| `end_reason` | Who ends it | How |
|---|---|---|
| `completed` | The server, after the last answer (and its follow-ups) is stored. | The socket flow above. |
| `left` | The Candidate, before every core question is answered. | `POST /interviews/{id}/complete` (REST, not a socket command). |
| `abandoned` | The System Handler, after `JOBS_ABANDONED_SESSIONS_TIMEOUT` (15 min) without activity. | A background job. |
| `timed_out` | The server, when a recruitment session's time limit ran out before every core question was answered (§3.2). | The next turn boundary; a background job for a dropped socket. |
| `stopped_early` | The server, after three core questions in a row ended weak or off focus, before the last one (KAN-392, `spec/SPEC-KAN-391-interview-policy.md`). A skipped core question counts as weak; a question with no signal (the model failed) breaks the run. The Admin switch `adaptive_interview` in business settings turns it off. | The turn boundary after the third such question ends: `answer.accepted`, then `session.sync` in state `completed` and `session.completed`. |

**Leave is REST, not a socket message.** The room's Leave asks for confirmation, shows "submitting…",
calls `POST /interviews/{id}/complete` and opens the report. REST works while the socket is
reconnecting, and it is the same end path the socket uses. Calling it after every core question was
answered ends the session as `completed`.

When a session ends outside its socket (a leave, another tab's leave, an abandonment), the socket that
drives it on this API instance sends `session.sync` with `state: completed`, then `session.completed`,
and closes with `1000`; the client goes to the result. A socket on another instance learns it at its
next command. An answer that arrives after the end is not stored. A connection opened after the end gets
the same `session.sync(completed)`, `session.completed` and `1000`: a left or abandoned session can
never be resumed.

**An accidental disconnect is not a leave.** A dropped socket keeps the session; reconnecting before the
abandonment timeout continues the same session (§8).

### 3.2 Interview time limit (recruitment only)

A recruitment session whose job posting sets `interview_duration` (1 to 120 minutes) has that much time.
The clock starts when the first core question is delivered (`min(interview_questions.asked_at)`); the
greeting, avatar loading and preflight do not count: while the greeting plays the server only peeks at the
first question and delivers it after `ready`. Practice sessions and postings without a duration
have no limit. The server alone decides, with its own clock.

- **Time up never cuts an answer.** An answer recorded while the time runs out is still accepted and
  stored. A recording that ends after the deadline is stored at once, without review: `answer.accepted`
  follows `state(processing)`. If storing it fails, `answer.draft` is sent before the `error`, and the room
  confirms that draft. An open draft is stored as the answer by whatever ends the session for the
  time limit (the room confirms it when its countdown reaches zero; otherwise a connect,
  `POST /interviews/{id}/complete` or the background job below). At the next turn boundary (after `answer.accepted`, and on every connect or reconnect) the
  server checks the deadline; once reached it asks no follow-up (no LLM call) and no further question.
  It ends the session as `timed_out` (also when that late answer was the last core question), then sends
  `session.sync(completed)` and `session.completed` with `end_reason`, and closes with `1000`. A follow-up
  decision or the interviewer's speech that runs past the deadline is checked again before the turn is
  sent, so no question goes out after it.
- REST follows the same rule: `POST /interviews/{id}/turns` after the deadline stores the answer and
  returns the ended session (no `current_question`), resume refuses with `INTERVIEW_COMPLETED`, and a
  leave after the deadline ends the session as `timed_out`.
- Scoring is the same as a left or abandoned session: only what was answered is evaluated, no minimum.
- Every other ending (Leave, abandonment) drops an open draft. All endings clear the open follow-up.
- A `repeat` or a `clarify` (§5) of the question that is still open is allowed after the deadline: it is not a
  new question, and the clock does not stop for it. Neither extends, stops or restarts the clock.
- **Dropped socket.** The `interview.timed_out_sessions` job (same switch and interval as the abandonment
  job) ends a session whose deadline passed more than 5 minutes ago (the 3-minute answer cap plus
  transcription and margin), so a session nobody answers in anymore still ends.
- The client gets `time_limit_seconds` and `deadline` in `session.sync` and `deadline` in
  `interviewer.turn` (the first question sets it). It shows the time left as
  `deadline - (client now + (server_time - client time at sync))`, warns calmly near the end, and when it
  reaches zero during an answer says "finishing after this answer" instead of blocking the Candidate.

**Abandonment.** The last activity of a session is derived from what is stored: the start, the latest
question delivered (`interview_questions.asked_at`) and the latest answer stored
(`conversation_turns.answered_at`), or the latest recording of a draft (`answer_drafts.updated_at`). An answer lasts at most 3 minutes, so a session with none of these
for the timeout is abandoned even if a socket is still open; a reconnect alone does not count as
activity. A recruitment session is abandoned only while its window is open; after the deadline the
Application expiry pass owns it. The job runs every `JOBS_ABANDONED_SESSIONS_INTERVAL` (1 min), takes a
PostgreSQL advisory lock (safe with several API instances) and checks the activity again under the
session lock before it ends anything.

## 4. Server messages

### 4.1 Positions, question numbers and progress

A session asks `question_count` core questions (sampled once when it starts, `INTERVIEW_QUESTION_LIMIT`)
and at most `INTERVIEW_FOLLOW_UP_LIMIT` follow-ups after each of them.

| Field | Meaning |
|---|---|
| `position` | The turn's place in the conversation: 1, 2, 3, … across core questions and follow-ups; 0 for the opening greeting (§4.3); stored turns + 1 for the closing line (§4.4), or the last reverse turn + 1 after a reverse-question phase (§4.5). Answers and `turn.played` name it. It is the number of stored answers plus one. Identify the open question by `position`, `kind` and `question_number` together so an older server that reuses a position cannot receive the wrong answer. |
| `question_number` | The core question the turn belongs to, 1..`question_count`. A follow-up has its core question's number. The greeting and the closing line have 0. |
| `kind` | `greeting`, `core`, `follow_up` or `closing`. |
| `question_count` | The number of core questions. Follow-ups never change it. |
| `answered_count` | The number of stored answers, follow-ups included, which is also the last answered position. Use it for the idempotency rules, not for progress. |

**Progress** counts core questions: show "Question `question_number` of `question_count`". A follow-up
keeps its core question's progress and is labelled as a follow-up ("Question 3 of 8 · Follow-up").
Without follow-ups (`INTERVIEW_FOLLOW_UP_LIMIT=0`, or none decided), `position` equals `question_number`
and every turn is `core`, exactly as before KAN-56.

Example with follow-ups: core 1 (`position` 1, `question_number` 1), follow-up (2, 1), core 2 (3, 2),
core 3 (4, 3), follow-up (5, 3). While the greeting is open, show "Introduction" instead of a question
number.

### 4.2 Follow-ups

Right after a **new** answer is stored on a live socket, the server decides whether to ask a follow-up
before it delivers the next core question. A skipped question is never probed (§5), and the decider is told
not to probe an answer that only says the Candidate does not know:

- The decision is made by a decision provider behind `FollowUpDecider` (default: one call to the
  configured LLM; no vendor is selected, Decision 14). The Candidate's answers are untrusted data; the
  provider never follows instructions inside them.
- It is bounded by `INTERVIEW_FOLLOW_UP_TIMEOUT` (5 s). On timeout, a provider error or an output that
  breaks the contract (not one short English question on one line), no follow-up is asked and the next
  core question follows. The Candidate never sees an error for it.
- The loop is bounded whatever the provider returns: at most `INTERVIEW_FOLLOW_UP_LIMIT` follow-ups per
  core question, counted from the stored follow-up answers. The session completes after the last core
  question and its follow-ups.
- The server freezes a follow-up on its core question before sending it (KAN-409). The stored text,
  first delivery time and cues survive a lost socket, takeover or API restart. An answer moves it to
  `conversation_turns` as a `follow_up` turn. Ending the session clears any open follow-up. This
  supersedes the reconnect behavior in the 2026-11-03 version of Decision 14.
- A socket superseded while its answer was being stored still decides that answer's follow-up before it
  stops; the new socket waits for it and delivers it.
- REST never shows or takes a follow-up. `current_question` is the next core question, and answering it
  with `POST /interviews/{id}/turns` drops the open follow-up.
- A reconnect does not call the decider, and a replay of an answer already reflected in the sync is
  acknowledged as a duplicate. A reconnect on another API
  instance may deliver the next core question while a follow-up is still being decided. A late decision
  cannot replace a core question that was already frozen at that position.
- The decider's reason is internal. Never sent: the reason, the bank, other questions.
- The decider may attach up to 4 performance cues to its question (word index plus an emotion or a
  gesture from the bounded vocabulary, KAN-250). Anything outside the vocabulary, past the question's
  words or duplicated drops the whole list; the question is still asked, with rule-based cues.

### 4.2.1 Reaction before the next turn

After a new answer, the turn that follows (the follow-up, or the next core question) may open with one
short spoken reaction, so the interviewer does not move straight to the next question:

- The reaction is a fixed English line (no model call, no praise, no score) from a pool chosen by the
  follow-up decision: the decider declined (`clear`, spoken on about three of four turns), a follow-up
  follows (`probe`), or no follow-up was asked for another reason (`neutral`). It says what the
  interviewer does next, never that the answer was right or wrong.
- It is part of the same `interviewer.turn`: `text`, the audio, `visemes`, `blend_shapes`, `words` and
  `cues` cover the reaction and then the question. Clients change nothing: show `text` as the caption.
- It is never stored. A stored follow-up and the text the evaluation reads are the question alone, and a
  reconnect re-sends the turn without the reaction (§8). The last answer completes the session, so it gets
  no reaction.
- The same line is never spoken twice in a row within a session stream.
- **Transition (KAN-415).** When the next turn is a core question on a different topic than the last core
  question, or when either topic is unknown, the lead is a fixed transition line ("Alright, let's move on to the
  next area.") instead of the reaction: one lead-in per turn, same `interviewer.turn`, same rules (never stored,
  never replayed on reconnect, never twice in a row). The topic of a practice question is its Roadmap topic, that
  of a recruitment question the Question Bank topic it was copied from. A follow-up and a restored question
  never get one, and the line never names the topic.

### 4.3 Opening greeting

A session with no stored answer opens with the interviewer's greeting, so the Candidate is not asked a
question the moment the room opens (UX feedback 2026-12-01):

- It is an `interviewer.turn` with `kind: greeting`, `position: 0`, `question_number: 0`, spoken and cued
  like any turn (`friendly` + `greet`). Its text is a fixed English template: the avatar's name, the role
  profile or job posting title, the company for recruitment, and the number of core questions. Missing
  parts are left out.
- It takes no answer: `answer.text` or `answer.audio` for position 0 is `INVALID_STATE`. It is never
  stored, never scored and never counted in `question_count` or `answered_count`.
- `turn.played` for position 0 moves to `listening` as usual. The first core question follows only after
  the client sends `ready` (§5), which is also accepted while the greeting still plays, to skip it.
- The server remembers the `ready` for the session's stream (§6, 30 minutes after the last socket). A
  reconnect before `ready` greets again. Once the first core question is delivered, a reconnect restores
  it even after an API restart. The interview time limit starts with that first core question.

### 4.4 Closing line

When an answer ends the session as `completed`, `timed_out` or `stopped_early` (KAN-415), the server first
says a short fixed closing line, chosen by `end_reason` (neutral: no praise, score, report or outcome):

- It is an `interviewer.turn` with `kind: closing`, `position` = stored turns + 1 (after a reverse-question phase,
  the last reverse turn's position + 1), `question_number: 0`, spoken
  and cued like any turn, or text only when speech fails. It is sent right before `state(completed)` and
  `session.completed`; the session is already ended and its evaluation started, so the line is presentation only.
- It takes no answer and is never stored, scored or counted in `question_count` or `answered_count`. The socket
  closes with `1000` right after `session.completed`, so nothing can target it.
- The client keeps playing it through `session.completed`, offers a Skip control, and leaves for the report when
  it ends, is skipped or after 15 seconds.
- It is said only by the socket that ended the session after an answer. A `left` or `abandoned` session has no
  closing line, and a connection to a session that already ended (or one that ends it by connecting) gets
  `session.sync(completed)`, `session.completed` and `1000` only: a line is never replayed.

### 4.5 Reverse questions (KAN-416)

After the last core question and its follow-ups, a session may open a short reverse-question phase in which the
Candidate asks the interviewer questions (`spec/SPEC-KAN-416-reverse-questions.md`). It is never stored as an
answer and never scored.

- **When.** Only when the session would end as `completed` (not after a leave, an abandonment, the time limit or
  an early stop), `INTERVIEW_REVERSE_QUESTION_LIMIT` is above 0, and a recruitment posting has at least one active
  document. Otherwise the session completes as before.
- **The turns.** An `interviewer.turn` with `kind: "reverse"`, `question_number: 0` and
  `reverse: { "index": 1, "limit": 2, "final": false }`. The first one is the fixed invite "Before we finish, do
  you have any questions for me?". `position` is `answered_count + index`: the position the Candidate's next
  question takes. `answered_count` and `question_count` never change during the phase.
- **The Candidate's question** uses `answer.text`, or `answer.audio` then `answer.confirm`, on that position, with
  the usual draft and `base_take` rules; the draft of a reverse question lives with the stream, not in the
  database. It is 1 to 500 characters. `answer.accepted` carries `reverse: true` and the transcript;
  `answered_count` is unchanged. A resend for an earlier reverse position is `duplicate: true`.
- **The reply** is the next `kind: "reverse"` turn: the interviewer's answer followed by "Anything else?" while
  questions remain. The reply is chosen once and frozen; a reconnect re-sends it without asking again.
- **The end.** `reverse.done` (§5) ends the phase, or the last reply has `final: true` and the session completes
  when its `turn.played` arrives. Then the usual completion, with the closing line of §4.4: `session.completed`,
  close `1000`.
- `answer.skip` on a reverse position is `INVALID_STATE`. `repeat` and `nudge` work on the open reverse turn;
  `clarify` is `INVALID_STATE`.
- **Time limit.** Past the deadline before the invite, the session ends `timed_out` as today. Once invited, no
  answer is cut; the next turn boundary after the deadline completes the session with `end_reason: completed`,
  because every core question was answered. The background time-limit and abandonment jobs do the same.

### `session.sync`
First message of every connection.

```json
{
  "session_id": "uuid", "session_type": "practice",
  "state": "interviewer_speaking",
  "question_count": 8, "answered_count": 3, "position": 4, "question_number": 3,
  "resumed": true, "restored_question": true, "evaluation_status": null,
  "server_time": "2026-10-30T10:00:00Z",
  "time_limit_seconds": 1800, "deadline": "2026-10-30T10:25:00Z"
}
```

- `position`: the current turn, or `null` when none is open (`transitioning`, `completed`).
- `question_number`: the current turn's core question (§4.1), `null` exactly when `position` is.
- `resumed`: an earlier connection of this session existed on the same stream.
- `restored_question`: optional, true when the open question was already frozen before this delivery.
  It also works when a reconnect uses a new stream after an API restart.
- `evaluation_status`: only set when `state` is `completed`.
- `time_limit_seconds`: the recruitment time limit (§3.2); `null` for practice and for a posting without
  one. Additive: older clients ignore it.
- `deadline`: when the time runs out, RFC 3339 UTC; `null` without a limit and until the first question is
  delivered. Compare it with `server_time`, never with the client clock alone.
- `voice_interrupt`: true when the Candidate may interrupt the interviewer by voice (KAN-419, §11): a practice
  session, the Admin switch on and Azure Voice Live configured. Read when the connection opens. Additive: older
  clients ignore it.

### `state`
`{ "state": "listening", "position": 4 }`

### `interviewer.turn`
Sent after `state(interviewer_speaking)`. On every reconnect the current turn is sent again with the
same text, because the text is frozen when it is first delivered.

```json
{
  "position": 4, "question_number": 3, "kind": "follow_up", "question_count": 8,
  "text": "Which algorithm would you pick for bursty traffic?",
  "audio": { "mime_type": "audio/mpeg", "data": "<base64>" },
  "audio_status": "ready",
  "visemes": [ { "offset_ms": 0, "id": 0 }, { "offset_ms": 85, "id": 12 } ],
  "blend_shapes": [],
  "words": [],
  "cues": [],
  "deadline": null
}
```

- `deadline`: the time limit deadline as in `session.sync` (§3.2), `null` without one. The first core
  question starts the clock, so its turn is the first message that carries it.
- `kind`: `greeting` (§4.3), `core`, `follow_up` (§4.1), `closing` (§4.4) or `reverse` (§4.5). A follow-up is spoken like a core turn: the same voice, visemes,
  blend shapes and synthesis cache.
- `question_number`: the core question this turn belongs to; show progress with it (§4.1).
- `audio`: `null` when `audio_status` is not `ready`.
- `audio_status`:
  - `ready`: play `audio`.
  - `unavailable`: TTS failed or timed out. Show `text`; the interview continues (Integrations §3.3).
  - `no_voice`: the session has no provider voice and no default is configured. Show `text`.
- `visemes`: Azure viseme ids with their offsets from the audio start. Empty when the synthesizer gives
  none (the REST adapter); the client then lip-syncs from the audio.
- `blend_shapes`, `words`: always present. They are filled when the API runs the Azure Speech SDK (a build
  with the `azure_sdk` tag, KAN-248) and empty with the default REST synthesizer or when one call fell back
  to REST:
  - `blend_shapes`: `[{ "offset_ms": n, "values": [55 numbers] }]` at 60 FPS, in Azure's ARKit order
    (`jawOpen` is index 17), each weight rounded to 3 decimals;
  - `words`: `[{ "offset_ms": n, "duration_ms": n, "text": "…" }]`, without punctuation; show captions from
    `text`, and use `words` only for timing.
- `cues`: always present. Performance cues (KAN-250): how the interviewer performs the line, each an
  emotion or a gesture starting at `offset_ms` from the audio start, sorted by offset.

  ```json
  "cues": [
    { "offset_ms": 0, "kind": "emotion", "name": "encouraging" },
    { "offset_ms": 0, "kind": "gesture", "name": "nod" },
    { "offset_ms": 1375, "kind": "emotion", "name": "curious" }
  ]
  ```

  - `kind` is `emotion` or `gesture`. The vocabulary is bounded and the server never sends anything
    else: emotion ∈ {`neutral`, `friendly`, `curious`, `encouraging`, `thinking`}; gesture ∈ {`nod`,
    `explain_hand`, `lean_in`, `greet`, `listen`}. A client ignores a name it does not know.
  - An emotion cue stays in force until the next emotion cue of the turn; a gesture plays once at its
    offset. The mouth is never a cue: lip-sync owns it.
  - Cues are anchored to words: the server picks a word of `text` and converts it with the matching
    entry of `words`; without word timings it estimates the offset from the speaking rate. They are a
    function of the turn's frozen text, its `kind` and `position` and the synthesized timings, so a
    reconnect re-sends the same cues with the same turn.
  - The greeting (§4.3) is `friendly` + `greet`. Core questions get rule-based cues (no model call): the
    first turn greets (`friendly` + `greet`) unless the greeting already did; any other turn opens with `encouraging` + `nod` and turns `curious` (or `neutral` for a statement) at
    the question; a question of 18 words or more adds `explain_hand`. A follow-up carries the cues its
    decider proposed, validated against the vocabulary, or `curious` + `lean_in`. When the turn opens with
    a reaction (§4.2.1), the reaction gets the cues (`encouraging`, `thinking` or `neutral`, plus `nod`) and
    the question's cues move behind it, anchored to the question's own words.
  - Empty when the turn has no audio (`audio_status` other than `ready`): the line is shown idle and
    neutral. While the API is `processing` or `transitioning`, the client shows thinking on its own.
  - Never sent: the reason for a cue, the decider's output, free-form animation.
- Never sent: the question bank, `core_question_id`, other positions' questions, the follow-up decision's
  reason and evaluation data.

**Why audio is inline base64, not a URL:** the turn arrives atomically, so the text, the audio and the
viseme timeline can never disagree or arrive out of order. There is no second authenticated endpoint or
presigned object to expire during a reconnect, and no link to a recruitment interviewer's audio that
could be shared. The size is small: interviewer audio is 48 kHz mono MP3, about 180 KB for a 15-second
question (about 240 KB as base64). Audio over 3 MiB is not sent (`audio_status: unavailable`). Revisit
with short-lived URLs only if turns become long or audio must be cached by the browser.

### `interviewer.repeat`
The open question said again, answering a `repeat` command (`reply_to`). The data has the shape of
`interviewer.turn`, with the same `position`, `question_number` and `kind`. `text` and the speech open with
a short fixed lead-in ("Of course, let me repeat that.", then "Sure, here is the question again.", then
"No problem, I will say it once more.", then again from the first), followed by the question word for word,
without the reaction that may have opened the turn (§4.2.1). It is not a new turn: the state does not
change, nothing is stored, and the lead-in is never part of the question or the evaluation. When
`audio_status` is not `ready`, the client plays the audio the turn already has, or leaves the text shown.

### `interviewer.clarify`
The open question explained, answering a `clarify` command (`reply_to`; KAN-414). The data has the shape of
`interviewer.turn`, with the same `position`, `question_number`, `kind` and `deadline`, plus `mode`:

| `mode` | Where the words come from | Spoken `text` |
|---|---|---|
| `rephrased` | Practice: a model rephrasing of the question, or, past the Admin caps, the last one again | a fixed lead-in ("Sure, let me put it another way."), then the words |
| `approved` | Recruitment, core question: the explanation the recruiter approved in the question bank | a fixed lead-in ("Sure, let me explain what we are asking."), then the text word for word |
| `original` | Nothing to add (recruitment without an approved text, a recruitment follow-up, the cap reached with nothing stored) or the model failed | a fixed line ("I do not have more to add on this one, so here is the question again." or "Sorry, I could not put it another way just now. Here is the question again."), then the question word for word |

The lead-ins rotate inside each mode. A clarification is not a turn and not an answer: the state does not
change, nothing is stored as a turn or an answer, the question order, the adaptive step and the interview
clock are untouched, and the text is never part of the question, the transcript or the evaluation. The model
never sees the reference answer, the rubric, the probes or the red flags; recruitment never calls a model. When
`audio_status` is not `ready` the client shows the text and plays nothing (the question's own audio would not say
the new words). Why a mode was chosen (cap, model error, no approved text) is never sent.

### `interviewer.nudge`
A short line because the Candidate has not started answering, replying to a `nudge` command (`reply_to`).
The data has the shape of `interviewer.turn` plus `attempt` (1 to 3). `position`, `question_number` and
`kind` are the open question's; `text` is the line alone. The first attempt reassures, the second names the
pause and repeat controls, the third asks the Candidate to check the microphone; lines rotate inside each
group. It is not a turn: the state does not change, nothing is stored, and it is never part of the question,
the transcript or the evaluation. When `audio_status` is not `ready` the client only shows the line.

### `answer.draft`
`{ "position": 4, "transcript": "…", "take": 1, "duration_ms": 8200 }`

What speech-to-text heard, not stored as an answer yet. It answers the final chunk of a recording
(`reply_to`) and is followed by `state(listening)`. On a connect with an open draft it follows
`interviewer.turn` without `reply_to`.

- `take` numbers the recordings of the draft, from 1. A failed recording leaves the draft and `take` as they
  were.
- A draft takes any number of recordings, `replace` and `append` alike.
- `duration_ms`: the speech the draft holds, so the room records an `append` for what is left of 3 minutes;
  0 when the transcriber reports none.
- `low_confidence`: optional boolean. `true` asks the Candidate to check the transcript and suggests a
  retake. The Candidate can still confirm. Appending keeps the hint if either
  recording was marked. Replacing uses the new recording's result. An omitted value means regular review.
- The Candidate can edit the transcript in the room. The edit reaches the server with `answer.confirm` (`text`) or with an
  appended recording (`base_text`); until then `answer.draft` holds the unedited one. The draft is never returned over REST.

### `answer.accepted`
`{ "position": 4, "answered_count": 4, "duplicate": false, "transcript": "…" }`

- `answered_count`: stored answers, follow-ups included (§4.1).

- `transcript` is the Candidate's own answer as stored (trimmed), sent for **practice and recruitment**
  sessions alike so the Candidate can check what was understood. A duplicate carries none. In a recruitment
  room the transcript stays Recruiter-only evidence for every later read; the Candidate sees it only live,
  in their own room.
- `duplicate: true` means the position was already stored; nothing changed.
- `skipped: true` (omitted otherwise) answers an `answer.skip`; it carries no transcript.

### `session.completed`
`{ "evaluation_status": "pending", "end_reason": "timed_out" }`, then the server closes with `1000`. A closing
line (§4.4) comes before it when an answer ended the session. It
follows the last answer, or a `session.sync` in state `completed` when the session ended outside the
socket or ran out of time (§3.1, §3.2). `end_reason` is `completed`, `left`, `abandoned`, `timed_out` or `stopped_early`
(`null` only for sessions ended before reasons were recorded); `GET /interviews/{id}` returns the same.

### `ack`
`{ "duplicate": true }` with `reply_to`: a repeated command id; nothing changed.

### `error`
`{ "code": "STT_NO_SPEECH", "message": "…", "retryable": true, "fatal": false }`

`fatal: true` is followed by a close. The `message` is for logs; show localized copy keyed by `code`.

| Code | Retryable | Fatal | When |
|---|---|---|---|
| `PROTOCOL_ERROR` | no | after 8 | Malformed JSON, unknown type or field, bad `v` or `id`, binary frame. The 8th closes with `4000`. |
| `INVALID_STATE` | no | no | A command not allowed now, such as an answer while `interviewer_speaking`, an answer to the greeting or a confirm without a draft. |
| `DRAFT_OUT_OF_DATE` | no | no | A recording or a confirm that names another take than the stored one. Followed by `answer.draft` when there is one. |
| `INTERVIEW_TURN_CONFLICT` | no | no | An answer for a later position than the current one. Followed by a fresh `session.sync`. |
| `AUDIO_FORMAT_UNSUPPORTED` | yes | no | Unknown `mime_type`, or bytes that do not match it. |
| `AUDIO_TOO_LARGE` | yes | no | The answer exceeds the audio limits (§6). |
| `AUDIO_CHUNK_ORDER` | yes | no | A chunk out of order, or a first chunk without `mime_type`. The partial answer is discarded. |
| `STT_NO_SPEECH` | yes | no | The transcript is empty. The state returns to `listening`; ask the Candidate to answer again. |
| `STT_FAILED` | yes | no | Speech-to-text failed or timed out. A busy provider was already asked up to three times with the same recording. The state returns to `listening` (Integrations §3.2). |
| `ANSWER_TOO_LONG` | yes | no | The transcriber reports a recording, or a draft with its appended part, longer than 3 minutes (plus 5 s grace). The state returns to `listening`; ask for a shorter answer. |
| `VALIDATION_ERROR` | yes | no | The answer text is empty or longer than 8000 characters. |
| `APPLICATION_NOT_ELIGIBLE` | no | yes | Recruitment window closed (24-hour deadline) or the Application was decided. Close `4003`. |
| `RATE_LIMITED` | yes | no / yes | More than `INTERVIEW_LIVE_MESSAGE_RATE` messages a second (burst `INTERVIEW_LIVE_MESSAGE_BURST`). The refused messages are dropped. After 100 refused in a row it is fatal: close `1008`. |
| `INTERNAL_ERROR` | yes | no / yes | Storage or engine failure. Non-fatal: resend the answer. Fatal: close `1011`, reconnect. |

## 5. Client messages

### `turn.played`
`{ "position": 4 }`. The interviewer turn finished playing, the text was shown, or the Candidate stopped
the playback. Moves
`interviewer_speaking` to `listening`. A repeat for the same position, or an older one, is acknowledged
as a duplicate.

### `answer.audio`
One answer is one recording, sent as one message or as consecutive chunks that share the same `id`:

```json
{ "position": 4, "chunk": 0, "final": false, "mime_type": "audio/webm;codecs=opus", "audio": "<base64>", "mode": "append", "base_take": 1 }
```

- Accepted only in `listening`, for the current position.
- `chunk` starts at 0 and increases by one. `mime_type` is required on chunk 0 and ignored after. A
  repeated chunk number is ignored (retransmit). A new `id` while a recording is open discards the open
  one.
- `final: true` on the last chunk; the server then moves to `processing`.
- Read on chunk 0, both optional: `mode` is `replace` (default) or `append`, how the recording applies to an
  open draft; `base_take` is the draft's `take` it builds on, 0 without a draft. A lower `base_take` than the
  stored one is a resend: the server answers with `answer.draft` and ignores the recording. A higher one is
  `DRAFT_OUT_OF_DATE`. With `mode: "append"`, `base_text` is the draft as the Candidate edited it, and the new speech is
  added to that text.
- Formats: `audio/webm` (Opus; Chrome, Edge, Firefox `MediaRecorder` default), `audio/ogg` (Opus),
  `audio/mp4` (Safari `MediaRecorder`), `audio/wav` (tests). Codec parameters are allowed. The first
  bytes must match the container.
- Recommended recorder settings: `new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus",
  audioBitsPerSecond: 32000 })`, collect the blobs, then send the whole recording in chunks of up to
  256 KiB.

**Why one recording per answer, not a live stream:** the STT boundary (KAN-55, local Whisper) transcribes a
whole utterance, and a complete file is a valid container that any decoder accepts. The browser already
detects the end of speech (`voice-activity.ts`). Streaming partial transcripts can be added in a later
version without changing turn semantics.

**Live caption (KAN-418):** while the Candidate records, the room shows what the browser's own speech
recognizer (Web Speech API, `en-US`) hears. It stays on the Candidate's screen and never crosses this
socket; `answer.draft` remains the only transcript the server stores and grades. Azure real-time STT was
not used: the [KAN-417 benchmark](benchmarks/voice/2026-12-14-japaneast-01/report.md) found no clear gain
on short answers, a worse transcript and twice the cost.

### `answer.text`
`{ "position": 4, "text": "…" }`. A typed answer (accessibility fallback, or no microphone). Same rules as
`answer.audio`, without STT. 1 to 8000 characters after trimming.

`answer.text` while a draft is open stores the typed text and drops the draft.

### `answer.confirm`
`{ "position": 4, "take": 2, "text": "…" }`, with an `id`. Stores the reviewed draft as the answer; accepted only in
`listening`. `text` is optional: the transcript as the Candidate edited it, with the limits of `answer.text`. It is what is
stored and scored. What speech-to-text heard is kept next to it (`conversation_turns.heard`), and the owning Recruiter sees
both. The server answers `state(processing)`, `answer.accepted` and goes on as for any answer. A
position already stored is `answer.accepted` with `duplicate: true`.

### `answer.skip`
`{ "position": 4 }`, with an `id`. The Candidate passes the open question on purpose (KAN-410); accepted only
in `listening`, so also with a draft open or a recording half sent, which are dropped. The server answers
`state(processing)`, `answer.accepted` with `skipped: true`, and moves to the next **core** question: no
follow-up is asked, and skipping a follow-up ends the follow-ups of that question. The stored turn has no
answer and is marked skipped. A position already stored is `answer.accepted` with `duplicate: true`.

A skipped core question scores 0. A core question left unanswered after a recording of it failed
(`STT_FAILED`, `STT_NO_SPEECH`, `AUDIO_FORMAT_UNSUPPORTED` from transcription) is marked as such and is not
held against the Candidate.

Other questions left unanswered depend on how the session ended. `left` and `stopped_early`: they score 0, like a
skip. `timed_out`: they are left out of the overall. `abandoned`: they are left out, and a recruitment session
then gets no overall (`partial_session`).

### `ready`
`{}`, with an `id`. The Candidate is ready for the first question: it ends the opening greeting (§4.3),
in `interviewer_speaking` (skipping the rest of it) or in `listening`. The server answers with
`state(transitioning)` (`reply_to` the id), then the first core question. Without an open greeting (a
double click, a `ready` that crossed the first question) it is acknowledged with `ack` `duplicate: true`
and changes nothing. Any data is a `PROTOCOL_ERROR`.

### `repeat`
`{ "position": 4 }`, with an `id`. Asks for the open core question or follow-up to be said again. Accepted
in `interviewer_speaking` and `listening`, without a limit; the server answers with `interviewer.repeat`.
The speech is synthesized without holding up other commands: a repeat asked again while it is pending gets one
reply, to the newest `id`, and a question answered meanwhile gets none.
For the greeting, another position or another state it is `INVALID_STATE`. It writes nothing and is not
activity for the abandonment timeout (§3.1). A client that is recording an answer pauses the recording
until the repeat ends, so the interviewer's voice is not part of the answer. When the browser refuses to play it,
the recording goes on and the Candidate may ask again.

### `clarify`
`{ "position": 4 }` or `{ "position": 4, "ask": "Do you mean the cache layer?" }`, with an `id` (KAN-414).
`ask` (KAN-419) is what the Candidate said when they interrupted by voice: optional, 1 to 300 characters after
trimming (otherwise `PROTOCOL_ERROR`). Practice gives it to the model, which answers the ask about the question
under the same rules, or says "Let me finish the question first." and the question again (`mode` `original`) when
the ask is not about the question. Recruitment ignores it. It is never stored or logged. The Candidate did not understand the open core question or follow-up
and asks for it to be explained, not heard again (that is `repeat`). Accepted exactly where `repeat` is: in
`interviewer_speaking` and `listening`, without a limit on the command; the server answers with
`interviewer.clarify`. For the greeting, another position or another state it is `INVALID_STATE`. It writes no
turn and no answer, is not activity for the abandonment timeout (§3.1) and never changes the clock.

The model rephrasing (practice only) is capped by two Admin settings, `clarifications_per_question` (default 2)
and `clarifications_per_session` (default 8); the count is stored, so a reconnect does not reset it. A request
that would pass a cap is still answered: with the last rephrasing of the question, or the question again.
A `clarify` asked again while one is pending for the position joins it: one model call, one reply to the newest
`id`. A `clarify` and a `repeat` are independent. A reply for a question answered, skipped or moved on
meanwhile is dropped. A dropped socket abandons a pending clarification; the reconnect sends the open question,
not the clarification, and the Candidate may ask again (a rephrasing the model already made counts toward the
cap). The client pauses a recording in progress and the answer countdown while it plays, like a repeat.

### `nudge`
`{ "position": 4 }`, with an `id`. Sent after 15 seconds in which a recording Candidate has not started
speaking; the browser times it. Accepted only in `listening`, for the open core question or follow-up,
without an open draft, at most 3 times per position; otherwise `INVALID_STATE`. The server answers with
`interviewer.nudge`, without holding up the commands sent meanwhile; if the question is answered or drafted
before the speech is ready, no reply follows. The count lives with the stream, so a reconnect does not start it over. It writes
nothing and is not activity for the abandonment timeout (§3.1).

### `reverse.done`
`{ "position": 6 }`, with an `id`. The Candidate's "No more questions" in the reverse-question phase (§4.5), at
the open reverse turn's position (else `INVALID_STATE`). The session completes: the closing line (§4.4), `session.completed`, close `1000`.

### `ping`
`{}`. The server answers `pong` with `reply_to`. Optional: the server also sends WebSocket ping frames,
which browsers answer automatically.

## 6. Limits

| Limit | Value | Why |
|---|---|---|
| Inbound message | 512 KiB | One 256 KiB chunk as base64 (about 342 KiB) plus the envelope. Larger frames close with `1009`. |
| Audio chunk | 256 KiB decoded | Keeps each frame small enough to parse without buffering a whole answer twice. |
| Answer audio | 4 MiB decoded, at most 1024 chunks | Opus at 32 kbps is about 4 KB/s, so 4 MiB is about 17 minutes, far longer than an answer. At 128 kbps it is still about 4 minutes. |
| Answer text | 8000 characters | Same as `POST /interviews/{id}/turns`. |
| Interviewer audio | 3 MiB decoded | Over that, the turn is sent as text (`audio_status: unavailable`). |
| Keepalive | ping every 25 s; closed after 60 s without any frame | Detects dead peers (laptop sleep, network loss) without app-level timers. |
| Write timeout | 10 s per message | A stalled client cannot block the engine. |
| STT timeout | `INTERVIEW_STT_TIMEOUT` (30 s) | Bounds `processing`, retries included. |
| Protocol errors | 8 per connection | Then close `4000`. |
| Stream memory | 30 min after the last socket closes | Keeps `seq` and remembered ids for reconnects. |

**Answer duration: 3 minutes** (product rule, team decision 2026-10-30). The client shows a countdown and
stops the recorder at 3:00. The server enforces it from the transcriber's `Transcript.Duration` (browser
WebM recordings usually carry no duration): a recording longer than 3 minutes plus 5 s of grace is refused
with `ANSWER_TOO_LONG`. While the transcriber reports no duration (the development fake), only the byte
limits above apply; at the recommended 32 kbps, 4 MiB is roughly 17 minutes, so they are a technical
backstop, not the rule. The interview cannot be paused. The Candidate can hold the countdown of a recording
in the browser (KAN-411): nothing is recorded meanwhile, the server is not told, and it is not activity, so a
session without activity for 15 minutes is still abandoned (§3.1).

## 7. Close codes

| Code | Meaning | Client action |
|---|---|---|
| 1000 | Interview ended (after `session.completed`): completed, left, abandoned or timed out. | Go to the result. |
| 1001 | API shutting down. | Reconnect with backoff. |
| 1006 | (Browser-side) connection lost, or refused before the upgrade. | `GET /interviews/{id}`: reconnect with backoff while active. If a room that was connected finds the session completed, try once to read the final `session.sync`. Stop on 401, 403 or 404. |
| 1009 | Message too big. | Fix the client; do not resend the same frame. |
| 1011 | Internal error. | Reconnect with backoff. |
| 4000 | Protocol violation (wrong subprotocol or too many protocol errors). | Do not reconnect automatically. |
| 4001 | Superseded by a newer connection to the same session. | Do not reconnect; tell the Candidate the interview continues elsewhere. |
| 1008 | Message rate exceeded (flood). | Fix the client; do not reconnect automatically. |
| 4002 | The login behind the socket is no longer valid (logged out, locked, password reset). Re-checked every `INTERVIEW_LIVE_RECHECK_INTERVAL` (60 s). | Sign in again; do not reconnect automatically. |
| 4003 | Session no longer accepts answers (recruitment deadline or Application decided). | Do not reconnect. |

## 8. Reconnect and recovery

- Postgres keeps the current core question's text and time, the open follow-up's text, time and cues,
  the provider voice, each stored answer and any draft. An open follow-up does not count as a stored answer.
- After reconnect the server sends `session.sync`, the open `interviewer.turn` without its reaction,
  then `answer.draft` if one exists. A client that finished playing that same turn can report
  `turn.played` immediately. An interrupted turn plays again from the start.
- Discard local recording and typed input if the restored question's `position`, `kind` or
  `question_number` differs. On the same question, the browser can keep an in-progress recording or
  text while reconnecting. A page reload loses input held only in the browser.
- If `answered_count` has reached the submitted answer's position, the answer was stored. A final
  audio chunk that reached the server can produce a draft while the socket is away. The client shows
  that draft for review. If the answer is still pending locally and the same question opens for answers,
  resend the complete command with its original ID. Partial audio uploads are discarded server-side.
- On recruitment timeout, the server stores any open draft, clears the open follow-up, and sends the
  final stored answer count without another question. A recording that stayed only in the browser
  cannot be submitted after that end. Confirmations of an already stored position are idempotent.
- A transition or closing line is never replayed: a reconnect re-sends the open turn without its transition, and a
  connection to an ended session gets no closing line (§4.2.1, §4.4).
- A session whose answers are all stored but which was not completed completes on the next connection, unless it
  is in the reverse-question phase (§4.5): then the open reverse turn is sent again, with its frozen text.
  Reconnecting is free while the session remains open (§3.1).

## 9. STT boundary (for KAN-55)

The engine depends on one consumer-side interface (`runtime.Transcriber`):

```go
type Transcriber interface {
	Transcribe(ctx context.Context, audio Audio) (Transcript, error)
}

type Audio struct {
	Data     []byte // one complete recording, exactly as the browser recorded it
	MimeType string // normalized: "audio/webm", "audio/ogg", "audio/mp4" or "audio/wav"
}

type Transcript struct {
	Text     string        // plain text; empty means no speech
	Duration time.Duration // length of the decoded recording; 0 means unknown
}
```

- Honour `ctx`: the engine applies `INTERVIEW_STT_TIMEOUT`.
- Return `runtime.ErrNoSpeech` for silence (or an empty `Text`). Return `runtime.ErrUnsupportedAudio`
  for audio you cannot decode. Any other error is reported as `STT_FAILED`, and the Candidate may answer
  again.
- Never log the audio or the transcript: recruitment answers are sensitive Recruiter evidence.
- Set `Duration` to the decoded length of the recording. The engine refuses answers longer than 3 minutes
  (plus 5 s grace) with `ANSWER_TOO_LONG`; without a duration it cannot enforce the rule.
- English only (the interview voices are en-US).
- Wiring: add a case for your provider in `provider.ProvideTranscriber` and select it with
  `INTERVIEW_STT_PROVIDER`. Until then the only value is `fake`, a deterministic transcriber that
  returns a fixed sentence for any non-empty audio.

## 10. Configuration (`interview.*`)

| Env | Default | Meaning |
|---|---|---|
| `INTERVIEW_STT_PROVIDER` | `fake` | Transcriber. Only `fake` exists until KAN-55. |
| `INTERVIEW_STT_TIMEOUT` | `30s` | Bound for one transcription (1s to 2m). |
| `INTERVIEW_STT_CONFIDENCE_THRESHOLD` | `0.70` | Mark a spoken draft below this score; `0` turns off hints. |
| `INTERVIEW_DEFAULT_PROVIDER_VOICE_ID` | `en-US-JennyNeural` | Provider voice for sessions without a voice ("Default voice" in setup; team decision 2026-10-30). Empty: such sessions get text-only turns. |
| `INTERVIEW_TTS_CACHE_ENTRIES` | `128` | In-memory cache of synthesized turns per (provider voice, text); `0` disables. |
| `INTERVIEW_FOLLOW_UP_LIMIT` | `1` | Most follow-ups after one core question (0 to 3). `0` turns follow-ups off: core questions only. Follow-ups also stay off when no LLM is configured. |
| `INTERVIEW_FOLLOW_UP_TIMEOUT` | `5s` | Bound for one follow-up decision (1s to 15s); after it the next core question follows. |
| `JOBS_ABANDONED_SESSIONS_TIMEOUT` | `15m` | Inactivity after which the System Handler ends a session as `abandoned` (30s to 24h; §3.1). `JOBS_ABANDONED_SESSIONS_ENABLED` and `_INTERVAL` (`1m`) switch and pace the job. |

## 11. Listen socket (KAN-419)

Voice interruption of the interviewer, practice only. Spec: [SPEC-KAN-419](../spec/SPEC-KAN-419-voice-live.md).

```
GET {NEXT_PUBLIC_API_BASE_URL}/interviews/{id}/listen
Sec-WebSocket-Protocol: rolecue.listen.v1
```

- Same checks before the upgrade as §1, plus: the session is a practice session, still open, and
  `session.sync.voice_interrupt` would be true; otherwise `403`. One listen socket per session: a newer one
  closes the older with `4001`. A client that did not offer the subprotocol is closed with `4000`.
- Client to server: text frames `{"type":"start","position":4}` and `{"type":"stop"}` around each interviewer
  speech of an open core question or follow-up (the turn, its repeat or its clarification), and binary frames
  of 16 kHz mono PCM16 in between (100 ms each; at most 64 KiB a frame). Audio outside `start`/`stop` is dropped.
- Server to client: `{"type":"speech.started"}`, `{"type":"speech.stopped"}`, `{"type":"transcript","text":"…"}`,
  and `{"type":"unavailable","reason":"quota|auth|service|limit"}` after which nothing more is relayed.
- The API holds one Azure Voice Live session per socket as a listener (no reply, voice or visemes), reopens it
  once when it drops, and stops after 15 minutes of audio (`limit`). The API checks an open socket again every
  30 seconds: it closes with `1000` when the interview ended or an Admin turned the feature off, and with `4002`
  when the login is no longer valid (logged out, revoked or locked; an auth outage keeps the socket). Audio and transcripts are never stored or logged; the audio seconds are billed to the
  interview in the AI cost ledger as `interview_listen`.
- The browser decides with fixed rules (echo of the interviewer, fillers, a repeat request, otherwise an ask)
  and sends `repeat` or `clarify` with `ask` on the main socket. RoleCue keeps the open question, the stored
  answers and the deadline.
