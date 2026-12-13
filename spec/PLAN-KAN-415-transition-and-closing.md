# KAN-415 plan · Topic-transition lines and a closing that fits the outcome

Spec: [SPEC-KAN-415-transition-and-closing.md](SPEC-KAN-415-transition-and-closing.md) (approved 2026-12-13).
Test first, one commit per task, identity `namdang-fdp`, no Claude trailer. New logic goes in new files; edits to
the shared hotspots (`runtime/protocol.go`, `service/service.go`, `docs/interview-ws-protocol.md`,
`transport/protocol.ts`, `interview-session.ts`, `candidate.json`) stay small and append-only.

Order: T1 → T2 → T3 → T4 are backend and sequential; T5 (docs) follows T4; T6 (frontend) can start after T4's
message shape is fixed; T7 and T8 last.

## T1 · Domain: pools, closing reasons, topic comparison
- [ ] Add `ReactionTransition` and its 8-line pool to `domain/reaction.go` (append-only; `PickReaction` already
  skips the silence draw for non-`clear` states). New `domain/closing.go`: `ClosingPool(EndReason)` for
  `completed`, `timed_out`, `stopped_early` (nil for `left`, `abandoned`) and `PickClosing`. New
  `domain/transition.go`: `TopicChanged(prev, next *uuid.UUID) bool` (changed unless both known and equal).
- Acceptance: pools match the spec wording; every line is one sentence, no `?`, at most 14 words, free of the
  banned words as whole words; transition never repeats the previous line.
- Verify: `cd api && go test ./internal/features/interview/domain/...`
- Files: `domain/reaction.go`, `domain/closing.go`, `domain/transition.go`, `domain/transition_test.go`,
  `domain/reaction_test.go`.

## T2 · Repository: `Delivery.TopicChanged`
- [ ] Add `TopicChanged bool` to `domain.Delivery` (append field). New sqlc query in `repository/query/transition.sql`
  reading the topic keys of the last asked core question and the delivered one (practice:
  `core_questions.roadmap_item_id`; recruitment: `source_bank_question_id` → `reusable_questions.topic_id`),
  using the asked `core_question_id`. Set the field in `deliver` only when a core question is frozen and an earlier
  core question exists. `Peek` and restored questions (`RestoredQuestion`) never set it. Run `make sqlc`.
- Acceptance: field is true for different or unknown keys, false for equal known keys, false for position 1, for
  a follow-up and for a restored question; nothing is written.
- Verify: unit tests with the repository fakes if present, plus the integration test in T7;
  `cd api && make sqlc && go build ./...`
- Files: `domain/live.go`, `repository/query/transition.sql`, `repository/transition.sql.go` (generated),
  `repository/repository.go`.

## T3 · Runtime: the transition lead
- [ ] In `engine.next`, when `newAnswer` and `delivery.TopicChanged` and the question is a core question, use
  `ReactionTransition` instead of the follow-up reaction state (still one lead, still stored nowhere, still
  `lastReaction`). `withReaction` in `cues.go` handles the new state as neutral + nod. Put the choice in a small
  helper in a new file `runtime/transition.go`.
- Acceptance: transition replaces the reaction on a changed-topic core turn; absent for same known topic, first
  question, follow-up, restored turn; text and cues cover lead then question; stored question text unchanged;
  reconnect re-sends the open turn without the lead.
- Verify: `go test ./internal/features/interview/runtime/ -run 'Transition|Reaction'`
- Files: `runtime/engine.go` (a few lines in `next`), `runtime/transition.go`, `runtime/cues.go`,
  `runtime/transition_test.go`, `runtime/fakes_test.go` (delivery topic flag).

