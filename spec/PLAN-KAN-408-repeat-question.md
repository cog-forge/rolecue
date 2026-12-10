# Repeat Question and Stop Playback (KAN-408) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Candidate can have the open question said again, and can silence the interviewer.

**Architecture:** One new WebSocket command, `repeat`, answered by one new message, `interviewer.repeat`, that carries the same data as `interviewer.turn` with a spoken lead-in. It writes nothing and changes no server state. Stop is client only: it halts playback and reports `turn.played`. The answer recorder pauses while a repeat is in flight.

**Tech Stack:** Go + gorilla/websocket (`api/internal/features/interview`), Next.js + React, zod, next-intl, Vitest.

**Spec:** `spec/SPEC-KAN-408-repeat-question.md`

## Global Constraints

- Branch `feature/repeat-question`. No DB migration, no new dependency, no new config.
- Repeat writes nothing: no answer, no coin, no slot, no activity for the abandonment timeout. No LLM call.
- Interview speech is English. UI copy goes in both `en` and `vi` message files.
- Lead-in lines, in this order, then from the start again: `Of course, let me repeat that.` · `Sure, here is the question again.` · `No problem, I will say it once more.`
- Repeats are unlimited.
- Use `/usr/bin/git`. Commit as namdang-fdp: `--author="$(/usr/bin/git log -1 --format='%an <%ae>')"` (the branch tip is theirs; the repo config is another teammate). **No** `Co-Authored-By` or "Generated with" lines.
- Read `frontend/AGENTS.md` before touching `frontend/`.
- Do not run tests tagged `ai_live`, `llm_smoke`, `tts`, `stt` or `storage`, and do not turn on real Azure TTS, without asking the user first.

## Review Focus

1. Repeat pressed as the first play ends (`turn.played` and `repeat` cross): it still plays, and the session still reaches listening. Test in Task 2.
2. The socket drops before the repeat arrives: the button comes back and the recording resumes. Task 2.
3. Stop, or "Done answering", while the repeat is requested or playing: a late repeat never plays and the answer is sent once. Task 2.
4. A recording paused near 3:00: paused time does not count. Task 3.
5. A follow-up that opened with a reaction ("Let me dig into that a little."): the repeat says the lead-in and the question only. Task 1.

---

### Task 1: Server `repeat` command

**Files:**
- Create: `api/internal/features/interview/domain/repeat.go`, `domain/repeat_test.go`, `runtime/repeat_test.go`
- Modify: `runtime/protocol.go`, `runtime/engine.go` (`conn`, `apply`, `handle`), `runtime/hub.go` (`sessionStream`)
- Docs: `docs/interview-ws-protocol.md`, `spec/SPEC-KAN-388-interview-realism.md`

**Interfaces:**
- Produces: client `{v, id, type: "repeat", data: {position}}`; server `{type: "interviewer.repeat", reply_to: id, data: InterviewerTurn}`.
- `domain.RepeatLead(n int) string`
- `const TypeRepeat = "repeat"`, `const TypeInterviewerRepeat = "interviewer.repeat"`, `type Repeat struct { Position int32 \`json:"position"\` }`

- [ ] **Step 1: Write the failing tests**

`domain/repeat_test.go`:

```go
func TestRepeatLeadRotates(t *testing.T) {
	want := []string{"Of course, let me repeat that.", "Sure, here is the question again.", "No problem, I will say it once more."}
	for n, line := range append(want, want[0]) {
		if got := RepeatLead(n); got != line {
			t.Fatalf("RepeatLead(%d) = %q, want %q", n, got, line)
		}
	}
}
```

`runtime/repeat_test.go` (helpers come from `fakes_test.go`, `followup_test.go`, `reaction_test.go`):

