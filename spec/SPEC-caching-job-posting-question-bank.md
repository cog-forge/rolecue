# SPEC: Caching & Invalidation Architecture — Job Posting Lifecycle & Question Banks

> **Status:** Finalized v3 (Passed 2-round adversarial review — ready for implementation)  
> **Scope:** Full-stack caching (`api/` Go backend + `frontend/` Next.js TanStack Query) for **Job Posting full lifecycle** and **Question Banks** (per-posting `questionbank`, `reusablebank`, `qbank2`, `evaluation`, `jobboard`, `moderation`, `recruiteroverview`, `admin/overview`, `application` + `interview` lifecycle effects).  
> **Principle:** Library-first (`github.com/jellydator/ttlcache/v3` + `golang.org/x/sync/singleflight` on Go; `@tanstack/react-query` v5 on Next.js), zero new infrastructure required (no Redis in current stack; narrow `cache.Store` interface ready for future Redis drop-in), strict tenant/role isolation, O(1) lock-free bounded-memory namespace-epoch invalidation, and zero stale-auth/presigned-URL bugs.

---

## 1. Problem Statement & Observed Hotspots

Current codebase audit (`api/` + `frontend/`) revealed major redundant database work and client-side staleness gaps:

### Backend (`api/`) Hotspots
1. **`qbank2.Search` (`POST /recruiter/question-bank/search`)**: Runs **7 DB queries per request** — `s.registry()` (4 queries: `listFieldDefs`, `listLabels` with per-label count subqueries, `loadOptionSets` = `bank_options` + `levels`), `workItemSelect`, `count(*)`, and `statusCounts` (`GROUP BY`).
2. **`qbank2.Fields` (`GET /recruiter/question-bank/fields`)**: Runs **6 DB queries** (`registry()` + `pinnedFields` + `loadPrefs`) for mostly static workspace metadata.
3. **`qbank2.Options` / `FieldOptions` (`GET /recruiter/question-bank/fields/:key/options`)**: Runs **7+ DB queries**, redundantly re-fetching `loadOptionSets` and `listLabels` after `registry()`.
4. **`qbank2.ListOptionSets` (`GET /recruiter/question-bank/options`)**: Runs **7 DB queries** (`loadOptionSets` + 5 separate `GROUP BY` usage queries).
5. **`qbank2.Preferences` (`GET /recruiter/question-bank/preferences`)**: Runs **6+ DB queries** (`loadPrefs` + `prefEnv`).
6. **`reusablebank.ListTopics` (`GET /recruiter/question-bank/topics`)**: Runs a 4-tier recursive taxonomy tree + recursive active question counts per owner.
7. **`jobboard.List` & `jobboard.Get` (`GET /job-board`, `GET /job-board/:id`)**: Identical `status='open'` postings & requirements are re-queried from Postgres (and legacy S3 text downloaded) for **every candidate**.
8. **`recruiteroverview.Get` (`GET /recruiter/overview`) & `admin/overview.Get` (`GET /admin/overview`)**: Run **5–6+ sequential aggregate SQL queries** on every dashboard load.
9. **`questionbank.List` (`GET /job-postings/:id/questions`)**: Runs **4 queries** (`Posting`, `ListBank` with rubric joins, `Coverage`, `DifficultyGaps`).
10. **`evaluation.Metrics` (`GET /evaluation-metrics`)**: Static global catalog hit repeatedly by `Weights`, `ReplaceWeights`, `Rubrics.Create/Update`.
11. **Existing invalidation bug**: `PUT /admin/business-settings` and `PATCH /admin/users/:id/config` do **not** invalidate `qbank2.Entitlements` (60s stale window).

### Frontend (`frontend/`) TanStack Query Gaps
1. **`dashboardKeys` / `overviewKeys` never invalidated** by any recruiter posting or application mutation → stale KPIs for 60s when navigating back to `/recruiter`.
2. **Split Question Bank keys (`qbankKeys` vs `reusableBankKeys`)** are not bi-directionally invalidated → mutations in `bulk-save-dialog`, `import-from-bank-dialog`, `reusable-bank-library`, or `qbank2` leave the other view and usage banner stale.
3. **`topics-manager`, `question-detail`, `label-picker`, `capacity-panel`, `posting-review`, `cv-apply-form`, `history-tabs`** each miss specific downstream query keys.
4. **`PostingNavigation` prefetches are defeated** by `refetchOnMount: "always"` on `job-posting-detail`, `question-bank`, `capacity-panel`, and `evaluation-criteria`.
5. **Duplicate query keys** for `/evaluation-metrics` (3 keys) and active rubrics (3 keys), `rubricKeys.all` used as a leaf key (colliding with prefix invalidations), `scoring-section.tsx`'s `shared` count keyed under `rubricKeys` instead of `qbankKeys`, missing `keepPreviousData` on 3 paginated lists, and ad-hoc non-factory keys in Admin Question Bank/Taxonomy.

