# Unlimited Recordings of a Spoken Answer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Candidate can record again or add to a spoken answer as often as they like.

**Architecture:** Delete the retake limit from the room, then from the API. `take` stays: it still numbers the recordings and guards resends and stale confirms.

**Tech Stack:** Go (`api/internal/features/interview`, `api/internal/config`), Next.js + React, zod, next-intl, Vitest.

**Spec:** `spec/SPEC-KAN-389-unlimited-retakes.md`

## Global Constraints

- Branch `feature/KAN-389-unlimited-retakes`. This change only; no migration.
- Unchanged: 3 minutes of speech (plus 5 s grace) and 8000 characters per answer; "Add more" is disabled at 3 minutes.
- UI copy changes go in both `en` and `vi` message files.
- Use `/usr/bin/git`. Every commit runs with `GIT_AUTHOR_NAME` / `GIT_COMMITTER_NAME` = `namdang-fdp` and both emails = `172965731+namdang-fdp@users.noreply.github.com` on the same command line. **No** `Co-Authored-By` or "Generated with" lines.
- Read `frontend/AGENTS.md` before touching `frontend/`.
- Do not run tests tagged `ai_live`, `llm_smoke`, `tts`, `stt` or `storage` without asking the user.

## Review Focus

1. Many appends in a row: the 3-minute and 8000-character caps still refuse the next one and keep the draft. Pinned by `TestFailedRetakeKeepsTheDraft` and `TestNextDraftRefusesATooLongAppendedAnswer`; both must stay.
2. A resent recording at a late take is applied once. Pinned by `TestResentRecordingIsAppliedOnce`.
3. A confirm from a second tab for an old take is `DRAFT_OUT_OF_DATE`. Pinned by `TestConfirmGuards`.
4. A new room against an API that still has the limit (frontend deployed first): the draft parses, the extra `retakes_left` is ignored. Pinned by the late-take test in Task 1.
5. The recruitment time runs out during a late retake: stored once, no review. The path does not read the limit.

---

### Task 1: The room stops counting recordings

**Files** (under `frontend/`):
- Modify: `src/features/interview/transport/protocol.ts` (`answerDraftSchema`)
- Modify: `src/features/interview/session/interview-session.ts` (`AnswerDraft`, `answerAgainCodes`, the `answer.draft` case)
- Modify: `src/features/interview/components/room-draft.tsx`, `room-answer.tsx`
- Modify: `src/lib/i18n/messages/en/candidate.json`, `vi/candidate.json`
- Test: `tests/unit/features/interview/components/room-draft.test.tsx`, `interview-room.test.tsx`, `tests/unit/features/interview/session/interview-session.test.ts`, `tests/e2e/fixtures/live-interview.ts`

**Interfaces:**
- Produces: `AnswerDraft = { position; transcript; take; durationMs }`. `RoomDraft` props: `transcript`, `canAddMore`, `disabled`, `onConfirm`, `onReplace`, `onAppend`.

- [ ] **Step 1: Write the failing tests**

In `room-draft.test.tsx`, drop `retakesLeft={2}` and replace the "used up" test with:

```tsx
it("never counts or blocks recordings", () => {
  const { button } = mount();
  expect(button("Record again")).toBeEnabled();
  expect(button("Add more")).toBeEnabled();
  expect(screen.queryByText(/recordings? left/i)).not.toBeInTheDocument();
});
```

In `interview-room.test.tsx`, drop `retakes_left` from `draftData` and from its callers, turn the `"2 recordings left"` assertion into the `queryByText` one above, and add:

```tsx
it("offers record again and add more however late the take", async () => {
  const { socket } = await reviewing();
  fireEvent.click(screen.getByRole("button", { name: "Record again" }));
  // An API that still has the limit may say 0 are left: the room ignores it.
  await recordAndReview(socket, draftData({ take: 12, retakes_left: 0 }));
  expect(screen.getByRole("button", { name: "Record again" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Add more" })).toBeEnabled();
});
```

In `interview-session.test.ts`, drop `retakes_left` / `retakesLeft`, and turn the `it.each(["DRAFT_OUT_OF_DATE", "RETAKE_LIMIT_REACHED"])` test into one test for `DRAFT_OUT_OF_DATE`. In `live-interview.ts`, drop both `retakes_left` lines.

- [ ] **Step 2: Run them and see them fail**

Run: `cd frontend && bun run test -- tests/unit/features/interview`
Expected: FAIL, the draft without `retakes_left` is rejected and the counter is still shown.

- [ ] **Step 3: Remove the limit**

