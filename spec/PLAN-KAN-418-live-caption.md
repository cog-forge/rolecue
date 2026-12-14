# KAN-418 Live caption while speaking — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While the Candidate records a spoken answer, show a live caption from the browser's Web Speech API, then hand over to the existing Fast Transcription draft (KAN-389) unchanged.

**Architecture:** Frontend only. A small framework-free controller (`live-caption.ts`) wraps `SpeechRecognition`; a hook drives it from the answer recorder's status; `AnswerTurn` renders the caption while recording or sending and hides it once the draft is shown. Nothing is sent to the API: no backend, protocol or storage change.

**Tech Stack:** Next.js / React 19, TypeScript, next-intl, Vitest + Testing Library.

**Spec:** `spec/SPEC-KAN-388-interview-realism.md` (section "Vai trò của dịch vụ Azure", decision 14/12/2026) and Jira KAN-418. Evidence: `docs/benchmarks/voice/2026-12-14-japaneast-01/report.md`.

## Global Constraints

- The caption is display-only: it is never sent to the server, stored or graded. The draft to confirm still comes from Fast Transcription.
- Recognition language is fixed at `en-US` (same as the STT adapter).
- No support (no `SpeechRecognition` / `webkitSpeechRecognition`) or a fatal recognition error: render nothing, the interview runs as today.
- The caption says that it comes from the browser's speech service (Chrome sends that audio to Google). Copy in `en` and `vi`.
- Target for the demo: Chrome desktop, answers around 30 s.
- UI work follows the `rolecue-ui` skill (dark room glass styling of `room-answer.tsx`).
- Commits: no Claude attribution trailers.

## Review Focus

1. Chrome ends recognition by itself after silence or about a minute, even with `continuous = true`: the caption must restart and keep the text heard so far (Task 1, test "restarts after an end it did not ask for and keeps the text").
2. Mic denied for recognition (`not-allowed`) or the speech service unreachable (`network`): no restart loop, caption hidden, recording unaffected (Task 1, test "stops for good on a fatal error").
3. Pause / Repeat question / skip confirmation hold the recorder: recognition must stop too, or the interviewer's own voice appears in the caption (Task 2, test "stops while the recording is held").
4. Record again / Add more after a draft: the caption starts empty, never shows the previous take (Task 3, test "starts a fresh caption for each take").
5. Draft arrives: caption disappears and only the draft is shown; a new question never shows the old caption (`AnswerTurn` remounts per turn) (Task 3, test "hands over to the draft").

---

## File Structure

| File | Responsibility |
|---|---|
| Create `frontend/src/features/interview/answer/live-caption.ts` | Framework-free controller around `SpeechRecognition`: start, stop, reset, restart on unrequested end, snapshot + subscribe. |
| Create `frontend/src/features/interview/answer/use-live-caption.ts` | React hook: owns one controller, maps the recorder status and `held` to start / stop / reset. |
| Create `frontend/src/features/interview/components/room-live-caption.tsx` | Presentational caption box with the browser note. |
| Modify `frontend/src/features/interview/components/room-answer.tsx` | Call the hook in `AnswerTurn`, render `RoomLiveCaption` above the draft slot. |
| Modify `frontend/src/lib/i18n/messages/en/candidate.json`, `.../vi/candidate.json` | `candidate.interviewRoom.liveCaption.{label,note}`. |
| Modify `docs/interview-ws-protocol.md` | One paragraph after "Why one recording per answer": the live caption is browser-only and not part of the protocol. |
| Tests under `frontend/tests/unit/features/interview/` | See each task. |

---

### Task 1: Live caption controller

**Files:**
- Create: `frontend/src/features/interview/answer/live-caption.ts`
- Test: `frontend/tests/unit/features/interview/answer/live-caption.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface LiveCaptionSnapshot {
    /** False when the browser has no recognizer or a fatal error happened: render nothing. */
    available: boolean;
    listening: boolean;
    /** Finals of earlier recognizer runs + current finals + current interim, single-spaced, trimmed. */
    text: string;
  }
  /** Minimal shape used here; lib.dom has no Web Speech types. */
  export interface SpeechRecognitionLike {
    lang: string; continuous: boolean; interimResults: boolean;
    onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
    onerror: ((event: { error: string }) => void) | null;
    onend: (() => void) | null;
    start(): void; stop(): void; abort(): void;
  }
  export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;
  export function getSpeechRecognition(scope?: object): SpeechRecognitionCtor | null; // SpeechRecognition ?? webkitSpeechRecognition ?? null
  export function createLiveCaption(options?: { Recognition?: SpeechRecognitionCtor | null; lang?: string }): {
    getSnapshot(): LiveCaptionSnapshot;
    subscribe(listener: () => void): () => void;
    start(): void;   // begin or continue; no-op when unavailable or already listening
    stop(): void;    // stop listening, keep text
    reset(): void;   // clear text (does not change listening)
    dispose(): void; // abort, drop handlers
  };
  ```
  Defaults: `Recognition = getSpeechRecognition(globalThis)`, `lang = "en-US"`. Snapshot object identity changes only when a field changes (it feeds `useSyncExternalStore`).

