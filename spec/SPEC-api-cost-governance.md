# Solution Design (v4 — Comprehensive SaaS FinOps, Business Analytics & Client Insights) (`WS-2`)

> **Owner**: Tô Chí Bảo (`SE190084`)  
> **Stage**: `🟡 Solution Design v4 (Grounded in codebase through Migration 000057 — Ready for P0 Implementation)`  
> **Committee Feedback Addressed**: *"Dùng API bên ngoài tốn chi phí, chưa có cơ chế quản lý sử dụng tiền cho API"* + *"dữ liệu chưa tốt"*  
> **Tracker**: [POST_REVIEW_TRACKER.md](../POST_REVIEW_TRACKER.md)  
> **Related Specs**: [SPEC-reusable-question-bank.md](./SPEC-reusable-question-bank.md) · [SPEC-azure-foundry-routing.md](./SPEC-azure-foundry-routing.md) · [docs/SPEC-hierarchical-question-bank.md](../docs/SPEC-hierarchical-question-bank.md) · [docs/compliance/llm-processors.md](../docs/compliance/llm-processors.md)

---

## 0. Executive Summary & Architectural Principles

RoleCue is a multi-tenant **B2B2C AI Technical Interview SaaS** connecting **Recruiters** (who fund interview slots, curate private Question Banks, and evaluate applicants) and **Candidates** (who purchase or receive subsidized practice interviews, build Role Profiles, and progress through Learning Roadmaps), governed by **Platform Administrators** via 2-tier SaaS quotas, plan tiers, feature flags, and a VND-backed PayOS coin ledger.

Every external AI call (Google Gemini, Groq, Cloudflare Workers AI / Clef, Azure Foundry Opt-in, Azure AI Speech TTS/STT, and async Video Analysis) incurs real USD variable cost, while revenue arrives in VND via PayOS coin packages and is distorted by per-user pricing overrides (`scholarship` / `vip` free practice, custom slot prices, and `adj1:` admin coin grants). Without fine-grained FinOps governance and decision-oriented analytics, RoleCue cannot tell whether a `1-coin` interview slot or a `0-coin` scholarship tier is unit-profitable, where users churn, or which interview questions actually predict hiring success.

**Core Design Principles of v4**:
1. **Every Paid External Call Is Priced & Bounded**: Meter LLM (`Generate` + `Stream` + `reasoning_tokens` + `cached_input_tokens`), TTS, STT, Clef decision, and Video Analysis in `bigint` `nano_usd` (`1 USD = 10^9`), bounded before execution via atomic **Reserve → Settle** and protected by a 3-Level Graceful Degradation reserve.
2. **Actionable Over Passive**: Every KPI in this spec pairs a **business definition + exact SQL/math formula + edge-case policy** with an explicit **Decision Trigger** (*"So what? What automated alert, nudge, or operator action fires?"*).
3. **2-Tier SaaS Attribution**: All revenue, cost, retention, and subsidy metrics attribute accurately across `business_settings` system defaults and `user_configs` per-user overrides (`plan_tier`, `feature_flags`, `practice_price_coins = 0`, `interview_slot_price_coins`, `question_bank_limit`, `max_active_job_postings`, `daily_ai_actions_limit`).
4. **Privacy by Architecture**: Zero prompt/transcript/CV content in analytics tables; pseudonymous `actor_hash` for per-user FinOps; strict single-company isolation + `k >= 5` company / `>= 30` candidate / `< 50%` share anonymity floors for benchmarks; full alignment with **Vietnam Decree 13/2023/ND-CP** and **Personal Data Protection Law 91/2025/QH15**.

---

## 1. Personas & End-to-End SaaS Data Use-Case Catalog

### 1.1 Target Personas & Primary Screens

| Persona | Core Strategic Question | Primary Product Surface |
|---|---|---|
| **Admin — Executive** | *"Are we growing completed interviews sustainably, and which plan tiers or overrides make or lose money?"* | Admin → `Business Overview` (`D1`) |
| **Admin — Finance / FinOps** | *"What did AI/speech cost today in USD, how much Coin Liability is deferred, what is our subsidy leakage, and do our meters match PayOS & vendor invoices?"* | Admin → `API Costs & Budget` (`D2`), `Unit Economics & Pricing` (`D3`), `Revenue, Liability & Reconciliation` (`D4`) |
| **Admin — Operations & AI Quality** | *"Are providers healthy, why are fallbacks spiking, is grading consistent across model changes, and is any user or meter misbehaving?"* | Admin → `System Health & AI Quality` (`D6`), `Alert Center` |
| **Admin — Growth & Product** | *"Where do Recruiters and Candidates stall before activation, which cohorts retain at W4/W12, and does Question Bank reuse drive expansion?"* | Admin → `Growth, Cohorts & PLG` (`D5`), `Account Insights` |
| **Recruiter (Hiring Manager / TA)** | *"Is my hiring funnel converting, where are my slots/coins going, which Question Bank items actually differentiate top candidates, and where is my SLA bottleneck?"* | Recruiter → `Hiring Insights` (`C1`) |
| **Candidate (Job Seeker)** | *"How ready am I for my target role, which cognitive levels and topics pull my score down, and what single practice topic gives the highest score lift next?"* | Candidate → `My Progress` (`C2`) |

### 1.2 End-to-End SaaS Data Use-Case Matrix

| UC ID | Persona | Business Question | Required Signals & Verified Tables | KPI / Analytical Output | Decision Trigger / Automated Action |
|---|---|---|---|---|---|
| **UC-01** | Admin (Exec) | Are we scaling interview volume with positive unit economics? | `interviews` (`completed_at`, `type`), `transactions`, `[NEW] api_usage_events`, `user_configs.plan_tier` | North Star (**Completed Graded Interviews / Week**), **AI Contribution Margin %**, Plan-Tier P&L | Alert Exec if weekly margin drops `< 40%` or `scholarship`/`vip` subsidy exceeds `25%` of gross margin |
| **UC-02** | Admin (FinOps) | Will today's AI burn exceed our daily cap, and which feature is driving it? | `[NEW] budget_state`, `[NEW] api_usage_events` (`feature`, `model`, `cost_nano_usd`) | **Budget Burn Velocity ETA** (`"Cap hit at HH:MM ICT"`), Spend by Feature/Provider, 7-day forecast | Trigger **Level 1 Warning (`>= 80%`)** alert; auto-engage **Level 2 Degradation (`>= 100%`)** keeping 10% Emergency Reserve |
| **UC-03** | Admin (FinOps) | How much real cash is locked in unspent Coins & funded Slots? | `wallets.balance`, `job_postings` (`interview_slot`, `interview_slot_price`), `transactions` (`kind`, `status`), `coin_packages` | **Recognized Revenue (VND)**, **Deferred Coin Liability (VND)**, **Liability Aging Buckets**, **Breakage Rate** | Block revenue recognition on unconsumed slots/refunds; flag PayOS gap `> 0` or stuck `pending > 30m` |
| **UC-04** | Admin (FinOps) | What is the exact subsidy cost of `practice_price_coins = 0` and discounted overrides? | `user_configs` (`plan_tier`, `practice_price_coins`, `interview_slot_price_coins`), `admin_audit_logs`, `interviews`, `[NEW] api_usage_events` | **Override Subsidy Cost (VND & USD)** per user/tier, **Admin Grant (`adj1:`) ROI** | Flag accounts on `scholarship`/`vip` exceeding `> $2.00/mo` AI cost with `0` downstream conversion; review cap |
| **UC-05** | Admin (FinOps) | Does our internal meter match Azure / Google / Groq / Cloudflare bills? | `[NEW] api_usage_events`, `[NEW] api_rate_cards`, `[NEW] provider_reconciliations` | **Monthly Invoice Variance %** per provider + unpriced/estimated event share | Alert Finance (`P1`) if `|metered - invoiced| / invoiced > 10%` → trigger rate-card or stream-meter audit |
| **UC-06** | Admin (Ops) | Did switching a route to Azure Foundry `gpt-5.4` or Groq change grading quality or fallback cost? | `[NEW] api_usage_events` (`is_fallback`, `outcome`, `latency_ms`), `interviews`, `applications.status`, Golden-Set runner | **Cost-Quality Pareto Frontier**, **Fallback Cost Uplift ($)**, **Golden-Set σ (`k=3`)**, **AI vs Human Agreement %** | Auto-cooldown failing provider; block production model rollout if Golden-Set `σ > 0.5/10` or agreement drops `> 5 pp` |
| **UC-07** | Admin (Ops) | Is metering silently broken or is a user abusing free/unlimited quotas? | `[NEW] api_usage_events`, `llm_usage`, `interviews` (`record_status`, `injection_flagged`), `user_configs` | **Silent-Meter Check** (0 events vs active traffic), **Abnormal Spender Flag** (`z-score > 3` or `> max(p95, 3×median, $0.50)`), **Prompt Injection Rate** | Page Ops within `30m` on Silent-Meter; auto-throttle or surface account lock review with `admin_audit_logs` trail |
| **UC-08** | Admin (Growth) | Where do new Recruiters & Candidates drop off before experiencing core value? | `users`, `role_profiles`, `job_postings`, `reusable_questions`, `applications`, `interviews`, `transactions` | **TTFV (Time-to-First-Value)**, Step-by-Step Activation Funnels, **W1–W12 Cohort Retention**, `DAU/MAU` | Trigger automated nudge if Recruiter funds slots with `0` CV reviews in `72h`, or Candidate abandons after low practice score |
| **UC-09** | Admin (Growth) | Which Recruiters are outgrowing `starter` and ready for `growth` / `enterprise`? | `reusable_questions` count vs `user_configs.question_bank_limit`, `job_postings` count vs `max_active_job_postings`, `llm_usage` vs `daily_ai_actions_limit` | **Quota Saturation Index (%)**, **Feature Adoption Matrix** (RAG Categorize, 4-Layer Dedup, `feature_flags`) | Fire **Expansion Signal** at `>= 85%` Bank/Posting quota utilization → prompt Admin/Sales upgrade or self-serve tier prompt |
| **UC-10** | Recruiter | Which questions in my Bank best predict hires, and where is my hiring pipeline leaking? | `job_postings`, `applications` (`status`, `decided_at`, `interview_deadline`), `interviews`, `interview_questions`, `core_questions.source_bank_question_id`, `reusable_questions`, `question_topics` | **Hiring Funnel & SLA Lags**, **Question Discrimination Index (Approved vs Rejected)**, **Coins per Approved Candidate**, **Reuse ROI ($ / hrs saved)**, **Market Benchmarks** | Highlight bottleneck stage (`CV lag > 48h`), flag low-discrimination or overly hard questions (`pass rate < 15%`), suggest Bank imports (`$0` AI) |
| **UC-11** | Candidate | Am I actually improving across technical topics and cognitive rigor? | `interviews` (`type='practice'`, `score_outcome`), `score_details`, `interview_criterion_scores`, `roadmaps`, `roadmap_items`, `roadmap_assessments`, `reusable_questions.difficulty` | **Multi-Axis Skill Radar**, **Bloom's Cognitive Mastery**, **Learning Velocity**, **Interview Readiness Index (0–100)**, **Weakest-Link Diagnostics** | Recommend exact `roadmap_item_id` (`focus_item_id`) with 1-click focused practice launch for lowest-scoring high-impact area |

