# Solution Design — Question Bank 2.0: work-item questions, dynamic filters, fast saving, SaaS limits

> **Owner**: Tô Chí Bảo (`SE190084`) · **Workflow**: WF-03 / F-11 (Job Posting questions) · **Status**: 🟡 Draft for review
> **Builds on**: [SPEC-reusable-question-bank.md](SPEC-reusable-question-bank.md) (WS-1A, v10), [SPEC-hierarchical-question-bank.md](../docs/SPEC-hierarchical-question-bank.md)
> **Base commit**: `990816b0` (`main`, 2026-12-13) · **Latest migration on main**: `000063_early_stop`

The Question Bank today is a list of saved questions with a few fixed fields. This design turns each question into a
**work item** in the style of a Jira issue: it has a key (`QB-42`), managed labels, custom fields, an activity history,
versions, links to related questions, and a page of its own. Filters are built from a field registry, so a new
label or custom field becomes filterable without frontend changes. Saving to the bank gets faster and the
duplicate check gets a plug-in structure. Question limits follow SaaS practice: a system default, a plan default and
a per-account override set by an Admin, with the source of each limit shown to the user.

---

## 0. Current state (verified in code on `990816b0`)

| Area | What exists | Where |
|---|---|---|
| Storage | `public.reusable_questions` with `tags text[]` (GIN), `search_tokens text[]` (GIN), `normalized_hash` (partial unique per owner while active), `topic_id`, `level_id`, `difficulty`, `question_type`, `rubric_id`, `expected_answer`, `is_active`, `import_count` | `api/migrations/000047`, `000052`–`000054` |
| Archive / restore / delete | **Already in the API**: `PATCH /recruiter/question-bank/:id` with `is_active`, `expected_updated_at`; delete only when archived | `reusablebank/service/service.go:240`, `:307` |
| Archive UI | Archive / Restore / Delete buttons and an "Archived" tab, **only on the library page** | `reusable-bank-library.tsx:838-899` |
| Edit UI | One modal dialog (`QuestionEditorDialog`), **only on the library page** | `question-editor-dialog.tsx` |
| Posting view | "Saved in Bank" badge with **no link** to the bank item | `question-bank.tsx:1139-1145` |
| Import popup filters | Fixed: search, difficulty, question type, missing metrics | `import-from-bank-dialog.tsx:130-170` |
| Tags | Free text, max 10, lowercased; no colour, description, rename or merge | `service.go:909` (`validateTags`) |
| Limit | `user_configs.question_bank_limit` → `business_settings.reusable_question_bank_limit` → code default `100` | `query/reusablebank.sql:26` |
| Plan tier | `user_configs.plan_tier` is stored (`starter`, `growth`, `enterprise`, `scholarship`, `vip`) but **no limit reads it** | `000059` |
| Save to bank | `bulk-save/preview` → `classify` → `confirm` | `service.go:324`, `:534`, `:758` |

### 0.1 Why saving is slow (root cause)

`BulkSavePreview` (`service.go:381-467`) runs this for **each** of up to 50 questions:

1. `FindExactActive` — one DB round trip.
2. Compare with every earlier item in the batch — O(n²).
3. `FindNearDuplicateCandidates` — one more DB round trip. The query (`reusablebank.sql:160`) runs a correlated
   `unnest` subquery to rank **every** row that shares a token, so its cost grows with the bank size.
4. Compare with every earlier item again — O(n²).

Then it makes a **blocking LLM call** (`ClassifyAndCheck`, `service.go:485`) that only sees the **40 most recently
updated** bank rows (`ListActiveForSemanticCheck(ctx, ownerID, 40)`). So for a 50-question save:

- about **100 sequential DB round trips** plus `ListTopics`, `Summary` and the LLM wait;
- the semantic check misses any duplicate older than the 40 newest rows, so it is **wrong at scale**, not only slow;
- adding a new check means editing one 200-line function (not extendable).

### 0.2 What users see versus what exists

The user report says "no archive" and "cannot edit after saving". The code shows both features exist, but only on
`/recruiter/question-bank`. From where the recruiter actually works (posting questions, import popup) the saved
question is a dead end. Version 2 makes every place a question appears an entry point to the same edit and
archive actions (§7).

---

## 1. Goals and non-goals

**Goals**

| ID | Goal | Measure |
|---|---|---|
| G1 | Each bank question is a full work item: key, labels, custom fields, history, versions, links | Detail page shows all of these |
| G2 | Filters are dynamic: any field from the registry (built-in, label, custom) can be added, pinned and saved | New custom field filterable with no frontend release |
| G3 | Saving 50 questions to a bank of 10,000 is fast | p95 preview < **300 ms** without AI; DB round trips per preview **≤ 4** whatever the batch size |
| G4 | The duplicate check is a pipeline of plug-in detectors | New detector = new type + one line of wiring |
| G5 | Limits follow SaaS practice: system default → plan → account override, with the source shown | Admin sets all three; recruiter sees "500 (Growth plan)" |
| G6 | Archive and restore everywhere, in bulk, with undo and history | Archive from list, detail, popup and posting view |
| G7 | Edit and create from several places that share one contract | List inline edit, detail page, side peek, create page |

**Non-goals (this version)**

