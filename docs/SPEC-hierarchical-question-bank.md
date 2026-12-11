# Business Requirements Specification (BRS)
## Hierarchical Question Bank, Smart Auto-Tagging & Multi-Layer Deduplication

| Metadata | Value |
| :--- | :--- |
| **Document ID** | `BRS-QB-2026-03` (Rev 2 — Multi-Axis Classification & Admin Taxonomy) |
| **Status** | Approved for Implementation |
| **Prepared By** | Senior Business Analyst |
| **Target Audience** | Engineering Team (Backend, Frontend, AI, QA) |
| **Product Module** | Recruiter Workspace → Question Bank & Job Posting Questions |

---

## 1. Executive Summary & Business Problem

Recruiters build and reuse interview questions across multiple hiring cycles. Currently, the Question Bank stores questions in a **flat list** with free-form tags and relies solely on **lexical matching** (exact text hash + word overlap) to detect duplicates.

As a Recruiter's Question Bank grows beyond 50–200 questions, three concrete operational failures emerge:
1. **Unstructured Library**: Flat free-form tags lead to inconsistent naming (`go`, `golang`, `GoLang`) and make it difficult to browse or audit coverage by technical area.
2. **Manual Classification Overhead**: When saving questions from a Job Posting into the Question Bank, Recruiters must manually assign tags and difficulty for every batch, causing either unorganized saves or abandoned reuse.
3. **Missed Semantic Duplicates & Cross-Technology False Positives**: Word-overlap checks fail to detect questions that test the exact same concept with different phrasing (e.g., *"How does garbage collection work in Go?"* vs *"Explain Go's memory reclamation lifecycle"*), while scanning the entire flat bank can flag unrelated technologies that share generic vocabulary (e.g., *"concurrency"* in Java vs Go).

### Business Objectives
- **BO-1 (Orthogonal 5-Axis Knowledge Organization)**: Organize every reusable question across **five independent dimensions** so filters combine cleanly without exploding the topic tree:
  1. **Topic Tree** (Admin-configurable recursive hierarchy up to 6 levels, e.g., `Software Engineering › Backend › Databases › Indexing`)
  2. **Question Type** (6 controlled assessment styles: `conceptual`, `practical`, `debugging`, `problem_solving`, `system_design`, `behavioral`)
  3. **Difficulty** (`easy`, `medium`, `hard`)
  4. **Seniority Level** (`Intern` → `Senior` / `Lead`)
  5. **Multi-facet `#Tags`** (technology & cross-cutting scope tags such as `#go`, `#postgresql`, `#jwt`, `#backend`, `#frontend`)
- **BO-2 (Zero-Friction Curation)**: Automatically classify topic, question type, difficulty, and normalized multi-facet tags whenever a Recruiter saves questions from a Job Posting, while preserving full Recruiter override control before saving.
- **BO-3 (High-Precision Duplicate Prevention)**: Enforce a **4-layer validation and deduplication pipeline** (Hygiene → Exact Match → Scoped Lexical → Type- & Topic-Aware Semantic) so the Question Bank remains clean, non-redundant, and trustworthy.

---

## 2. Scope & Boundaries

### In Scope
- 4-tier Hierarchical Taxonomy (`Domain → Track → Technology → Subtopic`) with pre-seeded standard technical taxonomy and Recruiter-extensible custom subtopics.
- AI-assisted auto-classification (Topic, Subtopic, Difficulty, Normalized Tags) during **Save to Question Bank** from a Job Posting.
- 4-layer validation and duplicate detection pipeline (including scoped semantic similarity with plain-language explanation).
- Recruiter conflict-resolution actions (`Skip`, `Replace existing`, `Keep both`, `Merge tags & topic`).
- Tree-based browsing, breadcrumb display, and hierarchical filtering in the Recruiter Question Bank and Import-from-Bank modal.