```go
const (
	firstLead  = "Of course, let me repeat that. "
	secondLead = "Sure, here is the question again. "
)

func (c *client) repeat(id string, position int32) InterviewerTurn {
	c.t.Helper()
	c.send(TypeRepeat, id, Repeat{Position: position})
	var turn InterviewerTurn
	if msg := c.expect(TypeInterviewerRepeat, &turn); msg.ReplyTo != id {
		c.t.Fatalf("reply_to = %q, want %q", msg.ReplyTo, id)
	}
	return turn
}

func TestRepeatSaysALeadInThenTheQuestionAndChangesNothing(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	h := newHarness(t, sessions)
	c, _, _ := h.connect()
	// While the interviewer still speaks.
	first := c.repeat("repeat-1", 1)
	if first.Text != firstLead+"Tell me about yourself." || first.Position != 1 || first.Kind != "core" ||
		first.AudioStatus != AudioReady || first.Audio == nil {
		t.Fatalf("first repeat = %+v", first)
	}
	c.listen("played-1", 1)
	if second := c.repeat("repeat-2", 1); second.Text != secondLead+"Tell me about yourself." {
		t.Fatalf("second repeat = %q", second.Text)
	}
	delivered := 0
	sessions.set(func(f *fakeSessions) { delivered = f.deliverCalls })
	if answers, appends, completes := sessions.counts(); answers+appends+completes != 0 || delivered != 1 {
		t.Fatalf("answers=%d appends=%d completes=%d deliveries=%d", answers, appends, completes, delivered)
	}
	// The session is still listening: the next message is the answer's own.
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "I build APIs."})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
}

func TestRepeatIsRefusedOutsideTheOpenQuestion(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.", "Why this role?")
	h := newHarness(t, sessions, withGreeting())
	c := h.dial()
	expectGreeting(t, c)
	c.send(TypeRepeat, "r-greeting", Repeat{Position: 0})
	c.expectError(CodeInvalidState)
	c.send(TypeReady, "ready-1", empty{})
	expectFirstQuestion(t, c, "ready-1")

	c.send(TypeRepeat, "r-wrong", Repeat{Position: 2})
	c.expectError(CodeInvalidState)
	c.send(TypeRepeat, "r-data", AnswerText{Position: 1, Text: "x"})
	c.expectError(CodeProtocolError)
	c.send(TypeRepeat, "", Repeat{Position: 1})
	c.expectError(CodeProtocolError)

	c.repeat("r-1", 1)
	c.send(TypeRepeat, "r-1", Repeat{Position: 1})
	var ack Ack
	c.expect(TypeAck, &ack)
	if !ack.Duplicate {
		t.Fatalf("ack = %+v", ack)
	}
}

func TestRepeatOfAFollowUpLeavesOutItsReaction(t *testing.T) {
	h := followUpHarness(t, newMemoryRepository("Q1", "Q2"), &followUpDecider{}, 1, withReactions(reactionDraws(0)))
	c, _, _ := h.connect()
	followUp, _ := c.answer(1, "one")
	if turn := c.repeat("r-1", followUp.Position); turn.Text != firstLead+followUpText(1) || turn.Kind != "follow_up" {
		t.Fatalf("repeat = %s %q", turn.Kind, turn.Text)
	}
}

func TestRepeatWithoutSpeechIsText(t *testing.T) {
	synth := tts.NewFake(tts.WithFakeError(tts.ErrUnavailable))
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Explain caching."), withSynthesizer(synth))
	c, _, _ := h.connect()
	turn := c.repeat("r-1", 1)
	if turn.Text != firstLead+"Explain caching." || turn.Audio != nil || turn.AudioStatus != AudioUnavailable {
		t.Fatalf("repeat = %+v", turn)
	}
}

func TestRepeatAfterTheDeadlineKeepsTheQuestionOpen(t *testing.T) {
	deadline := time.Now().Add(time.Hour)
	repo := timedRepository(deadline, "Q1", "Q2")
	h := followUpHarness(t, repo, nil, 0)
	c, _, turn := h.connect()
	c.listen("played-1", turn.Position)
	repo.mu.Lock()
	past := time.Now().Add(-time.Second)
	repo.deadline = &past
	repo.mu.Unlock()

	c.repeat("r-1", turn.Position)
	// The answer to the open question is still taken, then the session times out.
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: turn.Position, Text: "mine"})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
}
```

- [ ] **Step 2: Run and see them fail**

Run: `cd api && go test ./internal/features/interview/domain/ ./internal/features/interview/runtime/ -run Repeat`
Expected: FAIL to compile, `undefined: RepeatLead`, `undefined: TypeRepeat`.

- [ ] **Step 3: Implement**

