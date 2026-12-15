# KAN-414 · Clarify the question, separate from Repeat

**Status:** approved 2026-12-13 (caps are Admin settings, label "Clarify for candidates", button always visible). [Jira KAN-414](https://sp26-sep490.atlassian.net/browse/KAN-414). Part of
the [interview realism spec](SPEC-KAN-388-interview-realism.md) (row "Hiểu không rõ, xin giải thích"). Builds on
[KAN-408 Repeat](SPEC-KAN-408-repeat-question.md) and must not disturb the
[interview policy](SPEC-KAN-391-interview-policy.md) or [adaptive questions](SPEC-KAN-394-adaptive-questions.md).
Contract: [WebSocket protocol](../docs/interview-ws-protocol.md).

## Intent

**Repeat** answers "I did not hear it". **Clarify** answers "I heard it, but I do not understand what you are
asking". They are two buttons and two commands because they need different content: Repeat replays the exact
words, Clarify says the question differently.

Why it matters: a Candidate who misreads a question is graded on the misreading, so a weak score can come from
the wording, not from what the Candidate knows. A real interviewer clarifies what is asked and never helps with
the answer. This ticket gives the Candidate that, in both modes, under one rule: **a clarification explains the
question and never hints at the answer.**

| | Practice | Recruitment |
|---|---|---|
| Source of the words | Rephrased by an AI call | The explanation the recruiter wrote and approved for that question |
| No such content | Model failed: the original question again | No explanation saved: the original question again |
| Who can change the words | The model, within guards | Only the recruiter, in the question bank |

Practice first, recruitment only plays recruiter-approved content (project rule): no model text ever reaches a
recruitment Candidate.

## Behaviour

**The command.** `clarify` is accepted exactly where `repeat` is: the open core question or follow-up, in
`interviewer_speaking` and `listening`, never for the greeting, never for another position. It writes no
answer, no turn, no coin, no slot and is not activity for the abandonment timeout. It does not change the
state, the question order, the follow-up chain or the adaptive step (KAN-394), and it does not trigger a
signal (KAN-392). A clarification is not a question and not an answer.

**What is said** (always as one interviewer speech, synthesized like Repeat, with a fixed lead-in):

| Situation | `mode` | Spoken text |
|---|---|---|
| Practice, core or follow-up | `rephrased` | Lead-in, then the model's rephrasing |
| Practice, cap reached | `rephrased` | Lead-in, then the last rephrasing of this question, no model call |
| Practice, model failed or rejected | `original` | "Sorry, I could not put it another way just now. Here is the question again." then the question word for word |
| Recruitment, core question with an approved clarification | `approved` | Lead-in, then the approved text word for word |
| Recruitment, core question without one | `original` | "I do not have more to add on this one, so here is the question again." then the question word for word |
| Recruitment, follow-up | `original` | Same line, then the follow-up word for word (follow-ups are generated live, so nothing is approved for them) |

Lead-ins are fixed English lines kept in the domain package and rotated like the Repeat lines, one set per
`mode` (for example for `rephrased`: "Sure, let me put it another way." / "Of course, here is another way to
say it." / "No problem, let me say it differently."). They are never stored or scored.

**Practice rephrasing (the AI call).**

- The model sees the question text, its kind (`core` or `follow_up`), the role title, and the earlier
  rephrasings of this same question (so the second one differs from the first). It never sees the reference
  answer, the rubric, the criterion names, the probes, the red flags, the Candidate's answers or the draft.
  What it cannot see it cannot leak.
- Rules in the prompt: ask for the same thing, add no requirement and drop none; plain spoken English, at most
  45 words; no example of a good answer, no keywords, no structure to follow ("start with…"), no tools or
  solutions the question did not already name; a term the question itself uses may be explained in neutral
  dictionary words.
- Guards after the call (a failed guard is a failed attempt, so the route tries its next provider, then falls
  back to `original`): not empty; at most 60 words; different from the question once case and punctuation are
  ignored; no run of four or more consecutive words copied from the reference answer, the probes or the red
  flags unless that run is also in the question. The server holds those fields for the check only; they are not
  sent anywhere.
- **Task and routing: reuse the live-interviewer chat route (`AI_FOLLOW_UP`), no new task.** Same as the
  steering signal (KAN-392): its small model, its 5 s live budget, zero retries, its ordered fallback and its
  429 cooldown. The cost row carries its own label, `interview_clarify` (the signal uses `interview_signal`),
  so the Admin cost report shows it apart. No new env prefix, YAML section or startup validation.

**Recruitment approved explanation.**

- One optional field per question, `clarification`, written by the recruiter where they edit a question in the
  question bank (the Question Bank 2.0 detail page, in its own section after the reference answer; the create
  page has no probes or red flags either, so a new question gets the text on its detail page). Labelled
  **"Clarify for candidates"**. Plain text, 1 to 600 characters after trimming, English. Empty clears it. The help
  text says: explain what the question asks, do not say how to answer it.
- It is **snapshotted with the question.** Importing a bank question into a posting copies `clarification` into
  the posting's `core_questions` row, like `content` and `expected_answer`. The explanation belongs to the exact
  words the recruiter approved: a later bank edit does not change what Candidates of a published posting hear.
  (The interviewer-only probes and red flags are read live from the bank, but they steer the AI and are never
  spoken; this text is spoken to the Candidate.)
- Editing the question text inside the posting clears that row's `clarification` together with the bank link
  (the same edit that already clears `source_bank_question_id`), because the approved text no longer matches the
  question. A question created in a posting with no bank source has none.
- The field is not on the posting settings screen (KAN-416 owns that screen).
- An adaptive variant (KAN-394) is a different `core_question`, so it brings its own approved explanation, or
  none. The explanation always follows the question that was actually asked.

**Cap (practice only; the model is the only thing that costs).** Two Admin business settings (defaults in
brackets, read when a Clarify arrives, so a save applies to the next request on every instance within the
settings cache window):

| Setting | Default | Bound | Meaning |
|---|---|---|---|
| `clarifications_per_question` | 2 | 0 to 5 | Model rephrasings of one question (core or follow-up). |
| `clarifications_per_session` | 8 | 0 to 50 | Model rephrasings in one session. |

Beyond either limit (or with a limit of 0) the Candidate still gets an answer: the last rephrasing of this
question again, or the original question when this question has none. The button never errors on the cap.
Approved and `original` replies are unlimited, like Repeat. The count is durable, so a reconnect cannot reset
it.

**Recording and countdown.** Identical to Repeat: the client pauses a recording in progress and the 3-minute
answer countdown while the clarification plays, and resumes after it. A Stop (KAN-408) silences it and resumes
the recording. When the audio is not `ready`, the clarification text is shown and nothing is played (there is no
audio to fall back to: the lead-in and the new words only exist in this reply).

**Time limit (KAN-411/interview clock).** The interview clock keeps running. **Clarify never extends the
deadline, never stops it and never restarts it**; the reply carries the unchanged `deadline` and the server
writes nothing that the clock reads. After the time is up the open question can still be clarified (it is not a new
question, same rule as Repeat), including the model call, within its 5 s budget; no new question goes out.

**Reconnect.** A dropped socket abandons a clarification in flight. After the reconnect the server sends the open
question as usual and does not replay the clarification. If the model had already answered and its text was
stored, that attempt counts toward the cap. The Candidate may ask again; the cap then decides between a new
rephrasing and the last one. A clarification shown before the drop is not restored on screen (the Candidate has
Clarify again).

## Protocol

Append-only change to [docs/interview-ws-protocol.md](../docs/interview-ws-protocol.md) (a new `clarify` command in
§5, a new `interviewer.clarify` message in §4, one line in §3.2 and §2).

- **Client:** `clarify` `{ "position": 4 }` with an `id` (required, idempotent like `repeat`). `INVALID_STATE` for the
  greeting, another position or a state other than `interviewer_speaking` and `listening`.
- **Server:** `interviewer.clarify`, `reply_to` the newest clarify command: the shape of `interviewer.turn`
  (same `position`, `question_number`, `kind`, `audio`, `audio_status`, `visemes`, `cues`, `deadline`) plus
  `mode`: `rephrased`, `approved` or `original`. `text` is the lead-in followed by the words. The state does not
  change.
- **While one is pending**, a second `clarify` for the same position joins it: one reply, to the newest `id`, one
  model call, one count. A `clarify` and a `repeat` are independent. A question answered, skipped or moved on
  meanwhile drops the reply (the messages that moved it told the client).
- Never sent: the reference answer, rubric, probes, red flags, or anything about why a mode was chosen. The
  reason for `original` (cap, model error, guard, no approved text) is logged, not sent.
- **Compatibility:** an older client never sends `clarify`; a new client against an older server gets
  `PROTOCOL_ERROR` for an unknown type and hides the button after the first one. Deploy API before frontend.

## What is stored

Migration **081** (this lane's number; no backfill, no new enum):

| Change | Meaning |
|---|---|
| `reusable_questions.clarification text NULL`, CHECK 1 to 600 characters | The recruiter's approved explanation, edited in the question bank. |
| `core_questions.clarification text NULL`, same CHECK | The snapshot used by a posting's interviews. |
| `business_settings.clarifications_per_question integer NOT NULL DEFAULT 2` CHECK 0 to 5, `clarifications_per_session integer NOT NULL DEFAULT 8` CHECK 0 to 50 | The two caps. Settings rows are append-only versions; older rows read as the defaults. |
| New table `interview_clarifications (interview_id, position, texts text[], updated_at)`, primary key `(interview_id, position)`, `ON DELETE CASCADE` | The model rephrasings of one open question, oldest first, kept for the cap and for "differ from the last one". `cardinality(texts)` is the count. Only practice writes it. |

- The Question Bank 2.0 activity trigger (migrations 069/074) records `clarification` like the other bank fields.
- The Candidate's account export and deletion already walk the interview's rows; the cascade covers the new
  table, and it holds no Candidate-written text (only the model's rephrasing of the recruiter's or generated
  question).
- Nothing joins these rows into grading, the report, the transcript, coverage or the Roadmap: the evaluation still
  sees the original question and its rubric, and `conversation_turns` gets no row.

## Where the code goes

New logic in new files; edits to the shared hotspots are small and append-only (four lanes run in parallel).

```
api/internal/features/interview/
  domain/clarify.go                 lead-ins, caps, guards (word count, copy-run check), Clarification type
  service/clarify.go                Clarify(): mode choice, cap, model call, snapshot read
  provider/clarify.go               prompt + JSON parse for the model call (route: follow_up)
  repository/query/clarify.sql      read the snapshot and probes; append a rephrasing under the cap
  runtime/clarify.go                the command, the pending reply, the speech (like repeat in engine.go)
  runtime/protocol.go               + Type consts and structs only
  runtime/engine.go                 + one case in the dispatch, one field on conn
api/internal/features/qbank2/       + `clarification` in types, store, service, handler (like follow_up_probes)
api/internal/features/questionbank/ + copy on import; clear on posting content edit
api/internal/pkg/bizsettings + admin/businesssettings + handler/admin_business_settings_handler.go   the two caps (optional on save: an older client keeps the defaults)
api/migrations/000081_clarification.{up,down}.sql
frontend/src/features/interview/    transport/protocol.ts + session/interview-session.ts (small), components: Clarify button and the aside under the question
frontend/src/features/admin/business-settings/   two number fields in the form and schema
frontend/src/features/recruiter/question-bank-v2/   textarea on question-detail.tsx
frontend/src/lib/i18n/messages/{en,vi}/{candidate,qbank,admin}.json   keys under `clarify.*`
```

The runtime reaches the model through an **optional interface** (`Clarifier`, asserted on the sessions service),
so the shared `Sessions` interface and `fakes_test.go` stay untouched and the other lanes do not conflict.

## Candidate UI

- A **Clarify** button, always visible (also for questions without an approved text: it then repeats the question, as a real interviewer who may not elaborate would), next to Repeat with its own label and icon. Enabled in the same states as Repeat; disabled
  while its own reply is pending (a short busy state, because a model call may take a few seconds); never shown for
  the greeting.
- The reply plays like a Repeat and its text appears as an interviewer aside under the question, labelled
  "Clarification", until the next turn. It never replaces the question text or enters the transcript.
- No count is shown and no "limit reached" message: the cap is invisible by design.
- UI copy is localized under `clarify.*`; the interview speech stays English.

## Edge cases

| Case | Result |
|---|---|
| Clarify during the greeting, before `ready` | `INVALID_STATE`, nothing happens. |
| Question answered, skipped or confirmed while the reply is being made | Reply dropped. A model call that already ran still counts (it was paid for and stored). |
| Two clicks in a row | One model call, one count, one reply to the newest `id`. |
| Same `id` resent | `ack` with `duplicate: true`, like every command. |
| Clarify, then Repeat | Repeat says the original question word for word. A clarification never becomes the question. |
| Practice follow-up question | Rephrased like a core question; counts per position; the cap is per position. |
| Model gives the question back, or leaks | Guard fails, next provider, then `original`. No count. |
| All providers cooling down (429) | `original` at once, no wait. |
| Recording in progress | Paused and resumed exactly as for Repeat; Stop resumes it. |
| Recruiter clears the field after the posting was published | Published snapshot keeps the old text until the posting's questions are re-imported; documented in the bank help text. |
| Posting question edited in the posting | `clarification` cleared with the bank link. |
| Candidate asks for a clarification of an AI-generated posting question without a bank source | `original`. |
| API restart mid-session | Counts are stored, so the cap holds; an in-flight reply is lost like any pending speech. |
| Voice or TTS failure | Text shown, no audio; the count is unchanged. |

## Test plan

Test-first, in this order. Run interview integration packages one at a time, never against a shared DB.

- **Unit (domain):** lead-in rotation per mode; guards (empty, over 60 words, identical after normalisation, copy
  run from answer/probes/red flags accepted when it is in the question, rejected when it is not); cap arithmetic.
- **Runtime (fakes, WebSocket):** practice replies `rephrased`; recruitment `approved`; recruitment without text
  and a follow-up `original`; model failure `original` and no count; cap reached replays the last text with no model
  call; two clicks join; greeting, wrong position and wrong state are `INVALID_STATE`; state and stored turns are
  unchanged after it (`answers=appends=completes=0`, same `deliverCalls`, same adaptive step); reconnect after a
  clarify re-sends the original question; the reply after the deadline has the same `deadline` and starts no
  completion; a question answered meanwhile drops the reply.
- **Service / repository (Postgres):** snapshot read; append under the per-question and per-session cap with two
  concurrent requests (the cap holds); cascade on interview delete; nothing writes `conversation_turns` or
  `interview_questions`.
- **Question bank and posting:** save, replace and clear the field with the validation limits (601 characters,
  control characters, whitespace only); the history entry; import copies it; a bank edit after import does not change
  the posting row; editing posting content clears it; the posting settings endpoints do not expose it.
- **Grading isolation:** a fixture that asks for a clarification, then answers, and checks that the evaluation
  prompt and the scores are byte-identical to the same session without the clarification.
- **Frontend (vitest):** session reducer keeps its state on `interviewer.clarify`; recording pauses and resumes;
  Clarify disabled while pending; text shown as an aside and cleared on the next turn; the editor field saves and
  clears. **Playwright** on the scripted transport for the button flow.
- **Real-stack check (required before the PR):** `bash ~/.cache/kan414-dev/start.sh`, a practice session and a
  recruitment session with and without an approved text, in a browser with the real voice, through reconnect and
  past the deadline. It calls the real model (and TTS), so **I will ask you before running it** (quota).
- Commands: `make -C api fmt-check vet test build`, `make -C api test-integration` (one package at a time),
  `(cd frontend && bun run lint && bun run typecheck && bun run test)`, `(cd frontend && bun run test:e2e)`.

## Boundaries

- **Always:** keep the server the only place that decides the mode; give the model only the question; keep the clock
  untouched; add i18n keys under `clarify.*`; rebase on `origin/main` before the PR (merge order 415, 414, 416).
- **Ask first:** any run that spends quota (`ai_live`, `llm_smoke`, `tts`, `stt`), a different default cap, adding a new AI
  task or env prefix, any change to the shared hotspots beyond appending.
- **Never:** send the reference answer, rubric, probes or red flags to the model; store a clarification as a turn or
  an answer; let it move the order, the adaptive step or the deadline; put the field on the posting settings screen
  (KAN-416); take another lane's migration number; add a Claude trailer to commits.

## Success criteria

- [ ] Clarify and Repeat are two buttons and two commands; Repeat still replays the exact question.
- [ ] Practice: a different wording of the same question, with no hint, in every runtime test and in the real-stack
  check.
- [ ] Recruitment plays the approved text when there is one and the original question when there is not, and never
  calls a model.
- [ ] No graded turn, no new answer, coin, slot or question reorder; the evaluation of a session with clarifications
  equals the evaluation without them.
- [ ] The clock is unchanged by Clarify, before and after the deadline; reconnect leaves the open question intact.
- [ ] The recruiter edits the field in the question bank; the posting settings screen is untouched.
- [ ] `docs/interview-ws-protocol.md` documents the command, the reply, the modes and the rules above.
- [ ] Real-stack check done and recorded in the PR.

## Out of scope

Clarifying by voice ("what do you mean?"), which is KAN-418/419; a back-and-forth about the question (one
clarification is one reply, not a dialogue); recruiter-approved text for follow-ups; translating the clarification;
showing the cap or the mode to the Candidate; the posting
settings screen (KAN-416); retaking or confirming answers (KAN-389); any change to the time limit (KAN-411) or to
KAN-394's choice of the next question.

## Decisions taken at review (2026-12-13)

1. The caps are Admin business settings (table above), not constants.
2. The bank field is labelled "Clarify for candidates".
3. The Clarify button is always visible; no `clarify_available` flag.
