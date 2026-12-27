# KAN-389 · Review, confirm or record the spoken answer again

**Status:** approved 2026-12-10. [Jira KAN-389](https://sp26-sep490.atlassian.net/browse/KAN-389). Part of the
[interview realism spec](SPEC-KAN-388-interview-realism.md). Contract:
[WebSocket protocol](../docs/interview-ws-protocol.md).

## Intent

Speech-to-text can hear a Candidate wrong. Today the transcript is stored and the session moves on in the
same step. The Candidate must first see what was heard and then confirm it, record the answer again, or add
to it (defense feedback 2026-12-08). Only the confirmed text is stored and scored.

## Behaviour

**Review** (core and follow-up questions, practice and recruitment):

- A spoken answer comes back as a **draft**. The session stays on the question until the draft is confirmed.
- The Candidate can **Confirm**, **Record again** (the new recording replaces the draft) or **Add more**
  (the new recording is appended to the draft).
- At most **2 extra recordings** per question, shared by Record again and Add more
  (`INTERVIEW_ANSWER_RETAKE_LIMIT`, 0 to 5; 0 means review and confirm only). A recording that fails (no
  speech, transcription error, too long) keeps the draft and does not count.
- The whole answer stays within 3 minutes of speech and 8000 characters, appended parts included.
- The Candidate can correct the transcript before confirming it (changed on 2026-12-27, see
  `SPEC-interview-room-refresh.md`; until then it could not be edited). Typing stays a separate way to answer, as today: a typed answer is stored
  at once and drops the draft.
- Repeat and Stop keep working during review.
- No extra coin, slot or question count.

**Time limit** (recruitment):

- When the time is up with a draft open, the latest draft is stored as the answer ("time up never cuts an
  answer"). The room confirms it at zero. Whatever ends the session for the time limit stores it too: a
  reconnect, and the background job 5 minutes after the deadline when the socket is gone.
- A recording that was running at the deadline is stored at once, without review.

**Leaving and abandonment:**

- Leave, or 15 minutes without activity, drops an unconfirmed draft. Each accepted recording counts as
  activity.

**Reconnect:**

- The draft survives a dropped socket, an API restart and a deploy: the server sends the question again, then
  the draft.
- A follow-up that has a draft is asked again. KAN-409 extends recovery to follow-ups without a draft.
- A recording sent twice (a resend after reconnecting) is applied once.

## What is kept

- One draft per interview, in `answer_drafts`: question, transcript, speech length and recording number. It is
  deleted when the answer is stored or the session ends, with the account, and by the abandonment job when it
  is older than 24 hours (a recruitment window that closed leaves the session open).
- Replaced or dropped recordings: no audio and no text is stored.
- The draft is never returned over REST, never logged and not part of the account data export.
- **A recruitment video recording covers the whole session, including recordings that were replaced.** The
  recording disclosure says so.

## Approaches

| Approach | Trade-off |
|---|---|
| Draft in server memory | No migration, but an API restart loses it, and the time-limit job cannot store it after a dropped socket. |
| **Draft in Postgres (picked)** | Survives reconnect and deploy, the time-limit job can store it, the retake count cannot be reset. One table and a migration. |
| Browser keeps the draft and sends it back as text | Cheapest, but the Candidate could send any text as "what was heard". |

## Decided while writing

- No server timer for the deadline: the room confirms at zero, and every time-limit end path stores the draft.
  The server cannot know a recording is running, so a timer could cut it off.
- The recording disclosure gets one more line. The consent text and `CONSENT_VERSION` stay as they are.

## Not in this ticket

STT confidence hints (KAN-390), partial transcripts while speaking (KAN-418), restoring a follow-up that has
no draft (KAN-409), skipping a question (KAN-410), silence and thinking time (KAN-411).

## Acceptance

- A practice answer heard wrong: record again, confirm, and the transcript, database and report show the
  second text only.
- Add more appends. The third extra recording is refused and the draft can still be confirmed.
- Drop the network during review: the same question and draft come back. Confirming twice stores one answer.
- Recruitment time runs out during review: the draft is stored and the session ends as `timed_out`.
- Checked once with a real voice on a real stack (ask before spending speech quota).