- `domain/repeat.go`: `func RepeatLead(n int) string`, a fixed slice indexed `n % len`.
- `hub.go`: `repeats int` on `sessionStream`, guarded by `turn`, beside `lastReaction`.
- `engine.go`: `voice string` on `conn`, set in `apply` from `d.ProviderVoiceID`. Add `TypeRepeat` to the accepted types in `handle` and decode `Repeat` with `decodeStrict`.
- `engine.go`: `func (c *conn) repeat(ctx context.Context, id string, req Repeat) bool`, under `c.stream.turn`. Refuse with `CodeInvalidState` when there is no current question, it is the greeting, `req.Position` differs, or the state is neither `StateInterviewerSpeaking` nor `StateListening`. Otherwise `c.stream.accept(id)`, take `domain.RepeatLead(c.stream.repeats)`, increment, and send:

```go
turn := c.performTurn(ctx, domain.Delivery{
	Question: c.current, QuestionCount: c.questionCount, ProviderVoiceID: c.voice, Deadline: c.deadline,
}, lead, domain.ReactionNeutral)
c.send(TypeInterviewerRepeat, id, turn)
```

`performTurn` already joins the lead-in to the text, synthesizes through the cache and anchors cues. Do not call the sessions service and do not call `setState`.

- [ ] **Step 4: Run all runtime and domain tests**

Run: `cd api && go test ./internal/features/interview/...`
Expected: PASS.

- [ ] **Step 5: Update the docs**

`docs/interview-ws-protocol.md`:
- §4: add `interviewer.repeat` (same data as `interviewer.turn`, `text` opens with the lead-in, never stored, not a new turn).
- §5: add `repeat`; under `turn.played`, say it is also sent when the Candidate stops playback.
- §3.2: a repeat of the open question is allowed after the deadline; the clock keeps running.

`spec/SPEC-KAN-388-interview-realism.md`, row "Nghe không rõ, xin nhắc lại", replace the sentence from "Dùng audio có sẵn" with: `Azure TTS đọc một câu dẫn cố định rồi nguyên văn câu hỏi; TTS lỗi thì phát lại audio đang có, không có thì hiển thị văn bản.`

- [ ] **Step 6: Commit**

```bash
make -C api fmt-check vet
/usr/bin/git add api docs/interview-ws-protocol.md spec
/usr/bin/git commit --author="$(/usr/bin/git log -1 --format='%an <%ae>')" -m "feat(interview): repeat the open question over the live socket"
```

---

### Task 2: Client session: repeat and stop

**Files:**
- Modify: `frontend/src/features/interview/transport/protocol.ts`, `transport/scripted-transport.ts`, `session/interview-session.ts`
- Test: `frontend/tests/unit/features/interview/session/interview-session.test.ts`, `transport/scripted-transport.test.ts`

**Interfaces:**
- Consumes: Task 1 wire messages.
- Produces on `InterviewSessionView`: `repeat: "idle" | "requested" | "playing"`.
- Produces on the session: `repeatQuestion(): boolean`, `stopSpeaking(): void`.

- [ ] **Step 1: Write the failing tests** (append to `interview-session.test.ts`)