- Shared or company banks. The WS-1A argument still holds: `users.company_name` is not a verified tenant (§8 of WS-1A).
- Candidate practice bank (WS-1A Phase 5 stays scheduled separately).
- Vector embeddings with `pgvector`. The production image is stock `postgres:18.6` without it; §5.5 keeps the
  semantic detector behind an interface so it can be added later.

---

## 2. The question as a work item

### 2.1 Fields

Fields marked **new** do not exist today. Priority: **P0** must ship, **P1** should, **P2** could.

| Field | Type | Status | Pri | Why it matters for an interview platform |
|---|---|---|---|---|
| Key (`QB-42`) | per-owner sequence | new | P0 | Speak about and link questions like tickets; stable in URLs |
| Summary / question text | text ≤ 1000 | exists | P0 | — |
| Reference answer | text ≤ 100 words | exists | P0 | Grading anchor |
| Scoring guide | rubric ref | exists | P0 | Grading |
| Status | `draft` · `ready` · `archived` (+ derived `needs_attention`) | new (`draft`) | P0 | A half-written question can be saved without counting as ready |
| Labels | managed, coloured, many | replaces `tags` | P0 | Jira-like labels with rename / merge |
| Topic | taxonomy ref | exists | P0 | — |
| Seniority level | level ref | exists | P0 | — |
| Difficulty | easy / medium / hard | exists | P0 | — |
| Question type | conceptual / practical / … | exists | P0 | — |
| Evaluation areas | derived from scoring guide criteria | exists (derived) | P0 | Coverage filter |
| Expected answer time | seconds (30–600) | new | P1 | Interview pacing; the runtime can warn when a pool is too long for the session |
| Follow-up probes | list of ≤ 5 short prompts | new | P1 | Gives the AI interviewer approved follow-ups instead of improvising |
| Red flags | list of ≤ 5 short notes | new | P1 | What a weak answer looks like; helps human reviewers |
| Private notes | text ≤ 2000 | new | P1 | Recruiter's own context ("asked in 2025 loop, too easy") |
| Custom fields | registry-defined | new | P1 | SaaS extensibility (§3.3) |
| Links | `variant_of`, `follow_up_of`, `duplicates`, `replaces` | new | P1 | Question families: junior/senior variants of one concept |
| Source / lineage | `manual`, `job_posting`, `ai_generated`, `practice_interview` + source posting | partly exists | P0 | Trace where a question came from |
| Usage | import count, last imported, postings using it | partly exists | P0 | "Most used" sort; impact before editing |
| Performance | times asked, average score, skip rate (from WS-1B results) | new, read-only | P2 | Retire questions that never discriminate between candidates |
| Activity | append-only event log | new | P0 | Who changed what and when |
| Versions | snapshot per content / answer change, revert | new | P1 | Safe editing; diff view |

### 2.2 Status workflow

```mermaid
stateDiagram-v2
    [*] --> draft: create without answer or guide
    [*] --> ready: create complete
    draft --> ready: answer + guide valid (automatic)
    ready --> draft: answer or guide removed (automatic)
    draft --> archived: archive
    ready --> archived: archive
    archived --> draft: restore (incomplete)
    archived --> ready: restore (complete)
    archived --> [*]: permanent delete (archived only)
```

`draft` and `ready` are **derived** from completeness, so there is no manual transition to forget. Stored columns:
`is_active` (kept for compatibility), `archived_at`, `archived_by`, `archive_reason`. The API exposes one
`status` field. `needs_attention` stays a derived filter (active, and the guide is archived or the answer is invalid).

### 2.3 Human-readable keys

`public.reusable_question_counters(owner_id pk, next_number bigint)`. The insert takes the next number inside the
existing owner advisory lock (`LockOwnerBank`), so keys are gap-free per owner and need no extra lock. The prefix is
`QB` by default; an entitlement can allow a custom prefix later. `UNIQUE (owner_id, number)`.

---

## 3. Labels and custom fields

### 3.1 Managed labels (replace `tags text[]`)

```sql
CREATE TABLE public.bank_labels (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NULL REFERENCES public.users(id) ON DELETE CASCADE, -- NULL = system label (Admin)
  name        text NOT NULL,            -- display, 1..32 runes
  slug        text NOT NULL,            -- normalized, unique per scope
  color       text NOT NULL DEFAULT 'gray' CHECK (color IN ('gray','red','orange','yellow','green','teal','blue','purple','pink')),
  description text NULL,
  archived_at timestamptz NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ON public.bank_labels (owner_id, slug) WHERE owner_id IS NOT NULL;
CREATE UNIQUE INDEX ON public.bank_labels (slug) WHERE owner_id IS NULL;

CREATE TABLE public.reusable_question_labels (
  question_id uuid NOT NULL REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
  label_id    uuid NOT NULL REFERENCES public.bank_labels(id) ON DELETE CASCADE,
  PRIMARY KEY (question_id, label_id)
);
CREATE INDEX ON public.reusable_question_labels (label_id, question_id);
```

**Why a join table and not `text[]`:** rename and merge become one `UPDATE` on `bank_labels` instead of rewriting
every question; colour and description need a row; per-label counts for the filter panel ("Go · 37") are one
`GROUP BY` on an index. The `text[]` design cannot rename without touching every row.

Operations: create, rename, recolour, merge (`A → B` moves links, deletes `A`, one transaction, one event per
affected question), archive (hidden from pickers, kept on questions). Creating a label inline from the picker
("Create label 'kafka'") works like Jira.