---

## 2. Backend Caching Architecture (`api/internal/pkg/cache`)

### 2.1 Library Choice & Configuration
- **Core storage library:** `github.com/jellydator/ttlcache/v3` configured with:
  - `ttlcache.WithCapacity[string, any](maxEntries)` (default `8192` entries) — bounded memory with LRU eviction.
  - **`ttlcache.WithDisableTouchOnHit[string, any]()`** — **MANDATORY**: disables sliding TTL extension on read so hot keys always expire deterministically at their absolute TTL.
  - Background janitor started via `go c.Start()` in `ProvideCache` and gracefully stopped via Wire cleanup `func() { c.Stop() }`.
- **Stampede protection library:** `golang.org/x/sync/singleflight` (already in `api/go.mod`). Concurrent misses on the same cache key coalesce into a single DB query; error results are **never** cached.
- **Zero new infrastructure:** Runs in-process inside the Go API binary. Exposed behind a narrow `cache.Store` interface so a distributed Redis implementation can replace it without changing feature code.

```go
// Typed generic helper (preferred by all call sites to avoid unchecked type assertions):
func GetOrLoad[T any](
    ctx context.Context,
    store Store,
    key string,
    ttl time.Duration,
    loader func(context.Context) (T, error),
) (T, error)
```

> **Why no `Delete(key)` method?** Epoch-embedded keys are **immune to `singleflight` stale-write races**: if Request A starts loading `e1:...`, a concurrent write bumps `e1 → e2`, and Request A finishes later, it writes to `e1:...` while all subsequent reads ask for `e2:...`. Direct `Delete(key)` does not have that guarantee, so all invalidation goes exclusively through `Bump(...)`.

### 2.2 O(1) Bounded-Memory Lock-Free Striped Epoch Table
To prevent unbounded memory growth (and UUID-probing DoS) from per-entity namespaces (`NSPosting(id)`, `NSJobPostingOwner(id)`, etc.) while avoiding LRU epoch eviction ABA resets:
- Store epochs in a **fixed-size striped table**: `[16384]atomic.Uint64` (~128 KB fixed memory), initialized to `1` at startup.
- Index slot via `fnv64a(namespace) & (16384 - 1)`.
- `Epoch(ns)` performs a single lock-free `atomic.Uint64.Load()`.
- `Bump(ns...)` performs a single lock-free `atomic.Uint64.Add(1)` per unique slot.
- **Properties:** O(1) time, constant 128 KB RAM, zero mutexes, zero GC pressure, zero ABA resets. Rare hash collisions between two unrelated namespaces can only cause a harmless extra cache miss on write — **never** stale data.

#### Canonical Namespace Registry (`internal/pkg/cache/namespaces.go`)
| Namespace Helper | Scope | What Depends On It |
|---|---|---|
| `NSJobBoard()` | Global | `jobboard.List`, `jobboard.Get` (shared open posting body) |
| `NSJobBoardCandidate(candID)` | Per-candidate | `jobboard.Get` candidate `AlreadyApplied`/`ApplicationID` lookup (optional 15s cache or direct PK lookup) |
| `NSJobPostingOwner(recruiterID)` | Per-recruiter | `jobposting.List` |
| `NSPosting(postingID)` | Per-posting | `jobposting.Get`, `questionbank.List`, `evaluation.Weights`, `application.CapacityState` |
| `NSModeration()` | Admin-global | `moderation.List` |
| `NSRecruiterOverview(recruiterID)` | Per-recruiter | `recruiteroverview.Get` |
| `NSAdminOverview()` | Admin-global | `admin/overview.Get` |
| `NSEvalMetrics()` | Global static | `evaluation.Metrics`, `evaluation.Weights` |
| `NSRubricsGlobal()` | Global system | System rubrics (`rubric.List/Get`), `questionbank.List`, `evaluation.Weights`, `qbank2.Search/Get/Options`, `reusablebank.List` |
| `NSRubricsOwner(ownerID)` | Per-owner | Owner's private rubrics (`rubric.List/Get`), `questionbank.List`, `evaluation.Weights`, `qbank2.Search/Get/Options`, `reusablebank.List` |
| `NSApplicationsOwner(recruiterID)` | Per-recruiter | `application.CountPendingOwn` |
| `NSApplicationsPosting(postingID)` | Per-posting | `application.CapacityState` |
| `NSQBankOwner(ownerID)` | Per-recruiter | `qbank2.registry`, `Search`, `Fields`, `Options`, `ListOptionSets`, `ListLabels`, `ListFieldDefs`, `ListSavedFilters`, `GetPreferences`, `Get`, `reusablebank.List/ListTags/ListTopics` |
| `NSQBankPerf(ownerID)` | Per-recruiter | `qbank2.Performance` (isolated so candidate interview completions don't bust the recruiter's entire `qbank2` search/registry cache!) |
| `NSQBankGlobal()` | Global system | Admin system labels, system custom fields, system topics, classification frameworks, global entitlement defaults/plans (embedded in all `qbank2`/`reusablebank` keys so an admin taxonomy edit invalidates every recruiter in O(1)) |