```ts
describe("repeat and stop", () => {
  const audible = {
    audio_status: "ready" as const,
    audio: { mime_type: "audio/wav", data: "AAAA" },
  };
  const lead = "Of course, let me repeat that. Question 1?";
  const repeatTurn = () => textTurn(1, { ...audible, text: lead });
  const played = () => sentOf(t.transport.sent, "turn.played");
  /** On question 1 with its audio still playing. */
  function speaking() {
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData());
    t.transport.emit("interviewer.turn", textTurn(1, audible));
  }

  it("asks the server, plays its turn and keeps the question's caption", () => {
    t.toListening(1);
    expect(t.session.repeatQuestion()).toBe(true);
    expect(sentOf(t.transport.sent, "repeat")).toEqual([
      { id: "id-2", type: "repeat", data: { position: 1 } },
    ]);
    expect(t.view().repeat).toBe("requested");
    expect(t.session.repeatQuestion()).toBe(false);
    t.transport.emit("interviewer.repeat", repeatTurn(), "id-2");
    expect(t.view().repeat).toBe("playing");
    expect(t.playback.play).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: lead }),
      expect.any(Function),
    );
    expect(t.view().turn?.text).toBe("Question 1?");
    expect(t.view().transcript).toHaveLength(1);
    t.done.at(-1)?.();
    expect(t.view()).toMatchObject({ repeat: "idle", phase: "LISTENING" });
    expect(played()).toHaveLength(1);
  });

  it("replays the turn's own audio when the repeat has none, then reports it played", () => {
    speaking();
    t.session.repeatQuestion();
    expect(t.playback.stop).toHaveBeenCalled();
    t.transport.emit("interviewer.repeat", textTurn(1, { text: lead }), "id-1");
    expect(t.playback.play).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: "Question 1?" }),
      expect.any(Function),
    );
    t.done.at(-1)?.();
    expect(played()).toHaveLength(1);
  });

  it("still plays a repeat asked as the first play ended", () => {
    speaking();
    t.done[0]();
    t.session.repeatQuestion();
    t.transport.emit("state", { state: "listening", position: 1 });
    expect(t.view().repeat).toBe("requested");
    t.transport.emit("interviewer.repeat", repeatTurn(), "id-2");
    expect(t.view().repeat).toBe("playing");
  });

  it("counts a stopped first play as played", () => {
    speaking();
    t.session.stopSpeaking();
    expect(t.playback.stop).toHaveBeenCalled();
    expect(played()).toEqual([
      { id: "id-1", type: "turn.played", data: { position: 1 } },
    ]);
  });

  it("never plays a repeat that arrives after Stop", () => {
    t.toListening(1);
    t.session.repeatQuestion();
    t.session.stopSpeaking();
    const plays = t.playback.play.mock.calls.length;
    t.transport.emit("interviewer.repeat", repeatTurn(), "id-2");
    expect(t.playback.play).toHaveBeenCalledTimes(plays);
    expect(t.view().repeat).toBe("idle");
  });

  it("drops a repeat the connection lost and asks for none while offline", () => {
    t.toListening(1);
    t.session.repeatQuestion();
    t.transport.status("disconnected");
    expect(t.view().repeat).toBe("idle");
    expect(t.session.repeatQuestion()).toBe(false);
  });

  it("stops the repeat when the answer is sent", () => {
    t.toListening(1);
    t.session.repeatQuestion();
    t.transport.emit("interviewer.repeat", repeatTurn(), "id-2");
    t.playback.stop.mockClear();
    expect(t.session.submitText("done")).toBe(true);
    expect(t.playback.stop).toHaveBeenCalled();
    expect(t.view().repeat).toBe("idle");
    expect(sentOf(t.transport.sent, "answer.text")).toHaveLength(1);
  });

  it("goes back to idle when the server refuses", () => {
    t.toListening(1);
    t.session.repeatQuestion();
    t.transport.emit(
      "error",
      { code: "INVALID_STATE", message: "x", retryable: false, fatal: false },
      "id-2",
    );
    expect(t.view().repeat).toBe("idle");
  });

  it("does not repeat the greeting", () => {
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData({ position: 0, question_number: 0 }));
    t.transport.emit("interviewer.turn", textTurn(0, { kind: "greeting", question_number: 0 }));
    expect(t.session.repeatQuestion()).toBe(false);
  });
});
```

In `scripted-transport.test.ts`, following the file's existing setup: sending `repeat` emits one `interviewer.repeat` with `reply_to` equal to the command id and a `text` ending with the current scripted question.

- [ ] **Step 2: Run and see them fail**

Run: `cd frontend && bun run test interview-session scripted-transport`
Expected: FAIL, `repeatQuestion is not a function`.

- [ ] **Step 3: Implement**

- `protocol.ts`: add the `interviewer.repeat` envelope with `interviewerTurnSchema`; add `{ id: string; type: "repeat"; data: { position: number } }` to `ClientMessage`.
- `scripted-transport.ts`: answer `repeat` with a text-only `interviewer.repeat`.
- `interview-session.ts`: keep a `repeatId`.
  - `repeatQuestion()` returns false unless: the turn is not the greeting and sits at `view.position`; phase is `INTERVIEWER_SPEAKING` or `LISTENING`; connection is `connected`; not `sending`, `canResend` or leaving; `repeat` is `idle`. Send first; only if the send succeeds, `playback.stop()` and set `requested`.
  - On `interviewer.repeat` with a matching `reply_to`: set `playing` **before** calling `playback.play` (a text turn calls `onDone` at once). Play the repeat turn when its `audio_status` is `ready`, else `view.turn`. On done, finish the repeat.
  - Finishing a repeat (done, Stop, or a server error for `repeatId`): set `idle`, and in `INTERVIEWER_SPEAKING` call `reportPlayed(view.turn)`.
  - `stopSpeaking()`: `playback.stop()`, then finish as above.
  - Cancel without reporting on: a new `interviewer.turn`; server state other than `listening` or `interviewer_speaking`; lost connection; transport end; `session.completed`; `leave()`; and `sendPending()`, which also calls `playback.stop()`.
  - Check the `repeatId` error before the existing `pending` guard in the `error` case.

