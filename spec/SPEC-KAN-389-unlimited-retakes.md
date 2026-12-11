# Unlimited recordings of a spoken answer (KAN-389)

Status: approach approved 2026-12-11. Replaces the retake limit in
`SPEC-KAN-389-confirm-answer.md`; everything else there still holds.

## Intent

A spoken answer is a draft the Candidate confirms, records again or adds to. Today "record again"
and "add more" share 2 uses per question. The Candidate may now use both as often as they like.

## Goals

- No count limit on recordings of a draft, for practice and recruitment, core and follow-up.
- The limit is removed, not raised or made configurable: `INTERVIEW_ANSWER_RETAKE_LIMIT`,
  `RETAKE_LIMIT_REACHED`, `retakes_left` and the "N recordings left" line are deleted.

## Non-goals

- The other bounds stay: 3 minutes of speech and 8000 characters per answer, the interview time
  limit, the per-socket message rate limit.
- No new quota on speech-to-text spend.
- No migration: `answer_drafts.take` only requires `take >= 1`.

## Approaches

| Approach | Trade-off |
|---|---|
| **Delete the limit (picked)** | Less code and one state fewer in the UI. Bringing a limit back means writing it again. |
| Keep the setting, add an "unlimited" value | Can be switched back without code, but keeps all the logic and adds a sentinel the UI must understand. |
| Raise the maximum | Smallest change, still a limit. |

## Consequences

- Each recording is one paid speech-to-text call. A recruitment interview with a duration is bounded
  by time; a practice interview has no overall bound.
- Deploy order: the new frontend reads the old server's messages, but a tab on the old frontend
  rejects an `answer.draft` without `retakes_left`. Deploy the frontend first, or have open tabs reload.