Migration: backfill `bank_labels` from `DISTINCT unnest(tags)` per owner, fill the join table, keep `tags`
for one release as a read-only mirror, then drop it.

### 3.2 System labels

Admins manage a small set of system labels (`owner_id IS NULL`) shown to every recruiter, for example `behavioral`
or `security`. Recruiters can use them but not rename them.

### 3.3 Custom fields (the extensibility point)

```sql
CREATE TABLE public.bank_field_definitions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NULL REFERENCES public.users(id) ON DELETE CASCADE, -- NULL = system field
  key         text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,31}$'),
  name        text NOT NULL,
  type        text NOT NULL CHECK (type IN ('text','number','select','multi_select','date','boolean','url')),
  options     jsonb NOT NULL DEFAULT '[]', -- [{id, label, color}] for select types
  required    boolean NOT NULL DEFAULT false,
  archived_at timestamptz NULL,
  position    int NOT NULL DEFAULT 0
);
ALTER TABLE public.reusable_questions ADD COLUMN custom_fields jsonb NOT NULL DEFAULT '{}';
CREATE INDEX idx_rq_custom_fields ON public.reusable_questions USING GIN (custom_fields jsonb_path_ops);
```

**Why JSONB plus a definitions table, not EAV rows:** one row per question keeps list queries to a single table scan;
`jsonb_path_ops` GIN answers `custom_fields @> '{"client":"acme"}'` from the index; the definitions table gives
types and validation so the JSON is never free-form. EAV would need one join per filtered field. Trade-off: range
filters on numbers or dates are not served by `jsonb_path_ops`; they run on the owner's rows only (bounded by the
quota), which is acceptable at ≤ 50,000 rows. Values are validated in Go against the definition on every write;
text values go through `textsafe` like content.

Option IDs are stored, not labels, so renaming a select option never rewrites questions.

---

## 4. Dynamic filters (Jira "Basic" panel)

The screenshot behaviour to copy: a left list of fields (Parent, Assignee, Status, Work type, Labels, **+ Add field**),
a right panel with a search box, checkboxes with icons, `Clear`, an `N of M` counter, pin, and **Saved filters**.
Tabs: **Basic · Advanced · RQL**.

### 4.1 Field registry (server)

`GET /recruiter/question-bank/fields` returns every field the user can filter on:

```json
{
  "fields": [
    {"key": "status", "name": "Status", "type": "enum", "operators": ["in","not_in"], "source": "builtin", "pinned": true},
    {"key": "labels", "name": "Labels", "type": "multi_ref", "operators": ["in","not_in","all","empty"], "source": "builtin", "pinned": true},
    {"key": "difficulty", "name": "Difficulty", "type": "enum", "operators": ["in","not_in"], "source": "builtin"},
    {"key": "updated", "name": "Updated", "type": "date", "operators": ["between","within_last"], "source": "builtin"},
    {"key": "cf.client", "name": "Client", "type": "select", "operators": ["in","not_in","empty"], "source": "custom"}
  ]
}
```

In Go each field is a `FilterField` value registered once:

```go
type FilterField interface {
    Key() string
    Descriptor(ctx context.Context, owner uuid.UUID) FieldDescriptor
    Compile(c Clause, b *sqlbuilder.Builder) error            // adds a parameterised WHERE fragment
    Options(ctx context.Context, q OptionsQuery) ([]Option, error) // values + counts for the panel
}
```

Built-in fields, labels and each custom field definition register into a `Registry`. The list endpoint never
builds SQL from user text: it looks up the field by key in the registry and the field writes a **parameterised**
fragment. Unknown keys and operators are `400 VALIDATION_ERROR`.

> sqlc cannot express a dynamic `WHERE`. The search query is the one place that uses a small, tested
> builder (`squirrel`-style, or hand-written with `pgx.NamedArgs`). Every other query stays in sqlc. This is the
> documented exception, kept to one file: `reusablebank/repository/search.go`.

### 4.2 Filter value contract

Filters travel as a small AST so Basic, Advanced and RQL share one backend path:

```json
POST /recruiter/question-bank/search
{
  "filter": {"and": [
    {"field": "labels", "op": "in", "values": ["<label-uuid>", "<label-uuid>"]},
    {"field": "difficulty", "op": "in", "values": ["hard"]},
    {"or": [
      {"field": "cf.client", "op": "in", "values": ["opt_acme"]},
      {"field": "updated", "op": "within_last", "values": ["30d"]}
    ]}
  ]},
  "text": "goroutine",
  "sort": [{"field": "updated", "dir": "desc"}],
  "page": {"limit": 50, "cursor": "…"}
}
```

`POST` because the filter does not fit a URL safely. Limits: ≤ 20 clauses, nesting depth ≤ 3, ≤ 100 values
per clause. **Keyset pagination** (`cursor` = last sort key + id) replaces offset so page 40 of a 10,000-row bank
is as fast as page 1. The existing `GET /recruiter/question-bank` stays as a thin adapter for old callers.

### 4.3 Facet counts ("4 of 4")

`GET /recruiter/question-bank/fields/{key}/options?search=&filter=<base64 AST>` returns options with counts
**computed with every other active clause applied but not this field's own** (standard faceted search), so ticking a
box never hides its siblings. One `GROUP BY` per opened facet, run on demand only, never for all fields at once.

### 4.4 Saved filters

