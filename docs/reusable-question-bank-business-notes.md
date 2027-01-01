# Business & Implementation Notes — Private Reusable Question Bank (`WS-1A`)

> **Module**: Recruiter Private Reusable Question Bank & Hybrid Job Posting Interview Questions  
> **Owner**: Tô Chí Bảo (`SE190084`) · **Spec**: [SPEC-reusable-question-bank.md](../spec/SPEC-reusable-question-bank.md) (v10 — Locked)  
> **Scope Delivered**: Phases 1–4 (`WS-1A` Recruiter Private Bank, Posting ↔ Bank Hybrid Bridge, Demo Seed, Frontend `/recruiter/question-bank`, Hybrid Posting UI, Plain-English `WS-5` EN/VI vocabulary). Phase 5 (Candidate Private Practice Bank) is intentionally scheduled after `WS-1B` & `WS-2`.

---

## 0. Backend Package Ownership Boundaries

The backend splits question-bank responsibilities across three packages so posting snapshots stay decoupled from the recruiter library:

| Package (`api/internal/features/`) | Primary table(s) | Ownership boundary |
|---|---|---|
| `questionbank` | `public.core_questions` | Per-JD / per-posting interview questions (LLM generation, metric coverage checks, lock on posting approval). |
| `reusablebank` | `public.reusable_questions`, `public.question_topics` | Recruiter's private reusable question library (core CRUD, capacity lock, LSH duplicate detection, bulk-save from posting, snapshot import into `core_questions`). |
| `qbank2` | `public.reusable_questions` (+ v2 metadata tables) | Question Bank 2.0 workspace extensions on top of `reusable_questions`: RQL search, saved filters, labels, custom fields, configurable options, versioning/links, entitlements, and capacity purchases. Delegates core mutations through its `Core` interface to `reusablebank`. |

---

## 1. Business Problem & Value Delivered

Before `WS-1A`, RoleCue forced Recruiters into an AI-first workflow:
- Creating or editing a Job Posting silently triggered paid LLM question generation.
- Every Job Posting started from scratch with no way to save strong questions or reuse them across similar roles.
- Manual authoring and Bank-only setup were blocked when a posting had `0` questions or when AI generation was disabled.

**What `WS-1A` delivers:**
1. **Private Reusable Question Bank (`/recruiter/question-bank`)**: Each Recruiter owns a strictly private container of up to **1,000 active reusable question templates** organized by **Skills/Tags**, **Seniority Level**, **Difficulty**, **Scoring Guide**, and **Evaluation Areas** (no brittle folder trees).
2. **`$0` AI Cost by Default**:
   - Saving a new Job Posting (`Save & Set Up Questions`) and saving edits to existing postings **never** call an LLM automatically.
   - Exact and near-duplicate detection run 100% locally in PostgreSQL GIN + Go Jaccard (`$0` AI cost, `< 5ms` p99 latency).
   - AI generation is strictly opt-in, target-aware (`Generate remaining N with AI`), capped at `50` per call, and metered by `llmbudget` only after cheap preconditions pass (so `409` refusals never burn daily AI quota).
3. **100% Behavioral Decoupling with Non-Cascading Lineage**:
   - Importing from the Question Bank into a Job Posting creates an **independent snapshot copy** in `public.core_questions` linked only via a nullable `source_bank_question_id ON DELETE SET NULL`.
   - Editing, archiving, or permanently deleting a Bank template **never** mutates any Draft, Open, Closed, or historical Interview.
   - Changing a posting question's canonical wording automatically clears `source_bank_question_id` so the original Bank item can be re-imported cleanly without polluting analytics.
4. **Plain-English Recruiter UX (`WS-5`, Dual Locale `en` + `vi`)**:
   - Replaces internal jargon across navigation, forms, and error messages: `Rubric` → **Scoring Guide**, `Expected Answer` → **Reference Answer**, `Target Number of Questions` → **Question Pool Target**, `Grading configuration is complete` → **Ready to score**.

---

## 2. Locked Business Rules Implemented

### 2.1 Private Question Bank Rules (`/recruiter/question-bank`)
- **Strict Per-Owner Isolation**: Every query is scoped by `owner_id = user.ID` extracted from the verified session (`middleware.CurrentUser(c)`) with `RequireRole("recruiter")`. No Admin Bank and no Company-Shared Bank exist (preventing cross-tenant scraping via unverified `users.company_name`).
- **Capacity Cap**: Maximum **1,000 active questions** (`is_active = true`) per owner, enforced atomically under a 64-bit PostgreSQL transaction advisory lock (`pg_advisory_xact_lock(hashtextextended('reusable_qbank:' || owner_id, 0))`) on both **Create** and **Restore**.
- **Readiness Derivation**: Every Bank item exposes:
  - `rubric_needs_update`: true if `rubric_id` is `NULL`, archived (`rubrics.is_active = false`), or not permitted for the owner.
  - `answer_missing`: true if `expected_answer` is blank or exceeds `100` words / `1,000` characters.
  - `ready_for_import`: `is_active && !rubric_needs_update && !answer_missing`.