---

## 2. Critical Codebase Audit & Schema Fixes Required (`WS-2` Prerequisites)

Inspection of the Go backend (`api/internal/...`) and migrations (`000001`–`000057`) revealed **8 concrete gaps** that must be fixed in `WS-2` before any FinOps cap or financial dashboard can be trusted:

| # | Verified Finding in Actual Codebase | Risk / Distortion Caused | Required Fix in `WS-2` |
|---|---|---|---|
| **F1** | `loggedModel.Stream` (`api/internal/pkg/ai/logged_model.go:43-48`) only logs stream open; it **never reads `ResponseMeta.Usage`** from stream chunks (only `Generate` at lines `32-35` does). | Streaming LLM responses are silently **unmetered ($0 logged)**, causing up to 40–70% invoice undercounting. | Wrap the returned `*schema.StreamReader[*schema.Message]` to accumulate `Usage` (`PromptTokens`, `CompletionTokens`, `CachedTokens`, `ReasoningTokens`) from the final chunk / EOF; fall back to `is_estimated = true` tokenizer estimate only when provider omits usage. |
| **F2** | `llmbudget` (`api/internal/pkg/llmbudget/llmbudget.go:64, 91`) truncates `day` to **UTC midnight** (`b.now().UTC().Truncate(24 * time.Hour)`) and displays *"resets at midnight UTC"*, while `wallet/service/revenue_report.go:14` reports in **Vietnam (`UTC+07:00`)**. | Daily AI cost & call charts split Vietnam business days across two UTC dates, confusing Finance & users. | Standardize `llm_usage`, `budget_state`, `daily_business_metrics`, and user-facing `ErrExceeded()` copy on **`Asia/Ho_Chi_Minh` (`UTC+07:00`) midnight**. |
| **F3** | `llmbudget` (`api/internal/pkg/llmbudget/llmbudget.go:50`) reads static startup `cfg.LLM.UserDailyCallBudget` (`config.go:181`) and **ignores** `business_settings.daily_ai_actions_limit` + `user_configs.daily_ai_actions_limit` added in Migration `000056`. | Admin per-user plan tier quotas (`starter=100`, `growth=500`, `enterprise=2500`, `scholarship=200`, `vip=1000`) and live Business Settings changes are not enforced by `llmbudget.Guard`. | Resolve effective per-user daily AI limit at runtime via `COALESCE(user_configs.daily_ai_actions_limit, business_settings.daily_ai_actions_limit)` (cached short-TTL / invalidated on `admin_audit_logs` write). |
| **F4** | `transactions` (`000006` + `000023`) has **no `kind` enum column**. `wallet/repository/query/admin.sql` must parse `idempotency_key LIKE 'adj1:%'`, `'mkt1:%'`, `payos_order_code <> ''`, and `description LIKE '%refund%'`. | Brittle string matching breaks analytics if descriptions localize/change, and conflates admin coin grants, refunds, and marketplace P2P trades. | Add `transactions.kind` enum (`top_up`, `slot_fund`, `slot_refund`, `practice_spend`, `avatar_slot_spend`, `marketplace_transfer`, `admin_grant`, `admin_clawback`) + idempotent backfill SQL. |
| **F5** | Avatar Marketplace (`000036`, `mkt1:`) is peer-to-peer with **0% platform fee**. | Counting `marketplace_transfer` volume in gross/recognized revenue inflates SaaS revenue artificially. | Strictly exclude `marketplace_transfer` from Platform Recognized Revenue; track separately as **GMV (Gross Merchandise Value)** and Coin Velocity driver. |
| **F6** | `job_postings.interview_slot_price` (`000041`) and `user_configs` (`000056`: `interview_slot_price_coins`, `practice_price_coins`) are configurable per user and locked per posting at funding time (`NULL` = legacy `1` coin). | Hardcoding `1 coin/slot` or `5 coins/practice` miscalculates revenue, refunds, and tier subsidies. | Compute slot revenue/refunds using `COALESCE(job_postings.interview_slot_price, 1)` and practice revenue/subsidy using actual `transactions.amount` vs effective system default `business_settings.practice_price_coins`. |
| **F7** | `interview.stt_provider` (`docs/compliance/llm-processors.md:19`) currently wires only `fake`, and `interviews.score_outcome` (`000034`) can be `'withheld'` (`score IS NULL`) even when `evaluation_status = 'completed'`. | Averages or cost-per-graded-interview divide by zero or misclassify `withheld` / `fake` STT rows. | Tag `fake` provider calls with `is_test = true` (`$0` cost), wire STT metering interface for real production rollout, and separate `score_outcome IN ('complete','partial')` vs `'withheld'` in all quality/readiness KPIs. |
| **F8** | `reusable_questions` (`000045`–`000054`) tracks `import_count` and `core_questions.source_bank_question_id`, but Question Bank `BulkSavePreview`/`BulkClassify` AI calls are not yet attributed to `posting_id` or `framework_id` in cost logs. | Cannot quantify ROI of `blooms-taxonomy` / `webbs-dok` RAG auto-categorization or Layer-4 semantic dedup calls vs `$0` reuse savings. | Include `feature = 'bank_classify' | 'bank_semantic_dedup'` and optional `framework_id` / `posting_id` metadata on `api_usage_events`. |

---

## 3. Data Foundation, Warehouse Modeling & Accounting Single Source of Truth

### 3.1 Architecture Flow: Operational Metering → Aggregation → Governance & Insights

```mermaid
flowchart LR
    subgraph App["Go API Runtime (Metered Boundaries)"]
        LLM["LLM Generate & Stream (Gemini / Groq / Clef / Azure)"]
        TTS["Azure AI Speech TTS (+ S3/MinIO Cache)"]
        STT["Speech-to-Text & Video Analysis"]
        CFG["2-Tier Config Resolver (business_settings + user_configs)"]
    end

    subgraph Guard["FinOps Governance Layer"]
        RES["Atomic Reserve -> Settle (budget_state)"]
        OUT["Transactional Outbox + Silent-Meter Watchdog"]
    end

    subgraph Raw["PostgreSQL Raw Operational Ledger"]
        AUE["[NEW] api_usage_events (nano_usd, zero PII)"]
        ARC["[NEW] api_rate_cards (versioned)"]
        TXN["transactions (with kind enum) & wallets"]
        PROD["users, user_configs, job_postings, applications, interviews, reusable_questions, roadmaps"]
    end

    subgraph Marts["Nightly + Live Analytical Marts (Vietnam UTC+07:00)"]
        DBM["[NEW] daily_business_metrics (last 3 days recomputed)"]
        DUPS["[NEW] daily_user_plan_snapshots (tier & subsidy attribution)"]
        REC["[NEW] provider_reconciliations & alert_events"]
    end

    subgraph Surfaces["Dashboards, Alerts & Client Suites"]
        ADM["Admin D1-D6 + Alert Routing (Email/Telegram)"]
        C1["Recruiter C1: Hiring Insights (Company-Isolated + k-Anon Benchmarks)"]
        C2["Candidate C2: My Progress & Readiness Index"]
    end

    LLM & TTS & STT --> RES
    CFG --> RES
    RES --> OUT --> AUE
    ARC --> AUE
    AUE & TXN & PROD --> DBM & DUPS & REC
    DBM & DUPS & REC --> ADM & C1 & C2
```

### 3.2 Core Tables (Existing Ground Truth + `[NEW in WS-2]`)

#### A. `[NEW in WS-2]` FinOps & Analytical Tables

1. **`api_usage_events`** — Immutable append-only ledger; **one row per external API attempt** (including retries, fallbacks, and cache hits).
   - **Identity & Time**: `id` (`uuid PK`), `occurred_at` (`timestamptz UTC`), `vietnam_day` (`date` generated/stored in `Asia/Ho_Chi_Minh`), `idempotency_key` (`text UNIQUE` for outbox replay safety).
   - **Routing & Product Feature**: `service` (`llm` | `tts` | `stt` | `decision` | `video`), `provider` (`gemini` | `groq` | `cloudflare` | `azure_foundry` | `azure_speech` | `fake`), `model_or_voice` (`text`), `feature` (`jd_extraction` | `jd_pdf_read` | `question_bank_gen` | `bank_classify` | `bank_semantic_dedup` | `roadmap_gen` | `follow_up_decision` | `follow_up_gen` | `rubric_grading` | `hiring_advice` | `video_analysis` | `tts_question` | `stt_answer`), `attempt_no` (`smallint`), `is_fallback` (`boolean`), `fallback_from_provider` (`text?`), `fallback_reason` (`text?`).
   - **Granular Metered Units**: `input_tokens` (`int`), `cached_input_tokens` (`int`), `output_tokens` (`int`), `reasoning_tokens` (`int` — *Gemini 2.5 / GPT-5 reasoning tokens billed at output rate*), `audio_seconds` (`numeric(10,3)`), `tts_characters` (`int`), `calls` (`int DEFAULT 1`).
   - **Exact Pricing & Outcome**: `cost_nano_usd` (`bigint` — `1 USD = 1,000,000,000`, avoids float drift on `$0.00001` calls), `primary_would_cost_nano_usd` (`bigint?` — for Fallback Uplift / Cache Savings calculation), `rate_card_id` (`uuid FK -> api_rate_cards`), `outcome` (`success` | `failed` | `timeout` | `rate_limited` | `invalid_output` | `cache_hit`), `latency_ms` (`int`), `is_estimated` (`boolean`).
   - **Privacy-Safe Attribution Context**: `actor_hash` (`text` — keyed HMAC-SHA256 of `user_id`; unlinkable/rotated on GDPR/PDP erasure), `user_role` (`candidate` | `recruiter` | `admin` | `system`), `plan_tier_snapshot` (`text?` — `starter` | `growth` | `enterprise` | `scholarship` | `vip` | `default`), `has_price_override` (`boolean`), `job_posting_id` (`uuid?`), `interview_id` (`uuid?`), `interview_type` (`practice` | `recruitment` | `NULL`), `framework_id` (`uuid?`), `is_test` (`boolean DEFAULT false`).
   - **Zero PII / Content Guarantee**: Never stores prompts, CVs, answers, transcripts, names, emails, or audio payloads.

2. **`api_rate_cards`** — Versioned unit prices (`provider`, `model_or_voice`, `service`, `effective_from`, `effective_to`, `usd_per_1m_input`, `usd_per_1m_cached_input`, `usd_per_1m_output`, `usd_per_1m_tts_chars`, `usd_per_hour_stt`, `usd_per_call`, `created_by`). Old events remain permanently linked to their historical `rate_card_id`.