### 2.3 Safety & Correctness Rules
1. **No Presigned URLs in Cache:**
   - `GET /job-postings/:id/document` (5m S3 presigned URL) — **DO NOT CACHE**.
   - `GET /applications/:id/interviewer` (short-lived 3D model grant) — **DO NOT CACHE**.
   - `GET /job-postings/:id/applications/:applicationId` (5m CV presigned URL + live `time.Now()` `CanDecide`) — **DO NOT CACHE**.
   - `GET /admin/job-postings/:id` (`moderation.Get` — mints 15m S3 presigned URL) — **DO NOT CACHE**.
2. **No Time-Sensitive State-Transition Reads in Cache:**
   - `GET /applications` & `GET /applications/:id` (candidate side) run read-time deadline expiry against `time.Now()` → **DO NOT CACHE**.
3. **No Write / LLM / S3 Upload Endpoints in Cache:**
   - `POST /job-postings/extract`, `POST /job-postings/documents`, `POST /admin/job-postings/:id/ai-review`, `POST /recruiter/question-bank/bulk-save/classify` — **DO NOT CACHE**.
4. **Cross-Candidate Isolation in `jobboard.Get`:**
   - Split `jobboard.Repository` into:
     - `GetOpenShared(ctx, id)` — returns the shared open posting + requirements + legacy S3 JD text with `AlreadyApplied: false, ApplicationID: nil`. Cached under `jb:detail:e{NSJobBoard}:{postingID}` (120s).
     - `GetCandidateApplicationID(ctx, candidateID, id)` — fast single-row index lookup on `applications(job_posting_id, candidate_id)`. Merged onto a **value copy** of the cached posting before returning, guaranteeing zero cross-candidate data leakage.
5. **Role Isolation in `rubric.List` / `rubric.Get`:**
   - Because `present()` exposes `CanManage`, `Locked`, and `ReferenceCount` differently for Admin vs Recruiter, cache keys MUST include `{role}:{userID}` (e.g. `rubric:list:{role}:{userID}:...` and `rubric:get:{role}:{userID}:{id}:...`).
6. **Value Immutability / No Pointer or Slice Aliasing:**
   - Cached structs/slices returned by `GetOrLoad` are treated as immutable; any endpoint that overlays dynamic fields (`jobboard.Get` overlaying `AlreadyApplied`/`ApplicationID`, `questionbank.List` overlaying `GenerationSize = s.bankSize(ctx)`) MUST copy the struct before mutating fields.
   - **In-place slice filter fix:** `QBank2Handler.AdminListLabels` (`qbank2_handler.go:332`) and `AdminListFieldDefs` (`qbank2_handler.go:428`) currently filter in-place with `system := items[:0]`. Replace with `make([]..., 0, len(items))` AND return shallow slice copies from cached slice getters so handlers can never mutate cached backing arrays.
7. **Context Cancellation & Panic Safety inside `singleflight`:**
   - Use `singleflight.DoChan` + `select { case <-ctx.Done(): return zero, ctx.Err(); case res := <-ch: ... }`, and run the loader with `context.WithoutCancel(ctx)` + bounded timeout (`15s`) so cancelling Request A never poisons concurrent waiter Request B.
   - **Panic recovery:** Inside the `DoChan` goroutine, `defer recover()` and convert any panic to an error (so a loader panic never escapes `singleflight`'s goroutine and bypasses Gin's `Recovery()` middleware).
   - Expose typed generic helper `cache.GetOrLoad[T any](...)` so call sites never do unchecked `any` type assertions.