```sql
CREATE TABLE public.bank_saved_filters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL, filter jsonb NOT NULL, sort jsonb NOT NULL DEFAULT '[]',
  columns jsonb NOT NULL DEFAULT '[]',   -- visible list columns
  is_starred boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, name)
);
```

A saved filter that refers to a deleted label or field still loads; the clause shows as "Unknown value" and can be
removed. Pinned fields are stored per user in `user_configs.feature_flags`-style JSON (`bank_pinned_fields`).

### 4.5 RQL (Advanced, thesis showcase)

A small query language in the spirit of JQL, parsed **server-side** into the same AST:

```
labels in (go, concurrency) AND difficulty = hard AND updated >= -30d ORDER BY used DESC
```

Grammar (EBNF):

```
query    = expr [ "ORDER BY" sortKey { "," sortKey } ] ;
expr     = term { "OR" term } ;
term     = factor { "AND" factor } ;
factor   = [ "NOT" ] ( "(" expr ")" | clause ) ;
clause   = field op value | field ( "IN" | "NOT IN" ) "(" value { "," value } ")" | field "IS" [ "NOT" ] "EMPTY" ;
op       = "=" | "!=" | ">" | ">=" | "<" | "<=" | "~" ;
value    = string | number | relativeDate | ident ;
```

A hand-written recursive-descent parser (`reusablebank/rql/`) returns positioned errors
(`col 23: unknown field "lable" — did you mean "labels"?`) and an autocomplete endpoint
`GET /recruiter/question-bank/rql/suggest?q=&pos=` for the editor. Fuzz-tested with Go native fuzzing.
Switching from Basic to RQL shows the equivalent query; RQL → Basic works when the query is a plain AND of clauses.

---

## 5. Saving to the bank: fast and extendable

### 5.1 Target pipeline

```mermaid
flowchart LR
    A[Read posting questions<br/>1 query] --> B[Canonicalise + tokens<br/>+ MinHash, in Go]
    B --> C[ExactHashDetector<br/>1 query: hash = ANY]
    C --> D[LexicalLSHDetector<br/>1 query: bucket = ANY]
    D --> E[In-batch detector<br/>hash map + LSH buckets, O n]
    E --> F[Preview result<br/>+ preview_id]
    F -. async .-> G[SemanticDetector job<br/>AI, optional]
    G -. SSE / poll .-> F
```

### 5.2 Detector interface (Strategy + Chain)

```go
type Candidate struct{ Ref string; Hash string; Tokens []string; Signature minhash.Signature; LevelID *uuid.UUID }
type Match struct{ Ref string; ExistingID *uuid.UUID; BatchRef *string; Layer string; Score float64; Reason string }

type Detector interface {
    Name() string                 // "exact", "lexical", "semantic"
    Blocking() bool               // false => runs after the response, results streamed
    Detect(ctx context.Context, owner uuid.UUID, items []Candidate) ([]Match, error)
}
```

The service runs blocking detectors in order and stops checking an item once it has a stronger match
(exact > lexical > semantic). A detector failure degrades to "not checked" with a flag on the item, never a 500
(N-6 failure recovery). Adding a detector is a new type plus one line in the provider.

### 5.3 Batched exact check

```sql
-- name: FindActiveByHashes :many
SELECT id, normalized_hash, content, ... FROM public.reusable_questions
WHERE owner_id = @owner_id AND is_active AND normalized_hash = ANY(@hashes::text[]);
```

One query for 50 items, served by the existing partial unique index.

### 5.4 Lexical check with MinHash LSH

Today's ranking query counts shared tokens for **every** row that shares any token, so a common token such as
`react` touches most of the bank. MinHash Locality-Sensitive Hashing fixes the cost:

- On write, compute a 64-value MinHash signature from the canonical token set (`questiontext`), split it into
  **16 bands × 4 rows**, and store one bucket hash per band:

```sql
CREATE TABLE public.reusable_question_lsh (
  owner_id    uuid NOT NULL,
  band        smallint NOT NULL,
  bucket      bigint NOT NULL,
  question_id uuid NOT NULL REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
  PRIMARY KEY (owner_id, band, bucket, question_id)
);
ALTER TABLE public.reusable_questions ADD COLUMN minhash bigint[] NULL; -- 64 values, kept for exact re-scoring
```

- On preview, one query fetches every bank row that shares **any** bucket with **any** item:
  `WHERE owner_id = @owner AND (band, bucket) IN (SELECT unnest(@bands), unnest(@buckets))`.
- Go then scores those few candidates with **exact** Jaccard on `search_tokens` (the existing
  `questiontext.NearDuplicate`, thresholds unchanged), so LSH only narrows the search; it never decides.

With 16 × 4 bands, a pair with Jaccard 0.70 is a candidate with probability `1 − (1 − 0.7⁴)¹⁶ ≈ 0.98`; a pair at
0.30 with probability `≈ 0.12`. The short-question guard stays: questions with fewer than 3 tokens skip LSH and
use the exact token query, which is cheap for them.

The **in-batch** check uses the same buckets in a Go map, so comparing 50 items with each other is O(n) expected,
not O(n²).

Backfill: a one-off job in `pkg/jobs` computes signatures for existing rows in pages of 500; until a row has a
signature it is checked with the old query (feature flag `qbank.lsh_enabled`).

### 5.5 Semantic check off the request path

