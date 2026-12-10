# KAN-408 · Repeat the question and stop playback

**Status:** approved 2026-12-10. [Jira KAN-408](https://sp26-sep490.atlassian.net/browse/KAN-408). Part of the
[interview realism spec](SPEC-KAN-388-interview-realism.md). Contract:
[WebSocket protocol](../docs/interview-ws-protocol.md).

## Intent

A Candidate who did not catch the question can ask for it again, as in a real interview, and can silence
the interviewer to start answering. Buttons only in this ticket.

## Behaviour

**Repeat** (core and follow-up questions, practice and recruitment, unlimited):

- The interviewer says a short fixed line, then the question word for word:
  "Of course, let me repeat that. <question>". No model call. The line is never stored or scored.
- The server synthesizes it (cached). If synthesis fails, the client replays the audio the turn already
  has; without that, the question stays on screen as text.
- It works while the interviewer is still speaking (it starts over) and while listening.
- A recording in progress is **paused** while the question is repeated and continues afterwards. The
  3-minute answer countdown pauses with it.
- It changes no server state and writes nothing: no answer, no coin, no slot, no activity for the
  abandonment timeout.

**Stop** (greeting, question and repeat):

- Silences the interviewer at once. The text stays on screen.
- Stopping a turn that has not been reported as played counts as played, so the session starts listening.
- Stopping a repeat resumes the paused recording.

**Time limit and reconnect:**

- The interview clock keeps running during a repeat. After the time is up, the question that is still open
  can still be repeated; no new question goes out.
- A dropped socket stops the audio and abandons the repeat. After reconnecting, Repeat works on the turn
  the server sends again.

## Approaches

| Approach | Trade-off |
|---|---|
| Replay the audio in the browser | No server work, but no speech for a turn without audio, and the replay repeats the reaction line ("Okay, thank you.") that opened the turn. |
| Replay, and ask the server only without audio | Instant, but still repeats the reaction line. |
| **Always ask the server (picked)** | A natural lead-in and no stale reaction; the first repeat of a question waits for one synthesis. |

This replaces "use the existing audio" in the KAN-408 description and in the KAN-388 spec: existing audio
is now the fallback.

## Not in this ticket

Asking for a repeat by voice (closest: KAN-419), clarifying a question (KAN-414), retaking or confirming
an answer (KAN-389), streaming STT and Voice Live (KAN-418, KAN-419).
