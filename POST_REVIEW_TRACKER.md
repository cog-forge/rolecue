# Post-Review Implementation Tracker — Tô Chí Bảo (`SE190084`)

> **Context**: Action items owned by **Tô Chí Bảo** following the Software Engineering Faculty Review Conference (`2026-12-08`).  
> **Base Commit**: `2f3e0370` (`origin/main` — PR #235)  
> **Active Branch**: `feature/question-bank-candidate-results`  
> **Workflow Rule**: Design & align on solution first → finalize spec → implement incrementally → verify & update docs.

---

## 1. Master Workstream Tracker

| ID | Workstream | Committee Feedback Addressed | Branch | Status | Spec / Target Area |
|---|---|---|---|---|---|
| **WS-1** | **Private Reusable Question Bank** | *"Question bank hiện tại làm sai — Question Bank phải chứa câu hỏi tái sử dụng được, tách biệt với câu hỏi của từng job posting."* | `feature/question-bank-candidate-results` | `🟢 Done (Phases 1–4)` | [spec/SPEC-reusable-question-bank.md](spec/SPEC-reusable-question-bank.md) · [docs/reusable-question-bank-business-notes.md](docs/reusable-question-bank-business-notes.md) · [DEMO_SEED_CREDENTIALS.md](DEMO_SEED_CREDENTIALS.md) |
| **WS-2** | **API Cost Control, Business Analytics & Client Insights** | *"Dùng API bên ngoài tốn chi phí, chưa có cơ chế quản lý sử dụng tiền cho API."* | *(TBD after design lock)* | `🟡 Designing` | [spec/SPEC-api-cost-governance.md](spec/SPEC-api-cost-governance.md) |
| **WS-4** | **Newer / Better 3D Interviewer Avatars** | *"Tìm cách thử avatar mới hơn, đẹp hơn, chuyên nghiệp hơn"* + *"UI/UX chưa tốt"* | *(TBD / parallel research)* | `⬜ Backlog` | `frontend/src/components/avatar-viewer/`, `frontend/src/features/avatar/`, S3/MinIO VRM assets |
| **WS-5** | **UI/UX Simplification & Plain-English Language** | *"UI/UX chưa tốt"* + *"use normal easy-to-understand English, more focused content, better readability & effectiveness"* | *(Cross-cutting — apply in every WS + polish pass)* | `🟡 Guiding Principle` | `frontend/messages/`, Recruiter/Admin/Candidate layouts & flows |

**Status Legend**: `⬜ Backlog` · `🟡 Designing` · `🔵 In Progress` · `🟣 Verifying` · `🟢 Done`

---

## 2. Workstream Details

### WS-1: Private Reusable Question Bank
> **Solution Design (v10 — Locked)**: [spec/SPEC-reusable-question-bank.md](spec/SPEC-reusable-question-bank.md)  
> **Business Notes (Implemented Phases 1–4)**: [docs/reusable-question-bank-business-notes.md](docs/reusable-question-bank-business-notes.md)
- **Implemented (Phases 1–4)**:
  - **Phase 1**: `reusable_questions` table (`000045`), pure Go `questiontext` canonicalizer/Jaccard similarity, `reusablebank` domain/sqlc/repo/service/handler/wire, deadlock-free lock hierarchy, `409` duplicate/similar conflict details, 1,000 active cap, 2-step `bulk-save/preview` + atomic `bulk-save/confirm`, GDPR export & account erasure hooks.
  - **Phase 2**: `000046` bridge (`target_question_count`, `review_withdrawn_at`, `source_bank_question_id`), `$0` AI posting creation, `ImportFromBank` (`<= 50/batch`, `<= 100` pool), `AppendForPosting` with DB-locked dedup + TOCTOU clamp + combined metric coverage, `1..100` caps on Submit & Admin Moderation, updated `seed-demo.mjs` (26 Bank items/recruiter + 9/15 hybrid draft posting).
  - **Phase 3**: `/recruiter/question-bank` library UI, plain-English `WS-5` terminology (`en/` + `vi/`), Active / Needs attention / Archived tabs, capacity meter, editor + side-by-side duplicate conflict modal, 2-step bulk-save modal, import picker modal with 1-click missing-area filter.
  - **Phase 4**: Hybrid Posting `Interview Questions` screen (pool progress bar + inline target, 3-action hybrid bar working at 0 questions & when AI off, `"Saved in Bank"` badge, persistent `"Submission withdrawn after edit"` banner, rejected-posting `"Save questions to Bank first"` safeguard).
- **Deferred**: Phase 5 (Candidate Practice Bank) intentionally held until after `WS-1B` & `WS-2`.

### WS-2: API Cost Control, Business Analytics & Client Insights
> **Solution Design (v3 — Peer-Reviewed)**: [spec/SPEC-api-cost-governance.md](spec/SPEC-api-cost-governance.md)
- **Codebase fixes caught in review**: meter `Stream` + `Generate`, full token breakdown (cached/reasoning), nano-USD, `transactions.kind` enum, consumption-based revenue (no fake marketplace fee, refunds don't double-count), Vietnam midnight sync.
- **Cost governance**: Reserve→Settle budget (bounds concurrency overshoot), per-interview cost ceiling, 3-level degradation, silent-meter alert, TTS cache.
- **Business & AI governance**: 6 Admin dashboards (D1–D6), provider invoice & PayOS reconciliation, 20-item golden-set AI quality check, Vietnam PDP Law 91/2025 / Decree 13 compliance, Recruiter & Candidate insights.
- **Scoped**: Clear **Defense Minimum** vs. **Full Production** split + 10 committee Q&As.

### WS-4: Newer / Better 3D Interviewer Avatars
- Audit Three.js / `@pixiv/three-vrm` blendshapes/bones in `avatar-canvas.tsx` & `avatar-director.ts`.
- Source & test newer, corporate-ready VRM 1.0 avatars + upgrade studio lighting, framing, and idle motion.

### WS-5: UI/UX Simplification, Readability & Plain-English Terminology
- Replace academic/engineering jargon with clear, everyday English across all screens:
  - `Rubric` → **`Scoring Guide`**
  - `Expected Answer` → **`Reference Answer`**
  - `Question Bank` *(inside a Job Posting)* → **`Interview Questions`**
  - *(Top-level reusable container)* → **`Question Bank`**
  - `Core Questions` → **`Main Questions`**
  - `Metric Coverage` → **`Evaluation Areas Covered`**
  - `Grading configuration is complete` → **`Ready to score`**
  - `Intake closed` → **`Applications closed`**
  - `Preflight` → **`Mic & Camera Check`**
  - `Injection flagged` → **`Unusual answer — review recommended`**
- Keep one obvious primary action per screen and use progressive disclosure to reduce clutter.
