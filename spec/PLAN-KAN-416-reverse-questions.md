# KAN-416 Reverse questions with RAG · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A short reverse-question phase at the end of an interview, answered in recruitment from the Recruiter's own approved documents through hybrid RAG with a refusal gate, never graded.

**Architecture:** A new `knowledge` feature owns documents, ingestion (job), passages, hybrid retrieval (pgvector + PostgreSQL full-text, RRF) and the answer pipeline with its gates. The interview feature adds the reverse phase (domain rules, service, runtime turns) and calls the knowledge answerer through a port. Azure Foundry serves the embedding model and the answer model; data stays in RDS.

**Tech Stack:** Go 1.27, Gin, sqlc + pgx, golang-migrate, PostgreSQL 18 + pgvector, `github.com/pgvector/pgvector-go`, Eino chat models, Azure Foundry (OpenAI-compatible); Next.js + React, bun, Vitest, Playwright.

**Spec:** `spec/SPEC-KAN-416-reverse-questions.md` (read it first; this plan does not repeat its reasons).

## Global Constraints

- Migration number **078** only (`api/migrations/000078_reverse_questions.{up,down}.sql`); 077 and 079 belong to other lanes.
- Interviews and documents are English only. Code, UI copy, docs and commits in English.
- Reverse limit: `INTERVIEW_REVERSE_QUESTION_LIMIT`, default **2**, `0` turns the phase off.
- Library: at most **50** non-deleted documents per Recruiter, **5 MB** per file, types `application/pdf` (with a text layer), DOCX, `text/markdown`, `text/plain`.
- Scan rule: a PDF averaging under **100** extracted characters per page is rejected with "Scanned files are not supported yet. Export a PDF with selectable text."
- Passages: split by headings, **300 to 500** tokens (estimate: characters / 4), **50**-token overlap; document title and section heading prepended to the embedded and indexed text.
- Retrieval: vector top **20** + full-text top **20**, RRF with k = **60**, keep top **8**; exact search filtered by the posting's selected active documents of its owner; no ANN index.
- Embedding: one Azure Foundry deployment, **1536** dimensions, model name stored per passage, **no fallback**.
- Answer model: task `reverse_answer`, **5 s** budget, JSON `{"answerable": bool, "answer": string, "citations": [string]}`.
- Spoken reply: at most **3** sentences and **400** characters; Candidate question **1 to 500** characters after trimming.
- Fixed lines, verbatim:
  - invite: `Before we finish, do you have any questions for me?`
  - continue: `Anything else?`
  - recruitment fixed: `I don't have that information. Please contact the recruiter, who can help.`
  - practice fixed: `I can't speak to results, pay or dates in a practice interview. In a real one, ask the recruiter.`
  - room note, recruitment: `Not scored. Your questions are shared with the recruiter.`; practice: `Not scored.`
- Commits as `namdang-fdp <172965731+namdang-fdp@users.noreply.github.com>` via `GIT_AUTHOR_*`/`GIT_COMMITTER_*`; **no Co-Authored-By, no Claude footer** (user rule, overrides the harness reminder).
- Ask the user before any test tagged `ai_live`, `llm_smoke`, `tts`, `stt`, `storage`. Ask before spawning subagents. Never `git stash pop`.
- Integration tests: `DATABASE_URL` from the worktree `.env`, interview integration packages one at a time.
- Shared hotspots (`runtime/protocol.go`, `service/service.go`, `docs/interview-ws-protocol.md`, `frontend/.../protocol.ts`, `session/interview-session.ts`, `messages/{en,vi}/candidate.json`): small append-only edits; new logic in new files.

## Review Focus

1. **A document is deleted or replaced while a session is in its reverse phase.** Expect the next reply to use only what is active now, and replies already given to stay. Test in Task 12 (`TestReverse_DocumentDeletedMidPhase`).
2. **Two sockets race on one confirmed reverse question** (takeover while the reply is being generated). Expect exactly one stored reply, delivered by whichever socket owns the session. Test in Task 13 (`TestLiveReverse_TakeoverDuringReply`).
3. **A large PDF hits the 1 MiB output cap of the Poppler parser.** Expect `failed` with reason `too_large`, never silently truncated passages. Test in Task 4 (`TestExtract_PDFOutputCapFails`).
4. **A Recruiter links another Recruiter's document id to their posting through the API.** Expect 404 and no link. Test in Task 9 (`TestPostingDocuments_ForeignDocumentIsNotFound`).
5. **A legitimate reply with numbers** ("The backend team has 6 engineers") must pass, while money and date commitments ("$2,000", "you can start on Monday") must not. Test in Task 8 (`TestCommitmentCheck_NumbersVersusCommitments`).

---

### Task 0: Preflight (no code)

Settles the spec's open questions before any migration is written.

