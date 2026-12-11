# KAN-411 · Thinking time, silence and microphone problems

**Status:** approved 2026-12-11. [Jira KAN-411](https://sp26-sep490.atlassian.net/browse/KAN-411). Part of the
[interview realism spec](SPEC-KAN-388-interview-realism.md). Contract:
[WebSocket protocol](../docs/interview-ws-protocol.md).

## Intent

A Candidate can stop and think without losing answer time, as in a real interview. If they stay silent, the
interviewer reassures them. A microphone problem is visible and is never treated as a poor answer.

**Not goals:** pausing the interview (the session deadline and the other clocks keep running), asking for
time by voice, ending or advancing a turn because of silence.

## Behaviour

Applies to core and follow-up questions, in practice and recruitment. The greeting has no answer, so none of
this applies to it.

### Pause the answer timer

- While an answer is being recorded, **Pause timer** stops the recording and its 3-minute countdown.
  **I'm ready** continues the same recording. No limit on how long or how often.
- Nothing is recorded while paused. **Done answering** still works and sends what was recorded.
- It works before the first word and in the middle of an answer, also on a retake or an added part.
- Pausing is a browser state. It sends nothing to the server and is lost on reload, like the recording.
- Repeating the question, or a nudge, must not resume a recording the Candidate paused. The recording runs
  only when nothing holds it: not paused by the Candidate, no repeat, no nudge, microphone on.
  The skip confirmation of KAN-410 holds it the same way, and closing it does not end a pause.

**What still ends a long pause:**

- **15 minutes without activity** ends the session, in practice and recruitment, and the recording in progress
  is lost. A pause is not activity. Kept on purpose, for a Candidate who walked away.
- **Recruitment time limit.** The interview clock keeps running. When it reaches zero a pause ends, the
  recording continues, and Pause timer is no longer offered. The existing rule then applies: that answer is
  finished and stored, and no further question is asked.

### Silence nudge

- The recording is running and the Candidate has not started speaking: after **15 seconds** of continuous
  silence the interviewer says a short line.
- At most **3 nudges per question**. The 15 seconds start again after each nudge ends.
- Once the Candidate has started speaking, no nudge for that question, however long they stop. The same when
  the question has an answer draft.
- No countdown while paused, muted, typing, during a repeat, while the interviewer speaks, or when the browser
  cannot analyse the microphone. It starts from zero afterwards.
- "Started speaking" means about one second of voice in total. A cough or a single "um" is not enough and
  only restarts the 15 seconds.
- The recording pauses while the nudge plays. **Stop** silences it.
- A nudge not yet playing is dropped when the Candidate starts speaking, pauses, mutes, types or the time runs
  out. If the browser refuses to play it, only the caption stays and the recording goes on.
- The 15 seconds and the second of voice are timed from the raw signal, not the smoothed speaking indicator.
- The line is shown as a caption and never replaces the question. It is not stored, not scored, not part of
  the transcript, and is not activity for the 15-minute timeout.

Lines (interviews are English only). Each nudge takes one line of its group and rotates, so the same line is
not heard twice in a row:

| Nudge | Lines |
|---|---|
| 1 | "Take your time. Start whenever you're ready." · "No rush. Begin when you've gathered your thoughts." · "It's fine to think it through. I'm listening." |
| 2 | "If you need more time to think, you can pause the timer." · "You can pause the timer, or ask me to repeat the question." |
| 3 | "I haven't heard anything yet. Could you check your microphone?" · "I'm not picking up any sound. Check your mic, or type your answer." |

With the third nudge the room also shows a written microphone hint: check that the right input is selected in
Audio settings and that the microphone is not muted, or type the answer.

### Microphone problems

| Problem | Behaviour |
|---|---|
| Muted by the Candidate or by the system while recording | **New:** the recording and countdown pause and the room says the microphone is off. They continue on unmute. No nudge. |
| Device lost, permission denied | Unchanged: a warning with retry, device choice in Audio settings, typed answer. A recording cut off by the loss is discarded and recorded again. |
| Microphone on but silent | The nudges, and the written hint with the third one. |
| Speech-to-text hears nothing or fails | Unchanged: nothing is stored and the Candidate answers the same question again. |

## Repeat, fixed on the way

Repeat (KAN-408) had the same two faults as the nudge and is fixed with it: a playback the browser refuses no
longer holds the recording (the Candidate asks again with Repeat), and its speech is synthesized off the
command loop, one at a time per connection.

## Protocol

Same shape as repeat (KAN-408):

- Client `nudge` `{ "position": 4 }` with an `id`. Accepted only in `listening`, for the open core question or
  follow-up, without an open draft. Otherwise `INVALID_STATE`.
- The speech is synthesized off the command loop; a question answered meanwhile gets no reply.
- Server `interviewer.nudge` (`reply_to`): `position`, `attempt` (1 to 3), the line, and the same speech and
  `audio_status` fields as `interviewer.turn`. The server picks the line and synthesizes it (cached). Without
  audio the line is only shown.
- The server counts attempts per question, so a reconnect does not start over; a fourth is `INVALID_STATE`.
  The count lives with the stream and is lost on an API restart.
- Silence is detected in the browser with the existing voice activity meter. The server has no silence timer.

## Approaches

| Question | Considered | Picked |
|---|---|---|
| More time to think | Add one minute per request to the 3-minute limit · pause the countdown | **Pause.** Thinking no longer eats answer time, the 3-minute rule and the server stay as they are, and silence is not sent to speech-to-text. |
| Nudge voice | Text only · audio files shipped with the frontend · server command like repeat | **Server command.** The nudge is spoken by the avatar in the session's voice, with lip sync. |

## Done when

- Silence, "um" or a short stop never saves an answer or moves to the next question.
- A technical problem never produces a stored or scored answer.
- **Check first, on the real stack:** record 10 s, pause for 4 minutes, record 10 s. The answer is accepted and
  the measured duration is about 20 s. Pause has only been used for a few seconds so far; if the paused time
  shows up in the duration, the server would answer `ANSWER_TOO_LONG`.
- Reconnecting while paused, and during a nudge, brings back the same question.
- Tests: server (nudge accepted and refused states, attempt count, nothing written, abandonment unaffected);
  frontend (15 s timer and every case that stops it, pause combined with repeat, nudge and mute, deadline
  while paused); end to end (pause and resume, nudge, mute) with audio fixtures.
- Real microphone and speakers: the nudge is not picked up in the answer.

## Known limit

Words said while a nudge is playing are not recorded. Stop ends the nudge at once. A nudge that is still being
prepared is dropped if the Candidate starts speaking, so nothing is cut then. No nudge is sent after the
recruitment time is up.

## Not in this ticket

Skipping a question (KAN-410), asking for time by voice, streaming speech-to-text and Voice Live (KAN-418,
KAN-419). No database migration.