- [ ] **Step 4: Run the feature's tests**

Run: `cd frontend && bun run test features/interview && bun run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
/usr/bin/git add frontend
/usr/bin/git commit --author="$(/usr/bin/git log -1 --format='%an <%ae>')" -m "feat(interview): ask for a repeat and stop the interviewer in the room session"
```

---

### Task 3: Pause and resume the answer recorder

**Files:**
- Modify: `frontend/src/features/interview/answer/answer-recorder.ts`
- Test: `frontend/tests/unit/features/interview/answer/answer-recorder.test.ts`

**Interfaces:**
- Produces: `recorder.pause(): void`, `recorder.resume(): void` (no-ops unless recording / paused); `AnswerRecorderSnapshot.status: "idle" | "recording" | "paused"`.

- [ ] **Step 1: Write the failing tests**

Give `FakeRecorder` the state `"paused"` and:

```ts
  pause() {
    this.state = "paused";
  }
  resume() {
    this.state = "recording";
  }
```

```ts
  it("pauses and resumes one recording without counting the paused time", () => {
    const { recorder, recorded } = setup();
    recorder.start(stream);
    clock = 100_000;
    vi.advanceTimersByTime(100_000);
    recorder.pause();
    expect(FakeRecorder.instances[0].state).toBe("paused");
    expect(recorder.getSnapshot()).toMatchObject({ status: "paused", elapsedMs: 100_000 });
    clock = 400_000;
    vi.advanceTimersByTime(300_000);
    expect(recorded).toEqual([]);
    recorder.resume();
    clock = 479_999;
    vi.advanceTimersByTime(79_999);
    expect(recorded).toEqual([]);
    clock = 480_000;
    vi.advanceTimersByTime(1);
    expect(recorded[0].reason).toBe("time-limit");
    expect(FakeRecorder.instances).toHaveLength(1);
  });

  it("hands a paused recording over on Done", () => {
    const { recorder, recorded } = setup();
    recorder.start(stream);
    recorder.pause();
    recorder.finish();
    expect(recorded).toHaveLength(1);
    expect(recorder.getSnapshot().status).toBe("idle");
  });
```

- [ ] **Step 2: Run and see them fail**

Run: `cd frontend && bun run test answer-recorder`
Expected: FAIL, `recorder.pause is not a function`.

- [ ] **Step 3: Implement**

Use `MediaRecorder.pause()` / `resume()`. Keep the time recorded before each pause, clear both timers on pause, and re-arm the limit with `MAX_ANSWER_DURATION_MS` minus that time on resume.

- [ ] **Step 4: Run** `cd frontend && bun run test answer-recorder` → PASS.

- [ ] **Step 5: Commit**

```bash
/usr/bin/git add frontend
/usr/bin/git commit --author="$(/usr/bin/git log -1 --format='%an <%ae>')" -m "feat(interview): pause and resume the answer recorder"
```

---

### Task 4: Room buttons

**Files:**
- Create: `frontend/src/features/interview/components/room-speech-controls.tsx`
- Modify: `components/room-answer.tsx`, `frontend/src/lib/i18n/messages/{en,vi}/candidate.json`
- Test: `frontend/tests/unit/features/interview/components/interview-room.test.tsx`

**Interfaces:**
- Consumes: `view.repeat`, `session.repeatQuestion()`, `session.stopSpeaking()` (Task 2); `recorder.pause()`, `resume()`, status `"paused"` (Task 3); `useInterviewerPlaybackStatus()`.
- Produces: `RoomSpeechControls({ view, session }: { view: InterviewSessionView; session: InterviewSession })`.