- [ ] **Step 1: Write the failing tests** with a `FakeRecognition` class (records instances; `emit(results)`, `end()`, `fail(error)` helpers), in the style of `answer-recorder.test.ts`:
  - `"is unavailable without a recognizer"`: `createLiveCaption({ Recognition: null })` → `available === false`; `start()` creates nothing.
  - `"listens in en-US with interim results"`: after `start()`, the instance has `lang === "en-US"`, `continuous === true`, `interimResults === true`, `start` called once; `listening === true`.
  - `"joins finals and the current interim"`: results `[final "I build", interim "APIs in"]` → `text === "I build APIs in"`; then `[final "I build", final "APIs in Go"]` → `"I build APIs in Go"`.
  - `"restarts after an end it did not ask for and keeps the text"`: emit final `"I build APIs"`, call `end()` → a second instance is started; emit final `"in Go"` on it → `text === "I build APIs in Go"`.
  - `"does not restart after stop"`: `start()`, `stop()`, `end()` → one instance only, `listening === false`, text kept.
  - `"stops for good on a fatal error"`: for each of `not-allowed`, `service-not-allowed`, `network`, `audio-capture`: `fail(e)` then `end()` → no new instance, `available === false`, and a later `start()` creates nothing.
  - `"ignores no-speech and aborted"`: `fail("no-speech")`, `end()` → restarted, `available === true`.
  - `"reset clears the text"`.

- [ ] **Step 2: Run to verify they fail**
  Run: `cd frontend && bunx vitest run tests/unit/features/interview/answer/live-caption.test.ts`
  Expected: FAIL, module not found.

- [ ] **Step 3: Implement `createLiveCaption` and `getSpeechRecognition`** in `live-caption.ts`. Keep `committed` (finals of finished runs) and rebuild the current run's text from `event.results` on every `onresult` (results are cumulative per run). On `onend`: fold the run's finals into `committed`, then start a new instance only if still wanted and available. Fatal errors are the four codes above. Guard `start()` with try/catch: a throw marks it unavailable.
  `// shortcut: no back-off between restarts; a fast end loop is only possible on errors we treat as fatal. Add one if Chrome shows tight loops.`

- [ ] **Step 4: Run to verify they pass** (same command). Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add frontend/src/features/interview/answer/live-caption.ts frontend/tests/unit/features/interview/answer/live-caption.test.ts
  git commit -m "feat(interview): live caption controller over the browser speech recognizer"
  ```

### Task 2: Hook bound to the recorder

**Files:**
- Create: `frontend/src/features/interview/answer/use-live-caption.ts`
- Test: `frontend/tests/unit/features/interview/answer/use-live-caption.test.tsx`

**Interfaces:**
- Consumes: `createLiveCaption`, `LiveCaptionSnapshot` (Task 1); `AnswerRecorderSnapshot["status"]` from `answer-recorder.ts` (`"idle" | "recording" | "paused"`).
- Produces: `export function useLiveCaption(status: AnswerRecorderSnapshot["status"], held: boolean, options?: Parameters<typeof createLiveCaption>[0]): LiveCaptionSnapshot`
  Rules: `idle → recording` (a new take) = `reset()` then `start()`; `recording && !held` = `start()`; otherwise `stop()`. Unmount = `dispose()`. One controller per hook instance (`useState(() => createLiveCaption(options))`), read with `useSyncExternalStore` like `use-answer-recorder.ts`.

- [ ] **Step 1: Write the failing tests** with `renderHook` and the `FakeRecognition` from Task 1 (export it from a shared test helper `tests/unit/features/interview/answer/fake-recognition.ts` if both files need it):
  - `"starts with a recording and stops when it ends"`: rerender `("recording", false)` → listening; `("idle", false)` → not listening, text kept.
  - `"stops while the recording is held"`: `("recording", true)` → not listening; `("recording", false)` → listening again on a new instance, earlier text kept.
  - `"starts a fresh caption for each take"`: record with text, go `idle`, then `recording` again → `text === ""` before new results.
  - `"disposes on unmount"`: unmount → the active instance's `abort` was called.

- [ ] **Step 2: Run to verify they fail**
  Run: `cd frontend && bunx vitest run tests/unit/features/interview/answer/use-live-caption.test.tsx`
  Expected: FAIL, module not found.

- [ ] **Step 3: Implement `useLiveCaption`** (previous status kept in a ref, logic in one `useEffect` on `[status, held]`).

- [ ] **Step 4: Run to verify they pass.** Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add frontend/src/features/interview/answer/use-live-caption.ts frontend/tests/unit/features/interview/answer/
  git commit -m "feat(interview): drive the live caption from the answer recorder"
  ```

