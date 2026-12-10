# Solution Design & Technical Contract (v10 — Locked) — Private Reusable Question Bank (`WS-1A`)

> **Owner**: Tô Chí Bảo (`SE190084`) · **Branch**: `feature/question-bank-candidate-results`  
> **Stage**: `🟢 Locked for Implementation (Passed 3-Loop Adversarial Review — 0 P0 Blockers)`  
> **Tracker**: [POST_REVIEW_TRACKER.md](../POST_REVIEW_TRACKER.md)

---

## 1. Core Model & Go Package Boundaries (Locked)

- **Question Bank** = pure, **private reusable container** owned per user.
  - **Each Recruiter** owns their private **Question Bank** (`/recruiter/question-bank`).
  - **Each Candidate** *(Phase 5 — scheduled after `WS-1B` & `WS-2`)* owns their private **Practice Question Bank** (`/candidate/question-bank`).
  - **No Admin Question Bank, no Shared Bank** → zero cross-user leakage or candidate cheating risk (see §8).
- **100% Behaviorally Decoupled from Job Postings (with Non-Cascading Lineage)**:
  - Importing into a Job Posting's **Interview Questions** (`public.core_questions`) makes an **independent snapshot copy**.
  - Editing, archiving, or permanently deleting in the Question Bank **never** changes any existing Job Posting (even Drafts) or any live/past interview.
  - `core_questions` stores an optional, non-cascading provenance pointer:
    `source_bank_question_id uuid NULL REFERENCES public.reusable_questions(id) ON DELETE SET NULL`.
    - Keeps 100% behavioral decoupling and keeps Question Bank UI pure (per-question candidate results live separately in `WS-1B`, never inside Question Bank).
    - **Lineage & Badge Rules**:
      - **`"Already in this posting"`** (Import picker): matched via `core_questions.source_bank_question_id` OR canonicalized content hash.
      - **`"Saved in Bank"`** (Posting `Interview Questions` list): computed read-only in Go on `GET /job-postings/:id/questions` — after `ListBankQuestions` returns `<= 100` rows, rows with `source_bank_question_id != nil` are already saved; for remaining rows compute `questiontext.NormalizedHash(q.Content)` and run **one** batched SQL lookup:
        `SELECT normalized_hash FROM public.reusable_questions WHERE owner_id = @owner_id AND is_active AND normalized_hash = ANY(@hashes::text[])`
        (hits the partial unique index in `< 1ms`, works across **all** posting statuses `pending`/`rejected`/`open`/`intake_closed`/`closed` with **zero** mutation of locked postings and no extra column on `core_questions`).
      - **Editing an imported posting question**: in `WriteQuestion` (`questionbank/repository/repository.go:267-311`), if `content` changes such that its canonical `normalized_hash` changes, clear `core_questions.source_bank_question_id = NULL` (prevents blocking re-import of the original Bank item and prevents corrupting `WS-3` analytics).
      - **`import_count` is strictly monotonic**: never decremented when a posting question is deleted.
  - **Saving from Any Owned Posting Status**: Recruiters may click **"Save to Question Bank"** on `pending`, `rejected`, `open`, `intake_closed`, or `closed` postings.
- **Exact Go Package & `sqlc` Boundaries (Prevents Collision with Existing `questionbank`)**:
  - `api/internal/pkg/questiontext/`: pure Go canonicalizer, tokenizer, stopword stripper, and Jaccard / short-question similarity helper (zero DB dependencies; shared by `reusablebank` and `questionbank`).
  - `api/internal/features/reusablebank/`: new feature package (`domain/`, `repository/` as its own `sqlc.yaml` entry, `service/`), `api/internal/handler/reusable_bank_handler.go`, `api/internal/provider/reusablebank.go`, wired in `cmd/api/wire.go`, registered in `api/pkg/apperror` (`httpStatusByCode`), and added to `Makefile` swag `-d`.
  - Existing `api/internal/features/questionbank/` stays cleanly scoped to per-posting / per-JD `core_questions`.

---

## 2. Plain-English UI Vocabulary (Locked — `WS-5`)

| Legacy / Internal Term | Locked UI Term |
|---|---|
| `Rubric` / `Rubrics` *(sidebar `/recruiter/rubrics`)* | **`Scoring Guide`** / **`Scoring Guides`** |
| `Expected Answer` | **`Reference Answer`** |
| `Question Bank` *(inside a Job Posting)* | **`Interview Questions`** |
| *(Top-level reusable container)* | **`Question Bank`** |
| `Core Questions` | **`Main Questions`** |
| `Target Number of Questions` *(posting pool)* | **`Question Pool Target`** |
| `Metric Coverage` | **`Evaluation Areas Covered`** |
| `Grading configuration is complete` | **`Ready to score`** |
| `Intake closed` | **`Applications closed`** |
| `Preflight` | **`Mic & Camera Check`** |
| `Injection flagged` | **`Unusual answer — review recommended`** |

*(Dual-locale requirement: every new UI label and API error code MUST be added to **both** `frontend/src/lib/i18n/messages/en/` and `frontend/src/lib/i18n/messages/vi/` — `errors.json`, `recruiter.json`, `admin.json`, `common.json`.)*

---

## 3. Question Bank Rules, Schema, Security & Lifecycle (Locked)