Copy under `candidate.interviewRoom.speech`:

| key | en | vi |
|---|---|---|
| `repeat` | Repeat question | Nhắc lại câu hỏi |
| `stop` | Stop speaking | Dừng phát |

- [ ] **Step 1: Write the failing test**

```ts
it("pauses the recording while the question is repeated, and Stop resumes it", async () => {
  installMediaFakes();
  const calls: string[] = [];
  class Recorder {
    static isTypeSupported = () => true;
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable = null;
    onstop: (() => void) | null = null;
    onerror = null;
    start() { this.state = "recording"; calls.push("start"); }
    pause() { this.state = "paused"; calls.push("pause"); }
    resume() { this.state = "recording"; calls.push("resume"); }
    stop() { this.state = "inactive"; this.onstop?.(); }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  mount();
  const socket = await connected();
  fireEvent.click(screen.getByRole("button", { name: "Enable microphone" }));
  await screen.findByRole("button", { name: "Mute microphone" });
  await listening(socket);
  await waitFor(() => expect(calls).toEqual(["start"]));

  fireEvent.click(screen.getByRole("button", { name: "Repeat question" }));
  expect(sent(socket, "repeat")).toHaveLength(1);
  await waitFor(() => expect(calls).toEqual(["start", "pause"]));
  expect(screen.getByRole("button", { name: "Repeat question" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "Stop speaking" }));
  await waitFor(() => expect(calls).toEqual(["start", "pause", "resume"]));
  expect(screen.queryByRole("button", { name: "Stop speaking" })).not.toBeInTheDocument();
});
```

In the existing greeting test, after the ready button appears, assert there is no button named "Repeat question" (en) / "Nhắc lại câu hỏi" (vi).

- [ ] **Step 2: Run and see it fail**

Run: `cd frontend && bun run test interview-room`
Expected: FAIL, no button "Repeat question".

- [ ] **Step 3: Implement**

- `room-speech-controls.tsx`: two `RoomControlButton`s. Repeat (`Repeat2`) shows on an open core or follow-up question in `INTERVIEWER_SPEAKING` or `LISTENING`; disabled while `view.repeat !== "idle"`, sending, `canResend` or disconnected. Stop (`VolumeX`) shows while the playback status is `loading` or `playing`, or `view.repeat !== "idle"`.
- `room-answer.tsx`: render it first in the button row of `AnswerTurn` and beside the ready button in `GreetingReady` (which now takes `view`).
- `room-answer.tsx`: `recording` becomes `recorded.status !== "idle"`; pause while `view.repeat !== "idle"`, else resume, in an effect; the auto-start effect and `answerable` also require `view.repeat === "idle"`.

- [ ] **Step 4: Run** `cd frontend && bun run lint && bun run typecheck && bun run test` → PASS.

- [ ] **Step 5: Commit**

```bash
/usr/bin/git add frontend
/usr/bin/git commit --author="$(/usr/bin/git log -1 --format='%an <%ae>')" -m "feat(interview): add repeat and stop buttons to the room"
```

---

### Task 5: Verify on a real stack

- [ ] **Step 1: Full checks**

Run: `make -C api fmt-check vet test build && make -C api test-integration`
Run: `cd frontend && bun run lint && bun run typecheck && bun run test && bun run build`
Run: `cd frontend && bun run test:e2e` (build with `NEXT_PUBLIC_API_BASE_URL=http://localhost:8080`)
Expected: all PASS.

- [ ] **Step 2: Ask the user** whether to use real Azure TTS and STT for the manual run (it spends quota). The fake TTS is silent, so it cannot show how the lead-in sounds or whether the repeat leaks into the answer.

- [ ] **Step 3: Manual run in a practice session** (`make dev`), each line observed in the browser:

- Repeat while listening and recording: lead-in plus question is heard, the countdown holds, recording continues afterwards.
- The saved transcript holds only the Candidate's words, none of the question.
- Repeat twice: the second lead-in differs.
- Stop during the greeting, during a question and during a repeat.
- Reload mid-question, then Repeat.
- After a follow-up, Repeat says the follow-up only.
- Wallet balance and answered count are unchanged by repeats.

- [ ] **Step 4: Report** what was and was not verified, with the commit.