## T4 · Runtime: the closing turn
- [ ] New `runtime/closing.go` with `finishWithClosing(ctx, replyTo)`: read the ended session; if its
  `end_reason` is `completed`, `timed_out` or `stopped_early` and the engine closing is on, build a
  `closing` turn (text from `PickClosing`, position `answered_count + 1`, question number 0, cues friendly+nod,
  or neutral+nod for time up), synthesize with the engine's speech timeout (text-only on failure or no voice),
  send `interviewer.turn`, then the existing sync(completed) / `session.completed` / close 1000.
  Call it only from the in-stream paths after an answer: `complete()`, the `INTERVIEW_COMPLETED` branch and
  `endTimedOut` when reached from `next()`. Connect paths (`syncAndDeliver`), `endedElsewhere` and a superseded
  socket keep `finishCompleted` unchanged. Add `Closing bool` to `Settings`, wired `true` next to `Reactions` in
  `provider/interview_live.go`. Add the `closing` kind comment in `runtime/protocol.go`.
- Acceptance: exactly one closing before `session.sync(completed)` for the three reasons; none for `left`,
  `abandoned`, connect to an ended session, superseded socket; the closing is never `c.current`; synthesis
  failure still ends the session; time-up while the turn is prepared gives the `timed_out` closing and drops
  the question.
- Verify: `go test ./internal/features/interview/runtime/ -run Closing`, then `-race`.
- Files: `runtime/closing.go`, `runtime/engine.go` (three call sites), `runtime/protocol.go`,
  `runtime/closing_test.go`, `internal/provider/interview_live.go`.

## T5 · Protocol document
- [ ] `docs/interview-ws-protocol.md`: add `closing` to the `kind` lists (§4.1, `interviewer.turn`), a new §4.4
  "Closing line" (order, position, when it is sent and not), a sentence in §3.1 and §8 (never replayed), and
  one line in §4.2.1 saying a transition replaces the reaction.
- Acceptance: the document matches T3 and T4 behaviour.
- Verify: read-through against the tests; no code.
- Files: `docs/interview-ws-protocol.md`.

## T6 · Frontend: closing playback and Skip
- [ ] `transport/protocol.ts`: `kind` enum gains `closing`. `interview-session.ts`: on `session.completed`,
  keep a still-playing closing turn (no `playback.stop()`), expose `closing: "playing" | "done" | null` in the
  view and a `skipClosing()` that stops playback and sets it to `done`. `interview-room.tsx`: the report
  redirect also waits for `closing !== "playing"` (cap 15 s). New small component `room-closing-skip.tsx` shows
  the Skip button while `closing === "playing"`. i18n: `candidate.interviewRoom.closing.skip` in `en` and `vi`.
  `scripted-transport.ts`: scripted endings for the three reasons.
- Acceptance: the closing plays through `session.completed`; Skip stops it and releases the redirect; the cap
  releases it; no answer UI; a session without a closing behaves as before.
- Verify: `cd frontend && bun run typecheck && bun run lint && bun run test`
- Files: `transport/protocol.ts`, `session/interview-session.ts`, `components/interview-room.tsx`,
  `components/room-closing-skip.tsx`, `lib/i18n/messages/{en,vi}/candidate.json`, tests beside each.

## T7 · Integration test: nothing is stored
- [ ] `tests/transition_closing_integration_test.go`: a full session with a topic change and a closing against the
  clone DB; compare turns, `interview_questions` columns, `answered_count`, deadline and evaluation inputs with a
  run with both features off.
- Verify: `cd api && go test -tags=integration -count=1 ./internal/features/interview/tests -run TransitionClosing`
  (one integration package at a time, never a shared DB reset).

## T8 · Real-stack check and PR
- [ ] Ask the user before the run (real TTS, a few short lines). Then `bash ~/.cache/kan415-dev/start.sh`, http://localhost:4160:
  practice over at least two Roadmap topics (transition between, none within), complete, early stop with three
  weak answers, recruitment with a 1-minute limit for time up, leave (no line), reconnect right after a
  transition turn and right after the closing, Skip on the closing. Record the outcome in the PR.
- [ ] `cd api && make check`, `make test-race`, `GOTOOLCHAIN=go1.27.N make vuln`; frontend typecheck, lint, test.
  Rebase on `origin/main`, push with the `namdang-fdp` credential override, PR to `main` linking the spec;
  state "deploy the frontend first".
- Stop: `tmux -L kan415 kill-server && docker stop kan415-caddy kan415-pg`.