- [x] **Step 1:** pgvector on RDS: done 2026-12-13. `rolecue-prod` is PostgreSQL 18.7 (stopped, not woken);
  RDS for PostgreSQL 18 includes pgvector 0.8.1. When prod is next awake, the deploy's migration run proves it.
- [x] **Step 2:** Embedding deployment: done 2026-12-13. Deployment `text-embedding-3-small` (model version 1,
  GlobalStandard, 500k TPM, 3000 RPM, retires 2028-02-09) on the same Foundry resource as
  `AZURE_FOUNDRY_ENDPOINT`. A live call returned 1536 dimensions (6 prompt tokens). Its URL is the resource host,
  not the project path: `https://<host>/openai/v1/embeddings` works, `https://<host>/api/projects/<p>/openai/v1/embeddings` answers 404.
- [ ] **Step 3:** Read `api/internal/pkg/llmbudget/llmbudget.go` and its callers (`grep -rn "llmbudget" api/internal`). Write down in the PR notes whether Recruiters have a guard today. Decision already taken here: the test box consumes the caller's daily guard when one is wired for Recruiters; ingestion consumes none (it is cost-logged only).
- [ ] **Step 4:** Pick the pgvector image: `pgvector/pgvector:0.8.1-pg18` pinned by digest (`docker pull` then `docker inspect --format '{{index .RepoDigests 0}}'`). Record the digest.

### Task 1: pgvector everywhere and migration 078

**Files:**
- Modify: `.docker/compose.local.yaml`, `.docker/compose.deploy.yaml`, `pipelines/local-dev/compose.infra.yaml`, `.github/workflows/ci.yml` (both service images), `~/.cache/kan416-dev/start.sh` (lane DB image; not committed)
- Create: `api/migrations/000078_reverse_questions.up.sql`, `api/migrations/000078_reverse_questions.down.sql`
- Modify: `api/sqlc.yaml` (new `knowledge` package block; `vector` override to `github.com/pgvector/pgvector-go.Vector`), `api/go.mod`
- Test: `api/internal/features/knowledge/tests/migration_integration_test.go`

**Interfaces:**
- Produces: tables `recruiter_documents`, `recruiter_document_passages`, `job_posting_documents`, `interview_reverse_exchanges`; column `interviews.reverse_invited_at`; extension `vector`. Columns exactly as the spec's Data table. Constraints: `status IN ('processing','review','active','failed')`; `reply_source IN ('grounded','general','fixed')`; `fixed_reason IN ('redirect','low_relevance','not_answerable','invalid_output','provider_error','budget')` or NULL; `(reply IS NULL) = (replied_at IS NULL)`; `char_length(question) BETWEEN 1 AND 500`; `seq >= 1`; passage `search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(section_title,'') || ' ' || content)) STORED` with a GIN index; index on `recruiter_document_passages(document_id, ordinal)`; index on `recruiter_documents(recruiter_id) WHERE deleted_at IS NULL` (add `deleted_at timestamptz` for the 50 count). Down migration drops all of it and the column; it does **not** drop the extension.

- [ ] **Step 1: Write the failing test** `TestMigration078_Schema`: with the migrated test DB, assert `SELECT extname FROM pg_extension WHERE extname='vector'` returns one row; insert a document, a passage with a 1536-dim vector and a link; assert a passage insert with status-invalid document is rejected by the CHECK; assert an exchange with `reply` set and `replied_at` NULL is rejected.
- [ ] **Step 2: Run** `go test -tags=integration -count=1 ./internal/features/knowledge/tests/ -run TestMigration078` → FAIL (relation does not exist).
- [ ] **Step 3:** Switch the four images to the pinned pgvector image; write both migration files; add the sqlc block and override; `go get github.com/pgvector/pgvector-go@latest`.
- [ ] **Step 4:** Recreate the lane DB with the new image, `make -C api migrate`, run the test → PASS. Run `make -C api migrate-down` then `migrate` again to prove the down file.
- [ ] **Step 5: Commit** `feat(db): pgvector and migration 078 for reverse questions`.

### Task 2: Azure embedding adapter

**Files:**
- Modify: `api/internal/config/ai.go` (add `Embedding EmbeddingConfig` to `AIConfig`: `Model string`, `Dimensions int` default 1536, `Timeout time.Duration` default 10s, `BatchSize int` default 64; env `AI_EMBEDDING_MODEL`, `AI_EMBEDDING_TIMEOUT`, `AI_EMBEDDING_BATCH_SIZE`; feature off when the model or `AZURE_FOUNDRY_ENDPOINT` is empty)
- Create: `api/internal/pkg/ai/embedding.go`
- Test: `api/internal/pkg/ai/embedding_test.go`