- The preview returns as soon as the blocking detectors finish. Items get `semantic_status: "pending"`.
- A background task runs the AI check and the frontend reads results with `GET …/bulk-save/preview/{id}`
  (poll every 1.5 s for at most 20 s, or SSE).
- The AI no longer sees "the 40 newest rows". It receives, per item, the **top 10 lexical neighbours from LSH
  at a lower threshold (0.35)** — the rows most likely to be paraphrases — so the AI looks at the right rows at
  any bank size, with a bounded prompt.
- Metered by `llmbudget`; skipped when the entitlement `qbank.semantic_dedup_enabled` is false or the budget is spent.
- If it fails or times out, the preview is still valid; the item shows "AI check unavailable".

### 5.6 Preview snapshot and idempotent confirm

`bulk-save/preview` stores a short-lived snapshot (`bank_save_previews`, TTL 15 min: items, source content hashes,
match results). `confirm` sends `preview_id` and per-item decisions plus an `Idempotency-Key` header:

- the server re-reads the source rows and compares their content hash with the snapshot; changed items return
  `failed_stale` instead of saving outdated text;
- a repeated confirm with the same key returns the first result (double-click safe);
- the lock order from WS-1A §3.2 is unchanged.

### 5.7 Performance budget and proof

| Scenario (bank size → batch) | Today (estimated) | Target |
|---|---|---|
| 1,000 → 50 | ~100 queries + LLM wait | ≤ 4 queries, p95 < 150 ms |
| 10,000 → 50 | grows with token frequency | ≤ 4 queries, p95 < 300 ms |
| 50,000 → 50 | not usable | p95 < 600 ms |

Proof for the thesis: `go test -bench` on the detectors with seeded synthetic banks (1k/10k/50k), an integration
benchmark against PostgreSQL, `EXPLAIN (ANALYZE, BUFFERS)` before/after captured in
`docs/benchmarks/question-bank-v2.md`, and a recall test that LSH + Jaccard finds ≥ 98 % of the pairs the
exhaustive Jaccard scan finds on a labelled set.

---

## 6. SaaS limits and entitlements

### 6.1 Resolution chain

```mermaid
flowchart LR
    O[Account override<br/>user_configs] -->|if set and not expired| R[Effective value]
    P[Plan entitlement<br/>plan_entitlements] -->|else| R
    S[System default<br/>business_settings / system_entitlements] -->|else| R
    C[Code fallback] -->|else| R
```

Today the chain skips the plan. Version 2 adds it and generalises it beyond the question count:

```sql
CREATE TABLE public.entitlement_definitions (
  key text PRIMARY KEY,                -- 'qbank.max_active_questions'
  value_type text NOT NULL CHECK (value_type IN ('int','bool')),
  min_value int NULL, max_value int NULL,
  system_default jsonb NOT NULL,
  description text NOT NULL
);
CREATE TABLE public.plan_entitlements (
  plan_tier text NOT NULL, key text NOT NULL REFERENCES public.entitlement_definitions(key),
  value jsonb NOT NULL, PRIMARY KEY (plan_tier, key)
);
CREATE TABLE public.account_entitlement_overrides (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  key text NOT NULL REFERENCES public.entitlement_definitions(key),
  value jsonb NOT NULL, reason text NOT NULL, expires_at timestamptz NULL,
  set_by uuid NOT NULL REFERENCES public.users(id), set_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
```

`user_configs.question_bank_limit` and `business_settings.reusable_question_bank_limit` are migrated into these
tables (data migration) and then read through the new resolver; their columns stay until the next release.

### 6.2 Entitlement keys for the Question Bank

| Key | Type | System default | Starter | Growth | Enterprise |
|---|---|---|---|---|---|
| `qbank.max_active_questions` | int | 100 | 100 | 1,000 | 10,000 |
| `qbank.max_custom_labels` | int | 50 | 50 | 300 | 2,000 |
| `qbank.max_labels_per_question` | int | 10 | 10 | 15 | 25 |
| `qbank.max_custom_fields` | int | 0 | 0 | 5 | 30 |
| `qbank.max_saved_filters` | int | 5 | 5 | 30 | 200 |
| `qbank.max_bulk_items` | int | 50 | 50 | 50 | 100 |
| `qbank.semantic_dedup_enabled` | bool | false | false | true | true |
| `qbank.archive_retention_days` | int (0 = keep forever) | 0 | 180 | 0 | 0 |

(Plan values are examples for the demo seed; the Admin edits them.)

### 6.3 Behaviour rules

- **Resolver**: `entitlements.Resolve(ctx, userID, key) (Value, Source)` where `Source` is `override`, `plan`,
  `system` or `fallback`. Cached per user for 60 s; any Admin write invalidates the user's entry.
- **Hard limit** on create and restore, checked under the owner advisory lock (unchanged from WS-1A).
  Archived questions do not count.
- **Soft warnings** at 80 % and 95 % (`summary.usage_level: ok | warning | critical | full`).
- **Downgrade / lowered limit**: never archive or delete anything automatically. The owner keeps every question,
  can edit and archive, but cannot create or restore until below the limit ("grandfathering"). The banner says so.
- **Expiring override**: `expires_at` lets an Admin grant a temporary raise (for example during a hiring campaign).
- **Every Admin change** writes `admin_audit_logs` (exists, `000057`) with old value, new value and reason.
- **Usage endpoint** `GET /me/entitlements?prefix=qbank.` returns value, source and current usage so the UI can show
  "312 / 1,000 · Growth plan".