8. **Post-Write Read-Your-Own-Writes Ordering:**
   - `cache.Bump(...)` MUST execute **after DB transaction commit AND before any post-write `read()`/`Get()`/`review()`** that constructs the mutation's HTTP response (e.g. `jobposting.Update/Submit/Resubmit`, `moderation.Approve/Reject`).
9. **Key Normalization & Deterministic Filter Hashing:**
   - Normalize `qbank2.Get` `ref` with `strings.ToLower(strings.TrimSpace(ref))` so `qb-42`/`QB-42` hit the same entry.
   - Canonicalize filter structs (`jobboard.ListFilter`, `jobposting.ListFilter`, `qbank2.SearchRequest`) via `encoding/json` + `sha256` (first 16 hex chars).
10. **Backwards-Compatible Wiring:**
    - Inject `cache.Store` via `SetCache(c cache.Store)` setters (nil-safe fallback to direct loader when unset in isolated unit tests), and register `ProvideCache` in `api/cmd/api/wire.go` + `wire_gen.go`.

---

## 3. Backend Cache Policy Table (What Is Cached, Key Shape, TTL)

### A. Job Posting Lifecycle
| Endpoint / Service Method | Cache Key Shape | TTL | Rationale |
|---|---|---|---|
| `jobboard.List` | `jb:list:e{NSJobBoard}:{filterHash}` | **60s** | Shared across all candidates; bumped on Approve/CloseIntake/ApproveCV/Expiry. |
| `jobboard.Get` (shared body only) | `jb:detail:e{NSJobBoard}:{postingID}` | **120s** | Shared posting + reqs + legacy S3 text; candidate `AlreadyApplied`/`ApplicationID` fetched separately & merged onto a copy. |
| `jobposting.List` | `jp:list:{recruiterID}:e{NSJobPostingOwner}:{filterHash}` | **60s** | Tenant-scoped list + counts. |
| `jobposting.Get` | `jp:detail:{recruiterID}:{postingID}:e{NSPosting}` | **60s** | Multi-table join + legacy S3 text. |
| `moderation.List` | `mod:list:e{NSModeration}:{filterHash}` | **30s** | Admin moderation queue. |
| `evaluation.Metrics` | `eval:metrics:e{NSEvalMetrics}` | **10m** | Static catalog hit on every weights/rubrics call. |
| `evaluation.Weights` | `eval:weights:{recruiterID}:{postingID}:e{NSPosting}:m{NSEvalMetrics}:rg{NSRubricsGlobal}:ro{NSRubricsOwner}` | **60s** | 3–4 queries including rubric coverage. |
| `rubric.List` | `rubric:list:{role}:{userID}:rg{NSRubricsGlobal}:ro{NSRubricsOwner}:{filterHash}` | **60s** | Includes role/user for `CanManage`/`Locked`/`ReferenceCount`; 60s TTL keeps admin lock counts fresh. |
| `rubric.Get` | `rubric:get:{role}:{userID}:{id}:rg{NSRubricsGlobal}:ro{NSRubricsOwner}` | **60s** | Single rubric + criteria. |
| `recruiteroverview.Get` | `ro:get:{recruiterID}:e{NSRecruiterOverview}:d{days}` | **45s** | 5 sequential aggregate SQL queries. |
| `admin/overview.Get` | `ao:get:e{NSAdminOverview}:d{days}` | **45s** | 6+ aggregate SQL queries (eventual consistency up to 45s for wallet/auth/practice-interview mutations). |
| `application.CountPendingOwn` | `app:pending:{recruiterID}:e{NSApplicationsOwner}` | **30s** | Polled every 60s by sidebar badge. |
| `application.CapacityState` | `app:cap:{recruiterID}:{postingID}:e{NSApplicationsPosting}:p{NSPosting}` | **30s** | Aggregate slot math. |

