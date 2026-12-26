# RoleCue demo database seed

The [seed](./seed-demo.mjs) is an explicit command for the coursework deployment. Run it after the schema migrations against a freshly migrated PostgreSQL database. A retry with the same demo accounts and password returns without changing data. It stops if it detects existing users or business data on a first run. A database reset restores the fixtures and starts their deadlines again.

## Demo accounts

Every account uses the same agreed demo password, `sep490demo` for the course demo. Supply it as `ROLECUE_DEMO_PASSWORD` (8–128 characters). The seed generates an individual Better Auth password hash for each account. Admins use the deployment's MFA configuration.

Every first name has all three addresses: `<name>.admin@gmail.com`, `<name>.recruiter@gmail.com` and `<name>.candidate@gmail.com`.

| Name | What to show |
| --- | --- |
| `bao` | **Admin**: review queues, accounts, finance, AI costs, settings. **Recruiter**: every posting state, including **High volume** (16 applicants) and **Interview edge cases**, plus a Question Bank capacity block (one running, one expired). **Candidate**: a full Role Profile with Roadmap, goals and 12 practice sessions, an uploaded VRM avatar and a Marketplace purchase. |
| `nam` | **Recruiter**: a custom Question Bank status, a pending limit request and a pending quota request; close to today's AI action limit. **Candidate**: completed Roadmap (all strong answers), a lock that was lifted again. |
| `khang`, `anh` | The same Recruiter and Candidate flows with other tracks, plus an approved limit request (khang), a rejected one and an expired entitlement override (anh). |
| `trong` | Empty workspace: no postings, applications or avatars; the candidate wallet is 0. `trong.candidate` is the applicant in the full-stack smoke test. |
| `linh` | `linh.candidate` is locked for 7 days and `linh.recruiter` is locked with no end date; both cannot sign in. `linh.admin` performed the locks (audit log). |
| `minh` | Unfinished onboarding: `minh.candidate` has not chosen a role, `minh.recruiter` chose a role but has no company yet. |
| `hoa` | Plan overrides: `hoa.recruiter` is on enterprise with custom limits and slot price, `hoa.candidate` is on the scholarship plan with free practice. |
| `an`, `binh`, `chau`, `dung`, `giang`, `hai`, `hieu`, `huong`, `lan`, `long`, `mai`, `phuc`, `quan`, `son`, `thao`, `vy` | Applicant pool and small employers: each recruiter has one open posting and a Marketplace avatar; the candidates fill bao.recruiter's **High volume** posting and apply to each other's postings. |

Open interview windows expire around 18 hours after a reset. Rehearse shortly after seeding if these cases are part of the demo. Demo payments have synthetic order codes. `SEED_NOW` (an ISO time) pins the seed clock, which makes two runs comparable.

## Where each state lives