- **Privacy**: Admins see counts and limits, never question text (unchanged WS-1A rule).

### 6.4 Admin screens

1. **System defaults** — one table of entitlement keys with min/max hints.
2. **Plans** — a matrix (keys × plan tiers), edited inline.
3. **Account detail** (exists: `account-detail-page.tsx`) — "Limits" tab: effective value, source, override form
   (value, reason, optional expiry), history from the audit log.

---

## 7. Edit and create from many places

All places use the same field components and the same `PATCH` contract, so behaviour cannot drift.

| Portal | Route / place | What it is for |
|---|---|---|
| **Bank list** | `/recruiter/question-bank` | Jira-like table: column picker, inline edit for labels, difficulty, level, status; multi-select bulk bar (label add/remove, set field, archive, restore) |
| **Question page** | `/recruiter/question-bank/QB-42` | Full work-item view (layout below) |
| **Side peek** | Drawer opened from the import popup, the posting "Saved in Bank" badge and the list | Edit without leaving the current task; "Open full page" link |
| **Create page** | `/recruiter/question-bank/new` + quick-create row in the list | Full form, "Create another" checkbox, draft allowed |
| **Posting view** | `/recruiter/job-postings/[id]/questions` | "Saved in Bank" badge becomes a link to the peek; "Update bank copy from this posting" action |
| **Admin console** | `/admin/question-bank/*` | System labels, system custom fields, topic taxonomy, entitlements |

**Question page layout**

```
┌───────────────────────────────────────────────┬──────────────────────────┐
│ QB-42  ·  Ready  ▾            [Archive] [⋯]    │ Details                  │
│ How would you detect a goroutine leak?         │ Labels   [go] [perf] +   │
│                                               │ Topic    Backend › Go     │
│ Reference answer            (inline edit)      │ Level    Mid              │
│ Follow-up probes            (list)             │ Difficulty  Medium        │
│ Red flags                   (list)             │ Type     Debugging        │
│ Private notes                                 │ Scoring  Backend default  │
│                                               │ Answer time  3 min        │
│ ─ Tabs: Activity · Versions · Links · Usage ─  │ Custom: Client  Acme      │
│                                               │ Created / Updated / Key   │
└───────────────────────────────────────────────┴──────────────────────────┘
```

**Edit contract**: `PATCH /recruiter/question-bank/{id}` keeps `expected_updated_at`. On `409 QUESTION_BANK_STALE`
the response now includes the current row; the client merges field by field — fields the user did not touch take the
server value, fields both changed show a small "changed by another tab" choice. One field edit = one request from
inline editors (fast, small conflicts); the full form sends only changed fields.

**Editing an archived question** stays forbidden (`409 QUESTION_BANK_ARCHIVED`), but the page shows a "Restore to
edit" button instead of a disabled form.

---

## 8. Archive and restore, done properly

Already in the API: single archive/restore via `PATCH`, delete only when archived. Version 2 adds:

| Feature | Detail |
|---|---|
| Bulk | `POST /recruiter/question-bank/bulk/archive` and `/bulk/restore` with ≤ 100 ids; per-item outcome like bulk save (`archived`, `restored`, `failed_capacity`, `failed_duplicate_active`, `failed_stale`) |
| Reason | Optional `archive_reason` (`outdated`, `too_easy`, `leaked`, `duplicate`, `other` + note) — feeds analytics |
| Undo | Toast with **Undo** for 8 s calling restore with the returned `updated_at` |
| Restore conflict | If an active question now has the same text: response includes it; UI offers **Compare**, **Keep archived**, or **Restore as variant** (restores with a `variant_of` link after the recruiter edits the text) |
| Quota | Restore checks the entitlement (§6); archived items free a slot |
| Retention | Entitlement `qbank.archive_retention_days`; a `pkg/jobs` job deletes archived questions older than that, 7-day warning in the list, event logged |
| Everywhere | Archive from list row, bulk bar, question page, side peek |
| History | `archived` / `restored` / `deleted` events with actor and reason |

Posting snapshots are never touched (WS-1A decoupling rule holds).

---

## 9. Activity history and versions

```sql
CREATE TABLE public.reusable_question_events (
  id bigserial PRIMARY KEY,
  question_id uuid NOT NULL REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL, actor_id uuid NOT NULL,
  type text NOT NULL,   -- created, field_changed, labels_changed, archived, restored, imported, linked, reverted
  field text NULL, old_value jsonb NULL, new_value jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.reusable_question_events (question_id, id DESC);

CREATE TABLE public.reusable_question_versions (
  question_id uuid NOT NULL REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
  version int NOT NULL,
  content text NOT NULL, expected_answer text NULL, rubric_id uuid NULL,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id, version)
);
```

- Events are written **in the same transaction** as the change (outbox-free, consistent).
- A version is written only when content, reference answer or scoring guide change; metadata edits are events only.
- **Revert** to version *n* is a normal edit (new version *m*), so history is never rewritten.
- Versions per question capped at 50 (oldest pruned); events kept with the question.
- Logging rule from WS-1A stays: structured logs never contain content; the event table is owner-private data and
  is included in `GET /account/export` and removed by `DELETE /account`.

---

## 10. API summary (new and changed)

