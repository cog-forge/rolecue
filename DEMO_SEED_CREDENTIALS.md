# RoleCue Demo Seed Data & Credentials Reference

> **Source of truth**: [api/migrations/seed-demo.mjs](api/migrations/seed-demo.mjs)  
> **Note**: Never commit real production secrets. The seed script reads `SEED_DATABASE_URL` and `ROLECUE_DEMO_PASSWORD` (8–128 characters, matching RoleCue Auth) from your environment and hashes that password for all 15 accounts below.

---

## 1. Seeded Accounts (15 Total)

- **Local Dev Password (all 15 accounts)**: `123` *(set via `.\pipelines\local-dev\seed.ps1` / `pipelines/local-dev/set-demo-password.mjs`)*
- All 15 accounts are seeded with `email_verified = true` and `onboarding_status = "completed"`.

### Admins (5)
| Handle | Full Name | Email | Role |
|---|---|---|---|
| `bao` | Nguyễn Quốc Bảo | `bao.admin@gmail.com` | `admin` |
| `nam` | Đặng Hoài Nam | `nam.admin@gmail.com` | `admin` |
| `khang` | Trần Minh Khang | `khang.admin@gmail.com` | `admin` |
| `anh` | Phạm Khánh Anh | `anh.admin@gmail.com` | `admin` |
| `trong` | Lê Đức Trọng | `trong.admin@gmail.com` | `admin` |

### Recruiters (5)
| Handle | Full Name | Email | Company | Seeded Data |
|---|---|---|---|---|
| `bao` | Nguyễn Quốc Bảo | `bao.recruiter@gmail.com` | Lotus Systems | 3 avatars, 1 private scoring guide, **26 Question Bank items**, full posting lifecycle (incl. `9/15` hybrid draft) |
| `nam` | Đặng Hoài Nam | `nam.recruiter@gmail.com` | Mekong Labs | 2 avatars, 1 private scoring guide, **26 Question Bank items**, full posting lifecycle |
| `khang` | Trần Minh Khang | `khang.recruiter@gmail.com` | Saigon Product Studio | 2 avatars, 1 private scoring guide, **26 Question Bank items**, full posting lifecycle |
| `anh` | Phạm Khánh Anh | `anh.recruiter@gmail.com` | Lantern Digital | 2 avatars, 1 private scoring guide, **26 Question Bank items**, full posting lifecycle |
| `trong` | Lê Đức Trọng | `trong.recruiter@gmail.com` | Delta Cloud | **Clean empty workspace** (0 avatars, 0 postings, 0 Question Bank items — ideal for empty-state demos) |

### Candidates (5)
| Handle | Full Name | Email | Seeded Data |
|---|---|---|---|
| `bao` | Nguyễn Quốc Bảo | `bao.candidate@gmail.com` | 3 avatars (5-slot inventory), practice role profiles, roadmaps, completed interviews, applications |
| `nam` | Đặng Hoài Nam | `nam.candidate@gmail.com` | 3 avatars, practice interviews & applications |
| `khang` | Trần Minh Khang | `khang.candidate@gmail.com` | 2 avatars, practice interviews & applications |
| `anh` | Phạm Khánh Anh | `anh.candidate@gmail.com` | 1 avatar, practice interviews & applications |
| `trong` | Lê Đức Trọng | `trong.candidate@gmail.com` | **Clean empty workspace** (0 avatars — ideal for onboarding/empty-state demos) |

> **Recommended Demo Pair**:
> - **Recruiter**: `bao.recruiter@gmail.com` (Lotus Systems)
> - **Admin**: `bao.admin@gmail.com`
> - **Candidate**: `bao.candidate@gmail.com`
> - **Empty-state Recruiter**: `trong.recruiter@gmail.com`

---

## 2. Seeded Question Bank Data (`WS-1A`)

Each of the first 4 recruiters (`bao`, `nam`, `khang`, `anh`) starts with **26 private questions** in `/recruiter/question-bank`:

| Bucket | Count | Details |
|---|---|---|
| **Active · Ready to import** | **22** | Has active Scoring Guide + valid Reference Answer + seniority (`junior`/`mid`/`senior`/`lead`), difficulty (`easy`/`medium`/`hard`), and tags (`go`, `postgresql`, `react`, `security`, etc.). Items `#0–#5` already have `import_count = 1`. |
| **Active · Needs attention** | **2** | Item `#22` missing Reference Answer (`answer_missing = true`); Item `#23` missing Scoring Guide (`rubric_needs_update = true`). |
| **Archived** | **2** | Items `#24–#25` (`is_active = false`), ready to test Restore and Permanent Delete. |

---

## 3. Seeded Job Postings per Recruiter (`bao`–`anh`)

Each active recruiter has postings covering the entire lifecycle:

| Posting Suffix | Status | Pool / Notes |
|---|---|---|
| `· Draft bank` | `pending` (unsubmitted) | **Hybrid WS-1A Demo**: `target_question_count = 15`, **9 questions ready** (6 imported from Question Bank with `source_bank_question_id` + 3 custom). Open **Interview Questions** to demo `Add from Question Bank`, `Generate remaining 6 with AI`, and `Save to Question Bank`. |
| `· Ready to submit` | `pending` (unsubmitted) | `target_question_count = 20`, ready to submit for Admin review. |
| `· Admin review` | `pending` (`review_submitted = true`) | Waiting in Admin moderation queue (`/admin/job-postings`). |
| `· Funding needed` | `open` (unfunded) | Approved by Admin; needs interview slot funding to go live. |
| `· Open applications` | `open` (8 slots funded) | Active applications in `pending`, `eligible`, `interviewed`, and `screenRejected` states. |
| `· Newly published` | `open` (5 slots funded) | Live posting with 0 applications yet. |
| `· Capacity full` | `intake_closed` (2 slots) | All slots filled (`Applications closed`). |
| `· Final decision` | `intake_closed` (6 slots) | Mix of interviewed, rejected, and expired applications. |

---

## 4. Seeded Catalog Data (Voices, Avatars, Coin Packages)

- **Voices (4 Azure English)**: `Jenny` (`en-US`), `Guy` (`en-US`), `Sonia` (`en-GB`), `Ryan` (`en-GB`).
- **3D Avatar Models (5)**: `Mia`, `Nam`, `Hạ`, `Nam Studio`, `Minh` (with 8 Marketplace listings spanning `active`, `pending`, `rejected`, `draft`, `delisted`, `suspended`).
- **Coin Packages (5)**: `Starter` (20 coins / 19,000 VND), `Practice` (65 / 59,000), `Team` (180 / 149,000), `Studio` (420 / 299,000), `Campus Pilot` (100 / 89,000, inactive).

---

## 5. How to Run the Seed Script

The seed script requires a **freshly migrated** PostgreSQL database (migration version `>= 46`) with no existing user data, and is idempotent if the exact demo accounts are already present.

### PowerShell (Windows)
```powershell
$env:SEED_DATABASE_URL = "postgres://postgres:postgres@localhost:5432/rolecue?sslmode=disable"
$env:ROLECUE_DEMO_PASSWORD = "YourDemoPassword123!"
bun api/migrations/seed-demo.mjs seed
```

### Bash (macOS / Linux)
```bash
SEED_DATABASE_URL="postgres://postgres:postgres@localhost:5432/rolecue?sslmode=disable" \
ROLECUE_DEMO_PASSWORD="YourDemoPassword123!" \
bun api/migrations/seed-demo.mjs seed
```