- `protocol.ts`: delete `retakes_left`.
- `interview-session.ts`: delete `retakesLeft` (type and mapping) and `"RETAKE_LIMIT_REACHED"`.
- `room-draft.tsx`: delete the `retakesLeft` prop and the counter `<p>`; "Record again" is disabled by `disabled`, "Add more" by `disabled || !canAddMore`.
- `room-answer.tsx`: delete `RETAKE_LIMIT_REACHED` from `IssueKey` and `issueKeys`, the early return in `answerByVoice`, the `retakesLeft` prop, and the `disabled` on the editor's voice button.
- Both message files: delete `interviewRoom.draft.left` and `interviewRoom.issue.RETAKE_LIMIT_REACHED`. Keep `recording.disclosure.retakes`, which is still true.

- [ ] **Step 4: Verify**

Run: `cd frontend && bun run test -- tests/unit/features/interview && bun run typecheck && bun run lint`
Expected: all pass.

- [ ] **Step 5: Commit** — `feat(interview): drop the recording counter from the room`

---

### Task 2: The API accepts any number of recordings

**Files** (under `api/` unless noted):
- Modify: `internal/features/interview/domain/draft.go`, `repository/draft.go`
- Modify: `internal/features/interview/service/draft.go`, `service.go`, `followup.go`
- Modify: `internal/features/interview/runtime/engine.go`, `protocol.go`
- Modify: `internal/config/config.go`, `internal/provider/interview.go`, `configs/config.yaml`, `../.env.example`, `../docs/interview-ws-protocol.md`
- Test: `internal/config/config_test.go`, and under `internal/features/interview/`: `domain/draft_test.go`, `runtime/draft_test.go`, `runtime/fakes_test.go`, `runtime/followup_test.go`, `service/draft_test.go`, `service/service_test.go`, `tests/draft_integration_test.go`, `tests/followup_integration_test.go`

**Interfaces:**
- Produces: `domain.NextDraft(stored *AnswerDraft, question AskedQuestion, take Take) (AnswerDraft, error)`;
  `SaveDraft(ctx, candidateID, id uuid.UUID, question domain.AskedQuestion, take domain.Take) (domain.AnswerDraft, error)` on the repository.
- Deleted: `ErrRetakeLimit`, `RetakesLeft` (field and func), `Service.withRetakesLeft`, `Settings.RetakeLimit`, `CodeRetakeLimit`, `InterviewConfig.AnswerRetakeLimit`, `MaxInterviewAnswerRetakeLimit`.

- [ ] **Step 1: Write the failing tests**

`domain/draft_test.go`: call `NextDraft` with three arguments, delete `TestRetakesLeft`, and replace the "no recordings left" case with:

```go
{name: "a late take is still accepted", stored: stored(40), take: Take{Text: "b", Base: 40}, wantTake: 41, wantText: "b"},
```

`runtime/draft_test.go`, `TestRecordAgainAndAddMore`: drop the `RetakesLeft` assertions and replace everything from `calls := len(...)` down with:

```go
transcriber.SetText("again")
for base := int32(3); base < 6; base++ {
	id := fmt.Sprintf("r%d", base)
	c.send(TypeAnswerAudio, id, recorded(1, "replace", base))
	if draft := c.draft(id); draft.Take != base+1 {
		t.Fatalf("take %d = %+v", base+1, draft)
	}
}
c.confirm("c1", 1, 6)
sessions.set(func(f *fakeSessions) {
	if len(f.answers) != 1 || f.answers[0] != "again" {
		t.Errorf("stored = %q", f.answers)
	}
})
```

`service/draft_test.go`: rename the first test to `TestSaveDraftNormalises` without the limit assertions, and delete `TestDeliverSetsRetakesLeft`. `config_test.go`: delete `TestAnswerRetakeLimit`. In the other test files, drop the limit argument, field or setting.

- [ ] **Step 2: Run them and see them fail**

Run: `cd api && go test ./internal/features/interview/... ./internal/config/`
Expected: FAIL to compile, `NextDraft` still wants a limit.

- [ ] **Step 3: Remove the limit**

Delete what the Interfaces block lists, with its env binding, default, validation, YAML key, `.env.example` lines and comments. `Deliver`, `Peek` and `SaveFollowUp` return the repository's delivery directly.

In `docs/interview-ws-protocol.md`: delete `retakes_left` from the `answer.draft` example and bullets, the `RETAKE_LIMIT_REACHED` row and the `INTERVIEW_ANSWER_RETAKE_LIMIT` row, and say that a draft takes any number of recordings.

- [ ] **Step 4: Verify**

Run: `cd api && go test ./internal/features/interview/... ./internal/config/ && go vet -tags integration ./internal/features/interview/... && make lint`
Expected: all pass.

Run from the repo root: `grep -rniE "retakes_?left|retake_?limit" api frontend/src frontend/tests docs .env.example`
Expected: no output.

- [ ] **Step 5: Commit** — `feat(interview): allow any number of recordings of a spoken answer`