| Method & path | Purpose |
|---|---|
| `POST /recruiter/question-bank/search` | AST filter, text, sort, keyset page |
| `GET /recruiter/question-bank/fields` | Field registry |
| `GET /recruiter/question-bank/fields/{key}/options` | Facet values + counts |
| `GET /recruiter/question-bank/rql/suggest` · `POST …/rql/parse` | RQL autocomplete and parse to AST |
| `GET/POST/PATCH/DELETE /recruiter/question-bank/saved-filters[/{id}]` | Saved filters |
| `GET/POST/PATCH /recruiter/question-bank/labels[/{id}]` · `POST …/labels/{id}/merge` | Labels |
| `GET/POST/PATCH /recruiter/question-bank/custom-fields[/{id}]` | Owner custom fields (entitlement-gated) |
| `GET /recruiter/question-bank/{idOrKey}` | One question (accepts `QB-42`) |
| `PATCH /recruiter/question-bank/{id}` | Extended: labels, custom fields, probes, red flags, notes, answer time |
| `GET …/{id}/events` · `GET …/{id}/versions` · `POST …/{id}/versions/{n}/revert` | History |
| `POST/DELETE …/{id}/links` | Question links |
| `POST …/bulk/archive` · `…/bulk/restore` · `…/bulk/edit` | Bulk actions |
| `POST …/bulk-save/preview` (changed) · `GET …/bulk-save/preview/{id}` · `POST …/bulk-save/confirm` (changed) | Fast save, async semantic check, idempotent confirm |
| `GET /me/entitlements` | Effective limits + source + usage |
| `GET/PUT /admin/entitlements/definitions`, `/admin/entitlements/plans`, `/admin/accounts/{id}/entitlements` | Admin limits |
| `GET/POST/PATCH /admin/question-bank/labels`, `/admin/question-bank/custom-fields` | System labels and fields |

New error codes (added to `apperror` and to `en` + `vi` `errors.json`): `ENTITLEMENT_LIMIT_REACHED`,
`QUESTION_BANK_LABEL_EXISTS`, `QUESTION_BANK_FIELD_INVALID`, `QUESTION_BANK_FILTER_INVALID`, `RQL_SYNTAX_ERROR`,
`QUESTION_BANK_PREVIEW_EXPIRED`, `QUESTION_BANK_RESTORE_CONFLICT`.

---

## 11. Frontend architecture

- **Routes**: `recruiter/question-bank/page.tsx` (list), `recruiter/question-bank/[key]/page.tsx`, `recruiter/question-bank/new/page.tsx`, `admin/question-bank/...`.
- **Feature folder**: `features/recruiter/reusable-bank/` gains `filters/` (panel, field list, facet list, RQL
  editor), `fields/` (one editor per field type, reused by every portal), `detail/`, `peek/`, `labels/`.
- **Filter state in the URL**: `?f=<base64url AST>&q=<text>&sort=` so filters are shareable and survive reload;
  saved filters set `?filter=<id>`.
- **Query keys**: extend `reusableBankKeys` with `search(userId, ast)`, `fields`, `options(key, ast)`,
  `detail(idOrKey)`, `events(id)`, `versions(id)`; a field edit updates `detail` and patches matching rows in cached
  `search` pages optimistically.
- **Keyboard**: `/` focuses search, `e` edits on the detail page, `[` / `]` previous / next in the current result set
  (the list order is kept in the query cache).
- **i18n**: every new label in `en` and `vi`.

---

## 12. Security and data rules

- Owner scoping on every query (`owner_id = session user`); question keys resolve only within the owner.
- Filters compile only through registered fields; values bound as parameters; limits on clauses, depth and values.
- Label names, custom field text values, probes, red flags and notes go through `textsafe` and the injection check,
  because probes can reach the AI interviewer prompt (fenced like existing content).
- Admin endpoints return counts and settings only, never recruiter question text.
- Rate limits: `search` and `options` on the normal user limiter; `bulk-*` on `limits.expensive`; semantic job on
  `llmbudget`.
- Recruitment evidence privacy (AGENTS.md §4) is untouched: bank items hold no candidate data; WS-1B performance
  numbers are aggregates shown only to the owner.

---

## 13. Migrations (numbers verified against `000063` on main; re-check before creating)

| No. | Name | Content |
|---|---|---|
| 000064 | `qbank_v2_keys_status` | counters, `number`, `archived_at/by/reason`, `answer_time_seconds`, `follow_up_probes text[]`, `red_flags text[]`, `private_notes` |
| 000065 | `qbank_v2_labels` | `bank_labels`, `reusable_question_labels`, backfill from `tags` |
| 000066 | `qbank_v2_custom_fields_filters` | `bank_field_definitions`, `custom_fields jsonb` + GIN, `bank_saved_filters` |
| 000067 | `qbank_v2_history` | events, versions, links (`reusable_question_links` with `CHECK (from_id <> to_id)`, unique per type) |
| 000068 | `qbank_v2_lsh_previews` | `minhash`, `reusable_question_lsh`, `bank_save_previews` |
| 000069 | `entitlements` | definitions, plan entitlements, overrides, data migration from `user_configs` / `business_settings` |

Each has a `.down.sql`. `seed-demo.mjs` gains labels, two custom fields, a saved filter, plan values and history rows.

---

## 14. Test plan (traceable)