### B. Question Banks
| Endpoint / Service Method | Cache Key Shape | TTL | Rationale |
|---|---|---|---|
| `questionbank.List` | `qb:list:{recruiterID}:{postingID}:e{NSPosting}:rg{NSRubricsGlobal}:ro{NSRubricsOwner}` | **60s** | 4 queries (`Posting`, `ListBank`, `Coverage`, `DifficultyGaps`). `GenerationSize` overwritten from in-memory `bizsettings.Cached` on a copy for 0ms staleness. |
| `qbank2.registry()` (internal hot helper) | `qb2:reg:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}` | **120s** | Eliminates 4 DB queries from `Search`, `Fields`, `Options`, `Preferences`, `Patch`, `Create`. |
| `qbank2.Search` | `qb2:search:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}:rg{NSRubricsGlobal}:ro{NSRubricsOwner}:{reqHash}` | **60s** | Eliminates 7 DB queries per search/page/filter. |
| `qbank2.Fields` | `qb2:fields:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}` | **180s** | Eliminates 6 DB queries per workspace load. |
| `qbank2.Options` (outer method) | `qb2:opts:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}:rg{NSRubricsGlobal}:ro{NSRubricsOwner}:{key}:{filterHash}:{search}` | **60s** | Eliminates expensive recursive topic/label `GROUP BY` facets + redundant `listLabels`. |
| `qbank2.ListOptionSets` | `qb2:optsets:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}` | **120s** | Eliminates 7 DB queries (5 separate `GROUP BY` usage counts). |
| `qbank2.ListLabels` | `qb2:labels:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}:a{incArchived}` | **120s** | Eliminates correlated per-label count subqueries. |
| `qbank2.ListFieldDefs` | `qb2:fdefs:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}:a{incArchived}` | **180s** | Metadata list read on every detail/create/filter. |
| `qbank2.ListSavedFilters` | `qb2:sfilt:{ownerID}:o{NSQBankOwner}` | **180s** | Small per-owner list. |
| `qbank2.GetPreferences` | `qb2:prefs:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}` | **180s** | Eliminates 6+ DB queries. |
| `qbank2.Get` | `qb2:item:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}:rg{NSRubricsGlobal}:ro{NSRubricsOwner}:{normRef}` | **60s** | Detail drawer / page fetch (`normRef = strings.ToLower(strings.TrimSpace(ref))`). |
| `qbank2.Performance` | `qb2:perf:{ownerID}:p{NSQBankPerf}:o{NSQBankOwner}:{id}` | **120s** | Expensive 3-table join with `FILTER` aggregates; isolated namespace `NSQBankPerf`. |
| `reusablebank.List` | `rb:list:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}:rg{NSRubricsGlobal}:ro{NSRubricsOwner}:{filterHash}` | **60s** | Includes rubric namespaces because items project rubric state. |
| `reusablebank.ListTags` / `ListTopics` | `rb:{op}:{ownerID}:o{NSQBankOwner}:g{NSQBankGlobal}` | **120s–180s** | Eliminates 4-tier recursive taxonomy + counts query. |
| `reusablebank.AdminListTopics` / `AdminListFrameworks` | `rb:admin:{op}:g{NSQBankGlobal}` | **5m** | Admin taxonomy & frameworks. |
| `qbank2.Entitlements` (existing) | Per-user map (60s) + **fix missing invalidations** | **60s** | Wire invalidation from `PUT /admin/business-settings` and `PATCH /admin/users/:id/config`. |

---

## 4. Complete Backend Invalidation Matrix

**Ordering Rule:** Every write path calls `cache.Bump(...)` **after DB transaction commit AND before any post-write `read()`/`Get()`/`review()`**.