### Out of Scope
- Cross-Recruiter or organization-wide shared Question Banks (each Recruiter's Question Bank remains strictly private).
- Candidate-facing practice question banks.
- Admin moderation of private Question Bank items (Admin only moderates Job Posting snapshots).

---

## 3. Actors & Ownership Boundaries

| Actor | Permissions & Responsibilities |
| :--- | :--- |
| **Recruiter (Owner)** | Full read/write/archive/delete access to their own private Question Bank; can browse System Taxonomy nodes, create custom Subtopic (Level 4) nodes under existing Technology nodes, review/override AI suggestions, and resolve duplicate conflicts. |
| **System (Automated)** | Maintains the canonical System Taxonomy (Levels 1–4); runs quality validation, auto-classification, and multi-layer deduplication; guarantees data integrity under concurrent saves. |
| **Administrator** | Manages the canonical System Question Taxonomy tree (create/rename/delete root domains and nested subtopics up to 6 levels via `/admin/question-taxonomy`). No access to Recruiter private Question Banks. |

---

## 4. Five-Axis Orthogonal Classification Model

**Design Rule (Orthogonality)**: Cognitive style (*Theory, Practical, Debugging, Logic, System Design, Behavioral*) and difficulty (*Easy / Medium / Hard*) MUST NOT be modeled as Topic Tree nodes. Mixing them into the tree causes combinatorial duplication (`Databases › Theory`, `Databases › Debugging`, etc.).

Every question in the Question Bank is classified along **5 independent axes**:

### Axis 1 — Hierarchical Topic Tree (`topic_id`, Recursive up to Depth 6)
Answers *"What subject area does this question test?"*
```text
Level 1 — Domain         (e.g., Software Engineering, Cloud & DevOps, Data & AI, QA, Soft Skills)
 └─ Level 2 — Subtopic   (e.g., Backend, Frontend, Databases, Security & Auth, System Design)
     └─ Level 3..6       (Admin- or Recruiter-extensible nested subtopics, e.g., Go › Concurrency)
```

### Axis 2 — Question Type (`question_type`, Controlled Enum — 6 Values)
Answers *"What kind of capability or cognitive skill does this question evaluate?"*

| Canonical Key | Display Label (EN / VI) | Cognitive Focus | Typical Signal |
| :--- | :--- | :--- | :--- |
| `conceptual` | **Theory / Lý thuyết** | Core concepts, definitions, internal mechanics | *"Explain ACID properties"*, *"How does Go GC work?"* |
| `practical` | **Practical / Thực chiến** | Real-world implementation, configuration, best practices | *"How do you implement JWT refresh rotation in Gin?"* |
| `debugging` | **Debugging / Xử lý sự cố** | Root-cause analysis, incident triage, performance diagnosis | *"API p99 latency spiked from 200ms to 5s — how do you investigate?"* |
| `problem_solving` | **Logic & Problem-Solving / Tư duy & Logic** | Algorithmic reasoning, edge cases, trade-off analysis | *"Design a sliding-window rate limiter allowing short bursts."* |
| `system_design` | **System Design / Thiết kế hệ thống** | End-to-end architecture, scalability, reliability trade-offs | *"Design a real-time notification system for 1M concurrent users."* |
| `behavioral` | **Behavioral / Tình huống & Hành vi** | Teamwork, ownership, conflict resolution, communication (STAR) | *"Tell me about a time you disagreed with a Tech Lead."* |

### Axis 3 — Difficulty (`difficulty`, Pluggable RAG Classification Frameworks)
Answers *"What cognitive complexity level does this question require?"* — `easy`, `medium`, `hard`.

**Architectural Rule (No Hardcoded Rubrics — RAG-Grounded)**:
Difficulty criteria MUST NOT be hardcoded into AI prompts. Instead, assessment frameworks are stored as configurable **Knowledge Frameworks** (`classification_frameworks` + indexed `classification_framework_chunks` with PostgreSQL `tsvector` GIN index) managed by Administrators at `/admin/question-taxonomy`:
1. **Ingestion & Chunking**: Admin creates or edits a framework by pasting Markdown/Text guidelines; the backend splits it into section chunks, extracts signal keywords & difficulty hints, and indexes them for Full-Text Retrieval.
2. **Seeded Reference Frameworks**:
   - **Bloom's Taxonomy (Revised — System Default)** (Bloom 1956; Shabatura, University of Arkansas TIPS, 2022 — `https://tips.uark.edu/using-blooms-taxonomy/`): *Remember* → `easy`; *Understand / Apply* → `medium`; *Analyze / Evaluate / Create* → `hard`.
   - **Webb's Depth of Knowledge (DOK)**: *DOK 1 Recall* → `easy`; *DOK 2 Skills & Concepts* → `medium`; *DOK 3–4 Strategic & Extended Thinking* → `hard`.
3. **Retrieval-Augmented Classification**: When a Recruiter selects a framework and clicks **Categorize with AI** (`POST /recruiter/question-bank/bulk-save/classify`), the system retrieves the Top-K relevant chunks for the selected `framework_id`, injects them dynamically into the AI prompt, and returns an explainable `difficulty_reason` citing the exact framework level (displayed as a tooltip on the Difficulty pill). If AI is unavailable, deterministic fallback evaluates directly against the retrieved framework chunks' keywords.

### Classification Completeness & On-Demand AI Assistance
- Opening **Save Questions to Bank** does NOT overwrite or auto-fill fields silently; questions start unclassified so Recruiters maintain intentional control.
- Recruiters may classify manually per question or select any active RAG Framework and click **Categorize with AI** (`POST /recruiter/question-bank/bulk-save/classify`) to populate Category (Topic), Question Type, Difficulty (+ reason), and `#tags` without overwriting manual selections.
- A question is counted as **classified** once it has **Category (Topic) + Question Type + Difficulty**. Saving a partially classified batch prompts a confirmation dialog to save only the classified questions and leave the rest for later.

### Axis 4 — Seniority Level (`level_id`)
Answers *"Which role level is this question calibrated for?"* — `Intern`, `Fresher`, `Junior`, `Middle`, `Senior`, etc. (Distinct from Difficulty: an `easy` System Design question may still target `Middle`.)

### Axis 5 — Multi-Facet `#Tags` (`tags[]`, 0–10 tags)
Answers *"Which specific technologies or cross-cutting scopes apply?"* — e.g., `#backend`, `#frontend`, `#jwt`, `#postgresql`, `#indexing`, `#concurrency`. An authentication question may carry both `#backend` and `#frontend`.

---

## 5. Business Rules Catalog

### 5.1 Taxonomy Governance & Integrity
- **BR-01 (Flexible Maximum Depth)**: The taxonomy tree supports recursive nesting from Depth 1 (Root Domain) up to **Depth 6** (`depth BETWEEN 1 AND 6`).
- **BR-02 (Admin-Configurable System Taxonomy & Custom Ownership)**:
  - Administrators manage the System Taxonomy tree via a dedicated `/admin/question-taxonomy` console (add root domains, nest subtopics under any node `< depth 6`, rename, or safely delete).
  - Recruiters MAY create custom subtopics scoped exclusively to their own account under any visible topic node `< depth 6`.
- **BR-03 (Canonical Uniqueness)**: Within the same parent node and visibility scope (System or same Recruiter), topic slugs MUST be unique (case-insensitive) to prevent synonym fragmentation (e.g., `go` vs `golang`).
- **BR-04 (Hierarchical Filtering)**: Selecting a parent node (e.g., `Backend` or `Go`) MUST return all questions assigned directly to that node AND all questions assigned to any descendant node beneath it.
- **BR-05 (Safe Topic Deletion)**: Deleting or archiving a custom topic node MUST NOT delete questions; affected questions MUST fall back to the parent node or become uncategorized (`topic_id = null`).

### 5.2 Smart Auto-Classification & Tagging
- **BR-06 (Job Posting Context Inheritance)**: When saving from a Job Posting, the system MUST automatically inherit available posting context (`title`, `seniority_level`, confirmed `requirements`) at zero cost before invoking AI classification.
- **BR-07 (Prefer Existing Taxonomy Nodes)**: Auto-classification MUST prefer mapping a question to an existing System or Recruiter Topic node before proposing a new Level 4 Subtopic.
- **BR-08 (Tag Normalization)**: All tags (AI-suggested or Recruiter-entered) MUST be normalized to lowercase kebab-case (`a-z`, `0-9`, `-`), deduplicated, trimmed, and capped at 10 tags per question.
- **BR-09 (Recruiter Review Before Commit)**: Auto-classified Topic, **Question Type**, Difficulty, and Tags MUST be presented in a preview step where the Recruiter can inspect and override any field before committing to the Question Bank.
- **BR-10 (Graceful AI Degradation)**: If AI classification is unavailable or times out, the Save-to-Bank flow MUST NOT fail; it MUST fall back cleanly to deterministic keyword classification (Topic, Question Type, and Context Tags) and Layers 1–3 deduplication.
- **BR-10b (Question Type Controlled Vocabulary & Type-Aware Dedup)**:
  - `question_type` MUST only accept one of the 6 canonical values (`conceptual`, `practical`, `debugging`, `problem_solving`, `system_design`, `behavioral`) or `null` (legacy uncategorized).
  - In Layer 4 Semantic Dedup, two questions in the same Topic that test **different** `question_type` dimensions (e.g., a `conceptual` question on B-Tree mechanics vs a `debugging` question on why an indexed query still full-scans) MUST NOT be flagged as `SEMANTIC_DUPLICATE`.

### 5.3 Four-Layer Validation & Deduplication
Every question entering the Question Bank MUST pass through four ordered layers:

- **BR-11 (Layer 1 — Quality & Hygiene Gate)**:
  - Question text MUST be 1–1,000 characters, non-blank, and pass prompt-injection checks.
  - When saved from a Job Posting, the question MUST have an active permitted Scoring Guide (Rubric) and a valid Reference Answer (1–1,000 characters, ≤ 100 words).
  - Questions failing Layer 1 are rejected immediately before duplicate checks.
- **BR-12 (Layer 2 — Hard Exact Match)**:
  - Normalize question text (Unicode NFKC, lowercase, collapse whitespace, strip punctuation) and compute a deterministic SHA-256 fingerprint.
  - Check against both the Recruiter's entire active Question Bank AND earlier items in the same save batch.
  - Classification: **`EXACT_DUPLICATE`** (similarity = `1.00`).
- **BR-13 (Layer 3 — Scoped Lexical Near-Duplicate)**:
  - For questions passing Layer 2, retrieve candidate active questions belonging to the same Recruiter, prioritized by the same `Technology` / `Subtopic` branch (with full-bank token-overlap fallback if uncategorized).
  - Compute lexical similarity over normalized content tokens.
  - If score `>= 0.75`, classify immediately as **`SIMILAR`** (`match_layer = lexical`) without consuming AI semantic budget.
- **BR-14 (Layer 4 — Scoped Semantic Similarity)**:
  - For questions passing Layer 3 that have existing active questions in the same `Technology` / `Subtopic` branch (up to top candidates), evaluate conceptual equivalence using semantic analysis.
  - Thresholds:
    - Semantic score `>= 0.90` → **`SEMANTIC_DUPLICATE`** (tests the same core concept despite different wording).
    - Semantic score `0.78 – 0.89` → **`SIMILAR`** (closely overlapping concept).
    - Semantic score `< 0.78` → **`NEW`**.
  - Whenever Layer 4 flags a match, the system MUST return a concise plain-language **match reason** (1 sentence) explaining *why* the two questions overlap.
- **BR-15 (Cross-Technology Isolation)**: Questions under different `Technology` nodes (e.g., `Java` vs `Go`) SHOULD NOT be compared in Layer 4 semantic checks unless a question has no assigned Technology, preventing cross-language false positives.
- **BR-16 (Intra-Batch Deduplication)**: Duplicate checks MUST evaluate each question against both existing active Bank questions AND earlier items within the same bulk-save request.

### 5.4 Conflict Resolution & Metadata Merge
- **BR-17 (Allowed Actions by Classification)**:
  | Classification | Default Action | Allowed Recruiter Actions |
  | :--- | :--- | :--- |
  | `NEW` | `Save as new` | `Save as new`, `Skip` |
  | `SIMILAR` | `Skip` | `Skip`, `Save as new (Keep both)`, `Replace existing`, `Merge tags & topic` |
  | `SEMANTIC_DUPLICATE` | `Skip` | `Skip`, `Replace existing`, `Merge tags & topic`, `Save as new (Keep both)` |
  | `EXACT_DUPLICATE` | `Skip` | `Skip`, `Merge tags & topic` *(Keep both is strictly forbidden)* |
- **BR-18 (Replace Existing Semantics)**: Choosing `Replace existing` updates the target Bank question's content, reference answer, rubric, topic, difficulty, and tags in-place while preserving its `id`, `created_at`, and historical `import_count`.
- **BR-19 (Merge Metadata Semantics)**: Choosing `Merge tags & topic` preserves the existing Bank question's text and answer, appends any new normalized tags (up to cap 10), and fills `topic_id` / `difficulty` if previously unset or explicitly updated.
- **BR-20 (Job Posting Provenance Link)**: When a question is saved as new, merged, or replaced from a Job Posting, the Job Posting's snapshot question MUST remain linked (or recognized as `Saved in Bank`) so it is no longer counted as unsaved.

### 5.5 Concurrency & Integrity
- **BR-21 (Transactional Uniqueness)**: The database MUST enforce a unique constraint on `(owner_id, normalized_hash)` for active questions so concurrent requests from multiple browser tabs cannot insert exact duplicates.
- **BR-22 (Batch Atomicity & Clear Reporting)**: Bulk save confirmation MUST execute inside a single transaction and return exact counts: `saved_count`, `replaced_count`, `merged_count`, and `skipped_count`.

---

## 6. End-to-End Business Workflows

### Flow 1 — Bulk / Single Save from Job Posting to Question Bank
1. Recruiter clicks **Save N new to Bank** (or **Save to Question Bank** on one question).
2. System runs **Preview Pipeline**:
   - Layer 1 Hygiene check → Context inheritance → AI Auto-Classification (Topic, Subtopic, Difficulty, Tags) → Layers 2, 3, 4 Deduplication.
3. System opens the **Save to Question Bank** review modal showing:
   - Summary pills: `New`, `Similar / Semantic Duplicate`, `Exact Duplicate`.
   - Each question with its auto-assigned **Topic Breadcrumb** (`Backend › Go › Concurrency`), **Difficulty**, **Technology Tags**, and (if flagged) a side-by-side comparison with the matching Bank question + AI explanation.
4. Recruiter optionally adjusts Topic / Tags / Difficulty or changes resolution action (`Save`, `Skip`, `Replace`, `Merge tags`), then clicks **Confirm Save**.
5. System commits atomically, updates `Saved in Bank` badges on the Job Posting, and displays a concise result toast.

### Flow 2 — Browsing & Filtering the Question Bank
1. Recruiter opens **Question Bank** (or **Add from Question Bank** modal inside a Job Posting).
2. Left/Top Taxonomy filter lets Recruiter navigate `All Topics` → `Domain` → `Track` → `Technology` → `Subtopic` with live question counts per branch.
3. Questions display their **Topic Breadcrumb**, highlighted **Technology Tags**, **Seniority**, and **Difficulty**.

---

## 7. Edge Cases & Exception Handling

| # | Edge Case | Expected System Behavior |
| :--- | :--- | :--- |
| EC-1 | AI service is down, rate-limited, or times out during Preview | Fall back silently to Job Posting requirement tags + Layers 1–3 dedup; show subtle note that AI suggestions are temporarily unavailable; Recruiter can still pick Topic/Tags manually and save. |
| EC-2 | Recruiter saves 2 identical questions in the same batch | First item classified as `NEW`; second item classified as `EXACT_DUPLICATE` referencing the first item in the batch and defaulted to `Skip`. |
| EC-3 | Question exists in the Bank as **Archived** (`is_active = false`) | Does NOT block saving a new active copy (uniqueness applies only to `is_active = true`). |
| EC-4 | Two browser tabs click Confirm Save simultaneously | DB unique index catches the race cleanly; second request returns a clear conflict/duplicate outcome without creating duplicate rows. |
| EC-5 | AI suggests a new Subtopic that does not exist yet (e.g., `gRPC Interceptors` under `Go`) | System validates the parent `Technology` exists; on Confirm, creates the custom Level 4 Subtopic scoped to the Recruiter (or reuses it if already created). |
| EC-6 | Question has no clear Technology match (e.g., general behavioral question) | Maps to `Soft Skills & Behavioral` (or remains uncategorized with tags) and falls back to full-bank lexical dedup. |

---

## 8. Acceptance Criteria (Given / When / Then)

- **AC-1 (Hierarchical Filtering)**:
  - *Given* a Recruiter has 3 questions under `Backend › Go › Concurrency` and 2 under `Backend › Go › Gin`,
  - *When* the Recruiter selects `Go` in the Question Bank taxonomy filter,
  - *Then* all 5 questions are displayed, each showing its full topic breadcrumb.
- **AC-2 (Smart Auto-Classification)**:
  - *Given* a Job Posting for *Java Backend Engineer* with a question about Spring Security `SecurityFilterChain`,
  - *When* the Recruiter clicks *Save to Question Bank*,
  - *Then* the preview pre-populates Topic `Software Engineering › Backend › Java / Spring Boot › Security & Auth`, Difficulty, and normalized tags `#java`, `#spring-security`, editable before saving.
- **AC-3 (Semantic Duplicate Detection)**:
  - *Given* the Recruiter's Bank already contains *"How does garbage collection work in Go?"* under `Go › Memory & GC`,
  - *When* the Recruiter tries to save *"Explain how Go's runtime reclaims unused heap memory"*,
  - *Then* Layer 4 flags it as `SEMANTIC_DUPLICATE` (or `SIMILAR`), shows the existing Bank question alongside a 1-sentence reason, and defaults the action to `Skip`.
- **AC-4 (Exact Duplicate Guard & Merge)**:
  - *Given* an identical question (differing only in capitalization/punctuation) already exists in the Bank with tag `#sql`,
  - *When* the Recruiter saves it with new tag `#indexing`,
  - *Then* `Keep both` is disabled, and choosing `Merge tags & topic` updates the existing Bank question to have `[#sql, #indexing]` without creating a duplicate row.

---

## 9. Non-Functional Constraints
- **Preview Latency**: Layers 1–3 complete in `< 50ms`; combined Preview including batched AI Auto-Classification + Layer 4 Semantic Check MUST target `< 4s` for a batch of up to 25 questions, with hard timeout fallback (`BR-10`).
- **Tenant Isolation**: Every topic lookup, custom subtopic creation, and duplicate scan MUST strictly filter by `owner_id` (plus `owner_id IS NULL` for System Taxonomy nodes).