| ID | Level | What it proves |
|---|---|---|
| QB2-U01..U08 | Go unit | RQL parser (valid, invalid with positions, fuzz), AST validation limits, MinHash band maths, entitlement resolution order and expiry |
| QB2-U09..U12 | Go unit | Detector chain order, degrade on detector error, in-batch LSH dedup, status derivation |
| QB2-I01..I10 | Go integration | Batched preview ≤ 4 queries (counted with `dbtrace`), LSH recall ≥ 98 % vs exhaustive, label merge, restore conflict, bulk archive outcomes, quota under concurrent create/restore, downgrade grandfathering, idempotent confirm, stale source detection, history written in same transaction |
| QB2-B01..B03 | Benchmark | Preview at 1k / 10k / 50k rows (§5.7 table) |
| QB2-F01..F06 | Vitest | Filter panel facets, AST ↔ URL round trip, field editors, stale-merge dialog |
| QB2-E01..E05 | Playwright | Create label inline and filter by it; save posting questions with duplicates; edit from side peek inside import popup; archive with undo; Admin lowers limit → create blocked, edit allowed |

These sit under F-11 in the BM04 traceability (question set-up for Job Postings) and N-6 for the degrade paths.

---

## 15. Delivery phases

| Phase | Scope | Exit gate |
|---|---|---|
| **P1 — Fast save** | Batched exact + lexical, detector interface, async semantic, preview snapshot, idempotent confirm, benchmarks | QB2-I01/I02, B01–B03 green; before/after numbers recorded |
| **P2 — Work item core** | Keys, status, archive v2 (bulk, reason, undo, conflict), history, versions, question page, side peek, posting badge link | QB2-E03/E04 |
| **P3 — Labels + dynamic filters** | Labels, field registry, search AST, facets, saved filters, Basic panel | QB2-E01, F01–F04 |
| **P4 — Entitlements** | Resolver, plan matrix, overrides with expiry, Admin screens, usage endpoint | QB2-E05, I07 |
| **P5 — Extensibility** | Custom fields, links, probes / red flags reaching the interviewer prompt, RQL | QB2-U01–U04 |
| **P6 — Insight** | WS-1B performance stats on the question page, retention job | — |

Each phase is one PR, opened as a draft so CI runs integration and E2E (local runs are quick checks only).

---

## 16. Defense Q&A (prepared answers)

1. **Why not Elasticsearch / OpenSearch for search and facets?** The data per tenant is bounded by the quota
   (≤ 50,000 rows), PostgreSQL GIN indexes and keyset pagination meet the targets, and a second datastore would add
   sync lag and ops cost for a student-run deployment. The field registry hides the store, so a later move is local.
2. **Why MinHash LSH instead of embeddings?** Zero AI cost, deterministic, explainable (a shared-token score the
   recruiter can see), and sub-linear candidate lookup. Embeddings remain an optional detector.
3. **Why JSONB custom fields instead of new columns or EAV?** Tenants define their own fields at run time; JSONB with
   `jsonb_path_ops` GIN keeps one row per question and index-served equality filters; definitions keep it typed.
4. **What happens when an Admin lowers a limit below current usage?** Nothing is deleted; the account cannot add
   or restore until it is under the limit (grandfathering), shown in a banner, logged in the admin audit.
5. **Does editing a bank question change a live posting?** No. Imports are snapshots (WS-1A). The question page
   shows "Used in 3 postings" and the posting can pull the new version on purpose.
6. **How is the dynamic filter safe from SQL injection?** Users never send SQL or column names, only registry keys,
   operator names and values; each field writes its own parameterised fragment; unknown keys are rejected; RQL is
   parsed into the same AST.

---

## Appendix A — Local development and CI (this machine)

CI (`.github/workflows/ci.yml`) runs: **API** (`make -C api tools fmt-check vet lint build test-race vuln`, migrate a
disposable Postgres 18.6, `make -C api test-integration`), **Frontend** (`bun install --frozen-lockfile`,
`make frontend-check` = format, lint, typecheck, `bun test`, build, plus audit), **Frontend E2E** (Playwright
`v1.63.0` container, `bun run build`, `bun run test:e2e`), **Auth** checks and **Image** build + smoke + Trivy scan.

Local setup in a worktree:

1. Full stack: `make dev` from the main checkout (Docker compose `.docker/compose.local.yaml`: postgres, migrate,
   auth, api with `air` hot reload, frontend, caddy). Needs `.env` and `auth/.env` — copy from `.env.example`; the
   main checkout already has them, new worktrees do not.
2. Worktree frontend: junction `frontend/node_modules` to the main checkout's (`cmd /c mklink /J`), run tools with
   `node node_modules/<pkg>/…`. Bun is at `C:\Users\Admin\.bun\bin\bun.exe`.
3. Backend quick checks: `go vet ./...`, `go build ./...`, `go test ./internal/features/reusablebank/...`.
   `sqlc` v1.31.1 is in `~/go/bin`; regenerate, never hand-edit `*.sql.go`. Swagger via
   `go run github.com/swaggo/swag/cmd/swag@v1.16.6 init …` with the `-d` list from `api/Makefile`.
4. Integration tests: disposable `rolecue_it` database on the `rolecue-postgres` container (port 5434), apply
   `api/migrations/*.up.sql` in order, export `DATABASE_URL` to it, `go test -tags=integration`.
5. Push a draft PR and let CI run the full integration and E2E suites.