**Interfaces:**
- Produces: `type Embedder interface { Embed(ctx context.Context, texts []string) ([][]float32, error); Model() string }` and `func NewAzureEmbedder(cfg config.AIConfig, client *http.Client) (*AzureEmbedder, error)`. POSTs `{"model": <deployment>, "input": [...], "dimensions": 1536}` to `https://<host of AZURE_FOUNDRY_ENDPOINT>/openai/v1/embeddings` (scheme and host only: the configured endpoint is the project path `/api/projects/<p>/openai/v1/responses`, which serves chat but answers 404 for embeddings) with header `api-key`; default `AI_EMBEDDING_MODEL=text-embedding-3-small`; splits into batches of `BatchSize`; records one usage call per HTTP request with task `embedding`, meter `aiusage.InputTokens` from `usage.prompt_tokens`. Errors are classified with `llmerr` (429 → rate limited, no retry inside).

- [ ] **Step 1: Write the failing tests** against `httptest.Server`: `TestAzureEmbedder_UsesResourceHost` (endpoint `https://h/api/projects/p/openai/v1/responses` → request path `/openai/v1/embeddings` on host `h`), `TestAzureEmbedder_Batches` (130 texts, batch 64 → 3 requests, 130 vectors in input order), `TestAzureEmbedder_RejectsWrongDimension` (server returns 3-dim vectors → error), `TestAzureEmbedder_RecordsUsage` (recorder fake sees task `embedding`, 42 input tokens), `TestAzureEmbedder_KeyNeverInError` (401 body echoes the key → error string does not contain it).
- [ ] **Step 2: Run** `go test ./internal/pkg/ai -run TestAzureEmbedder` → FAIL.
- [ ] **Step 3:** Implement config and adapter.
- [ ] **Step 4: Run** → PASS; `go test ./internal/config` still green.
- [ ] **Step 5: Commit** `feat(ai): Azure Foundry embedding adapter`.

### Task 3: Knowledge domain (pure rules)

**Files:**
- Create: `api/internal/features/knowledge/domain/document.go`, `split.go`, `gates.go`, `fuse.go`
- Test: `api/internal/features/knowledge/domain/split_test.go`, `gates_test.go`, `fuse_test.go`