| Area | States and where to find them |
| --- | --- |
| Job postings (per core Recruiter) | Draft bank, Ready to submit, Admin review, Funding needed, Open applications, Newly published, Capacity full, Final decision, Waiting for interview, Closed recruitment (about two months old), Needs revision (with Admin question comments), Resubmitted (second submission, earlier reason kept), Withdrawn from review, Interview edge cases. |
| Applications | Pending, interview eligible (deadline ahead), interviewed, approved, rejected at final decision, rejected at CV screening, expired (reminder sent). |
| Recruitment sessions | Completed, timed out (partial score), abandoned (score withheld), stopped early after weak answers, left after a failed transcription, completed with skipped questions. Recordings are ready, failed or deleted. |
| Final decision | AI advice hire / no hire (model and score explanations); video analysis succeeded (with and without findings) and failed (provider, timeout, unreadable recording); access audit of recordings, transcripts and analyses. |
| Reverse questions | Grounded replies citing a former handbook, general replies, and fixed replies for every reason (redirect, low relevance, not answerable, invalid output, provider error, budget). |
| Practice sessions (core Candidates) | Complete, partial (abandoned), no answers, grading failed, stopped early, skipped questions with clarifications and a reconnect, left early, missing metric coverage, failed transcription, and one session flagged for prompt injection (khang). Adaptive difficulty steps up, down, holds, or finds no variant. Both interview rooms are used. |
| Knowledge library (core Recruiters) | Two documents in review (with passages), failed documents (scanned, empty, provider error, too large), a replaced and deleted former handbook. None is active and none is linked to a posting (only active documents can be). The seeded passages carry stand-in vectors, so do not approve them for a RAG demo: upload and approve a fresh document instead. |
| Question Bank | Ready, draft, archived (outdated, duplicate), questions without an answer or rubric, question types, topics, links (variant, follow-up, duplicate, replaces), clarifications, a custom status (nam). |
| Question Bank settings | Every recruiter has one custom field of each type (select, multi select, number, date, yes/no, link, text) plus an archived one, with values on most questions. nam.recruiter also has custom Difficulty, Question type and Archive reason values next to the custom status. |
| Plans | The plan matrix is filled for all five plans (Starter, Growth, Enterprise, Scholarship, VIP), and Azure Speech has a daily free allowance next to the monthly ones. |
| Interview guidelines | Four saved versions that use every tone and follow-up focus; the newest (friendly, vague answers only) is the one in force. |
| Job descriptions | Requirements cover every kind (technology, skill, domain knowledge) and category the editor offers. |
| Admin | Plan tiers and account configs, entitlement overrides (permanent, expiring, expired), quota requests and bank limit requests in every status, wallet adjustments, account locks and unlocks, every audit action. Business settings are not seeded: any saved version replaces the deployment's environment defaults (bank size, question count, timeouts), so the history starts when an Admin saves. |
| AI costs | About 2,400 calls over four months across tasks and providers (succeeded, failed, missing usage, unknown), FX rates, thresholds, an open and a withdrawn alert, a reprice run and two reconciliations. |
| Billing | Three months of top-ups (success, failed, cancelled), slot funding and refunds at the current slot price, avatar slots, Marketplace purchases. |

The seed writes final states plus a few in-progress rows that background jobs leave alone, so the "working" screens can be demoed: one role profile being analysed (bao.candidate), one Roadmap being generated (anh.candidate), one recruiter document in processing (bao.recruiter), four running and four queued video analyses (the Capacity full postings), and one fresh pending PayOS top-up (bao.candidate, 2 minutes old; the reconcile job only asks PayOS once an order is older than 3 minutes, so it can turn cancelled or expired after that). Still empty on purpose: answer drafts, open follow-ups, pending or running evaluations, recordings that are uploading or processing (stale-recording upkeep fails them), upload grants and Question Bank save previews, because jobs would change them or call the AI.

## Prepare media separately

Before the first seeded deployment, and after this seed changes, run the media command from a checkout with Bun. The root `.env` supplies the Bizfly `S3_*` configuration. The relevant source VRMs and previews are recorded in the seed. The preparation step creates demo copies, synthetic CV, JD and knowledge document PDFs, and a two-second sample recording. The manifest holds 310 objects; the 156 objects of the earlier seed keep their exact bytes, so an earlier preparation still checks and only the new objects are uploaded. Marketplace uses existing illustrative preview images. All five source VRMs keep their embedded metadata.

Use the Bizfly target when Staging reads the same bucket as the root `.env`.

```sh
bun api/migrations/seed-demo.mjs prepare-media bizfly
bun api/migrations/seed-demo.mjs check-media bizfly
```

Use the media bucket named in the deployed AWS Prod API configuration.

```sh
export AWS_PROFILE=rolecue-prod
export DEMO_MEDIA_REGION=ap-southeast-1
export DEMO_MEDIA_BUCKET="replace-with-rolecue-prod-media-bucket"
bun api/migrations/seed-demo.mjs prepare-media aws
bun api/migrations/seed-demo.mjs check-media aws
```

For a different S3-compatible target, use `s3-compatible` and set `DEMO_MEDIA_BUCKET`, `DEMO_MEDIA_ENDPOINT`, `DEMO_MEDIA_REGION`, `DEMO_MEDIA_ACCESS_KEY_ID` and `DEMO_MEDIA_SECRET_ACCESS_KEY`. Run `check-media` before a reset. This command is read-only. `prepare-media` creates missing copies and leaves existing objects in place. If a demo action or a retention job removed a demo copy, run preparation again before the next rehearsal. The reset and seed commands operate on PostgreSQL.

## Staging reset

Use the exact Compose env file and images for Staging. The sample below uses the default deployment env file. Run this from a Bash shell on the Staging host during an agreed reset window, with concurrent deploys paused. Set `SEED_DATABASE_URL` to the owner/migration URL from that env file and load `ROLECUE_DEMO_PASSWORD` from the demo secret.