- **Lifecycle & Concurrency (`PATCH /recruiter/question-bank/:id`)**:
  - Requires `expected_updated_at` (`409 QUESTION_BANK_STALE` on mismatch); every real edit advances `updated_at` monotonically (`GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')`).
  - Usage counters (`import_count`, `last_imported_at`) are strictly monotonic and **never** modify `updated_at`.
  - Editing content/metadata while archived returns `409 QUESTION_BANK_ARCHIVED` (must restore first).
  - Archiving an already-archived item with matching `expected_updated_at` returns `200 OK` as an idempotent no-op without bumping `updated_at`.
  - Hard deletion (`DELETE /recruiter/question-bank/:id`) is allowed **only** when archived (`409 QUESTION_BANK_NOT_ARCHIVED` otherwise).
  - Hard-deleting an unused Scoring Guide (`rubrics`) sets `reusable_questions.rubric_id = NULL` (`ON DELETE SET NULL`) cleanly without FK errors, surfacing the item under the **Needs attention** tab.

### 2.2 `$0`-Cost Duplicate Prevention & 2-Step Bulk Save
- **Shared Text Engine** ([questiontext.go](../api/internal/pkg/questiontext/questiontext.go)):
  - **Canonicalization**: `textsafe.SanitizeOutput` → lowercase → collapse whitespace → trim outer matching quotes (`"`, `'`) and trailing sentence punctuation (`?.!:;`) **only**, preserving technical tokens (`C++`, `C#`, `.NET`, `Node.js`).
  - **Exact Match (`O(1)`)**: 64-char SHA-256 `normalized_hash` backed by partial unique index `(owner_id, normalized_hash) WHERE is_active = true`.
  - **Near-Duplicate Pre-Filter & Jaccard (`O(log N)`)**: GIN-indexed `search_tokens` ranked query returns top `25` active candidates, scored in Go (`stemRunes = 6`, stopword stripping, standard `minShared = 3` & `>= 0.70`, short-question guard `< 3` tokens → `minShared = minLen` & `>= 0.80`).
- **Always Side-by-Side**:
  - Direct Create `409 QUESTION_BANK_DUPLICATE_ACTIVE` and `409 QUESTION_BANK_SIMILAR_FOUND` attach `error.details = { existing, similarity_score }`.
  - Similar matches are always **advisory** (`Save anyway` via `allow_similar: true` is always offered); exact active matches allow `Replace existing` or `Cancel`.
- **2-Step Posting → Bank Save (Any Owned Posting Status)**:
  - Recruiters can save valid/complete questions from `pending`, `rejected`, `open`, `intake_closed`, or `closed` postings (up to `50` per batch).
  - Server reads `content`, `rubric_id`, `expected_answer`, and `job_descriptions.level_id` authoritatively from Postgres (never trusting client copies).
  - Step 1 (`bulk-save/preview`) classifies each item against **both** the active Bank and earlier items in the same batch (`new`, `exact_duplicate`, `similar`).
  - Step 2 (`bulk-save/confirm`) rejects duplicate `target_id` in `replace_old`, commits atomically under the Global Lock Hierarchy, and returns structured per-item outcomes (`saved`, `replaced`, `skipped_duplicate`, `skipped_capacity_limit`, `failed_stale`, `failed_duplicate_conflict`, `failed_invalid_rubric`).

### 2.3 Hybrid Job Posting Interview Questions Flow
- **Question Pool Target (`target_question_count`)**: Soft planning goal (`1..100`, default `20`), editable while `status IN ('pending', 'rejected')`. Updating only `target_question_count` never clears questions, never triggers `WithdrawSubmission`, and never blocks submission.
- **Hard Server Gates (`1..100`)**: Consistently enforced across manual Add, Import from Bank, AI Top-Up, Recruiter Submit/Resubmit, and Admin Approval (`409 QUESTION_BANK_LIMIT_REACHED` above `100`, `409 QUESTION_BANK_NOT_READY` at `0`).
- **3-Action Hybrid Setup Bar**:
  1. **Add from Question Bank**: Defaults to `ready_only=true`, pre-filters by posting seniority (`level_id`), marks **"Already in this posting"** via `source_bank_question_id` or canonical text match, and provides 1-click **"Filter Bank for missing areas"** (`metric_ids[]`).
  2. **Adaptive AI Fill**: `Generate remaining N with AI` (`N = min(Target - Current, 50, 100 - Current)`) or `Generate 5 more with AI`; evaluates metric coverage over **`existing + new`** questions, fences and truncates (`200` runes) existing question hints in prompts, and re-deduplicates under the posting DB lock to neutralize concurrent double-clicks.
  3. **Write a Question**: Allowed even at `0` questions and even when AI generation is disabled (`generation_size = 0`).