### 3.1 Ownership, Language Policy, Account Erasure & GDPR Export
- **Language Policy**: Interview question authoring and stopword-based dedup target **English** (matching the English-only voice catalog); valid UTF-8 is accepted without brittle regex blocking, and UI chrome maintains full `en`/`vi` parity.
- **Single Table + Provenance**: `public.reusable_questions` includes `source_type text NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'job_posting', 'practice_interview'))` in Phase 1 (`000045`) so Phase 5 needs zero schema churn.
- **Owner FK & Account Erasure (`DELETE /account`)**: `owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE` PLUS an explicit `DeleteOwnedReusableQuestions` step in `api/internal/features/account/repository/query/account.sql` + `account/repository/repository.go` before `DeleteAccount`.
- **GDPR Data Export (`GET /account/export`)**: Add `ExportReusableQuestions` in `api/internal/features/account/repository/query/export.sql` + `account/service/service.go`:
  - Recruiters receive their full Bank fields.
  - Candidates *(Phase 5)* use a compile-time separate struct strictly excluding `rubric_id` and `expected_answer`.
- **Max Capacity**: **1,000 active questions** per user (`is_active = true`), enforced atomically under a 64-bit per-owner transaction advisory lock matching codebase conventions (`interview.sql`, `roadmap.sql`):
  `pg_advisory_xact_lock(hashtextextended('reusable_qbank:' || @owner_id::text, 0))`.
- **Account Lock vs. Posting Lock**:
  - **Locked User Account (`users.is_locked = true`)**: remains blocked across **all** API routes (including Question Bank reads and writes) at `RequireAuth` (`api/internal/features/auth/service/service.go`) — no auth bypass.
  - **Locked Job Posting (`status NOT IN ('pending', 'rejected')`)**: posting **Interview Questions** are read-only, while **"Save to Question Bank"** remains allowed.
- **Logging & Privacy Hygiene (Repo Parity)**: Never log `content`, `expected_answer`, `tags`, `search` terms, or rubric names in structured logs or error messages — log only entity IDs, `owner_id`, counts, durations, and stable error codes.

### 3.2 Organization, FKs, Global Lock Hierarchy & State-Transition Rules
- **No folders** — organize via structured filters:
  - **Skills/Tags**: `tags text[] NOT NULL DEFAULT '{}'` with PostgreSQL **GIN index**. Auto-normalized on write: trim whitespace, collapse internal spaces, lowercase, deduplicate, `1..32` runes per tag, max `10` tags. Autocomplete via `GET /recruiter/question-bank/tags` (`SELECT DISTINCT unnest(tags)` scoped to `owner_id`).
  - **Seniority**: `level_id uuid NULL REFERENCES public.levels(id)` — reuses canonical seeded levels (`intern`, `junior`, `mid`, `senior`, `lead` from `000007_seed_levels.up.sql`) for 1-to-1 parity with `job_descriptions.level_id` and automatic seniority pre-filtering on Import.
  - **Difficulty**: `difficulty text NULL CHECK (difficulty IN ('easy', 'medium', 'hard'))`.
  - **Scoring Guide**: `rubric_id uuid NULL REFERENCES public.rubrics(id) ON DELETE SET NULL` + partial B-tree index:
    `CREATE INDEX idx_reusable_questions_rubric_id ON public.reusable_questions (rubric_id) WHERE rubric_id IS NOT NULL;`
    - **Why `ON DELETE SET NULL`**: Bank items are reusable templates, not live scored interviews. Hard-deleting an unused rubric cleanly nulls `rubric_id` (surfacing `"Update scoring guide"` without unhandled `500` FK errors or locking draft rubrics via `CountRubricReferences`).
    - **Archived Scoring Guide**: archiving (`rubrics.is_active = false`) keeps `rubric_id` intact; queries join `public.rubrics` to derive `rubric_needs_update = (rubric_id IS NULL OR NOT r.is_active OR NOT permitted)`.
- **Global Deadlock-Free Lock Hierarchy (`40P01` Prevention)**:
  Every transaction touching these resources MUST acquire locks strictly in this order:
  `1. job_postings (LockEditablePosting)` → `2. pg_advisory_xact_lock(owner)` → `3. rubrics (ORDER BY id FOR SHARE / FOR UPDATE)` → `4. reusable_questions (ORDER BY id)` → `5. core_questions`
  - `ImportFromBank`: (1) `LockEditablePosting` → (3) `LockUsableRubrics (... ORDER BY id FOR SHARE)` → (4) `SELECT id FROM public.reusable_questions WHERE id = ANY(@ids) AND owner_id = @owner_id ORDER BY id FOR NO KEY UPDATE` *(non-blocking against FK `FOR KEY SHARE`)* → `UPDATE reusable_questions SET import_count = import_count + 1, last_imported_at = statement_timestamp()` → (5) `INSERT INTO core_questions`.
  - `Create` / `Update` / `Restore` / `BulkSaveConfirm`: (2) `advisory_lock(owner)` → (3) `LockUsableRubrics (... ORDER BY id FOR SHARE)` → (4) `SELECT id FROM public.reusable_questions WHERE id = ANY(@ids) AND owner_id = @owner_id ORDER BY id FOR UPDATE` → writes.
  - `DeleteRubric` (`rubric.go`): (3) `LockRubric FOR UPDATE` → (4) `ON DELETE SET NULL` on `reusable_questions` (compatible with the global order!).
- **Validation & Security Parity (Both `content` & `expected_answer`)**:
  - `content`: `1..1000` runes, valid UTF-8, no NUL characters, cleaned via `textsafe.SanitizeOutput`, **and rejected if `textsafe.LooksLikeInjection` triggers** (Recruiter and Candidate banks).
  - `expected_answer`: optional on draft Bank items (`NULL` allowed while drafting); when present, `<= 100` words, `<= 1000` runes, cleaned via `textsafe.SanitizeOutput`, and rejected if `textsafe.LooksLikeInjection` triggers.