```bash
docker build -f .docker/migrate/seed-demo.Dockerfile -t rolecue-demo-seed .
compose=(docker compose --env-file .docker/deploy.env -p rolecue -f .docker/compose.deploy.yaml)

"${compose[@]}" down --remove-orphans
docker volume rm rolecue-postgres-data
"${compose[@]}" up -d --wait postgres
"${compose[@]}" up -d migrate
"${compose[@]}" wait migrate
```

If this deployment uses a separate `APP_DATABASE_URL`, reapply the [Staging app role grants](../../.docker/postgres/roles.sql) after migration. Run the seed before bringing up the application services.

```bash
docker run --rm --network rolecue-private \
  -e SEED_DATABASE_URL -e ROLECUE_DEMO_PASSWORD rolecue-demo-seed
"${compose[@]}" up -d --remove-orphans api auth frontend caddy cloudflare-tunnel
```

## AWS Prod reset

Publish the seed image to the existing `rolecue-migrate` registry repository. Use a unique `seed-*` tag for each build (the repository uses immutable tags). The image is for a manual ECS task only.

```bash
export AWS_PROFILE=rolecue-prod AWS_REGION=ap-southeast-1
account_id="$(aws sts get-caller-identity --query Account --output text)"
registry="$account_id.dkr.ecr.$AWS_REGION.amazonaws.com"
seed_image="$registry/rolecue-migrate:seed-$(git rev-parse --short HEAD)-$(date -u +%Y%m%d%H%M%S)"
aws ecr get-login-password | docker login --username AWS --password-stdin "$registry"
docker build --platform linux/amd64 -f .docker/migrate/seed-demo.Dockerfile -t "$seed_image" .
docker push "$seed_image"
```

Set the agreed password once in SSM as a `SecureString` at `/rolecue/prod/ROLECUE_DEMO_PASSWORD`. The ECS seed task also reads the existing `/rolecue/prod/DATABASE_URL_MIGRATE`.

1. Use the active Prod deployment's revisions. Record desired counts and drain the ECS `api`, `auth` and `frontend` services. Keep the database awake and pause deployments for the reset window.
2. Create a manual RDS snapshot and wait for it to be available. In a maintenance PostgreSQL connection to `postgres` on the **same instance**, use the migration owner to run `DROP DATABASE rolecue;` and `CREATE DATABASE rolecue OWNER rolecue_admin;` as separate statements.
3. Run the ECS `rolecue-prod-migrate` task revision for the intended release in its private app subnets with the migration security group. Wait for exit code 0. Reapply the app role grants with the existing [AWS role script](../../scripts/prod/sql/00-app-role.sql).
4. Run the seed as an ECS task and wait for its exit code. The helper prints the task log after it stops.

   ```sh
   scripts/prod/run-once.sh demo-seed --seed-image "$seed_image"
   ```

5. Restore the desired counts. Verify sign-in for an Admin, a Recruiter and a Candidate. On the Recruiter account, open a CV and a recording for **Final decision**. On the Candidate account, open an avatar in Avatar Studio and a Practice Report.

## Pre-demo checklist (T-60 min)

- **Reset & seed timing:** Open interview windows expire ~18 hours after a reset. Reset and re-seed shortly before the demo, and confirm active deadlines are still in the future.
- **Media check:** Run `bun api/migrations/seed-demo.mjs check-media <bizfly|aws>` (and `prepare-media` if any demo object was removed by retention).
- **Outbound email caution:** Seeded accounts use `@gmail.com` placeholder addresses. Keep outbound email in `log` mode (or pointed at a safe test sink) on demo/staging deployments so notifications are not sent to external mailboxes.
- **Final decision gate:** Final Approve/Reject opens once `NOW() >= MAX(interview_deadline)` **or** earlier as soon as posting intake is closed and no `interview_eligible` applications remain (`api/internal/features/application/domain/lifecycle.go`).
- **Migration numbering note:** `api/migrations/` currently contains 100 versions (`000001` through `000103`), and the seed requires version 102. Versions `000079`, `000082`, and `000083` are intentionally absent due to parallel PR renumbering; `golang-migrate` handles non-contiguous version numbers natively. The demo seed (`seed-demo.mjs` and the `seed-demo/` modules) lives alongside the SQL migrations here only for convenience when building `.docker/migrate/seed-demo.Dockerfile`.