| Write Operation | Context Resolution Note | Namespaces Bumped |
|---|---|---|
| `jobposting.Create` | Has `recruiterID` | `NSJobPostingOwner(recruiter)`, `NSRecruiterOverview(recruiter)`, `NSAdminOverview()` |
| `jobposting.Update` | Has `recruiterID`, `id` | `NSJobPostingOwner(recruiter)`, `NSPosting(id)`, `NSModeration()` (before `s.read()`) |
| `jobposting.Submit` / `Resubmit` | Has `recruiterID`, `id` | `NSJobPostingOwner(recruiter)`, `NSPosting(id)`, `NSModeration()`, `NSAdminOverview()` (before `s.read()`) |
| `moderation.Approve` | Resolve `recruiterID` unconditionally (not gated on `s.notices != nil`) | `NSJobBoard()`, `NSModeration()`, `NSPosting(id)`, `NSJobPostingOwner(recruiter)`, `NSRecruiterOverview(recruiter)`, `NSAdminOverview()` (before `s.review()`) |
| `moderation.Reject` | Same as Approve | `NSModeration()`, `NSPosting(id)`, `NSJobPostingOwner(recruiter)`, `NSRecruiterOverview(recruiter)`, `NSAdminOverview()` (before `s.review()`) |
| `moderation.CommentQuestion` | Has `postingID` | `NSPosting(postingID)`, `NSModeration()` |
| `evaluation.ReplaceWeights` / `ResetWeights` | Has `recruiterID`, `postingID` | `NSPosting(postingID)`, `NSJobPostingOwner(recruiter)`, `NSModeration()` |
| `questionbank.Generate/GenerateWithCount/Add/WriteQuestion/Update/ApplyRubric` | Has `recruiterID`, `postingID` | `NSPosting(postingID)`, `NSJobPostingOwner(recruiter)`, `NSModeration()`, `NSRubricsOwner(recruiter)` |
| `questionbank.Import` / `questionbank.Delete` | Has `recruiterID`, `postingID` | Same as above + `NSQBankOwner(recruiter)` (updates `import_count` / `postings_using`) |
| `application.Apply` | Resolve `recruiterID` from posting lookup (or `NoticeContexts`) | `NSJobBoardCandidate(cand)`, `NSApplicationsOwner(recruiter)`, `NSApplicationsPosting(postingID)`, `NSRecruiterOverview(recruiter)`, `NSAdminOverview()` |
| `application.FundCapacity` | Has `recruiterID`, `postingID` (`interview_slot IS NOT NULL` publishes to Job Board!) | **`NSJobBoard()`**, `NSApplicationsPosting(postingID)`, `NSPosting(postingID)`, `NSJobPostingOwner(recruiter)`, `NSRecruiterOverview(recruiter)` |
| `application.ApproveCV` | Has `recruiterID`, `postingID` | `NSApplicationsOwner(recruiter)`, `NSApplicationsPosting(postingID)`, `NSRecruiterOverview(recruiter)`, `NSAdminOverview()`, `NSPosting(postingID)`, `NSJobPostingOwner(recruiter)`, `NSJobBoard()`, `NSModeration()` |
| `application.RejectCV` | Has `recruiterID`, `postingID` | `NSApplicationsOwner(recruiter)`, `NSApplicationsPosting(postingID)`, `NSRecruiterOverview(recruiter)`, `NSAdminOverview()` |
| `application.CloseIntake` | Has `recruiterID`, `postingID` | `NSJobBoard()`, `NSPosting(postingID)`, `NSJobPostingOwner(recruiter)`, `NSApplicationsOwner(recruiter)`, `NSApplicationsPosting(postingID)`, `NSRecruiterOverview(recruiter)`, `NSAdminOverview()`, `NSModeration()` |
| `application.Decide` | Has `recruiterID`, `postingID` | `NSApplicationsOwner(recruiter)`, `NSApplicationsPosting(postingID)`, `NSPosting(postingID)`, `NSJobPostingOwner(recruiter)`, `NSRecruiterOverview(recruiter)`, `NSAdminOverview()` |
| `application.ExpiryRunner` (`Expire`) | Resolve `(recruiterID, postingID)` via `NoticeContexts(ctx, expiredIDs)` unconditionally | For each affected `(recruiterID, postingID)`: `NSApplicationsOwner`, `NSApplicationsPosting`, `NSPosting`, `NSJobPostingOwner`, `NSRecruiterOverview`, `NSAdminOverview()`, `NSJobBoard()` |
| `interview.Create` (recruitment, `created == true`) | Has `postingID` (resolves `recruiterID`) | `NSApplicationsPosting(postingID)`, `NSRecruiterOverview(recruiter)`, `NSAdminOverview()` |
| `application.NotifyInterviewed` (interview end/abandon/timeout) | Resolve `(recruiterID, postingID)` for application | `NSApplicationsPosting(postingID)`, `NSApplicationsOwner(recruiter)`, `NSRecruiterOverview(recruiter)`, `NSAdminOverview()`, `NSQBankPerf(recruiter)` |
| `interview.Evaluator.Evaluate` (grading complete) | If recruitment interview with `postingID`/`recruiterID` | `NSRecruiterOverview(recruiter)`, `NSAdminOverview()`, `NSQBankPerf(recruiter)` |
| `rubric.Create/Update/Delete/Copy` | Has `ownerID`, `isAdmin` | If admin/system: `NSRubricsGlobal()`. Else: `NSRubricsOwner(owner)` + `NSQBankOwner(owner)` |
| `reusablebank.Create/Update/Delete/BulkSaveConfirm/CreateTopic/RenameTopic/DeleteTopic` | Has `ownerID` | `NSQBankOwner(owner)`, `NSRubricsOwner(owner)` (on Create/Update/Delete/BulkSave) |
| `qbank2.Patch/BulkArchive/BulkRestore/BulkEdit/RestoreVariant/Revert/AddLink/RemoveLink/*Option/SetPinned/SetPrefs/*SavedFilter/PurchaseCapacity/*LimitRequest` | Has `ownerID` | `NSQBankOwner(owner)` (+ `NSRubricsOwner(owner)` on Patch/BulkArchive/BulkRestore/Revert) |
| `qbank2.CreateLabel/UpdateLabel/DeleteLabel`, `CreateFieldDefinition/UpdateFieldDefinition/DeleteFieldDefinition` (shared Admin + Recruiter!) | Branch on `role == "admin"` | If `admin`: `NSQBankGlobal()`. Else: `NSQBankOwner(owner)` |
| `reusablebank.Admin*Topic`, `Admin*Framework`, `AdminSetDefault`, `AdminSetPlan`, `AdminSetOverride`, `AdminClearOverride`, `AdminDecideLimitRequest` | Global or `targetUser` | `NSQBankGlobal()` (+ `NSQBankOwner(targetUser)` if user-specific) + `Ents.Invalidate(...)` |
| `admin.businesssettings.Save` | Global | `NSQBankGlobal()` + **`qbank2.Entitlements.Invalidate(uuid.Nil)`** |
| `admin.accounts.UpdateConfig` | `targetUser` | `NSQBankOwner(targetUser)`, `NSJobPostingOwner(targetUser)` + **`qbank2.Entitlements.Invalidate(targetUser)`** |
| `admin.accounts` lock/unlock (status change) | Job board filters out locked recruiters | **`NSJobBoard()`**, `NSAdminOverview()` |