- **Persistent Withdrawal Banner**: Both `questionbank` and `evaluation` `WithdrawSubmission` queries stamp `job_postings.review_withdrawn_at = statement_timestamp()`; `SubmitPosting` and Admin `DecidePosting` clear it to `NULL`. The UI shows a persistent **"Submission withdrawn after edit"** banner with a guarded **`Submit again`** action that survives page reloads.
- **Rejected Posting Safety Net**: Editing JD PDF, seniority, requirements, or refinement note on a `rejected` posting with existing questions opens a confirmation dialog offering **"Save questions to Bank first"** before `guardQuestionBank` clears the posting's pool.

---

## 3. Security, Privacy & Data Governance

- **Prompt Injection Defense**: Both `content` and `expected_answer` (and tags) run through `textsafe.SanitizeOutput` / `textsafe.Clean` and reject `textsafe.LooksLikeInjection`.
- **Privacy-Safe Logging**: Structured logs and error messages record only entity IDs, `owner_id`, counts, and error codes — never question text, reference answers, tags, search terms, or rubric names.
- **Global Deadlock-Free Lock Hierarchy (`40P01` Prevention)**:
  `1. job_postings (LockEditablePosting)` → `2. pg_advisory_xact_lock(owner)` → `3. rubrics (ORDER BY id FOR SHARE / FOR UPDATE)` → `4. reusable_questions (ORDER BY id: FOR NO KEY UPDATE on import, FOR UPDATE on edit/confirm)` → `5. core_questions`.
- **Rate Limiting & Quota Protection**:
  - `bulk-save/preview`, `bulk-save/confirm`, and `questions/import` use `limits.expensive`.
  - `questions/generate` uses `limits.llmRateOnly` + service-level `llmbudget.Consume`/`Release` so pre-LLM `409`s never consume daily AI quota.
- **GDPR Export & Account Erasure**:
  - `DELETE /account` explicitly deletes `reusable_questions` (`DeleteOwnedReusableQuestions`) in the erasure transaction alongside `ON DELETE CASCADE`.
  - `GET /account/export` exports `question_bank` for Recruiters and compile-time stripped `practice_question_bank` (no `rubric_id`/`expected_answer`) for Candidates.

---

## 4. Schema & API Summary

### Database Migrations
- `000045_reusable_question_bank.{up,down}.sql`: Creates `public.reusable_questions` with `owner_id ON DELETE CASCADE`, `source_type`, `normalized_hash` (partial unique active index), `search_tokens` (GIN), `tags` (GIN), `level_id`, `difficulty`, `rubric_id ON DELETE SET NULL` (partial B-tree index), `expected_answer`, `is_active`, `import_count`, `last_imported_at`.
- `000046_posting_question_bank_bridge.{up,down}.sql`: Adds `job_postings.target_question_count` (`1..100`), `job_postings.review_withdrawn_at`, `core_questions.source_bank_question_id ON DELETE SET NULL`, and partial unique index `(jd_id, source_bank_question_id)`.

### New & Updated REST Endpoints
| Method & Endpoint | Purpose |
|---|---|
| `GET /recruiter/question-bank` | Paginated search & filter (`status`, `ready_only`, `tags[]`, `metric_ids[]`, `level_id`, `difficulty`, `rubric_id`, `sort`) + `summary` counts |
| `GET /recruiter/question-bank/tags` | Distinct normalized active tags for autocomplete |
| `POST /recruiter/question-bank` | Direct create with exact/near-dup `409` + `error.details.existing` |
| `PATCH /recruiter/question-bank/:id` | Edit / Archive / Restore with `expected_updated_at` optimistic concurrency |
| `DELETE /recruiter/question-bank/:id` | Permanent delete (archived items only) |
| `POST /recruiter/question-bank/bulk-save/preview` | Step 1 authoritative preview from owned posting (max 50) |
| `POST /recruiter/question-bank/bulk-save/confirm` | Step 2 atomic save/replace/skip commit (max 50) |
| `POST /job-postings/:id/questions/import` | Snapshot 1–50 ready Bank questions into an editable posting |
| `POST /job-postings/:id/questions/generate` | Target-aware AI fill-remaining / top-up (`count` optional, max 50, cap 100); repeats: `spec/SPEC-question-generation-repeats.md` |

---

## 5. Demo Seed Walkthrough (`api/migrations/seed-demo.mjs`)

After running migrations through `000046` and running `seed-demo.mjs`:
- Each demo recruiter starts with **26 seeded Question Bank templates** (22 ready across `junior`/`mid`/`senior`/`lead` and `easy`/`medium`/`hard`, 2 under **Needs attention**, and 2 under **Archived**).
- Each demo recruiter's first draft posting starts at **9 / 15 questions ready** (6 imported from their Bank with `source_bank_question_id` set + 3 custom questions), immediately showcasing the pool progress bar, `"Saved in Bank"` badges, `"Add from Question Bank"` modal, `"Generate remaining 6 with AI"`, and `"Save to Question Bank"` preview flow.