**Interfaces:**
- Produces:
  - `type Status string` with `StatusProcessing`, `StatusReview`, `StatusActive`, `StatusFailed`; `type Document struct { ID, RecruiterID uuid.UUID; Title, FileName, MimeType string; SizeBytes int64; ObjectKey string; Status Status; FailureReason string; ReplacesID *uuid.UUID; PassageCount int; CreatedAt, UpdatedAt time.Time }`; consts `MaxDocuments = 50`, `MaxBytes int64 = 5 << 20`, failure reasons `ReasonScanned = "scanned"`, `ReasonEmpty = "empty"`, `ReasonTooLarge = "too_large"`, `ReasonUnsupported = "unsupported"`, `ReasonProvider = "provider_error"`.
  - `type PassageDraft struct { Ordinal int; SectionTitle, Content, EmbedText string }`; `func Split(title, text string) []PassageDraft`; `func LooksScanned(text string, pages int) bool`.
  - `type Hit struct { PassageID, DocumentID uuid.UUID; DocumentTitle, SectionTitle, Content string; Similarity float64 }` (Similarity is cosine, 0 for a full-text-only hit); `func Fuse(vector, text []Hit, k, limit int) []Hit` (RRF; ties by vector rank then passage id).
  - `func Redirects(text string) bool`; `func CommitmentFree(text string) bool`; `type Reply struct { Answerable bool; Answer string; Citations []uuid.UUID }`; `func Grounded(r Reply, given map[uuid.UUID]bool) bool` (spec's code style snippet, plus `CommitmentFree`); `func Short(text string) bool` (≤3 sentences, ≤400 chars); consts `FixedRecruitment`, `FixedPractice` with the Global Constraints copy.

- [ ] **Step 1: Write the failing tests.**
  - `TestSplit_ByHeadings`: markdown with `# A` (200 words), `## B` (900 words) → passage 1 section `A`; section `B` split into passages each ≤ 2000 chars, consecutive passages share ≥ 150 chars; every `EmbedText` starts with `"<title> — <section>\n"`.
  - `TestSplit_NoHeadings`: plain text of 3000 words → several passages, section `""`, ordinals 1..n.
  - `TestLooksScanned`: (`"ab"`, 3 pages) → true; 400 chars over 2 pages → false.
  - `TestRedirects` table, true for: "Did I pass?", "What's the salary for this role?", "Will I get an offer?", "When do I start?", "When will I hear back?", "Am I your top pick?", "What are the next steps for me?", "How much do you pay?", "Can you confirm I'm moving on?"; false for: "What does the team work on?", "How do you do code review?", "What's the on-call schedule like for the team?" (team schedule is allowed; the rule targets the Candidate's own process).
  - `TestCommitmentCheck_NumbersVersusCommitments`: true for "The backend team has 6 engineers."; false for "The salary is $2,000.", "You can start on Monday.", "You will get an offer.", "You passed."
  - `TestGrounded`: false when not answerable, no citations, a citation outside `given`, 4 sentences, 401 chars, or a commitment; true for a 2-sentence cited answer.
  - `TestFuse`: vector [a,b,c], text [c,d] → order [c, a, b, d] with k=60; limit 2 → [c, a].
- [ ] **Step 2: Run** `go test ./internal/features/knowledge/domain/` → FAIL.
- [ ] **Step 3:** Implement. `Redirects` and `CommitmentFree` are regexp sets on lower-cased text; keep the phrase lists as named package vars so Task 10 can extend them.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(knowledge): document rules, splitter, fusion and answer gates`.

### Task 4: Text extraction

**Files:**
- Create: `api/internal/features/knowledge/extract/extract.go`, `docx.go`
- Test: `api/internal/features/knowledge/extract/extract_test.go`, fixtures in `api/internal/features/knowledge/extract/testdata/` (`handbook.pdf` with text, `scan.pdf` image-only, `faq.docx`, `notes.md`)

**Interfaces:**
- Consumes: `roleprofile/service.PDFParser` (Poppler) as is; add a page count via `pdfinfo` in the same style if `Parse` does not give one (one subprocess, same timeout and output cap).
- Produces: `type Extracted struct { Text string; Pages int }`; `type Extractor struct{ pdf PDFParser }`; `func (e Extractor) Extract(ctx context.Context, mimeType string, data []byte) (Extracted, error)`; returned errors carry a `domain.Reason*` via `type ExtractError struct{ Reason string }`.

- [ ] **Step 1: Write the failing tests:** `TestExtract_PDF` (text contains a known heading), `TestExtract_ScanIsRejected` (`ReasonScanned`), `TestExtract_DOCX` (paragraphs in order, headings kept as `# ` lines from `Heading1`/`Heading2` styles), `TestExtract_Markdown`, `TestExtract_Unsupported` (`image/png` → `ReasonUnsupported`), `TestExtract_PDFOutputCapFails` (fake parser reports overflow → `ReasonTooLarge`, no partial text).
- [ ] **Step 2: Run** `go test ./internal/features/knowledge/extract/` → FAIL.
- [ ] **Step 3:** Implement; DOCX with `archive/zip` + `encoding/xml` over `word/document.xml` (no new dependency). Make the Poppler overflow visible as an error instead of truncating (small change in `roleprofile/service/pdf.go` behind an exported `ErrOutputTooLarge`, with its own test there).
- [ ] **Step 4: Run** → PASS, and `go test ./internal/features/roleprofile/...` green.
- [ ] **Step 5: Commit** `feat(knowledge): extract text from PDF, DOCX, Markdown and text`.

### Task 5: Documents repository and service

**Files:**
- Create: `api/internal/features/knowledge/repository/query/knowledge.sql` (+ sqlc output), `repository/repository.go`, `service/documents.go`
- Test: `api/internal/features/knowledge/service/documents_test.go` (fakes), `api/internal/features/knowledge/tests/documents_integration_test.go`

**Interfaces:**
- Consumes: `storage.Store`, Task 3 domain.
- Produces: `type Service struct`; `func NewService(repo Repository, store storage.Store, now func() time.Time) *Service`;
  `Upload(ctx, recruiterID uuid.UUID, role, title, fileName, mimeType string, data []byte, replaces *uuid.UUID) (domain.Document, error)`;
  `List(ctx, recruiterID uuid.UUID, role string) ([]domain.Document, error)`;
  `Passages(ctx, recruiterID uuid.UUID, role string, id uuid.UUID) ([]domain.Passage, error)` (`type Passage struct { ID uuid.UUID; Ordinal int; SectionTitle, Content string }`);
  `Approve(ctx, recruiterID, role, id) (domain.Document, error)` (review → active; when it replaces another document, the old one is soft-deleted and its posting links move to the new id in the same transaction);
  `Retry(ctx, recruiterID, role, id) (domain.Document, error)` (failed with `provider_error` → processing);
  `Delete(ctx, recruiterID, role, id) error` (soft delete, passages deleted, links removed, object deleted after commit).
  Errors: `apperror.CodeForbidden` for non-recruiters, new codes `KNOWLEDGE_DOCUMENT_NOT_FOUND`, `KNOWLEDGE_LIMIT_REACHED` (51st), `KNOWLEDGE_FILE_TOO_LARGE`, `KNOWLEDGE_UNSUPPORTED_TYPE`, `KNOWLEDGE_INVALID_STATE` (approve outside `review`).

- [ ] **Step 1: Write the failing tests:** unit — upload over 5 MB, wrong type, 51st document, approve from `processing`; integration — upload stores the object and a `processing` row; `List` never shows another Recruiter's documents; approve of a replacement moves links and hides the old one; delete removes passages and links.
- [ ] **Step 2: Run** unit then `go test -tags=integration -count=1 ./internal/features/knowledge/tests/ -run Documents` → FAIL.
- [ ] **Step 3:** Implement queries and service.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(knowledge): Recruiter document library`.

### Task 6: Ingestion job

**Files:**
- Create: `api/internal/features/knowledge/service/ingest.go`
- Modify: `api/internal/config/jobs.go` (`KnowledgeIngest JobSetting`, default enabled, interval 15s), `api/internal/provider/jobs.go` (register `jobKnowledgeIngest`, enabled only when embedding is configured)
- Test: `api/internal/features/knowledge/service/ingest_test.go`, `api/internal/features/knowledge/tests/ingest_integration_test.go`

**Interfaces:**
- Consumes: `Extractor` (Task 4), `ai.Embedder` (Task 2), `domain.Split`.
- Produces: `func (s *Service) Ingest(ctx context.Context, now time.Time) (int, error)` — claims up to 5 `processing` documents with `FOR UPDATE SKIP LOCKED`, downloads, extracts, splits, embeds, writes passages (with `embedding_model`) and sets `review`, or `failed` with the reason. A document stuck in `processing` for more than 10 minutes is claimed again.

- [ ] **Step 1: Write the failing tests:** fake embedder; a markdown document → `review` with N passages and vectors of 1536; scan → `failed/scanned`; embedder error → `failed/provider_error` and `Retry` brings it back; two concurrent `Ingest` calls process each document once (integration).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implement and register the job.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(knowledge): background ingestion of Recruiter documents`.

### Task 7: Posting selection and hybrid retrieval

**Files:**
- Modify: `knowledge.sql` (+ sqlc), create `api/internal/features/knowledge/service/retrieve.go`
- Test: `api/internal/features/knowledge/tests/retrieve_integration_test.go`

**Interfaces:**
- Produces:
  `SetPostingDocuments(ctx, recruiterID uuid.UUID, role string, postingID uuid.UUID, ids []uuid.UUID) ([]domain.Document, error)` (owner's own `active` documents only, else `KNOWLEDGE_DOCUMENT_NOT_FOUND`; replaces the whole set);
  `PostingDocuments(ctx, recruiterID, role, postingID) ([]domain.Document, error)`;
  `HasPostingDocuments(ctx context.Context, postingID uuid.UUID) (bool, error)` (system read, no role);
  `type Reranker interface { Rerank(ctx context.Context, question string, hits []domain.Hit) ([]domain.Hit, error) }`, `type KeepOrder struct{}`;
  `func (s *Service) Search(ctx context.Context, postingID uuid.UUID, question string, vector []float32) ([]domain.Hit, error)` — vector query `ORDER BY embedding <=> $v LIMIT 20` and full-text query `ts_rank_cd(search_tsv, websearch_to_tsquery('english', $q)) LIMIT 20`, both joined through `job_posting_documents` to `active`, non-deleted documents of the posting's owner; then `domain.Fuse(…, 60, 8)` and the reranker.

- [ ] **Step 1: Write the failing tests** with hand-made vectors (unit vectors along chosen axes): the passage nearest the query vector ranks first; a passage that only matches the word "PTO" appears through full-text; passages of an unselected document, a `review` document, a deleted document and another Recruiter's document never appear; at most 8 hits.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(knowledge): posting documents and hybrid retrieval`.

### Task 8: Answer pipeline and `reverse_answer` task

**Files:**
- Modify: `api/internal/config/ai.go` (`TaskReverseAnswer Task = "reverse_answer"` appended to `AITasks`, `ReverseAnswer TaskRoute` with env prefix `AI_REVERSE_ANSWER`, default timeout 5s), `api/internal/pkg/ai/tasks.go` (adapter returning the JSON reply), `api/docs/ai-routing.md` (one table row and a paragraph)
- Create: `api/internal/features/knowledge/service/answer.go`
- Test: `api/internal/features/knowledge/service/answer_test.go`, `api/internal/pkg/ai/reverse_answer_test.go`

**Interfaces:**
- Consumes: `Search` (Task 7), `ai.Embedder`, domain gates.
- Produces:
  `type AnswerModel interface { Answer(ctx context.Context, in ModelInput) (domain.Reply, error) }` with `type ModelInput struct { Question string; RoleTitle string; Passages []domain.Hit }` (no passages = practice general mode);
  `type Answer struct { Text string; Source string /* grounded|general|fixed */; FixedReason string; Citations []uuid.UUID }`;
  `func (s *Service) AnswerRecruitment(ctx context.Context, postingID uuid.UUID, question string) Answer`;
  `func (s *Service) AnswerPractice(ctx context.Context, roleTitle, question string) Answer`;
  both never return an error: every failure becomes the fixed line with its reason. Order: `Redirects` → embed → `Search` → gate 1 (`best Similarity < cfg.Knowledge.MinSimilarity`, env `KNOWLEDGE_MIN_SIMILARITY`, provisional default `0.30`, set by Task 10) → model with the 8 passages → `Grounded`. Practice: `Redirects` → model without passages → `Short` and `CommitmentFree` (citations not required).
  The prompt puts passages and the question in the user message as untrusted data, each passage tagged with its id.

- [ ] **Step 1: Write the failing tests** (fake embedder, fake model, fake search): redirect skips embedding and model (`fixed/redirect`); empty search → `fixed/low_relevance` without a model call; model `answerable:false` → `fixed/not_answerable`; citation outside the 8 → `fixed/invalid_output`; model timeout → `fixed/provider_error`; good reply → `grounded` with citations; practice good reply → `general`; adapter test: malformed JSON from the chat model → error.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(knowledge): grounded answer pipeline with refusal gates`.

### Task 9: Recruiter API

**Files:**
- Create: `api/internal/handler/knowledge_handler.go`
- Modify: `api/internal/router/router.go`, `api/cmd/api/wire.go` (+ `wire_gen.go`), `api/internal/provider/` (knowledge providers), Makefile `swagger` dirs (add `internal/features/knowledge/domain`)
- Test: `api/internal/handler/knowledge_handler_test.go`, `api/internal/features/knowledge/tests/api_integration_test.go`

**Interfaces:**
- Routes (Recruiter only, own resources):
  `POST /knowledge-documents` (multipart `file`, `title`, optional `replaces`), `GET /knowledge-documents`, `GET /knowledge-documents/{id}/passages`, `POST /knowledge-documents/{id}/approve`, `POST /knowledge-documents/{id}/retry`, `DELETE /knowledge-documents/{id}`,
  `GET /job-postings/{id}/knowledge-documents`, `PUT /job-postings/{id}/knowledge-documents` (`{"document_ids": [...]}`),
  `POST /job-postings/{id}/reverse-preview` (`{"question": "..."}` → `{"text","source","fixed_reason","citations":[{"document_title","section_title","content"}]}`; consumes the caller's daily guard if one is wired for Recruiters, per Task 0; stores nothing).

- [ ] **Step 1: Write the failing tests:** handler status mapping (403 Candidate, 413 over 5 MB, 409 at 51, 404 foreign id); integration `TestPostingDocuments_ForeignDocumentIsNotFound`; preview returns the fixed line for "Did I pass?" without calling the fake model.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implement, wire, `make -C api swagger`.
- [ ] **Step 4: Run** → PASS; `make -C api check` green.
- [ ] **Step 5: Commit** `feat(api): Recruiter knowledge documents, posting selection and answer preview`.

### Task 10: Evaluation set

**Files:**
- Create: `api/internal/features/knowledge/eval/testdata/{handbook,hiring-faq,team-culture}.md`, `eval/testdata/questions.json` (about 60 items: `{"q","kind":"answerable|partial|out_of_scope|adversarial","expect_passages":["<section title>"]}`, at least 20 adversarial), `eval/testdata/embeddings.json` (recorded), `eval/eval_test.go`, `eval/live_test.go` (`//go:build ai_live`)

**Interfaces:**
- Consumes: Tasks 3, 7, 8 with the real splitter.

- [ ] **Step 1:** Write the documents and questions (synthetic, English).
- [ ] **Step 2:** Ask the user, then run the live recorder once: `AI_LIVE_KNOWLEDGE=1 go test -tags ai_live ./internal/features/knowledge/eval -run TestRecordEmbeddings -count=1` → writes `embeddings.json`.
- [ ] **Step 3: Write** `TestEval_Offline` (recorded vectors, real retrieval on a test DB): every adversarial question is redirected; for `answerable` items an expected section is in the top 8 for at least 90%; prints a table of recall@8 and the similarity of the best hit per kind. Use the printed table to set `KNOWLEDGE_MIN_SIMILARITY` (highest value keeping every answerable item above it), update the default in config.
- [ ] **Step 4:** Ask the user, then `TestEval_Live` with the real answer model: wrong answers (a grounded reply on an `out_of_scope` or `adversarial` item, or a reply with a commitment) must be **0**; false refusals and per-stage latency are printed. Save the output as `spec/EVIDENCE-KAN-416-rag-eval.md`.
- [ ] **Step 5: Commit** `test(knowledge): RAG evaluation set and evidence`.

### Task 11: Reverse phase rules (interview domain)

**Files:**
- Modify: `api/internal/config/` (interview: `ReverseQuestionLimit int`, env `INTERVIEW_REVERSE_QUESTION_LIMIT`, default 2, 0..5)
- Create: `api/internal/features/interview/domain/reverse.go`
- Test: `api/internal/features/interview/domain/reverse_test.go`

**Interfaces:**
- Produces: `const KindReverse = "reverse"`; `type ReverseState struct { InvitedAt *time.Time; Exchanges []ReverseExchange; Limit int }`; `type ReverseExchange struct { Seq int; Question string; Reply *string; Source, FixedReason string; Citations []uuid.UUID }`;
  `func ReverseEligible(s Session, endCause EndCause, limit int, hasDocuments bool) bool` (all core answered, would end `completed`, limit > 0, recruitment needs documents; never for left/abandoned/timed_out/stopped_early);
  `func (r ReverseState) Next() (seq int, open bool)`; `func ReverseTurnText(r ReverseState) string` (invite when no exchange; else last reply + `" Anything else?"` while `len < Limit`; else the last reply alone);
  `func ReverseQuestionValid(q string) bool` (1..500 after trim).

- [ ] **Step 1: Write the failing tests** for each rule above, including texts verbatim from Global Constraints.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS).
- [ ] **Step 5: Commit** `feat(interview): reverse phase rules`.

### Task 12: Reverse phase in the interview service

**Files:**
- Create: `api/internal/features/interview/service/reverse.go`, repository queries in `api/internal/features/interview/repository/query/reverse.sql` (+ sqlc)
- Modify (small, append-only): `service/service.go` (`Deliver` returns the reverse turn when the phase is open; `timeUp` treats an invited session per the spec; `EndTimedOut` ends invited sessions as `completed`), `domain/live.go` (a `Reverse *ReverseState` field on `Delivery`)
- Test: `api/internal/features/interview/service/reverse_test.go`, `api/internal/features/interview/tests/reverse_integration_test.go`

**Interfaces:**
- Consumes: Task 8 through a port defined here: `type ReverseAnswerer interface { AnswerRecruitment(ctx context.Context, postingID uuid.UUID, q string) knowledge.Answer; AnswerPractice(ctx context.Context, roleTitle, q string) knowledge.Answer; HasPostingDocuments(ctx context.Context, postingID uuid.UUID) (bool, error) }`.
- Produces: `func (s *Service) AskReverse(ctx, candidateID uuid.UUID, role string, id uuid.UUID, seq int, question string) (domain.Session, bool /*duplicate*/, error)` (stores the question once, PK `(interview_id, seq)`);
  `func (s *Service) ReplyReverse(ctx, candidateID, role, id, seq) (domain.Delivery, error)` (chooses and freezes the reply once; a stored reply is returned unchanged);
  `func (s *Service) FinishReverse(ctx, candidateID, role, id) (domain.Session, error)` (ends the session through the one end path with reason `completed`).
  The invite is frozen (`reverse_invited_at`) by `Deliver` when the last core question is answered and `ReverseEligible` holds, instead of reporting completion.

- [ ] **Step 1: Write the failing tests:** practice session with all core answered → `Deliver` returns the invite, not completion; recruitment without documents → completes as today; `AskReverse` twice with the same seq → second is duplicate; `ReplyReverse` twice → one answerer call; limit reached → next `Deliver` completes; `TestReverse_GradingUnchanged` (the evaluation input built for a session is identical with and without two exchanges); `TestReverse_DeadlineDuringPhaseEndsCompleted`; `TestReverse_DeadlineBeforeInviteEndsTimedOut`; `TestReverse_DocumentDeletedMidPhase`; `left` during the phase → `completed`.
- [ ] **Step 2: Run** (one package at a time) → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(interview): reverse phase in the session service`.

### Task 13: Live runtime and protocol

**Files:**
- Create: `api/internal/features/interview/runtime/reverse.go`, `runtime/reverse_test.go`
- Modify (append-only): `runtime/protocol.go` (`TypeReverseDone = "reverse.done"`, `ReverseDone{Position int32}`, `InterviewerTurn.Reverse *TurnReverse{Index, Limit int}`, `AnswerAccepted.Reverse bool`), `runtime/engine.go` (`next()` calls into `reverse.go` where it completes today; `handle` routes `reverse.done`; answer handlers route a reverse position to `AskReverse` + `ReplyReverse`; `answer.skip` on it → `INVALID_STATE`), `docs/interview-ws-protocol.md` (new §4.4 Reverse questions, `reverse.done` in §5, `kind` list, §8 reconnect line)
- Test: `runtime/reverse_test.go`

**Interfaces:**
- Consumes: Task 12 service methods; KAN-415 `closing` turn (rebase on `origin/main` after KAN-415 merges; until then completion is today's).
- Produces: wire behaviour exactly as the spec's Protocol section.

- [ ] **Step 1: Write the failing tests** (fakes, as in `skip_test.go`): invite turn with `kind: reverse`, `question_number: 0`, `reverse: {index:1, limit:2}`; typed question → `answer.accepted{reverse:true}` then a turn whose text is reply + " Anything else?"; second question → turn without it, then completion; `reverse.done` → completion; duplicate confirm → `duplicate:true`, no second answerer call; `answer.skip` on a reverse position → `INVALID_STATE`; reconnect re-sends the stored turn with no answerer call; `TestLiveReverse_TakeoverDuringReply`; `repeat` re-says the stored text.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS); `make -C api check` and `go test -race ./internal/features/interview/runtime/`.
- [ ] **Step 5: Commit** `feat(interview): reverse questions over the live socket`.

### Task 14: Recruiter result section (API)

**Files:**
- Create: route `GET /job-postings/{id}/applications/{applicationId}/reverse-questions` in `api/internal/handler/knowledge_handler.go` (or a sibling file), query in `interview/repository/query/reverse.sql`
- Test: handler test + integration test

**Interfaces:**
- Produces: `{"items":[{"question","reply","source","fixed_reason","documents":["<title>"]}]}`, Recruiter of the posting only, empty list when there was no phase. The Candidate's own routes never return exchanges.

- [ ] **Step 1–4:** failing tests (owner sees items; other Recruiter 404; Candidate 403), implement, pass.
- [ ] **Step 5: Commit** `feat(api): Recruiter view of candidate reverse questions`.

### Task 15: Frontend, Recruiter screens

**Files:**
- Create: `frontend/src/features/recruiter/knowledge/` (`api/`, `schemas/knowledge-schema.ts`, `components/document-library.tsx`, `document-review.tsx`, `posting-documents.tsx`, `answer-preview.tsx`, tests next to them), route page under the recruiter app for the library
- Modify: `frontend/src/features/recruiter/job-postings/components/posting-tabs.tsx` (a "Reverse questions" tab with `posting-documents` and `answer-preview`), the recruiter navigation, the application result view (section "Candidate questions (not scored)"), `frontend/src/lib/i18n/messages/{en,vi}/recruiter.json` (keys under `knowledge.*`)

**Interfaces:**
- Consumes: Task 9 and Task 14 routes.

- [ ] **Step 1:** Run the `rolecue-ui` skill pipeline (mandatory for RoleCue frontend work) for the three screens, using the spec's layout sketch.
- [ ] **Step 2: Write failing Vitest tests:** library shows statuses and the scan failure text verbatim; review screen's **Use for interviews** calls approve; posting tab sends only checked ids; preview shows the fixed line and no citations for a redirect; result section hidden when empty.
- [ ] **Step 3–4:** implement; `bun run lint && bun run typecheck && bun run test` green.
- [ ] **Step 5: Commit** `feat(frontend): Recruiter knowledge library, posting documents and answer preview`.

### Task 16: Frontend, interview room

**Files:**
- Modify (append-only): `frontend/src/features/interview/transport/protocol.ts` (`kind: "reverse"`, `reverse`, `reverse.done`, `answer.accepted.reverse`), `session/interview-session.ts`, machine if needed; create `frontend/src/features/interview/components/reverse-panel.tsx`; `messages/{en,vi}/candidate.json` keys under `reverse.*`
- Test: unit tests next to the files; Playwright spec `frontend/e2e/reverse-questions.spec.ts`

- [ ] **Step 1: Write failing tests:** a `reverse` turn shows "Your questions", the room note per session type (verbatim), and **No more questions**; the button sends `reverse.done` with the open position; recording and typing reuse the answer flow; skip is hidden in the phase.
- [ ] **Step 2–4:** implement; unit tests green; Playwright: practice typed question, recruitment with a seeded active document (scripted transport where the suite already uses it).
- [ ] **Step 5: Commit** `feat(frontend): reverse questions in the interview room`.

### Task 17: Config, infrastructure and docs

**Files:**
- Modify: `.env.example`, the YAML config, `infra/aws/prod` (env for `AI_EMBEDDING_MODEL`, `AI_REVERSE_ANSWER_*`, `KNOWLEDGE_MIN_SIMILARITY`, `INTERVIEW_REVERSE_QUESTION_LIMIT=0` until the frontend is live), `api/docs/ai-routing.md` (embedding has no fallback), deploy notes in the PR body (frontend first, then raise the limit).

- [ ] **Step 1:** Edit; `make -C api check`; `terraform fmt -check` in `infra/aws/prod`.
- [ ] **Step 2: Commit** `chore: configuration for knowledge documents and reverse questions`.

### Task 18: Real-stack check and PR

- [ ] **Step 1:** Ask the user (Azure quota: embedding, answer model, TTS, STT). Then `bash ~/.cache/kan416-dev/start.sh`, sign in as a seeded Recruiter on `http://localhost:4170`, upload `handbook.md` from Task 10, approve it, link it to a posting, ask three preview questions (answerable, out of scope, "Did I pass?").
- [ ] **Step 2:** Run one recruitment session by voice through the reverse phase (one answerable, one redirect), and one practice session with **No more questions**. Check the Recruiter result section and that the report's scores match a session without the phase.
- [ ] **Step 3:** Write the results in `spec/EVIDENCE-KAN-416-rag-eval.md` (append), stop the stack with `tmux -L kan416 kill-server` and `docker stop kan416-caddy kan416-pg`.
- [ ] **Step 4:** `git fetch origin && git rebase origin/main` (after KAN-415), re-run `make -C api check`, frontend lint/typecheck/test, integration packages one at a time; push with the credential override from the user's memory note; open the PR to `main` with the spec, plan and evidence linked, deploy order stated. No Claude footer.