---

## 5. Frontend Caching & Invalidation Plan (`frontend/` — TanStack Query v5)

### 5.1 Canonical `staleTime` Tiers
| Tier | `staleTime` | Targets |
|---|---|---|
| **Static Reference** | `10 * 60_000` (10 min) | `evaluationKeys.metrics`, `jobPostingKeys.voices`, `reusableBankKeys.frameworks` |
| **Low-Churn Metadata** | `5 * 60_000` (5 min) | `qbankKeys.optionSets`, `qbankKeys.prefs`, `qbankKeys.fields`, `qbankKeys.customFields`, `qbankKeys.labels`, `reusableBankKeys.topics`, `rubricKeys.active` |
| **Posting Tab Shared** | `15_000` (15s) + `refetchOnWindowFocus: true` on `job-posting-detail` & `capacity-panel` | `jobPostingKeys.detail`, `questionBankKeys.detail`, `capacityKeys.detail`, `evaluationKeys.weights` (matched in `PostingNavigation.prefetchQuery`!) |
| **Operational Lists & Details** | `30_000` – `60_000` (30–60s) | `jobPostingKeys.list`, `jobBoardKeys`, `qbankKeys.search/detail/performance`, `moderationKeys`, `dashboardKeys` |
| **Immutable Artifacts** | `Infinity` for `transcript`; dynamic `(q) => (q.state.data?.scoring ? Infinity : 0)` for `report` (`gcTime: 10 * 60_000`) | Completed interview `applicationKeys.report` (only once `scoring` is present!) and `applicationKeys.transcript` |
| **Live / Presigned (Never Cache)** | `0` (`gcTime: 0`) | `avatarKeys.detail`, `companyInterviewerKey`, `applicationKeys.recording`, `jobPostingKeys.document` (timer-refreshed) |