### Task 3: Caption in the room

**Files:**
- Create: `frontend/src/features/interview/components/room-live-caption.tsx`
- Modify: `frontend/src/features/interview/components/room-answer.tsx`
- Modify: `frontend/src/lib/i18n/messages/en/candidate.json`, `frontend/src/lib/i18n/messages/vi/candidate.json`
- Test: `frontend/tests/unit/features/interview/components/interview-room.test.tsx`

**Interfaces:**
- Consumes: `useLiveCaption` (Task 2).
- Produces: `export function RoomLiveCaption({ text }: { text: string })`.

Copy (key `candidate.interviewRoom.liveCaption`):

| key | en | vi |
|---|---|---|
| `label` | Live caption | Chữ tạm |
| `note` | From your browser's speech service. The text to confirm comes when you finish. | Từ dịch vụ nhận giọng của trình duyệt. Bản để xác nhận sẽ hiện khi bạn trả lời xong. |

Rendering rules in `AnswerTurn`:
- `const caption = useLiveCaption(recorded.status, held);` placed after `held` is computed.
- Show `<RoomLiveCaption text={caption.text} />` when `caption.available && caption.text !== "" && !typing && (recording || preparing || view.sending)`. Place it where `RoomDraft` is rendered, before it; the two never show together because the draft needs `!recording` and the caption hides once sending ends.
- `RoomLiveCaption`: same `basis-full px-2 text-center text-sm text-white` block as the clarification line; small label + note in `text-xs text-white/75`; the text shows its tail when long (`text.length > 240 ? "…" + text.slice(-240) : text`); `aria-live="off"` (interim words must not flood screen readers; the draft is the announced text).

- [ ] **Step 1: Write the failing tests** in `interview-room.test.tsx`, reusing `installMediaFakes`, `installAnswerRecorder`, `listening`, `recordAndReview`, `draftData`, plus `vi.stubGlobal("webkitSpeechRecognition", FakeRecognition)`:
  - `"shows what the browser hears while recording and hands over to the draft"`: after the recorder starts, emit interim `"I build"` → `screen.getByText("I build")` and the note text are visible; `recordAndReview(socket, draftData())` → `"I build"` is gone, `"I build APIs."` visible; `sent(socket, "answer.audio")` payloads contain no caption text.
  - `"starts a fresh caption for each take"`: after a draft, click "Record again", emit `"In Go"` → `"I build"` not in the document, `"In Go"` visible.
  - `"stops listening while the question is repeated"`: extend the existing repeat test's flow: while repeating, the last FakeRecognition instance is stopped.
  - `"shows no caption without a recognizer"`: no stub → recording works as today, no element with the label text.

- [ ] **Step 2: Run to verify they fail**
  Run: `cd frontend && bunx vitest run tests/unit/features/interview/components/interview-room.test.tsx`
  Expected: the new tests FAIL, existing ones PASS.

- [ ] **Step 3: Implement** `RoomLiveCaption`, the two message entries, and the `AnswerTurn` wiring above.

- [ ] **Step 4: Run the interview unit tests, lint and type check**
  Run: `cd frontend && bunx vitest run tests/unit/features/interview && bun run lint && bun run typecheck`
  Expected: all PASS, no errors.

- [ ] **Step 5: Commit**
  ```bash
  git add frontend/src/features/interview/components frontend/src/lib/i18n/messages frontend/tests/unit/features/interview/components/interview-room.test.tsx
  git commit -m "feat(interview): show a live caption while the Candidate speaks"
  ```

### Task 4: Protocol note and real-stack demo check

**Files:**
- Modify: `docs/interview-ws-protocol.md` (after the "Why one recording per answer, not a live stream" paragraph)

- [ ] **Step 1: Add the paragraph:** the live caption (KAN-418) comes from the browser's Web Speech API, is shown only on the Candidate's screen and never crosses the socket; the draft (`answer.draft`) stays the only transcript the server stores and grades. Link the KAN-417 report for why Azure real-time was not used.

- [ ] **Step 2: Demo check on Chrome with the real stack** (`run` skill or the lane's stack): one practice interview, three answers of about 30 s, one Record again, one Add more, one Repeat question while recording. Check: caption appears within about a second of speaking; it continues past a pause of a few seconds; it stops during Repeat; it disappears when the draft appears; Record again starts empty. Note the Chrome version and the result in the PR description.

- [ ] **Step 3: Commit**
  ```bash
  git add docs/interview-ws-protocol.md
  git commit -m "docs(interview): the live caption is browser-only and not part of the socket protocol"
  ```