3. **`budget_state`** — Multi-instance safe PostgreSQL row(s) holding atomic platform-level daily (`vietnam_day`) and monthly (`vietnam_month`) spend: `spent_nano_usd`, `reserved_nano_usd`, `cap_nano_usd`, `emergency_reserve_pct`, `updated_at`.

4. **`daily_business_metrics`** — Nightly pre-aggregated mart keyed by `vietnam_day` (recomputes **trailing 3 days** idempotently at `00:15 ICT` to absorb late rubric grading, async video analysis, and PayOS webhooks; today's slice merges pre-computed base + live query). Stores cash VND, recognized VND, coin liability VND, API cost nano-USD by service/feature, fallback uplift, cache savings, interview counts (completed / abandoned / timed_out / withheld), and active users.

5. **`daily_user_plan_snapshots`** — Daily snapshot per pseudonymous `actor_hash` (`vietnam_day`, `user_role`, `plan_tier`, `practice_price_coins_effective`, `slot_price_coins_effective`, `question_bank_limit_effective`, `active_bank_count`, `ai_actions_used`, `ai_actions_limit_effective`, `api_cost_nano_usd`, `recognized_spend_coins`, `subsidy_coins`, `is_active_day`) powering W1–W12 cohort retention, tier P&L, and expansion signals without heavy runtime joins.

6. **`provider_reconciliations`** — Monthly vendor invoice cross-check (`provider`, `billing_month`, `invoiced_usd`, `metered_usd`, `variance_usd`, `variance_pct`, `invoice_ref`, `notes`, `reconciled_by`, `reconciled_at`).

7. **`alert_events` & `insight_nudges`** — Durable log of fired operational alerts (with `dedup_key` & `cooldown_until`) and automated PLG/client nudges (e.g., `"85% Question Bank Quota"` upsell or `"72h Unreviewed Funded Posting"` reminder) with `delivered_at`, `acknowledged_at`, and `conversion_outcome`.

#### B. Key Existing Schema Extensions `[UPDATED in WS-2]`
- `transactions`: add `kind` enum (`top_up`, `slot_fund`, `slot_refund`, `practice_spend`, `avatar_slot_spend`, `marketplace_transfer`, `admin_grant`, `admin_clawback`) + backfill from `payos_order_code`, `idempotency_key` (`adj1:`, `mkt1:`), `"from"`, `"to"`, and `description`.
- `business_settings` (append-only versioned `000041` + `000056`): extend with FinOps governance columns: `daily_ai_budget_usd_cents` (or `daily_ai_cap_nano_usd`), `monthly_ai_cap_nano_usd`, `budget_warning_pct` (default `80`), `emergency_reserve_pct` (default `10`), `per_interview_ceiling_nano_usd`, `usd_vnd_fx_rate` (`numeric(10,2)`), and `ai_kill_switch` (`boolean DEFAULT false`).

---

### 3.3 Canonical Metric & Accounting Dictionary (Single Source of Truth)

> **Global Rules**: All monetary/operational reporting uses **`Asia/Ho_Chi_Minh` (`UTC+07:00`)** calendar days, excludes `is_test = true`, and enforces **`n >= 5`** minimum sample size for percentages/averages (`"Insufficient data"` otherwise).

| Metric | Business Definition | Exact Formula | Granularity & Edge Cases | Decision Trigger |
|---|---|---|---|---|
| **API Cost (USD & VND)** | Actual variable spend on external AI/Speech providers. | `USD = Σ cost_nano_usd ÷ 1e9`<br>`VND = USD × effective_fx_rate` | Exclude `is_test = true` (`fake` STT). Include retries & fallbacks; `cache_hit` = `0`. | Alert Ops/FinOps if daily spend hits `>= 80%` cap or 7d moving avg jumps `> +35%`. |
| **Cash Revenue (VND)** | Gross cash collected from PayOS top-ups in period. | `Σ paid_vnd` where `kind = 'top_up' AND status = 'success'` | Optionally report `Net of 10% VAT = Cash ÷ 1.10`. Exclude `pending`/`failed`/`cancelled`, `adj1:`, and `mkt1:`. | Reconcile daily against PayOS paid order export; investigate if gap `> 0`. |
| **Coin VND Value** | Weighted average cash realization per paid coin. | `Σ Cash Revenue (VND) ÷ Σ coins_sold` (rolling 90d paid `top_up` only) | **Strictly exclude** `admin_grant` (`adj1:`), refunds, and seed coins so free mints never dilute paid coin value. | Recalculate daily; flag if promotional packages drop Coin VND Value below Break-Even Coin Price. |
| **Recognized Revenue (VND)** | Revenue earned when a paid service is *consumed*, not merely pre-paid. | `(Practice_Paid_Coins + Recruitment_Consumed_Slots × slot_price + Avatar_Slot_Coins) × Coin_VND_Value` | **Recruitment consumption trigger**: first `interviews(type='recruitment')` start for an application (never on `slot_fund`, never on `slot_refund`). **Practice**: `transactions.amount` on `practice_spend` (0 for `scholarship`/`vip` free starts). | Core top-line P&L metric on `D1`; divergence `> 30%` vs Cash Revenue indicates growing unused slot backlog. |
| **Deferred Coin Liability (VND)** | Unredeemed platform obligation held by users & open postings. | `(Σ wallets.balance + Σ unconsumed_funded_slots × COALESCE(job_postings.interview_slot_price, 1)) × Coin_VND_Value` | `unconsumed_funded_slots = MAX(0, interview_slot - started_recruitment_interviews)` for non-closed postings. Refunding unused slots at posting close moves liability back to `wallets.balance` with **0 revenue impact**. | Track Liability Coverage Ratio (`Cash Bank Balance >= Deferred Liability`); flag Liability aged `> 180d` for breakage/expiry policy review. |
| **AI Contribution Margin %** | Profitability after variable AI/speech API cost (explicitly excludes infra/S3/PayOS fees). | `(Recognized Revenue VND − API Cost VND) ÷ Recognized Revenue VND × 100` | Returns `NULL` ("N/A — Fully Subsidized") if `Recognized Revenue = 0` (e.g., `scholarship` cohort). | Alert Executive if platform blended margin `< 50%` or any paid tier (`starter`/`growth`/`enterprise`) falls `< 35%`. |
| **Cost per Graded Interview** | True AI unit cost to deliver and rubric-grade one completed session. | `Σ cost_nano_usd(completed & evaluation_status='completed') ÷ COUNT(graded_interviews)` | Track **Abandoned / Timed-Out Waste ($)** separately for sessions with `end_reason IN ('abandoned','left','timed_out')` or `evaluation_status='failed'`. | Feeds Break-Even Simulator (`D3`); alert if Practice cost/interview rises `> +20%` WoW. |
| **Override Subsidy Cost (VND/USD)** | Revenue foregone + actual API cost absorbed from `user_configs` discounts (`practice_price_coins=0` or discounted slot price) & `adj1:` grants. | `Foregone_VND = Σ MAX(0, sys_default_price − user_effective_price) × Coin_VND_Value`<br>`Absorbed_API_USD = Σ API Cost of 0-coin sessions` | Computed per `plan_tier` (`scholarship`, `vip`, custom overrides) and per `admin_audit_logs` grant event. | Cap or alert if unmonetized `scholarship`/`vip` subsidy exceeds budget allocation (`> 15%` of gross profit). |
| **Break-Even Coin Price (VND)** | Minimum VND/coin needed so 1 standard session covers its AI cost + target margin. | `(Cost_per_Graded_Interview_USD × FX) ÷ (Coins_Charged × (1 − Target_Margin%))` | Computed separately for Practice (`default 5 coins`) and Recruitment (`default 1 coin/slot`). | Red warning in `D3` whenever `Current Coin VND Value < Break-Even Coin Price` (e.g., if `1 coin = 1,000 VND` cannot cover GPT-5.4 + Azure TTS). |
| **Structural Savings ($)** | Real USD avoided by Question Bank reuse, TTS cache, Dedup, and Model Tiering. | `Σ(bank_reused_questions × avg_gen_cost_per_q) + Σ(tts_cache_hits × would_cost) + Σ(dedup_prevented_bloat)` | Provenance tracked via `core_questions.source_bank_question_id IS NOT NULL` & `api_usage_events.outcome='cache_hit'`. | Highlight on `D1`/`D2` & Recruiter `C1` (*"Saved $X / Y hours via Question Bank reuse"*). |
| **Invoice Variance %** | Accuracy of internal metering vs external vendor billing statements. | `|metered_usd − invoiced_usd| ÷ invoiced_usd × 100` | Computed monthly per provider in `provider_reconciliations`. | **`P1` Alert if `> 10%`** → audit `rate_cards`, `Stream` token capture, and `is_estimated` ratio. |
| **Golden-Set Grading Consistency (σ)** | Reproducibility of rubric scoring across re-runs or model upgrades. | `Mean(SD across k=3 re-grades per item on 20-item golden set)` | Target `<= 0.50` on 0–10 normalized scale (or `<= 5.0` on 0–100 `interviews.score` scale). | **Deployment Gate**: block switching `ai.evaluation` model if `σ > 0.50` or mean drift `> 0.4`. |
| **AI vs Human Agreement %** | Alignment between AI rubric ranking and Recruiter `approved`/`rejected` decisions. | `% of decided postings (with >= 5 interviewed & >= 1 approved) where Approved candidates rank in Top-k by `interviews.score` (or `application_ai_advice.verdict` matches)` | Exclude `score_outcome = 'withheld'` and `injection_flagged = true` unless explicitly auditing flags. | Investigate rubric calibration or model bias if Agreement `< 70%` over rolling 30 days. |
| **Time to Decision (SLA)** | Recruiter responsiveness after candidate interview window closes. | `applications.decided_at − MAX(interview_deadline)` per posting (note: final decisions also open early once intake is closed and no `interview_eligible` applications remain; fallback `completed_at` if no deadline) | Report **Median (p50)** and **p90** (hours/days) so outliers don't skew averages. | Surface bottleneck badge in `C1` if posting Decision Lag `> 72h` after deadline. |

---

## 4. AI FinOps Governance: Cost Control, Reserve→Settle & Graceful Degradation

### 4.1 Atomic Reserve → Settle Pattern & Per-User Daily AI Quota

To eliminate race-condition budget overshoots under concurrent requests (e.g., 10 candidates starting interviews simultaneously when `$0.20` remains in the daily cap), RoleCue replaces post-hoc counting with **Atomic Reserve → Settle**:

```mermaid
sequenceDiagram
    autonumber
    actor User as Candidate / Recruiter
    participant API as Go Feature Service
    participant Cfg as 2-Tier Config & llmbudget
    participant Bgt as budget_state Postgres
    participant AI as AI Provider
    participant Outbox as Outbox & api_usage_events

    User->>API: Start Paid Practice / AI Action
    API->>Cfg: Resolve effective daily_ai_actions_limit (user_configs ?? business_settings)
    Cfg-->>API: Quota OK (Vietnam 00:00 reset)
    API->>Bgt: Atomic RESERVE max_est_nano_usd (Check < cap - emergency_reserve)
    alt Cap Reached & Non-Essential Feature
        Bgt-->>API: 429 / 503 Graceful Degradation (Block new gen; Bank import still works!)
    else Reservation Granted
        Note over API: For Paid Practice: Budget Check -> Coin Debit -> Start Session
        API->>AI: Invoke Generate / Stream / TTS / STT
        AI-->>API: Response + Usage Metadata (input, cached, output, reasoning)
        API->>Bgt: Atomic SETTLE (actual_cost_nano_usd, release unused reserve)
        API->>Outbox: Persist immutable api_usage_events row (zero PII)
    end
```

**Mandatory Ordering & Guardrails**:
1. **Strict Paid-Session Sequence**: For paid Practice starts, execution MUST follow **`Budget Check & Reserve → Coin Debit → Start Session`** (coupled with `interviews.start_key` idempotency) so a candidate is never charged coins for a blocked AI session, and an AI cap block never leaks wallet funds.
2. **2-Tier Per-User Daily AI Cap**: `llmbudget.Guard` resolves `COALESCE(user_configs.daily_ai_actions_limit, business_settings.daily_ai_actions_limit)` against `llm_usage` aligned to **`Asia/Ho_Chi_Minh` midnight**.
3. **Feature Flag Enforcement**: Before calling AI-powered Question Bank endpoints (`BulkClassify`, `question_bank_gen`) or Candidate features (`ai_practice_feedback`, `roadmap_access`), check `user_configs.feature_flags` (`!== false` default) so Admin disablement immediately prevents AI spend.

### 4.2 Per-Interview Cost Ceiling & Retry Storm Circuit Breaker

- Each live interview (`interviews.id`) tracks cumulative `session_cost_nano_usd` in memory + `api_usage_events`.
- If a single session hits **`per_interview_ceiling_nano_usd`** (configured in `business_settings`, e.g., `$0.15` for practice / `$0.25` for recruitment) due to verbose answers, retry loops, or Clef fallback storms:
  1. **Follow-up questions automatically disable** (`follow_ups = 0`) for the remaining turns of that session.
  2. **TTS falls back to text-only prompt delivery** if speech cost exceeds the ceiling, guaranteeing the live session finishes cleanly without draining the platform emergency reserve.

### 4.3 Metering Reliability & Silent-Meter Watchdog

- `api_usage_events` writes via an in-transaction or buffered **Transactional Outbox** with exponential retry — transient DB hiccups cannot drop spend telemetry.
- **Silent-Meter Watchdog**: Background monitor runs every 5 minutes; if `interviews` started/completed or `POST /bulk-save/classify` / `role-profiles` requests occurred in the last **30 minutes** (`> 5` requests) while `COUNT(api_usage_events) = 0`, fire a **`P0` Silent-Meter Alert** immediately so API traffic can never run unmetered.

### 4.4 3-Level Graceful Degradation (Audited `business_settings`)

All FinOps thresholds (`daily_ai_cap_nano_usd`, `monthly_ai_cap_nano_usd`, `budget_warning_pct`, `emergency_reserve_pct`, `per_interview_ceiling_nano_usd`, `usd_vnd_fx_rate`, `ai_kill_switch`) live in the append-only versioned **`business_settings`** table (`000041`+) so every change is audited and immutable historically.

```mermaid
stateDiagram-v2
    [*] --> Healthy
    Healthy --> Warning : "Spend >= 80% of Cap"
    Warning --> CapReached : "Spend >= 100% (10% Reserve Active)"
    CapReached --> EmergencyExhausted : "Spend >= 100% + Emergency Reserve"
    Healthy --> CapReached : "Admin AI Kill Switch ON"
    Warning --> Healthy : "Vietnam Midnight Reset (00:00 ICT)"
    CapReached --> Healthy : "Vietnam Midnight Reset (00:00 ICT)"
    EmergencyExhausted --> Healthy : "Vietnam Midnight Reset (00:00 ICT)"
```

| Budget Level | Platform Behavior & User Experience |
|---|---|
| **`< 80%` (Healthy)** | Full capability across all routes (`azure_foundry`, `groq`, `cloudflare`, `gemini`, `azure_speech`). |
| **`80% – 99%` (Warning)** | Normal service continues. Amber Admin banner + **1 deduplicated alert per threshold per day** (Email / Telegram) showing **Burn Velocity ETA**. |
| **`>= 100%` (Cap Reached — 10% Emergency Reserve Active)** | **Protected**: In-flight live interviews + core rubric grading finish cleanly.<br>**Paused first (graceful fallback)**: Optional follow-ups (`0`), on-demand `application_ai_advice`, async `application_video_analyses`, RAG LLM classify (falls back to deterministic keyword framework chunks in `BulkClassify` for `$0`!).<br>**Blocked cleanly**: New AI Question Generation, JD Extraction, Roadmap Generation, new Practice starts.<br>**Unaffected (`$0` AI)**: **Question Bank manual authoring & `ImportFromBank` into Job Postings continue working seamlessly!** |
| **`>= 100% + Reserve` (or Kill Switch)** | New core rubric grading queues cleanly (`evaluation_status = 'pending'` / UI badge `"Scoring delayed"`). Postings with ungraded interviews warn Recruiters before final decision; ungraded Practice sessions exceeding `N` days auto-refund coins cleanly via ledger (`slot_refund` / `practice_spend` reversal). |

---

## 5. SaaS Unit Economics, Plan-Tier Profitability & Override Impact Analytics

Migrations `000055`, `000056`, and `000057` transformed RoleCue from flat global pricing into a **configurable multi-tier SaaS platform** (`plan_tier`: `starter`, `growth`, `enterprise`, `scholarship`, `vip`, plus custom per-user overrides and `adj1:` admin coin adjustments). Section 5 defines the exact financial analytics needed to govern this pricing model.

### 5.1 Plan-Tier P&L (`starter`, `growth`, `enterprise`, `scholarship`, `vip`)

Every account resolves its effective tier via `COALESCE(user_configs.plan_tier, 'default_' || users.role)`. Admin `D3` computes a monthly & daily **Plan-Tier P&L Table**:

| Plan Tier | Role | Preset Quotas (`account-details-sheet.tsx`) | Revenue Basis | Primary Cost Drivers | Target Margin & Decision Rule |
|---|---|---|---|---|---|
| **`default_recruiter` / `starter`** | Recruiter | `100` Bank · `10` Postings · `1` coin/slot · `100` AI/day | Consumed recruitment slots + avatar slots | `question_bank_gen`, `jd_extraction`, `rubric_grading`, `tts_question`, `hiring_advice` | Target `>= 55%`. If negative at `1 coin/slot`, raise `interview_slot_price_coins` or cap `question_bank_size`. |
| **`growth`** | Recruiter | `500` Bank · `50` Postings · `1` coin/slot · `500` AI/day | High slot throughput + Bank reuse | `bank_classify`, `bank_semantic_dedup`, `rubric_grading`, `video_analysis` | High Question Bank reuse (`import_count`) should drive **higher** margin (`>= 65%`) than `starter`. |
| **`enterprise`** | Recruiter | `5,000` Bank · `250` Postings · `1` coin/slot · `2,500` AI/day | Bulk slot volume / negotiated custom `interview_slot_price_coins` | Heavy `video_analysis`, `rubric_grading`, high `daily_ai_actions_limit` | Alert Account Manager if custom discounted `interview_slot_price_coins` compresses margin `< 40%`. |
| **`default_candidate`** | Candidate | `5` coins/practice · `100` AI/day | `practice_price_coins` consumption | `jd_extraction`, `roadmap_gen`, `follow_up`, `rubric_grading`, `tts_question` | Target `>= 60%`. Monitor abandoned-session waste % (`end_reason='abandoned'`). |
| **`scholarship`** | Candidate | **`0` coins/practice** · `200` AI/day | `$0` direct practice rev (funded via B2B/marketing budget) | Full practice AI stack | **Pure Subsidy Tier**: measure `Cost/Active Scholar` and `% converting to Recruitment Applications / Hires`. |
| **`vip`** | Candidate | **`0` coins/practice** · `1,000` AI/day | `$0` direct practice rev (high-quota override) | Heavy daily AI loops (`1,000/day`) | **High Leakage Risk**: enforce strict per-user monthly USD ceiling (`$3.00/mo`); auto-flag `> p95` burn. |

### 5.2 Override Subsidy Cost & Leakage Tracking

When an Admin modifies `user_configs.practice_price_coins = 0` or discounts `interview_slot_price_coins` below `business_settings` defaults, RoleCue incurs **two distinct economic impacts**:
1. **Foregone Coin Revenue (Opportunity Subsidy)**:
   $$\text{Foregone VND} = \sum_{\text{sessions}} \max(0, P_{\text{system}} - P_{\text{user\_override}}) \times \text{Coin VND Value}$$
2. **Direct Uncovered API Cost (Hard Cash Burn)**:
   $$\text{Uncovered API Cost (USD)} = \sum_{u \in \text{0-coin overrides}} \text{API Cost}(u) - \frac{\text{Paid Spend}(u)}{\text{FX}}$$

- Every override change in `admin_audit_logs` (`action = 'user_config_update'`) links `before_state` and `after_state` to subsequent 30-day spend, creating an **Override Impact Ledger** so Executives see: *"Scholarship & VIP overrides consumed $X USD in API calls and subsidized Y interviews this month (`Z%` of total platform profit)."*

### 5.3 Coin Velocity, Breakage, Liability Aging & Margin-by-Feature

To keep wallet economics honest (`D4` & `D3`):
- **Coin Velocity**: $\frac{\text{Coins Consumed (30d)}}{\text{Avg Outstanding Wallet + Funded Slot Balance (30d)}}$. Healthy SaaS target: `>= 0.8x/month` (coins bought are actively used, indicating real product engagement rather than dead prepaid balances).
- **Deferred Liability Aging Buckets**: Segment unspent user `wallets.balance` by time since user's last coin transaction (`0–30d`, `31–90d`, `91–180d`, `>180d`).
- **Estimated Breakage (Unclaimed Liability)**: Coins sitting idle `> 180 days` on inactive accounts (`last_seen_at > 180d`). Tracked strictly as a **memo KPI** — never silently recognized as cash revenue without explicit Terms-of-Service expiry accounting.
- **ARPU & ARPPU (VND / Month)**:
  - `ARPU` = Total Cash Revenue ÷ Monthly Active Users (by role).
  - `ARPPU` = Total Cash Revenue ÷ Unique Paying Users in month (`transactions(kind='top_up', status='success')`).
  - **Payer Conversion Rate %** = Unique Payers ÷ Active Users (exclude `scholarship`/`vip` from denominator when measuring organic Candidate conversion).
- **Margin-by-Feature Matrix**: Cross-tabulate Coin Consumption (`transactions.kind`) against `api_usage_events.feature`:
  - `practice_interview` (Coins: `practice_spend` vs AI Cost: `jd_extraction` + `roadmap_gen` + `follow_up*` + `rubric_grading` + `tts_question`)
  - `recruitment_interview` (Coins: `slot_fund` consumed vs AI Cost: `rubric_grading` + `follow_up*` + `tts_question` + amortized `question_bank_gen` + `hiring_advice` + `video_analysis`)
  - `avatar_storage` (Coins: `avatar_slot_spend` vs `$0` AI cost → ~99% software gross margin buffer!)

### 5.4 Break-Even Pricing Model & Read-Only What-If Simulator (`D3`)

The `D3` **What-If Pricing Simulator** reads live 30-day trailing averages (Cost per Graded Interview, Follow-ups per Question, Average Questions per Interview, Coin VND Value, FX Rate) and lets Finance test parameter adjustments **without mutating production `business_settings`**:
- *Inputs*: `practice_price_coins`, `interview_slot_price_coins`, `core_questions` (`1..20`), `follow_ups_per_question` (`0..3`), `ai.evaluation` model tier (`gpt-5.4` vs `gpt-oss-120b` vs `gemini-3.1-flash-lite`), `tts_cache_hit_rate %`.
- *Outputs*: Projected **Cost per Session (VND)**, **Break-Even Coin Price**, **Contribution Margin %**, and **Monthly Net Profit Delta (VND)** at current volume.

### 5.5 Admin Coin Grant (`adj1:`) ROI & Payback

Every manual credit (`transactions.idempotency_key LIKE 'adj1:%'`, `from = 'system'`) logged via `admin_audit_logs` (`action = 'wallet_adjust'`) is evaluated at **D+30 post-grant**:
- **Grant Conversion Rate %**: `% of granted users who subsequently execute a PayOS top_up within 30 days`.
- **Grant Payback Ratio**: `(Post-Grant Paid Cash Revenue − Post-Grant API Cost) ÷ (Grant Coins × Coin VND Value)`. Flags whether support goodwill grants or promotional seed coins generate net-positive LTV or pure burn.

---

## 6. Product-Led Growth (PLG), Retention Cohorts & Churn/Expansion Intelligence

### 6.1 Activation & Time-to-First-Value (TTFV) Funnels

RoleCue operates a **two-sided funnel** (`D5`) grounded directly in verified database timestamps:

| Side | Funnel Stages (Exact Timestamp Source) | Core Activation Milestone ("Aha! Moment") | Target TTFV SLA |
|---|---|---|---|
| **Recruiter** | 1. Sign Up (`users.created_at`)<br>2. Onboarding Complete (`onboarding`)<br>3. Draft Posting + Questions (`job_postings.created_at`, `core_questions`)<br>4. Submitted & Approved (`review_submitted`, `status='open'`)<br>5. Funded Slots (`published_at`)<br>6. **1st Candidate Interviewed & Decided** (`applications.decided_at`) | **First Posting Funded & >= 1st Application Interviewed** (or **>= 5 Questions Saved to Private Bank**) | `<= 72 hours` from sign-up to 1st Funded Posting; `<= 10 days` to 1st Interviewed Candidate |
| **Candidate** | 1. Sign Up (`users.created_at`)<br>2. Role Profile Created (`role_profiles.created_at`)<br>3. Roadmap Generated (`roadmaps.generation_status='ready'`)<br>4. 1st Top-Up or Scholarship Grant (`transactions`)<br>5. **1st Graded Practice Completed** (`interviews.completed_at`)<br>6. **2nd Practice / Focused Topic Retry** (`interviews.focus_item_id IS NOT NULL`) | **1st Graded Practice Completed with Criterion Breakdown** (`score_outcome IN ('complete','partial')`) | `<= 24 hours` from sign-up to 1st Completed Practice |

### 6.2 Retention Cohorts & Stickiness

- **Weekly Cohort Retention (W1–W12)** & **Milestone Retention (D1 / D7 / D30)**:
  - **Recruiter Active Definition**: Created/edited a posting, reviewed an application, saved/imported Question Bank items, or viewed a candidate evaluation.
  - **Candidate Active Definition**: Started/completed a practice or recruitment interview, viewed Roadmap progress, or applied to a job posting.
- **Stickiness Ratios**: `DAU / MAU` and `WAU / MAU`, segmented by `role` (`recruiter` vs `candidate`) and `plan_tier` (`starter` / `growth` / `enterprise` vs `default` / `scholarship` / `vip`).
- **Hypothesis Validated by Analytics**: Recruiters with `>= 10` items in `reusable_questions` or `import_count >= 1` show materially higher W8 retention than Recruiters regenerating questions from scratch every posting.

### 6.3 Feature Adoption Matrix (Grounded in Migrations `000045`–`000057`)

| Product Capability | Primary Adoption KPI | Quality / Cost Correlation KPI |
|---|---|---|
| **Question Bank Reuse (`WS-1`)** | `% of Job Posting core_questions with source_bank_question_id IS NOT NULL` + `Avg import_count per Bank Question` | Posting setup AI cost reduction (`$0` per imported item) & faster time-to-publish (`published_at - created_at`) |
| **RAG Auto-Categorize (`000054`)** | `% of BulkSave batches invoking BulkClassify` + split across `blooms-taxonomy` vs `webbs-dok` vs custom frameworks | Manual override rate (how often Recruiter changes AI-suggested `topic_id`/`question_type`/`difficulty` before `BulkSaveConfirm`) |
| **4-Layer Deduplication** | Conflict Trigger Rate (`exact` vs `lexical` vs `semantic >= 0.78`) + Resolution Mix (`skip` vs `replace_old` vs `keep_both`) | Prevents duplicate Bank bloat toward `question_bank_limit` & avoids redundant AI semantic checks |
| **Hierarchical Taxonomy (`000050`–`000052`)** | `% of active Bank items assigned to a topic_id` + `% of Recruiters creating custom Level 3–6 subtopics` | Search/Import filter conversion rate inside `ImportFromBank` modal |
| **Per-User `feature_flags` (`000057`)** | Count of accounts with disabled flags (`ai_question_categorize`, `ai_question_generate`, `bulk_bank_save`, `ai_practice_feedback`, `roadmap_access`) | Delta in `daily_ai_actions` & W4 retention for flagged vs unflagged cohorts |
| **Candidate Learning Roadmap (`000035`)** | `% of Role Profiles with generation_status='ready'` + `% of Practice sessions using focus_item_id` | Score lift (`Δ score`) between Practice #1 and Focused Practice #2 on the same `roadmap_item_id` |

### 6.4 Automated Churn, Stall & Expansion Signal Engine

Rules evaluated daily against `daily_user_plan_snapshots`, `applications`, and `interviews` (writes to `[NEW] insight_nudges` with strict anti-spam cooldowns):

| Signal ID | Segment | Detection Condition (Exact Query Logic) | Signal Type | Automated Action / Nudge |
|---|---|---|---|---|
| **SIG-EXP-01** | Recruiter (`starter` / `growth`) | `active_bank_count >= 0.85 * question_bank_limit` OR `active_postings >= 0.85 * max_active_job_postings` | **Expansion / Upsell** | In-app banner + Admin Sales alert: *"Recruiter at 85%+ Question Bank / Posting quota — prime candidate for Growth (500 Bank) or Enterprise (5,000 Bank)."* |
| **SIG-EXP-02** | Recruiter | Hits `daily_ai_actions_limit` `>= 2 days` in trailing 7 days | **Expansion / Friction** | Surface quota-upgrade recommendation to Admin & prompt Recruiter to reuse Question Bank (`$0` AI actions). |
| **SIG-STL-01** | Recruiter | Posting `status='open'` with `interview_slot > 0`, `>= 3 pending applications`, and **0 CV approvals/rejections in 72 hours** | **Pipeline Stall** | Automated email/in-app nudge: *"You have N unreviewed applicants on funded slots — review now to avoid candidate drop-off."* |
| **SIG-STL-02** | Recruiter | Draft posting created with `0` `core_questions` and `review_submitted = false` for `> 48 hours` | **Onboarding Drop-Off** | Guided prompt offering 1-click **Import from Question Bank** or AI Question Generation. |
| **SIG-CHR-01** | Candidate | Completed Practice #1 with `score < 50` (or `score_outcome = 'withheld'`) and **no activity for 5 days** | **Churn Risk** | Automated Roadmap Nudge targeting weakest `roadmap_item_id` (*"Practice this 1 focused topic for 10 mins to raise your Readiness Index"*). |
| **SIG-CHR-02** | Candidate (`paid` or `scholarship`) | Wallet balance `>= practice_price_coins` (or free `0`) with `0` starts in `14 days` post-top-up | **Dormancy Risk** | Re-engagement nudge highlighting remaining coin balance / uncompleted Roadmap topics. |

---

## 7. Advanced AI FinOps, Multi-Provider Routing & Quality Intelligence

### 7.1 Granular Cost Breakdown & Streaming Attribution (`D2`)

Every `api_usage_events` row prices token/media dimensions accurately using the stamped `api_rate_cards` version:
$$\text{cost\_nano\_usd} = \left\lceil \frac{T_{\text{in}} \cdot R_{\text{in}} + T_{\text{cached}} \cdot R_{\text{cached}} + (T_{\text{out}} + T_{\text{reasoning}}) \cdot R_{\text{out}}}{10^6} \times 10^9 \right\rceil + \text{MediaCost}_{\text{TTS/STT/Video}}$$

- **Reasoning Token Visibility**: Gemini 2.5+ and Azure `gpt-5.4` reasoning models bill thinking tokens (`reasoning_tokens`) at output rates — surfaced separately from visible `output_tokens` in `D2` so prompt engineers spot over-thinking bloat immediately.
- **Stream vs Generate Parity**: Fixing `loggedModel.Stream` ensures live conversational turns and streaming explanations match vendor invoices.

### 7.2 Cost-Quality Pareto Frontier (Multi-Provider Routing Analytics)

RoleCue routes tasks across multiple providers ([SPEC-azure-foundry-routing.md](./SPEC-azure-foundry-routing.md) & [llm-processors.md](../docs/compliance/llm-processors.md)):
- **Extraction & Generation** (`jd_extraction`, `question_bank`): Azure `gpt-5.4-mini` → Groq `openai/gpt-oss-120b` → Cloudflare `@cf/openai/gpt-oss-120b` → Gemini `gemini-3.1-flash-lite`.
- **Rubric Grading** (`evaluation`): Azure `gpt-5.4` → Groq `openai/gpt-oss-120b` → Cloudflare `@cf/openai/gpt-oss-120b` → Gemini `gemini-3.1-flash-lite`.
- **Live Follow-Up** (`follow_up_decision` / `follow_up`): Clef `clef-flash` + Groq `openai/gpt-oss-20b` → Gemini `gemini-3.1-flash-lite`.

`D6` plots each `(task, provider, model)` on a **Cost-Quality Pareto Frontier**:
- **X-Axis**: Mean Cost per Successful Task (`$ / 1,000 calls`) & p95 Latency (`ms`).
- **Y-Axis**: **First-Attempt Validator Pass Rate %** (JSON schema + evidence-quote check pass without retry) & **Golden-Set Consistency (`1 - σ/10`)**.
- **Actionability**: Identifies dominated routes (e.g., if a model costs `4×` more with identical Golden-Set σ and lower latency compliance) and verifies any model switch before production rollout.

### 7.3 Fallback Cost Uplift & Root-Cause Attribution

When primary providers fail (`rate_limited` HTTP 429, `timeout`, `invalid_output`, `http_5xx`), RoleCue cascades down the fallback chain (`route.go`), incurring **double billing** (wasted latency/tokens on failed attempt + fallback model cost, or upgrading from cheap primary to pricier fallback):
- **Fallback Share %**: `COUNT(is_fallback = true) ÷ COUNT(total_calls) × 100`.
- **Fallback Cost Uplift ($)**: $\sum_{\text{fallback}} (\text{actual\_cost} - \text{primary\_would\_cost}) + \sum_{\text{failed\_primary\_attempts}} \text{wasted\_cost}$.
- **Root-Cause Breakdown (`D6`)**: Stacked breakdown by `fallback_reason` (`429 rate_limited`, `timeout`, `invalid_output`, `http_5xx`, `network`) per provider so engineers know whether to increase rate quotas, tighten JSON schemas, or tune batch sizes (e.g., 50-question generation hitting the 90s deadline).

### 7.4 Structural Savings Ledger (Quantifying Engineering ROI)

| Optimization Mechanism | Exact Measurement Formula | Target Impact |
|---|---|---|
| **1. Question Bank Reuse (`WS-1`)** | `Σ (core_questions WHERE source_bank_question_id IS NOT NULL) × Avg_Gen_Cost_Per_Question` | `$0` AI cost on reused questions; tracked per platform & per Recruiter (`C1`). |
| **2. TTS S3/MinIO Audio + Viseme Cache** | `Σ would_have_cost_nano_usd WHERE service='tts' AND outcome='cache_hit'` keyed by `SHA256(voice_id || text)` | Eliminates repeat Azure Speech TTS synthesis for Bank questions & common follow-ups. |
| **3. 4-Layer Dedup Pre-Filtering** | `Questions rejected at Layer 2 (Exact Hash) & Layer 3 (Lexical Jaccard) × Avg_Layer4_LLM_Check_Cost` | Avoids unnecessary LLM semantic dedup calls and reduces Bank maintenance noise. |
| **4. Model Tiering & Deterministic Fallback** | `(Hypothetical_All_GPT54_Cost − Actual_Tiered_Cost)` + `$0` keyword chunk fallback in `BulkClassify` during degradation | Keeps heavy reasoning models exclusively on `evaluation` rubric grading. |

### 7.5 Multi-Method Anomaly Detection & AI Quality Safeguards

1. **Burn Velocity ETA**: `(Spend_Last_60m ÷ 60) × Minutes_Remaining_Today_ICT` vs `Remaining_Daily_Cap` → `"Projected cap exhaustion at 16:40 ICT"`.
2. **Per-User Spend Anomaly Detection**: Flag any `actor_hash` in `D2` whose 24h AI spend exceeds:
   $$\text{Threshold} = \max\left(P_{95}(\text{role, tier}),\; 3 \times \text{Median}(\text{role, tier}),\; \$0.50\right) \quad \text{with } n \ge 20 \text{ peers}$$
   Plus **Modified Z-Score (IQR / MAD)** spike detection (`> 3.5 × MAD` above user's own 14-day baseline) to catch compromised accounts or automated scraping loops even under `vip` (`1,000 AI/day`) tiers.
3. **Abuse & Multi-Account Clustering Signals**: Correlate sudden bursts of `scholarship` / free practice starts sharing IP subnet, user-agent fingerprint, or rapid `left`/`abandoned` sessions for Admin review (`users.is_locked` + `admin_audit_logs`).
4. **Prompt Injection & Evidence Integrity Monitoring (`000021`)**: Track `% of interviews with injection_flagged = true` (broken down by suspected injection vs missing verbatim quote in `score_details.evidence` / `interview_criterion_scores.evidence`).
5. **20-Item Golden-Set Protocol**: Automated script runs `k = 3` grading passes on 20 fixed benchmark answers spanning all 4 system rubrics (`201`–`204`) before/after any prompt or model change; blocks rollout if `Mean σ > 0.50 / 10`.

---

## 8. High-Value Client-Facing Insights Suites (SaaS Differentiators)

Client analytics turn RoleCue from a utility tool into a sticky, high-retention SaaS platform that Recruiters and Candidates eagerly pay for.

### 8.1 `C1` — Recruiter `Hiring Insights` Suite

> **Strict Multi-Tenant Isolation**: Scoped exclusively to `job_postings.recruiter_id = caller`. Never exposes Candidate raw transcripts/audio in CSV exports (`scores & statuses only`).
> **Privacy-Safe Market Benchmarks**: Platform industry comparisons render **only** when the peer group satisfies **`>= 5` distinct companies (`recruiter_id`)**, **`>= 30` candidates**, AND **no single company `> 50%` share**; otherwise display `"Benchmark unavailable (privacy threshold)"`.

#### C1.1 Conversion Funnel & Drop-Off Root Causes
- **Pipeline Stages**: `Applied` → `CV Approved (interview_eligible)` → `Interview Started` → `Interview Completed & Graded` → `Approved (Hired)` *(branching exits: `CV Rejected`, `Missed Deadline / Expired`, `Abandoned / Left`, `Timed Out`, `Evaluation Withheld`, `Post-Interview Rejected`)*.
- **Drop-Off Root-Cause Breakdown**: Distinguishes **candidate friction** (missed `interview_deadline`, abandoned mid-session, camera/mic failure `record_status='failed'`) from **selection bar** (high CV rejection %, low score on specific Evaluation Area).
- **Action Trigger**: If `Missed Deadline % > 20%`, prompt Recruiter to extend `interview_deadline` or enable automated reminder emails (`000042`).

#### C1.2 Bottleneck SLA Diagnostics
Computes **Median (p50)** and **p90** lag across three operational stages per posting & portfolio:
1. **CV Review Lag**: `first_eligibility_decision_at − applications.created_at`.
2. **Candidate Interview Turnaround**: `interviews.started_at − eligibility_granted_at`.
3. **Post-Interview Decision Lag**: `applications.decided_at − MAX(interview_deadline)` (note: final decisions also open early when intake is closed and all interviews are settled; falls back to `interviews.completed_at` when deadline is `NULL`).
- **Action Trigger**: Highlights the #1 bottleneck stage in amber/red when `p50 > 48h` (CV review) or `> 72h` (Decision Lag).

#### C1.3 Question Effectiveness & Discrimination Analytics *(Flagship Question Bank Differentiator)*
By joining `reusable_questions` → `core_questions.source_bank_question_id` → `interview_questions` (`score`) → `interview_criterion_scores` → `applications.status` (`approved` vs `rejected`), `C1` answers **"Are my questions actually helping me pick winners?"**:

| Analytical Card | Metric & Exact Formula | Min Sample Guard | Actionable Insight for Recruiter |
|---|---|---|---|
| **Question Discrimination Index (Δ Approval)** | $\Delta_q = \overline{\text{Score}}_q(\text{Approved}) - \overline{\text{Score}}_q(\text{Rejected})$ (and Point-Biserial correlation $r_{pb}$ with `approved=1, rejected=0`) | `n >= 10` graded answers across `>= 2` outcomes | **High Signal (`Δ >= +15 pts`)**: *"Top differentiator — keep & reuse!"*<br>**Low / Negative Signal (`Δ <= +3 pts`)**: *"Poorly separates strong vs weak candidates — review rubric or rephrase."* |
| **Difficulty Calibration Audit** | Compare intended `reusable_questions.difficulty` (`easy`/`medium`/`hard`) & RAG framework level (Bloom's / Webb's) vs actual candidate mean score & pass rate (`score >= 70`) | `n >= 8` graded answers | Flags **Miscalibrated Questions** (e.g., tagged `easy / Remember` but `< 25%` score `>= 70`, or tagged `hard / Create` with `> 90%` scoring `>= 85`). |
| **Taxonomy, Type & Metric Coverage Heatmap** | Coverage matrix of `question_topics` × `question_type` (`conceptual`, `practical`, `debugging`, `problem_solving`, `system_design`, `behavioral`) × `metrics` (101–105) | All active Bank / Posting items | Spots blind spots (e.g., *"80% Conceptual, 0% Debugging"* or missing `Depth of Understanding` rubric criteria causing `withheld` scores). |
| **Question Bank Reuse ROI** | `Total_Imports = Σ import_count`, `Reuse_Ratio = Reused_Core_Questions ÷ Total_Core_Questions`, estimated setup time & AI cost saved | `>= 1` posting | Proves tangible value of curating the Question Bank; suggests top-performing Bank items to import into open drafts. |

#### C1.4 Slot Utilization & Hiring Cost Forecast
- **Slot Accounting**: `Funded Slots` vs `Consumed Slots` vs `Unused Refunded Slots` vs `In-Flight Reserved Slots`, with **Refund Recovery Rate %**.
- **Coins per Approved Candidate**:
  $$\text{Coins / Approved} = \frac{\sum (\text{Consumed Slots} \times \text{job\_postings.interview\_slot\_price})}{\text{COUNT(applications WHERE status = 'approved')}}$$
- **Expected Hires per 10 Funded Slots**:
  $$\text{Yield per 10 Slots} = 10 \times \frac{\text{Approved}}{\text{Consumed Slots}} \quad \text{(with Bayesian smoothing when } n < 20 \text{)}$$
  Helps TA Leads budget PayOS coin purchases accurately before opening a new hiring campaign.

---

### 8.2 `C2` — Candidate `My Progress` Career & Readiness Intelligence

> **Strict Scope Isolation**: Uses **Practice interviews ONLY** (`interviews.type = 'practice'`, `evaluation_status = 'completed'`). Recruitment interviews display status-only on Candidate timelines and **never** leak private recruiter rubric scores or AI hiring verdicts (`application_ai_advice`).

| Analytical Module | Grounded Data Source | Formula / Visual | Actionable Next Step |
|---|---|---|---|
| **1. Multi-Axis Skill Radar** | `score_details` (`metrics` 101–105) × `roadmap_assessments` → `roadmap_items` | Dual-layer Radar: **5 Core Evaluation Areas** (`Technical Accuracy`, `Depth`, `Problem-Solving`, `Relevance`, `Clarity`) + **Role Profile Roadmap Topics** (rolling 5-question window per `000041`) | Clicking any weak radar spoke filters practice history & triggers focused practice. |
| **2. Bloom's / Cognitive Rigor Mastery** | `interview_questions` joined to `core_questions` / `reusable_questions.difficulty` & `question_type` | Bar breakdown across **Easy (Recall/Remember)**, **Medium (Understand/Apply)**, **Hard (Analyze/Evaluate/Create)** and question styles (`conceptual` vs `debugging` vs `system_design`) | *"You score 84% on Conceptual questions, but 52% on Debugging/Analyze — practice troubleshooting scenarios next."* |
| **3. Score Trajectory & Learning Velocity** | `interviews.score` (`score_outcome IN ('complete','partial')`) ordered by `completed_at` | Session trend line + 3-session EMA + **Learning Velocity** (`Δ pts / session` across last 5 sessions). `withheld` sessions marked cleanly as `"Ungraded (incomplete coverage)"` without pulling trend to 0. | Celebrates positive momentum or flags plateau (`|Δ| < 2 pts` over 3 sessions). |
| **4. Weakest-Link Criterion Diagnostics** | `interview_criterion_scores` (`points / max_points`, `feedback`) | Ranks bottom 3 rubric criteria by **weighted score gap** (`weight × (1 - earned/max)`) across recent sessions. | Shows exact verbatim evidence gap (e.g., *"Missing risk & trade-off justification in system design answers"*). |
| **5. Interview Readiness Index (0–100) & Next-Best-Practice** | Weighted composite: `0.50 × Recent EMA Score + 0.30 × Roadmap Topic Coverage % + 0.20 × Hard-Tier Consistency` | Single 0–100 Readiness Gauge (`Building <55` · `Competitive 55–74` · `Interview-Ready >=75`) | **1-Click Next-Best-Practice CTA**: selects the single `roadmap_item_id` with highest `(Posting/Role Weight × Score Gap)` and launches `POST /interviews` with `focus_item_id`. |

---

## 9. Actionable Insights Engine, Alerting Matrix & Data Governance

### 9.1 Internal Admin Dashboards Architecture

- **`D1` — Business Overview**: North Star (Completed Graded Interviews / Week), Cash vs Recognized Revenue (VND), API Cost (USD/VND), **AI Contribution Margin %**, **Plan-Tier P&L summary**, Active Alert Strip.
- **`D2` — API Costs & Budget**: Daily/Monthly Spend vs Cap + **Burn Velocity ETA**, breakdown by Service (`llm`/`tts`/`stt`/`video`/`decision`), Feature (`question_bank_gen`, `bank_classify`, `rubric_grading`, etc.), and Provider; 30d trend + 7d trailing forecast; **Reasoning Token share %**; **Fallback Cost Uplift**; **Structural Savings Ledger**; **Abnormal Spenders & Z-Score Outliers**.
- **`D3` — Unit Economics & Pricing**: Cost per Graded Practice & Recruitment Interview vs **Break-Even Coin Price**, **Override Subsidy Cost (`scholarship`/`vip`/custom)**, Margin-by-Feature, Cost per Posting Setup vs Bank Reuse %, **Admin Grant (`adj1:`) ROI**, **What-If Pricing Simulator**.
- **`D4` — Revenue, Liability & Reconciliation**: Top-ups by `coin_packages`, **Deferred Coin Liability + Aging Buckets**, Coin Velocity & Breakage Memo, Unused-Slot Refunds, Marketplace GMV (0% fee isolated), **Daily PayOS Reconciliation Gap**, **Monthly Provider Invoice Variance %**.
- **`D5` — Growth, Cohorts & PLG**: Recruiter & Candidate TTFV Activation Funnels, **W1–W12 Retention Cohort Heatmap**, `DAU/MAU` Stickiness by `plan_tier`, **Feature Adoption Matrix** (Bank Reuse, RAG Classify, Dedup, `feature_flags`, Roadmap), Active Churn/Expansion Signals queue.
- **`D6` — System Health & AI Quality**: Failure/Timeout/Invalid-Output rates, p50/p95 Latency, **Cost-Quality Pareto Frontier**, Fallback Root-Cause Attribution, **Golden-Set Consistency (σ)**, **AI vs Human Agreement %**, Prompt Injection Flag rate, Moderation & Evaluation Retry queue SLAs.

*(All Admin screens share Vietnam day boundaries, date range selector, `previous_period` / `previous_year` comparison toggle, `is_test` toggle for demo/staging parity, and `< 300ms` p95 query SLA via `daily_business_metrics`.)*

### 9.2 Concrete Alert Rules & Automation Matrix

| Rule ID | Condition & Threshold | Severity | Channel | Cooldown / Dedup Key | Owner | Mandatory Runbook Action |
|---|---|---|---|---|---|---|
| **ALT-FIN-01** | `budget_state` hits **`>= 80%`** of daily or monthly cap | `P2 Warning` | Admin Banner + Email + Telegram | 1 / threshold / Vietnam day (`cap_warn:{period}:{80}`) | Admin FinOps | Review `D2` top burning feature & Burn Velocity ETA; verify no runaway loop or increase cap if organic growth. |
| **ALT-FIN-02** | `budget_state` hits **`>= 100%`** (Emergency 10% Reserve active) | `P1 Critical` | Admin Banner + Telegram + Email | 1 / threshold / Vietnam day (`cap_hit:{period}:100`) | Admin FinOps & On-Call | Confirm non-essential AI paused cleanly; confirm live interviews & Question Bank import unaffected; top up vendor/raise cap if justified. |
| **ALT-FIN-03** | **Silent-Meter**: `> 5` AI-backed ops in 30m AND `0` `api_usage_events` written | `P0 Emergency` | Telegram + Email + Pager | 30m per service (`silent_meter:{service}`) | Backend On-Call | Inspect outbox queue, DB connectivity, and `loggedModel` instrumentation; replay buffered events. |
| **ALT-FIN-04** | Monthly `provider_reconciliations.variance_pct > 10%` | `P1 High` | Email + Admin Task | 1 / provider / month (`inv_var:{provider}:{ym}`) | Admin Finance | Audit `api_rate_cards` effective dates, `Stream` usage capture, and `is_estimated = true` event share. |
| **ALT-FIN-05** | Daily PayOS paid orders ≠ `transactions(kind='top_up', status='success')` OR `pending > 30m` | `P1 High` | Telegram + Email | 2h (`payos_gap:{day}`) | Admin Finance | Cross-check PayOS webhook signature logs; execute idempotent order status sync. |
| **ALT-OPS-01** | Provider failure/timeout rate `> 15%` over 15m OR Fallback share `> 25%` | `P1 High` | Telegram + `D6` Banner | 30m per provider (`prov_deg:{provider}`) | Ops / AI Eng | Verify provider cooldown state (`SPEC-azure-foundry-routing`), inspect `rate_limited` / `invalid_output` breakdown. |
| **ALT-OPS-02** | Golden-Set `σ > 0.50 / 10` OR AI-vs-Human Agreement `< 70%` (rolling 14d, `n >= 20`) | `P1 High` | Email + Release Gate Block | 24h (`ai_qual:{model}`) | AI / Product Lead | Halt model swap or rollback `ai.evaluation` route in `config`; inspect rubric criterion drift. |
| **ALT-SEC-01** | Single `actor_hash` spend `> max(p95, 3×median, $0.50)` OR `> 3.5 × MAD` in 24h (`n >= 20`) | `P2 Warning` | `D2` Security Queue + Email | 12h per `actor_hash` (`abn_user:{hash}:{day}`) | Admin Ops | Inspect user's `plan_tier` (`scholarship`/`vip`), IP/device clustering, and `injection_flagged` rate; throttle or lock with `admin_audit_logs`. |
| **ALT-MOD-01** | `job_postings(status='pending', review_submitted=true)` waiting `> 24h` OR `evaluation_status='failed'` backlog `> 5` | `P2 Warning` | Admin Banner + Email | 6h (`sla_backlog:{type}`) | Admin Moderator / Ops | Clear moderation queue; trigger evaluation retry worker / check `evaluation_attempts`. |

### 9.3 Self-Serve Reporting, Scheduled Digests & PII-Safe Exports

- **Automated Weekly Executive Digest** (every Monday `08:00 ICT` via Resend email / Telegram summary):
  - 7-day WoW summary of North Star (Completed Interviews), Cash & Recognized Revenue, API Cost, Margin %, Plan-Tier Subsidy Cost, Top 3 Growth Bottlenecks, and Pending Reconciliation Alerts.
- **CSV / PDF Exports with Strict Guardrails**:
  - **Admin Exports (`D1`–`D6`)**: Aggregated cohorts, unit economics, and pseudonymous `actor_hash` usage logs (zero prompt/transcript/CV content; PII emails masked unless Finance export role explicitly audits PayOS `transactions`).
  - **Recruiter Exports (`C1`)**: Candidate application status, weighted `interviews.score`, `score_outcome`, and Evaluation Area (`metrics` 101–105) scores **only** — explicitly strips raw `conversation_turns.answer`, transcripts, video recordings, and internal LLM prompts.
- **Drill-Down Paths**: Every KPI card in `D1`–`D6` and `C1` supports click-through filtering (e.g., `D1 Margin Drop` → `D3 Tier P&L` → `D2 Feature/Model Cost` → `D6 Fallback Uplift`).

### 9.4 Data Quality, Reconciliation & Freshness SLAs

| Pipeline / Dataset | Freshness SLA | Idempotency & Late-Arriving Data Policy | Quality Check |
|---|---|---|---|
| **Live Budget & Usage (`budget_state`, `api_usage_events`)** | Real-time (`< 1s`) | Unique `idempotency_key` prevents duplicate billing on outbox retry. | Silent-Meter Watchdog (`0` events during traffic `> 30m` alerts `P0`). |
| **Daily Analytical Marts (`daily_business_metrics`, `daily_user_plan_snapshots`)** | `00:15 ICT` nightly + Live "Today" overlay (`< 300ms` API p95) | Nightly job **recomputes last 3 Vietnam days** idempotently (`UPSERT`) to absorb late async grading, `application_video_analyses`, and webhook settlements. | Row-count & sum parity check: `Σ daily_business_metrics.api_cost == Σ api_usage_events.cost`. |
| **PayOS vs Ledger Reconciliation** | Daily `01:00 ICT` | Compares PayOS API/export settlement statuses against `transactions(kind='top_up')`. | Flags any status divergence or `pending > 30m` stuck top-up. |
| **Vendor Invoice Reconciliation** | Monthly (`D+5` after month close) | Stored in `provider_reconciliations` (`metered_usd` frozen by historical `api_rate_cards`). | Alerts if `variance_pct > 10%`. |

### 9.5 Privacy & Compliance (Vietnam Decree 13/2023/ND-CP & PDP Law 91/2025/QH15)

1. **Cross-Border Personal Data Transfer**: Dispatching JD text, questions, candidate answers, and audio to foreign processors (Google Gemini, Groq, Cloudflare Workers AI, Azure Foundry / Azure Speech) constitutes cross-border personal data transfer under **Decree 13/2023/ND-CP** and **Personal Data Protection Law 91/2025/QH15** (effective January 1, 2026). Requires explicit user consent flows (`000030`+ consent records), up-to-date processor registry ([docs/compliance/llm-processors.md](../docs/compliance/llm-processors.md)), `textsafe.Redact` pre-LLM scrubbing, and a cross-border Impact Assessment dossier (DPIA).
2. **Analytics Minimization & Unlinkable Erasure**: `api_usage_events` stores **zero personal content** and replaces `user_id` with salted HMAC `actor_hash`. On user account deletion, the user's salt/link mapping is destroyed (rendering historical telemetry irreversibly anonymous), while raw financial/usage rows are retained **13 months** for Vietnamese tax/invoice reconciliation and anonymized daily aggregates indefinitely.
3. **Automated Decision Transparency**: Under PDP Law & EU/VN AI transparency norms, candidate rubric scores carry verbatim `evidence` quotes (`000034`), `application_ai_advice` is explicitly advisory only (`verdict` never auto-approves/rejects without Recruiter action), and `C1` benchmarks strictly enforce `k >= 5` companies, `>= 30` candidates, and `< 50%` single-company concentration.

---

## 10. Phased Implementation Roadmap, Defense Scope & Committee Q&A

### 10.1 Phased Implementation Roadmap (Incremental Delivery)

| Phase | Track | Engineering Deliverables (Backend, DB & Frontend) | Verification & Documentation Gate |
|---|---|---|---|
| **P0 — FinOps Metering, Fixes & Reserve→Settle** | `🎯 Defense Min` | • Fix `loggedModel.Stream` token/reasoning capture, `llmbudget` Vietnam midnight + `user_configs.daily_ai_actions_limit` sync, and `transactions.kind` enum + backfill.<br>• Migrations: `api_usage_events`, `api_rate_cards`, `budget_state`, `business_settings` FinOps columns.<br>• Atomic **Reserve → Settle**, `Budget → Debit → Start`, per-interview ceiling, 3-level degradation, outbox + silent-meter watchdog. | • Concurrency reserve bound tests, live interview survival tests, `is_test` isolation tests.<br>• `docs/api-cost-governance.md` + `make swagger`. |
| **P1 — Unit Economics, Subsidies & Core Admin BI (`D1`–`D4`)** | `🎯 Defense Min` | • Nightly mart job (`daily_business_metrics`, `daily_user_plan_snapshots`, trailing 3d recompute).<br>• **D2 (API Costs & Budget)**, **D3 (Unit Economics, Break-Even Simulator, Plan-Tier P&L & Override Subsidy Tracker)**, **D4 (Coin Liability Aging, PayOS Gap & `provider_reconciliations` CSV/entry)**, **D1 (Executive Overview)**. | • Query p95 `< 300ms` integration tests.<br>• 1-page real Provider Reconciliation sheet + `docs/business/api-cost-and-unit-economics.md` + `docs/business/metrics-dictionary.md`. |
| **P2 — Client Insights Suites (`C1` & `C2`) & AI Quality (`D6`)** | `🎯 Defense Min (C1 + D6)` / `🚀 Prod (C2)` | • **C1 (`Hiring Insights`)**: Funnel + drop-off causes, Bottleneck SLA lags, **Question Discrimination & Difficulty Calibration**, Reuse ROI, Coins/Approved Candidate, `k>=5 / n>=30 / <=50%` privacy-safe benchmarks, PII-safe CSV export.<br>• **D6 (`System Health & AI Quality`)**: Cost-Quality Pareto, Fallback Uplift, 20-item Golden-Set runner (`k=3`, σ), AI-vs-Human Agreement.<br>• **C2 (`My Progress`)**: Skill Radar, Bloom's Mastery, Velocity, Readiness Index + 1-click `focus_item_id` recommendation. | • Benchmark k-anonymity & multi-tenant isolation tests.<br>• Golden-Set consistency report + `docs/ui-glossary.md` (`WS-5`) + `docs/compliance/ai-data-governance-vn.md`. |
| **P3 — PLG Cohorts (`D5`), TTS Cache & Automated Alert/Nudge Engine** | `🚀 Production` | • **D5 (`Growth & Cohorts`)**: Activation TTFV funnels, W1–W12 retention heatmaps, Feature Adoption Matrix (RAG/Dedup/Bank Reuse).<br>• S3/MinIO TTS audio + viseme cache (`hash(voice_id + text)`).<br>• Anomaly engine (z-score/MAD, IP clustering), `alert_events` Email/Telegram routing, automated `insight_nudges` (`85%` quota upsell, `72h` stall, candidate recovery), Weekly Executive Digest. | • Cache hit cost-zero test, alert cooldown dedup tests, full DPIA & erasure runbook sign-off. |

### 10.2 Defense Minimum vs. Full Production Scope

| Track | Must-Have Scope |
|---|---|
| **🎯 Defense Minimum (Ship First)** | 1. Full LLM (`Generate` + `Stream` + reasoning/cached), TTS, STT metering in `nano_usd` + versioned `api_rate_cards`<br>2. Atomic **Reserve → Settle**, Vietnam midnight `llmbudget` synced with `user_configs.daily_ai_actions_limit`, per-interview ceiling, 3-level degradation, audited `business_settings`<br>3. `transactions.kind` enum + consumption revenue + Deferred Coin Liability + `0%` marketplace isolation<br>4. **D2 (API Costs)** + **D3 (Unit Economics, Plan-Tier P&L, Override Subsidies & Break-Even Simulator)** + **C1 (Recruiter Hiring Insights + Question Effectiveness + k-Anon Benchmarks)**<br>5. 1-page Provider Invoice Reconciliation (`>10%` variance alert) + 20-item Golden-Set Consistency report (`k=3`, σ) + Vietnam PDP Law 91/2025 compliance pack |
| **🚀 Full Production (Next)** | Full **D1 / D4 / D5 / D6**, **C2 (Candidate My Progress & Readiness Index)**, S3/MinIO TTS cache, automated daily PayOS API reconciliation, Telegram/Email `alert_events` & PLG `insight_nudges`, MAD/IP fraud clustering, Weekly Executive Digest, e-invoice/VAT (Decree 123/2020). |

### 10.3 Master Documentation Package Checklist

- [ ] `docs/business/api-cost-and-unit-economics.md` — Cash vs Recognized Revenue, Deferred Liability Aging, Plan-Tier Subsidies (`scholarship`/`vip`), Admin Grant ROI, Break-Even Coin Price
- [ ] `docs/business/metrics-dictionary.md` — Single source of truth for every KPI formula, timezone (`Asia/Ho_Chi_Minh`), min-sample (`n>=5`), and edge-case rule
- [ ] `docs/api-cost-governance.md` — Metering pipeline, Reserve→Settle proof, 3-Level Degradation, Rate Card versioning, Alert & Silent-Meter Runbooks
- [ ] `docs/business/ai-quality-and-reconciliation.md` — Provider Invoice Reconciliation, PayOS Reconciliation, Cost-Quality Pareto, and 20-item Golden-Set protocol
- [ ] `docs/compliance/ai-data-governance-vn.md` — Vietnam Decree 13/2023 & PDP Law 91/2025 compliance dossier, `actor_hash` erasure, 13-month retention
- [ ] `docs/ui-glossary.md` — Plain-English labels shared across Admin & Client UI (`WS-5`)
- [ ] `api/docs/swagger.json` & `api/docs/swagger.yaml` — Regenerated via `make swagger` after every API phase

### 10.4 Top 12 Tricky Committee & Stakeholder Questions (Crisp 1-Line Answers)

1. **How do you prevent overspending when token cost is only known *after* the AI call?** → We atomically reserve estimated max `nano_usd` *before* the call in `budget_state` and settle to actual cost *after*, mathematically bounding overshoot to in-flight reservations.
2. **Is 1 slot = 1 coin (or 0-coin `scholarship`/`vip`) actually profitable?** → `D3` computes real Cost per Graded Interview vs Break-Even Coin Price and tracks exact VND/USD Override Subsidy leakage per `plan_tier`, flagging negative margins live.
3. **Why did `llmbudget` ignore Admin per-user `daily_ai_actions_limit` overrides?** → Our audit caught that `llmbudget` still reads static startup `UserDailyCallBudget` at UTC midnight; `WS-2` P0 binds it to live `COALESCE(user_configs, business_settings)` at Vietnam midnight.
4. **How do you guarantee streaming LLM calls don't bypass your cost meter?** → We wrap `loggedModel.Stream` to capture `Usage` (including `reasoning_tokens` and `cached_input_tokens`) from final stream chunks, verified against monthly provider bills.
5. **How do you prove your metered cost matches Azure/Google/Groq invoices?** → Monthly `provider_reconciliations` tracks `Invoice Variance %` against versioned `api_rate_cards` and triggers a `P1` audit alert above `10%`.
6. **Won't hitting the budget cap kill a live candidate interview?** → No — active interviews finish cleanly on the 10% emergency reserve (capped by a per-interview ceiling); only non-essential AI pauses, and `$0` Question Bank imports still work.
7. **When is revenue recognized — at PayOS top-up, slot funding, or interview?** → Strictly at **consumption** (practice start or first recruitment interview start); unspent wallets and funded slots stay in Deferred Coin Liability, so unused-slot refunds never distort revenue.
8. **How do you keep peer-to-peer Avatar Marketplace trades and Admin `adj1:` coin grants from polluting revenue?** → `transactions.kind` cleanly separates `marketplace_transfer` (0% fee GMV) and `admin_grant` (tracked for grant ROI only, excluded from Coin VND Value and revenue).
9. **If you swap a model (e.g., `gpt-5.4` → `gpt-oss-120b`) to cut costs, how do you prevent silent grading degradation?** → Every route change is gated by our 20-item Golden Set (`k=3`, `σ <= 0.50/10`) and tracked via Cost-Quality Pareto & AI-vs-Human Agreement %.
10. **What proves the Question Bank (`WS-1`) actually saves money and improves hiring?** → Provenance via `core_questions.source_bank_question_id` measures exact `$` saved on `import_count` reuse AND powers Recruiter `C1` Question Discrimination (`Δ` score Approved vs Rejected).
11. **How do you prevent benchmark comparisons in Recruiter `Hiring Insights` from leaking competitor data?** → Benchmarks render strictly under multi-tenant isolation plus k-anonymity (`>= 5` companies, `>= 30` candidates, `<= 50%` single-company share).
12. **Is sending JDs, questions, and candidate answers to foreign LLMs legal in Vietnam?** → Yes, when governed as a cross-border transfer under Decree 13/2023 & PDP Law 91/2025 with explicit consent, `textsafe.Redact`, DPIA dossier, zero content in `api_usage_events`, and unlinkable `actor_hash` erasure.