### 5.2 Fixes for All 13 Audited Frontend Gaps
1. **Recruiter Dashboard invalidation**: Add `invalidateQueries({ queryKey: dashboardKeys.all(user.id) })` to `createPosting`, `updatePosting`, `submitPosting`, `resubmitPosting`, `fundCapacity`, `closeIntake`, `approveApplicationCv`, `rejectApplicationCv`, `decideApplication`.
2. **Scoped Bi-Directional Question Bank Sync (`qbankKeys` ↔ `reusableBankKeys`)**:
   - Create `invalidateQuestionBankCaches(queryClient, userId, scope: "items" | "metadata" | "all", opts?: { questionId?: string })` in `features/recruiter/question-bank-v2/api/invalidate.ts`:
     - `"items"`: invalidates `qbankKeys.search` prefix (which includes `qbankKeys.sharedByRubric`), `qbankKeys.options` prefix, `qbankKeys.optionSets(uid)`, `qbankKeys.labels(uid)`, `qbankKeys.entitlements(uid)`, `reusableBankKeys.list` prefix, `reusableBankKeys.tags(uid)`, `reusableBankKeys.topics(uid)` (plus `qbankKeys.events(uid, opts.questionId)` & `qbankKeys.versions(uid, opts.questionId)` when `opts?.questionId` is provided) — **does NOT refetch static `reusableBankKeys.frameworks`, `qbankKeys.prefs`, `qbankKeys.customFields`, or `qbankKeys.performance`**.
     - `"metadata"`: invalidates `"items"` + `qbankKeys.fields(uid)`, `qbankKeys.customFields(uid)`, `qbankKeys.prefs(uid)`, `qbankKeys.detail` prefix.
     - `"all"`: invalidates `qbankKeys.all(uid)` + `reusableBankKeys.list/tags/topics` (still preserving static `frameworks`).
   - Wire into `confirmBulkSave`, `importFromBank`, `question-editor-dialog`, `reusable-bank-library`, `question-bank-workspace`, `question-detail` (passing `{ questionId: item.id }`), `archive-dialog`, `use-restore`, `restore-conflict-dialog`, `create-question`, `buy-capacity`, `topics-manager`, `label-picker`, `options-manager`, `bank-settings`.
3. **Fix `rubricKeys.all` leaf collision & misplaced `shared` query**:
   - Add `rubricKeys.active(uid)` and `rubricKeys.detail(uid, id)` leaf keys; stop using `rubricKeys.all(uid)` as a leaf query key in `create-question.tsx`, `question-detail.tsx`, `grading-bank.tsx`, and `reusable-bank-library.tsx`.
   - Move `scoring-section.tsx`'s `shared` count query to `qbankKeys.sharedByRubric(uid, rubricId)` keyed as `[...qbankKeys.all(uid), "search", "shared-by-rubric", rubricId]` so `"items"` invalidations refresh it automatically.
4. **`capacity-panel.tsx` (`fundCapacity`)**: Also invalidate `jobPostingKeys.lists(uid)`, `dashboardKeys.all(uid)`, `applicationKeys.postingOptions(uid)`.
5. **`posting-review.tsx` (`approve`/`reject`)**: Also invalidate `["admin", "overview"]`.
6. **`cv-apply-form.tsx`**: Also invalidate `jobBoardKeys.lists(uid)`.
7. **`history-tabs.tsx` (`addLink`/`removeLink`)**: Also invalidate `qbankKeys.events(uid, item.id)` and `qbankKeys.links(uid, targetId)`.
8. **Unblock `PostingNavigation` prefetches**: Set matching `staleTime: 15_000` on BOTH `PostingNavigation.prefetchQuery` AND `job-posting-detail.tsx`, `question-bank.tsx`, `capacity-panel.tsx`, `evaluation-criteria.tsx` (replacing `refetchOnMount: "always"`), plus `refetchOnWindowFocus: true` on `job-posting-detail.tsx` & `capacity-panel.tsx`.
9. **Add `placeholderData: keepPreviousData`** to `moderation-queue.tsx`, `reusable-bank-library.tsx`, `import-from-bank-dialog.tsx`.
10. **Deduplicate static catalog keys**: Unify `/evaluation-metrics` onto `evaluationKeys.metrics(uid)` (`staleTime: 10 * 60_000`) across `evaluation`, `reusable-bank-library`, and `scoring-guide-editor`.
11. **Centralize Admin Question Bank & Taxonomy key factories** in `features/admin/question-bank/api/keys.ts`.

---

## 6. Verification & Benchmark Plan
1. **Backend unit tests** (`internal/pkg/cache/cache_test.go` + feature service tests):
   - Hit/miss ratio, absolute (non-sliding) TTL expiration, bounded capacity eviction, `singleflight` coalescing under 50 concurrent goroutines, context cancellation isolation, lock-free striped epoch O(1) invalidation, `jobboard.Get` cross-candidate isolation test, and cross-domain invalidation tests for Job Posting lifecycle + Question Banks.
2. **Frontend unit tests**:
   - Existing Vitest suites pass + new unit tests verifying `invalidateQuestionBankCaches`, `dashboardKeys` invalidation, and `rubricKeys` leaf separation.
3. **Full verification**: `go vet ./...`, `go test ./...`, `go build ./...`, `tsc --noEmit`, `bun run test`.