- **Readiness Flags on Every Bank Item**:
  - `rubric_needs_update` (`bool`), `answer_missing` (`bool`), and `ready_for_import` (`is_active AND NOT rubric_needs_update AND NOT answer_missing`).
- **Explicit `PATCH /recruiter/question-bank/:id` State-Transition & Concurrency Rules**:
  - **Monotonic Optimistic Concurrency**: `Edit`, `Replace old`, `Archive`, and `Restore` require `expected_updated_at` (`409 QUESTION_BANK_STALE` on mismatch) and advance `updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')` (matching `rubric.sql:105`).
  - **Restore Capacity Enforcement**: Restoring (`is_active: false → true`) acquires the 64-bit owner advisory lock, enforces `active_count < 1,000` (`409 QUESTION_BANK_CAPACITY_REACHED`), and maps `23505` collision with an active `normalized_hash` to `409 QUESTION_BANK_DUPLICATE_ACTIVE`.
  - **Editing Archived Items Forbidden**: Editing content/metadata while `is_active = false` returns `409 QUESTION_BANK_ARCHIVED` (must restore first).
  - **Idempotent Archive**: Sending `is_active: false` on an already-archived item with matching `expected_updated_at` returns `200 OK` as a no-op without bumping `updated_at`.
  - **Duplicate & Rubric Rules on Edit**: Changing `content` recomputes `normalized_hash` + `search_tokens` and checks exact active hash only (`409 QUESTION_BANK_DUPLICATE_ACTIVE`; no blocking near-dup check during edit to avoid friction). Changing `rubric_id` on a Bank template is allowed freely without `EXPECTED_ANSWER_REVIEW_REQUIRED`.
  - **Permanent Delete**: Allowed only when `is_active = false` (`409 QUESTION_BANK_NOT_ARCHIVED` otherwise); automatically sets `core_questions.source_bank_question_id = NULL`.
- **Zero-Coupling Usage Counters**:
  - `import_count integer NOT NULL DEFAULT 0` and `last_imported_at timestamptz NULL`, incremented ONLY for newly inserted rows on Import. Incrementing them **MUST NOT** modify `updated_at`.

