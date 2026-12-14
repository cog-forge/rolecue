# PLAN · KAN-414 Clarify the question

Implements [SPEC-KAN-414-clarify-question.md](SPEC-KAN-414-clarify-question.md) (approved 2026-12-13). Test first,
one commit per task, run natively (no subagents). Order is by dependency: data, then the pure domain, then the
service, the socket, the bank, the Admin settings, the frontend, the docs, the real-stack check.

## Design notes that shape the tasks

- The runtime reaches the service through an **optional interface** (`runtime.Clarifier`, asserted on the sessions
  service) and the service reaches Postgres through an optional `service.ClarifyStore` asserted on the repository.
  `Sessions`, `Repository` and `fakes_test.go` keep their shape, so the other three lanes do not conflict.
- A clarify is read-mostly: it takes the session lock only to store a rephrasing under the caps.
- Counting key is the conversation `position` (a follow-up has its own), the same key the engine uses for repeat.

## Tasks

### T1 · Migration 081
- [ ] `000081_clarification.up/down.sql`: `reusable_questions.clarification`, `core_questions.clarification`
  (CHECK 1..600 chars when set), `business_settings.clarifications_per_question` (0..5, default 2) and
  `clarifications_per_session` (0..50, default 8), table `interview_clarifications`, history trigger entry for the
  bank field.
- Verify: `make -C api migrate-up` then `migrate-down` then `up` on the kan414 DB; schema check script.

### T2 · Domain (pure)
- [ ] `domain/clarify.go`: `ClarifyMode`, `Clarification`, `ClarifyContext`, lead-ins per mode (rotating),
  `ClarifyOriginalLead`, `ValidateRephrase` (empty, >60 words, same as question, copy-run of 4 words from guard
  material not in the question), cap decision `ClarifyAllowed`.
- Verify: `go test ./internal/features/interview/domain -run Clarif`.

### T3 · Provider (the model call)
- [ ] `provider/clarify.go`: instruction, untrusted-data state (question, kind, role title, earlier rephrasings),
  strict JSON decode `{"text": ...}`, guard through `ValidateRephrase`.
- [ ] `pkg/ai/tasks.go`: `TaskAdapter.Clarify` on the follow-up route, ledger label `interview_clarify` (append).
- [ ] Wiring in `internal/provider/interview.go` (append): `svc.SetClarifier`.
- Verify: unit tests with a fake chat model, including: the prompt never contains the guard material.

### T4 · Repository
- [ ] `repository/query/clarify.sql` + `sqlc generate`: read the clarify context (type, role title, snapshot,
  guard material from `core_questions` and the bank hints, stored texts of the position, session total) and append a
  rephrasing under the caps (under the session lock).
- [ ] `repository/clarify.go`: `ClarifyContext`, `AppendRephrase`.
- Verify: integration test in a new `clarify_integration_test.go` (one package at a time).

### T5 · Service
- [ ] `service/clarify.go`: `Clarify` (mode choice, caps from live settings, model call, store, fallbacks),
  `SetClarifier`, optional `ClarifyStore`.
- Verify: service tests with fakes: practice rephrase, cap, replay, failure to original, recruitment approved,
  recruitment none, follow-up, role check, nothing else written.

### T6 · Runtime (socket)
- [ ] `runtime/protocol.go` (append): `TypeClarify`, `TypeInterviewerClarify`, `Clarify`, `InterviewerClarify`.
- [ ] `runtime/clarify.go`: command, pending reply that joins repeated clicks, speech with lead-in, drop when moved on.
- [ ] `runtime/engine.go` (append): one case in the dispatch and the type list, `repeating`-like field, the
  `Clarifier` assertion in `NewEngine`.
- [ ] `runtime/clarify_test.go`: the runtime cases of the spec test plan.
- Verify: `go test ./internal/features/interview/runtime`.

### T7 · Question bank field
- [ ] `qbank2` types, store, service, handler: `clarification` set/clear/validate, activity entry.
- [ ] `questionbank` import copies it; posting content edit clears it.
- Verify: unit and integration tests for save, clear, limits, import snapshot, edit clears.

### T8 · Admin settings
- [ ] `bizsettings` fields, bounds, defaults; repository columns; handler input (optional, older client keeps the
  defaults); swagger; frontend Admin form and schema; en/vi copy.
- Verify: bizsettings and handler tests; frontend schema test.

### T9 · Frontend interview
- [ ] `transport/protocol.ts`, `scripted-transport.ts`, `session/interview-session.ts` (append): command, reply,
  pending, recording pause like repeat.
- [ ] Clarify button next to Repeat, "Clarification" aside under the question, i18n `clarify.*` (en, vi).
- Verify: vitest for the session, lint, typecheck.

### T10 · Frontend question bank
- [ ] Textarea "Clarify for candidates" (600 chars) on question detail and create-question; types and save mapping.
- Verify: vitest, lint, typecheck.

### T11 · Docs and E2E
- [ ] `docs/interview-ws-protocol.md` (command, reply, modes, rules), `api/docs/ai-routing.md` one line,
  `docs/ai-cost.md` label, Playwright flow on the scripted transport.

### T12 · Real-stack check and PR
- [ ] Ask the user, then run on the kan414 stack: practice (rephrase, cap, reconnect, past the deadline) and
  recruitment (approved, none). Rebase on `origin/main`, full check, PR to `main` (namdang-fdp, no trailer).
