# Demo seed refresh (18/12)

## Intent

The demo seed (`api/migrations/seed-demo.mjs`) predates most features shipped since November. It still runs on migration 98 but leaves 59 of 106 tables empty. The user tests end to end on seeded data and builds the live demo flow from scratch, so the seed has to be **rich** and reach **every terminal state** of every feature, plus the edge cases.

## Decisions (user, 18/12)

- One password for every account: `sep490demo`, still supplied as `ROLECUE_DEMO_PASSWORD` (Staging and Prod read it from a secret).
- The old account rules hold: `<name>.<role>@gmail.com`, every name has admin, recruiter and candidate, `trong.*` stays empty, the seed runs only on a freshly migrated DB, IDs are deterministic.
- Extra accounts are allowed for states that need their own user.
- Data an AI would produce is synthetic display data. Knowledge documents are never `active` from the seed (no real embeddings); the user uploads an active one when demoing RAG.
- Transient states are seeded in their terminal form only: no running evaluation, uploading recording, running video analysis, processing document, open session, open follow-up, answer draft, pending PayOS order, or upload grant. Background jobs would flip them, and evaluation would call the AI.
- The seed must work for local, Staging and AWS Prod, but this task changes seed code only. It does not reset any environment and does not run `prepare-media`.

## Approaches

- **A: split into modules (chosen).** `seed-demo.mjs` stays the command and Docker entrypoint. Fixtures move to `api/migrations/seed-demo/` by domain.
- B: keep growing one file. Smallest diff, but about 3,500 lines.

## Constraints found while scouting

- The core five names keep their order. `workspaces`, avatar counts, listing owners and media keys depend on it, so new names join `identities` only.
- Migration backfills never ran on seeded rows. The seed sets them itself: `transactions.expected_vnd`, `job_postings.submission_count` / `last_reject_reason` / `updated_at` / `interview_slot_price`, `reusable_questions.question_type`, `core_questions.difficulty`, `interviews.environment`, `ai_usage_calls.actor_user_id` / `billed_user_id`.
- Scoring rules to mirror: `left` and `stopped_early` count unanswered questions as 0; `timed_out` and `abandoned` leave them out; abandoned recruitment with unanswered questions is withheld as `partial_session`. Skipped answers score 0.
- Onboarding: `pending` means no role chosen yet (role defaults to candidate); `role_selected` means chosen, profile not finished. An admin always counts as role-selected.
- A `review` document has passages. Reverse-question citations are passage IDs.
- `seed-demo.Dockerfile` must ship the new folder and the SQL file.
- `tests/real/intake-to-approval.spec.ts` relies on bao.recruiter's "Funding needed" posting and an empty trong.candidate.

## Accounts

| Name | Use |
|---|---|
| bao, nam, khang, anh | Unchanged roles from the old seed, plus the new feature data below |
| trong | Empty workspace (unchanged) |
| linh | Locked accounts: `linh.candidate` locked until a date, `linh.recruiter` locked with no end date; `linh.admin` performs moderation and account actions |
| minh | Onboarding: `minh.candidate` pending, `minh.recruiter` role selected without a company; `minh.admin` normal |
| hoa | Plan tier and quota overrides: `hoa.recruiter` enterprise with overrides, `hoa.candidate` scholarship with free practice |
| applicant pool | 16 more names with all three roles, so one posting has a long applicant list and the Admin user list paginates |

## State coverage added

- **Interview session**: end reasons completed, left, abandoned, timed_out (recruitment), stopped_early; skipped questions; unanswered after a failed transcription; practice clarifications; follow-ups; adaptive steps (harder, easier, hold, no_variant, no_label) with signals; reverse questions (grounded, general, fixed with each reason); both rooms; recording start time; injection flagged; per-turn telemetry (voice, text, skipped).
- **Final decision**: AI advice hire / no_hire (model and scores source); video analysis succeeded with events and failed (recording, provider, timeout); `video_analysis_view` audit; deadline reminder sent.
- **Postings**: resubmitted after rejection, withdrawn from review, admin comments on questions, difficulty spread, clarification text, slot price, hiring goals, a long applicant list.
- **Knowledge library**: review (with passages), failed (each reason), replaced, soft-deleted (former active, cited by older replies).
- **Admin and SaaS**: plan tiers, account config overrides, entitlement overrides (expiring and permanent), every audit action, quota requests and bank limit requests in every status, bank capacity blocks (running and expired), admin wallet adjustments.
- **AI cost**: about 90 days of calls with meters across tasks, providers and statuses, FX rates, threshold, open and withdrawn alerts, reconciliation, reprice run, daily usage counters.
- **Other**: uploaded VRM avatar with VRM meta, candidate goals, recruiter grade bands, longer history (about 90 days) for charts.

## Found while building

- Business settings are not seeded: any row replaces the environment defaults (bank size, question count, timeouts).
- A finished recruitment session never keeps `record_status = none`: the stale recording job turns it into `failed`.
- Knowledge documents can only be linked to a posting while active, so the seed links none.
- A failed transcription is never a zero; a session with no answers stores no per-question scores.
- `/job-postings/:id/intelligence` and `/recruiter/question-bank/analytics` fail on main (`interviews.candidate_id` does not exist); not seed data.

## Verification

1. Step 0 (module split) changes no data: dump a fixed-time seed before and after, then diff it, leaving out password hashes.
2. Add one domain per commit, reseeding a scratch DB from a migrated template each time.
3. Re-running the seed with the same password leaves the data as is.
4. Boot the API on the seeded scratch DB and GET every list and detail page per role, expecting no 5xx. Boot once with jobs on and diff the status columns to catch anything a job flips.
5. Build the seed image and run it against the scratch DB.