### 3.3 List, Search, Summary Counts & Missing-Coverage Filtering (`GET /recruiter/question-bank`)
- Offset/limit pagination (`default = 20`, `max = 100`), search (`content ILIKE` with `\`, `%`, `_` escaped like `jobposting/service/validation.go:144`), and filters:
  - `status`: `active` (default) | `archived` | `needs_attention` *(active items where `rubric_needs_update OR answer_missing`)*
  - `ready_only=true`: filters strictly to `ready_for_import = true` (used by Import picker modal)
  - `tags[]`: **AND** semantics via GIN-indexed `rq.tags @> @tags::text[]`
  - `level_id`, `difficulty`, `rubric_id`
  - **`metric_ids[]`**: **OR** semantics without row duplication via `EXISTS (SELECT 1 FROM public.rubrics r JOIN public.rubric_criteria rc ON rc.rubric_id = r.id WHERE r.id = rq.rubric_id AND r.is_active AND (r.scope = 'system' OR r.owner_id = @owner_id) AND rc.metric_id = ANY(@metric_ids::uuid[]))` — powers 1-click **"Filter Bank for missing areas"**.
  - **Deterministic Sort Tie-Breakers**:
    - `updated_desc` (default): `rq.updated_at DESC, rq.id DESC`
    - `created_desc`: `rq.created_at DESC, rq.id DESC`
    - `most_used`: `rq.import_count DESC, rq.last_imported_at DESC NULLS LAST, rq.id DESC`
- **Response Envelope**: returns `{ items, pagination: { total, limit, offset }, summary: { active_count, archived_count, needs_attention_count, max_capacity } }` so tab badges and the `X / 1,000` capacity meter render in a single request.

### 3.4 REST API Contract Summary (Phase 1 & Phase 2)
All routes sit behind `RequireAuth` + `RequireOnboarding` + trusted `Origin` CORS allowlist (mutating methods) + `RequireRole("recruiter")` (or `"candidate"` in Phase 5), strict JSON decoding (`DisallowUnknownFields`), and standard `{success, data, error}` envelope:

| Method & Path | Purpose | Body Limit / Guard | Key Error Codes |
|---|---|---|---|
| `GET /recruiter/question-bank` | Paginated list, search, filter (`metric_ids[]`, `ready_only`, etc.) + `summary` counts | — | `VALIDATION_ERROR` |
| `GET /recruiter/question-bank/tags` | Distinct normalized tags for autocomplete | — | — |
| `POST /recruiter/question-bank` | Direct create (exact + near-dup check; `allow_similar=true` bypasses near-dup) | 16 KiB | `QUESTION_BANK_DUPLICATE_ACTIVE` (`409` w/ `details`), `QUESTION_BANK_SIMILAR_FOUND` (`409` w/ `details`), `QUESTION_BANK_CAPACITY_REACHED`, `RUBRIC_NOT_FOUND` |
| `PATCH /recruiter/question-bank/:id` | Edit / Archive / Restore (`expected_updated_at` required) | 16 KiB | `QUESTION_BANK_NOT_FOUND`, `QUESTION_BANK_STALE`, `QUESTION_BANK_ARCHIVED`, `QUESTION_BANK_DUPLICATE_ACTIVE`, `QUESTION_BANK_CAPACITY_REACHED` |
| `DELETE /recruiter/question-bank/:id` | Permanent delete (must be `is_active = false` first) | — | `QUESTION_BANK_NOT_FOUND`, `QUESTION_BANK_NOT_ARCHIVED` |
| `POST /recruiter/question-bank/bulk-save/preview` | Step 1 preview from `posting_id` + `core_question_ids[]` (authoritative server read, auto-populates `level_id`; max 50 items) | 64 KiB + `limits.expensive` | `JOB_POSTING_NOT_FOUND`, `VALIDATION_ERROR` |
| `POST /recruiter/question-bank/bulk-save/confirm` | Step 2 atomic confirm with per-item decisions (`save_new`, `skip`, `replace_old` w/ `target_id` + `expected_updated_at`; max 50 items) | 256 KiB + `limits.expensive` | Per-item outcomes + `400` on duplicate `target_id` in batch |
| `POST /job-postings/:id/questions/import` | Import ready Bank items into an editable posting (max 50 per request) | 64 KiB + `limits.expensive` | `JOB_POSTING_NOT_FOUND`, `QUESTION_BANK_LOCKED`, `QUESTION_BANK_LIMIT_REACHED` |
| `POST /job-postings/:id/questions/generate` | AI generate / fill-remaining (`count` optional, capped `1..min(50, 100 - current)`; service-level `llmbudget.Consume`/`Release`) | 16 KiB + `limits.llmRateOnly` | `QUESTION_BANK_LOCKED`, `QUESTION_BANK_LIMIT_REACHED`, `QUESTION_BANK_UNAVAILABLE`, `REQUIREMENTS_NOT_CONFIRMED` |

- **Direct-Create Duplicate `409` `error.details` Contract**: Both `QUESTION_BANK_DUPLICATE_ACTIVE` and `QUESTION_BANK_SIMILAR_FOUND` attach `error.details = { existing: { id, content, rubric_id, expected_answer, tags, level_id, difficulty, updated_at }, similarity_score }` via `apperror.New(...).WithDetails(...)`, enabling immediate side-by-side comparison and `Replace old` without an extra GET call.

---

## 4. Saving & Scalable Duplicate Prevention (`$0` AI Cost — Locked)

### 4.1 Entry Paths & Authoritative Reads
- **Never auto-save** raw AI output.
- Enter via:
  1. **Direct Create** in `/recruiter/question-bank`, or
  2. **Explicit "Save to Question Bank"** from a Job Posting's **Interview Questions** (single or bulk; valid/complete questions only; allowed from any owned posting status).
     - The server reads `content`, `rubric_id`, `expected_answer`, and `job_descriptions.level_id` **authoritatively from `(posting_id, core_question_ids[])`** (verifying `job_postings.recruiter_id = current_user`) rather than trusting client-supplied copies, so `level_id` auto-populates and tampered/stale text cannot enter the Bank.

### 4.2 Scalable 3-Step Duplicate Check (1,000+ Questions)
Shared via `api/internal/pkg/questiontext/` so Postgres `search_tokens` and Go Jaccard scoring never drift:
1. **Exact Match (`O(1)`)**:
   - **Locked Canonicalization for `normalized_hash`**:
     `textsafe.SanitizeOutput` → `strings.ToLower` → collapse whitespace (`strings.Join(strings.Fields(s), " ")`) → trim outer matching quotes (`"`, `'`) and trailing sentence punctuation (`?`, `.`, `!`, `:`, `;`) ONLY — **never** strip internal technical symbols (`C++`, `C#`, `.NET`, `Node.js`).
   - `normalized_hash text NOT NULL` (64-char lowercase hex SHA-256 of canonical string) enforced by partial unique index:
     `UNIQUE (owner_id, normalized_hash) WHERE is_active = true`.
2. **DB Pre-Filter (`O(log N)`)**:
   - Precomputed `search_tokens text[]` with PostgreSQL **GIN index**.
   - Ranked pre-filter query returns top **25** candidates by shared token count so high-frequency terms (`"react"`, `"sql"`) never crowd out true duplicates:
     ```sql
     WHERE owner_id = @owner_id AND is_active AND search_tokens && @tokens::text[]
     ORDER BY (SELECT count(*) FROM unnest(search_tokens) t WHERE t = ANY(@tokens::text[])) DESC
     LIMIT 25
     ```
3. **Exact Jaccard Score in Go (`O(1)`)**:
   - Runs ONLY on those `<= 25` candidates (`stemRunes = 6`, stopword stripping).
   - **Short-question guard**: standard questions use `minSharedTokens = 3` and threshold `>= 0.70`; when `min(len(a), len(b)) < 3` (e.g., `"What is a goroutine?"`), lower the floor to `minShared = min(3, min(len(a), len(b)))` with a stricter threshold `>= 0.80`.
   - **Advisory-only guarantee**: Because stopword stripping can occasionally collapse contrasting short phrasings (e.g., `"When do you use SQL?"` vs `"When do you NOT use SQL?"`), `Similar` is **always non-blocking** (`Save anyway` / `Save as new` is always available), while `Exact` uses the full canonical string (`normalized_hash`) preserving every word.

### 4.3 2-Step Save UX & Concurrency Contract (Always Shows Existing Question Text!)
- **Single Question**:
  - **Exact active match**: shows existing item side-by-side (from `error.details.existing`) → `Cancel / View existing` or `Replace old` (cannot create a second active exact duplicate due to the unique index).
  - **Similar match**: shows existing item side-by-side (from `error.details.existing`) → `Cancel / View existing`, `Replace old`, or **`Save anyway`** (`allow_similar = true`).
- **Bulk Save (2-Step Preview → Confirm, max 50 items)**:
  1. *Step 1 (Preview)*: Deduplicates incoming items **both against the user's active Bank AND against each other within the same batch**, grouping into **New**, **Exact duplicates**, and **Similar**.
  2. *Step 2 (Confirm)*:
     - Validates no two items in the same batch target the same `target_id` for `replace_old` (`400` otherwise).
     - Runs under the Global Lock Hierarchy (owner 64-bit `pg_advisory_xact_lock` → `LockUsableRubrics` → `reusable_questions ORDER BY id FOR UPDATE`), enforces the 1,000 active cap, checks `expected_updated_at` on `replace_old`, and returns structured per-item outcomes:
       `saved` | `replaced` | `skipped_duplicate` | `skipped_capacity_limit` | `failed_stale` | `failed_duplicate_conflict` | `failed_invalid_rubric`.
- **`Replace old` In-Place Semantics**:
  - Requires `(target_id, expected_updated_at)`.
  - Recomputes `normalized_hash` + `search_tokens` and checks for collision against *other* active rows (`failed_duplicate_conflict` / `QUESTION_BANK_DUPLICATE_ACTIVE`).
  - Overwrites `content`, `rubric_id`, `expected_answer`, advances `updated_at` monotonically; union-merges `tags` (capped at 10); preserves existing `id`, `import_count`, and existing `level_id` / `difficulty` when omitted.

---

## 5. Simple Job Posting Question Setup Flow (Locked)

### 5.1 Step 1 — Create Posting (`$0` AI Cost on Save)
- Recruiter uploads JD PDF, reviews details, picks Avatar & Voice, and sets **Question Pool Target** (`target_question_count`, `1..100`, default = `clamp(business_settings.QuestionBankSize, 1, 100)` — falling back to `20` when `QuestionBankSize == 0`; nullable for legacy postings).
  - Helper text: *"Each candidate is asked up to `{core_questions}` randomly selected Main Questions from this pool."*
- Clicks **`Save & Set Up Questions`** — saves the posting and routes directly to the posting's **Interview Questions** tab with `$0` AI cost.

### 5.2 Step 2 — Fill Questions Simply (`X / Target questions ready`)
Posting's **Interview Questions** tab shows a progress bar (`X / Target questions ready` with inline target adjustment `1..100` on editable postings) and 3 actions in any order:
1. **`Add from Question Bank`** (`$0` AI) — modal defaults to `ready_only=true` and pre-filters by the posting's `level_id` (toggleable), shows **"Already in this posting"** badges via `source_bank_question_id` / canonical hash, and includes the **Missing Coverage Helper** (1-click **`Filter Bank for missing areas`** using `metric_ids[]`).
2. **AI Generation CTA (Aware of Target & Cap)**:
   - When `Current < Target`: primary CTA **`Generate remaining N with AI`** where `N = min(Target - Current, 50, 100 - Current)` (capped at `50` per single LLM call so responses stay safely inside `MaxOutputTokens`).
   - When `Current >= Target` and `Current < 100`: switches to secondary CTA **`Generate more with AI`** (default `5`, explicit `count` capped at `1..min(50, 100 - Current)`).
   - Disabled when `generation_size == 0` or `Current >= 100` — **never** blocks Bank-only or manual workflows when AI generation is off.
3. **`Write a question`** — add a custom question manually even when count is `0`.

### 5.3 Hard Rules, Duplicate Import Guard & Mandatory Codebase Refactors
- **Soft Target vs. Hard Submit/Approval Gates (Aligned to `MaxQuestionBankSize = 100`)**:
  - `target_question_count` is a **soft planning target** (editable ONLY while posting `status IN ('pending', 'rejected')`; patching only `target_question_count` does **not** trigger `WithdrawSubmission` or `guardQuestionBank`, and never blocks submission).
  - **Hard Server Cap & Gates** (identical across Add/`WriteQuestion`, `ImportFromBank`, AI Top-Up, `SubmitPosting`, and Admin `DecidePosting`):
    - `1 <= core_question_count <= 100` (`jobposting/repository/repository.go:294`, `moderation/repository/repository.go:143`, `moderation.sql:80` → `QUESTION_BANK_LIMIT_REACHED`).
    - `CountIncompleteGrading == 0` (every question has an active permitted Scoring Guide + valid Reference Answer).
    - `coverage.Passes == true` (every active Evaluation Area with weight `> 0%` is covered within the session question limit).
- **Duplicate Import Guard on a Posting**:
  - Partial unique index on `public.core_questions`:
    `CREATE UNIQUE INDEX idx_core_questions_jd_source_bank_unique ON public.core_questions (jd_id, source_bank_question_id) WHERE source_bank_question_id IS NOT NULL;`
  - Inside `ImportFromBank` (following the Global Lock Hierarchy): deduplicate request IDs, verify ownership (`owner_id = recruiter_id`), `is_active = true`, valid `expected_answer`, and active permitted rubric; skip items already present in the posting by `source_bank_question_id` OR canonicalized content match; return `{imported, skipped_already_in_posting, skipped_not_ready}`; increment `import_count` & `last_imported_at` **only** for newly inserted rows.
- **Interview Runtime**: `interview/domain/sampling.go` (`coverThenFill`) already draws `min(core_questions_limit, len(bank))`.
- **Persistent `"Withdrawn after edit"` State (Complete Lifecycle)**:
  - Add `review_withdrawn_at timestamptz NULL` to `public.job_postings`.
  - Update **both** `WithdrawSubmission` queries — `questionbank.sql:51-52` **AND** `evaluation.sql:40-41` — to set `review_submitted = false, review_withdrawn_at = statement_timestamp() WHERE id = @id AND review_submitted`.
  - Clear `review_withdrawn_at = NULL` in `SubmitPosting` (`jobposting.sql:148`) and Admin `DecidePosting` (`moderation.sql:74`).
  - Expose `review_withdrawn_at` in `GetRecruiterPosting`, `GetOwnedPosting`, `ListOwnedPostings`, and every posting-question mutation response so the frontend banner renders immediately without a page reload AND survives reloads.
  - Banner disables **`Submit again`** (showing inline blocker reason) whenever `core_question_count == 0`, `grading_incomplete_count > 0`, or `!coverage.Passes`.
- **Mandatory Backend Refactors (Phase 2)**:
  1. `questionbank.sql:94-100`: remove `AND EXISTS (SELECT 1 FROM public.core_questions ...)` from `AddCoreQuestion`; enforce `CountCoreQuestions(jdID) >= 100` → `409 QUESTION_BANK_LIMIT_REACHED` inside `WriteQuestion` (`questionID == nil`) and `Add`; remove obsolete `"generate the question bank before adding questions"` fallback from `postingRefusal` (`repository.go:545`).
  2. `questionbank/service/service.go:158`: change `Editable` from `posting.Editable() && len(questions) > 0` to `posting.Editable()`.
  3. `questionbank/repository/repository.go`: add `AppendForPosting` (locks posting via `LockEditablePosting`, **re-runs `questiontext.NearDuplicate` + canonical hash dedup against freshly locked DB rows** to neutralize concurrent Generate clicks, uses `LockUsableRubrics` + `InsertGradedCoreQuestions`, runs `WithdrawSubmission`). On TOCTOU overflow (`existing + len(new) > 100`), persist the first `100 - existing` non-duplicate questions (preferring ones covering missing metrics) rather than wasting paid tokens (`409` only if `existing >= 100`).
  4. `questionbank/service/retry.go`, `provider/eino.go`, `router/router.go` & `router/limits.go`:
     - Add `limits.llmRateOnly` (`IPRateLimiter` + `UserRateLimiter(LLMPerMinute)`, no `LLMBudgetMiddleware`) in `api/internal/router/limits.go` for `POST /job-postings/:id/questions/generate`, and move `llmbudget.Consume` + `Release` (on pre-LLM error) into the posting generation service (matching `interview/service/service.go:244-265`) so per-user rate limiting is preserved while pre-LLM `409`s never burn daily LLM quota. Attach `limits.expensive` to `bulk-save/preview`, `bulk-save/confirm`, and `import`.
     - Honor `if in.Size > 0 { size = in.Size }` for non-topic Recruiter top-ups (capped at `<= 50` per call).
     - Compute `candidateCoverage` over **`existing + new`** by loading existing posting questions' metric IDs via `evaluationrepository`'s `ListCoverageBank` (not `in.Rubrics`).
     - Clean, **truncate to 200 runes per hint** (preventing 25k-token prompt bloat when 90+ questions exist), and **fence** `in.Existing` via `textsafe.Fence` in `provider/eino.go` (full strings stay in Go `validateCandidate`), plus pass uncovered Evaluation Area names / preferred rubric IDs as hints.
  5. `jobposting/repository/repository.go:330-342` (`guardQuestionBank`):
     - On `pending` postings: inline notice before adding/importing the first question that JD requirements/seniority will lock once questions exist.
     - On `rejected` postings: confirmation modal before editing JD/requirements/seniority/refinement-note when `core_question_count > 0`, offering a 1-click **"Save questions to Bank first"** CTA before `guardQuestionBank` clears `core_questions`.
- **Mandatory Frontend Refactors (Phase 4 — Eliminating Silent AI Traps & Stale Locks)**:
  1. `frontend/src/features/recruiter/job-postings/components/new-job-posting.tsx`: replace auto-`generateBank` on create with `Question Pool Target` + **`Save & Set Up Questions`** (`$0` AI) routing to `routes.recruiter.jobPostingQuestions(posting.id)`.
  2. `frontend/src/features/recruiter/job-postings/components/job-posting-detail.tsx:151, 336-352` & `posting-form.tsx:224-231`: **remove automatic `if (generate) await generateBank(postingId)`** and remove `!posting?.core_question_count` from `requirementsChanged` so saving Title/Salary or rejected-posting edits ALWAYS costs `$0` AI and routes/prompts to the **Interview Questions** tab instead.
  3. `frontend/src/features/recruiter/job-postings/utils/posting-guidance.ts` & `posting-progress.tsx`: update empty-posting guidance (`0` questions) to point directly to `routes.recruiter.jobPostingQuestions(posting.id)` showing `"0 / Target questions ready"` instead of `"Not generated"`.
  4. `frontend/src/features/recruiter/question-bank/components/question-bank.tsx`, `api/question-bank.ts`, `schemas/question-bank-schema.ts`:
     - Add `review_withdrawn_at`, `target_question_count`, `source_bank_question_id`, `saved_in_bank` to Zod schemas; add `QUESTION_BANK_LIMIT_REACHED` to `staleCodes`.
     - Remove local `editable: false` patch on last-question delete (`question-bank.tsx:273`).
     - Replace `<EmptyBank>` (`532-539, 741-746`) with the unified 3-action setup bar so Bank-only and manual creation work even when `generation_size === 0`.
     - Propagate `review_withdrawn_at` and `coverage` from every mutation (`add`, `update`, `remove`, `savedGrading`, `import`, `generate`) into TanStack Query cache so the `"Withdrawn after edit"` banner updates immediately.
  5. **Routing, Navigation & Query Key Separation (Phase 3 & 4)**:
     - Add `recruiter.questionBank: "/recruiter/question-bank"` in `frontend/src/config/routes.ts`, and add `"Question Bank"` + rename `"Scoring rubrics"` → `"Scoring Guides"` in `frontend/src/config/navigation.ts`.
     - Use a distinct TanStack Query root key `reusableBankKeys.all(userId) = ["reusable-question-bank", userId]` (separate from existing `questionBankKeys = ["recruiter-question-bank", userId]` used for posting `Interview Questions`).
     - Cross-cache invalidations: `Import` invalidates `questionBankKeys.detail`, `jobPostingKeys.detail`, `jobPostingKeys.lists`, and `reusableBankKeys.all`; `Save to Bank` invalidates `reusableBankKeys.all` and `questionBankKeys.detail` (immediately refreshing `"Saved in Bank"` badges).

---

## 6. Candidate Private Practice Bank (Phase 5 — Scheduled After `WS-1B` & `WS-2`)

- Each Candidate gets their own private **Practice Question Bank** (`/candidate/question-bank`, `RequireRole("candidate")`; zero access to any Recruiter's bank; dedicated `CandidatePracticeQuestion` Go struct **omits `rubric_id` and `expected_answer` at compile time** across both API and `GET /account/export`).
- **Anti-Cheating Save Rules from Completed Practice Interviews**:
  - Request addresses `(interview_id, question_position)` — never `core_question_id`.
  - Server enforces in SQL:
    1. `i.type = 'practice'` *(strictly forbids saving Recruiter recruitment interview questions!)*
    2. `JOIN public.role_profiles rp ON rp.id = i.role_profile_id AND rp.candidate_id = @candidate_id`
    3. `i.completed_at IS NOT NULL`
    4. `iq.asked_at IS NOT NULL` *(prevents leave-early harvesting of unasked sampled questions!)*
  - Copies `COALESCE(iq.spoken_text, cq.content)`, `cq.expected_answer`, and `cq.rubric_id` (only when `r.scope = 'system'`) strictly server-side with `source_type = 'practice_interview'`.
- **Custom Candidate Practice Questions & Role Profile Reuse (Single Locked Contract)**:
  - Candidate-written questions are validated with `textsafe.LooksLikeInjection` on `content` and stored with `source_type = 'manual'`, `rubric_id = NULL`, `expected_answer = NULL`.
  - Reuse path: attach selected Practice Bank items to a confirmed Role Profile's `core_questions` with `roadmap_item_id = NULL` and `source_bank_question_id = bank.id`.
  - Any attached item lacking `rubric_id` or `expected_answer` runs through a bounded server-side enrichment call (`<= 10` unenriched items per request, metered by `llmbudget`, active system rubrics only, output sanitized + injection-checked) so `KAN-334` rubric grading works seamlessly.
  - General Practice (`focus_item_id IS NULL`) samples these naturally via `practiceQuestions` (`interview/repository/repository.go:773-809`) without conflicting with `roadmap.Service.generate` (`ReplacePracticeBank`).

---

## 7. Phased Delivery, Migrations, Demo Seed & Verification Gates (Locked)

Every phase includes `.up.sql` + `.down.sql` migration pairs, updates docs (`Swagger`, spec/architecture docs, plain-English UI glossary in **both `en/` and `vi/`**), and passes its verification gate before advancing:

- **Phase 1 — Backend Recruiter Private Question Bank**:
  - New `api/internal/pkg/questiontext/` + `api/internal/features/reusablebank/` (`sqlc.yaml` entry, handler, wire provider, `apperror.httpStatusByCode`, `Makefile` swag `-d`).
  - Migration `000045_reusable_question_bank.{up,down}.sql` *(verify latest sequential number in `api/migrations/` before creating)*: `reusable_questions` (`owner_id ON DELETE CASCADE`, `source_type`, `level_id`, `rubric_id ON DELETE SET NULL`, `normalized_hash text NOT NULL`, `tags` GIN, `search_tokens` GIN, partial B-tree `rubric_id`, partial unique `(owner_id, normalized_hash) WHERE is_active`, `import_count`, `last_imported_at`).
  - CRUD + Archive/Restore/Delete (all 4 `PATCH` rules) + Preview/Confirm bulk save (`limits.expensive`) + `GET /tags` + `metric_ids[]` (`EXISTS` OR) + `tags[]` (`@>` AND) + `ready_only` + `summary` counts + `409` `error.details` + Global Lock Hierarchy + privacy-safe logging + `DELETE /account` & `GET /account/export`.
  - *Gate*: unit tests (canonicalization preserving `C++`/`C#`/`.NET`/`Node.js`, short-question dedup, tag normalization, `content` & `expected_answer` injection guard) + integration tests (ranked GIN dedup, rubric hard-delete `SET NULL`, deadlock-free lock ordering, concurrent 1,000-cap race on create & restore, archived-edit `409`, `DELETE /account` + `GET /account/export`) + `go vet`, `golangci-lint`, `go build`.
- **Phase 2 — Backend Posting ↔ Bank Bridge & Demo Seed**:
  - Migration `000046_posting_question_bank_bridge.{up,down}.sql` *(verify latest sequential number)*: `job_postings.target_question_count` (`CHECK (target_question_count BETWEEN 1 AND 100)`), `job_postings.review_withdrawn_at`, `core_questions.source_bank_question_id ON DELETE SET NULL`, partial unique `(jd_id, source_bank_question_id)`.
  - Remove all backend AI-first traps, update **both** `WithdrawSubmission` queries (`questionbank.sql` + `evaluation.sql`), clear `source_bank_question_id` on canonical content edit, batched `saved_in_bank` hash lookup, add `ImportFromBank` (`FOR NO KEY UPDATE` lock hierarchy + `limits.expensive`) + authoritative posting-to-bank preview/confirm + AI fill-remaining (`limits.llmRateOnly` + service-level `llmbudget.Consume`/`Release`, `ListCoverageBank` combined coverage, truncated+fenced `in.Existing`, DB-locked concurrent dedup), consistent `1..100` gate across Add/Import/Top-Up/Submit/Moderation.
  - Update `api/migrations/seed-demo.mjs` (`seedTables` order after `rubrics` and before `core_questions`, bump migration version assertion at `seed-demo.mjs:202`, ~25–30 realistic reusable Bank questions, and at least one draft posting at ~8–10 questions with `target_question_count = 15`).
  - *Gate*: `api/internal/features/interview/tests/coverage_agreement_integration_test.go` passing for Bank-only & hybrid postings + duplicate import protection + top-up coverage & concurrency tests + `go test ./...`.
- **Phase 3 — Frontend `/recruiter/question-bank` & Plain-English UI (`WS-5`)**:
  - Wire `frontend/src/config/routes.ts`, `frontend/src/config/navigation.ts` (`"Question Bank"` + `"Scoring Guides"`), and distinct `reusableBankKeys = ["reusable-question-bank", userId]`.
  - Private Bank page (filters including `Needs attention`, tab badges + `X / 1,000` meter from `summary`, Archive/Restore/Delete, Direct Create/Edit w/ `409` side-by-side modal, 2-step bulk duplicate preview) + locked `WS-5` labels & new error codes in **both** `frontend/src/lib/i18n/messages/en/` and `vi/` + docs.
  - *Gate*: `bun run lint`, `bun run typecheck`, `bun run test`, `bun run build`.
- **Phase 4 — Frontend Posting `Interview Questions` Hybrid Flow**:
  - Fix all 4 frontend silent-AI / stale-lock areas (`new-job-posting.tsx`, `job-posting-detail.tsx`, `posting-form.tsx`, `posting-guidance.ts`, `posting-progress.tsx`, `question-bank.tsx`).
  - Add `X / Target` pool progress bar, `Add from Question Bank` modal (auto seniority filter, `ready_only=true`, `"Already in this posting"` badges, 1-click Missing Coverage filter), adaptive AI CTA (`Generate remaining N` / `Generate more`), single/bulk `Save to Question Bank` (including on `open`/`intake_closed`/`closed` postings) + `"Saved in Bank"` badge, rejected-posting `guardQuestionBank` confirmation modal w/ `"Save to Bank first"`, persistent `"Withdrawn after edit"` banner + `en`/`vi` i18n parity + docs.
  - *Gate*: unit tests + Playwright E2E for Bank-only posting, hybrid top-up, bulk save preview, silent-AI-free detail edit, and withdraw-resubmit flow.
- **Phase 5 — Candidate Private Practice Question Bank *(Scheduled after `WS-1B` & `WS-2`)***:
  - Candidate Practice Bank CRUD (`/candidate/question-bank`), save from completed practice interviews (`type='practice'`, `asked_at IS NOT NULL`, `(interview_id, question_position)`), bounded custom enrichment (`<= 10`, `llmbudget`), Role Profile reuse (`roadmap_item_id = NULL`) + `en`/`vi` i18n + docs.
  - *Gate*: anti-cheating integration tests (blocks `recruitment` interview saves, blocks `asked_at IS NULL` saves, zero `expected_answer`/`rubric_id` leakage in API & GDPR export) + frontend checks.

---

## 8. Faculty Committee Defense Q&A (Pre-Answered Decisions)

1. **Why is it called "Question Pool Target" instead of "Number of Interview Questions"?**
   - A Job Posting's `Interview Questions` is a randomized pool (e.g., 15–30 questions), while each interview session draws up to `business_settings.core_questions` (default `8`) Main Questions covering every active Evaluation Area. Labeling it **"Question Pool Target"** with helper text (*"Each candidate is asked up to 8 randomly selected Main Questions from this pool"*) eliminates recruiter confusion.
2. **Why is there no Company-Shared Question Bank?**
   - In the current schema, `users.company_name` is an unverified free-text string (there is no verified `organizations` tenant or org RBAC table). Sharing questions by `company_name` would let any attacker register with a target company's name and steal their proprietary interview bank. Private per-recruiter banks are the secure boundary until verified Organization/RBAC tenancy exists.
3. **Why lexical PostgreSQL GIN + Go Jaccard instead of vector embeddings for duplicate detection?**
   - Deliberate `$0` external API cost and `< 5ms` p99 latency at 1,000 questions per owner — directly reinforcing `WS-2` (External API Cost Governance). Exact matches use `O(1)` SHA-256 `normalized_hash`; near-duplicates are non-blocking and always shown side-by-side so the recruiter makes the final decision.
4. **Does editing or deleting a Question Bank item break live or historical interviews?**
   - Never. Importing creates an independent snapshot copy in `public.core_questions` with a non-cascading `source_bank_question_id ON DELETE SET NULL`, and `interview_questions` already blocks editing/deleting any `core_question` used in an interview (`QuestionInUse` / FK `RESTRICT`).
5. **Why schedule Candidate Practice Bank (Phase 5) after `WS-1B` and `WS-2`?**
   - The review committee's top explicit action items were (1) fixing the Recruiter Reusable Question Bank (`WS-1A` Phases 1–4), (2) adding Per-Question Candidate Results (`WS-1B`), and (3) External API Cost Governance (`WS-2`). Shipping Phases 1–4 → `WS-1B` → `WS-2` first guarantees all core committee findings are completed before adding the Candidate Practice Bank extension.
