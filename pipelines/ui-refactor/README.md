# RoleCue UI Refactor Pipeline

A step-by-step pipeline to audit and refactor the whole RoleCue UI/UX **from the user's point of view**: design, styling, motion, review.
It orchestrates 9 external skills plus the in-repo `rolecue-ui` and [layout-design](skills/layout-design.md) skills. It never overrides `frontend/UI-RULES.md`.

> Precedence (highest first): `frontend/UI-RULES.md` > `frontend/AGENTS.md` > `rolecue-frontend` skill > `role-cue-design/DESIGN.md` > this pipeline > external skills.
> External skills are **sources of rules, not dependencies**. Only the rules that fit our stack are adopted; the rest are listed as skipped in [skills-map.md](skills-map.md).

## The 9 phases

| # | Phase | Question it answers | Main skills | Output (in `work/<run-id>/`) |
|---|---|---|---|---|
| P0 | [Baseline](phases/P0-baseline.md) | What exists today? | inventory script, Playwright | `screens.md`, screenshots |
| P1 | [User-perspective audit](phases/P1-user-audit.md) | What hurts a real user? | hallmark audit, web-design-guidelines, impeccable audit, ui-ux-pro-max `ux` | `audit-<portal>.md`, ranked backlog |
| P2 | [Direction and brand](phases/P2-direction-brand.md) | What should it feel like? | frontend-design, brand-guidelines (method only), hallmark study | `direction.md` |
| P3 | [Theme and tokens](phases/P3-theme-tokens.md) | Which colours, type, radius, spacing? | theme-factory (method), ui-ux-pro-max `--design-system`, hallmark tokens | `theme.md`, token diff for `globals.css` |
| P4 | [Design in Penpot](phases/P4-design-penpot.md) | What does each screen look like? | penpot-uiux-design | Penpot boards, `design-notes.md` |
| P4b | [Layout design](phases/P4b-layout.md) | Is the structure right at 360 / 768 / 1280? | layout-design skill, `layout-scan.mjs` | `layout.md`, `scan-before/`, `scan-after/` |
| P5 | [Styling and build](phases/P5-styling-build.md) | How is it built with our stack? | ui-styling, rolecue-ui, rolecue-frontend | code per batch |
| P6 | [Motion](phases/P6-motion.md) | Where should it move, where not? | find-animation-opportunities, ui-ux-pro-max `ux` | `motion.md` (max 5-7 items) |
| P7 | [Review gate](phases/P7-review-gate.md) | Is it good and safe to ship? | web-design-guidelines, hallmark slop test, gate script, Playwright | `gate-report.md` |
| P8 | [Hand-off and loop](phases/P8-handoff.md) | What changed, what is next? | templates | `handoff.md`, updated backlog |

> Need to question the structure itself (page set, navigation, templates, design language)? Use the sibling pipeline [`../ui-redesign`](../ui-redesign/README.md). This one fixes the screens we have.

Work is done **portal by portal in batches** (Candidate, Recruiter, Admin, Public/Auth), never the whole app in one PR.
Each batch runs P1 → P7 again on its own screens; P2 and P3 run once per run.

## Quick start

```powershell
cd "c:\Users\Admin\Desktop\Graduation Thesis\ai-interview-practice"

# 1. Pull the upstream SKILL.md files into a local, git-ignored scratch folder (read-only reference)
node pipelines/ui-refactor/scripts/fetch-sources.mjs

# 2. Create a run folder and list every screen (P0)
node pipelines/ui-refactor/scripts/inventory.mjs --run 2026-12-13-r1

# 3. Follow phases/P1 ... P8, filling templates/ into work/<run-id>/

# 3b. Layout scan in a real browser (P4b): every route, 3 widths, light + dark, error + loading passes
cd frontend; node ../pipelines/ui-refactor/scripts/layout-scan.mjs --routes ../pipelines/ui-refactor/work/2026-12-13-r1/routes-recruiter.json --out ../pipelines/ui-refactor/work/2026-12-13-r1/scan-before

# 4. Mechanical part of the gate (P7), on the files you touched
node pipelines/ui-refactor/scripts/gate.mjs            # files changed vs HEAD
node pipelines/ui-refactor/scripts/gate.mjs frontend/src/features/recruiter/applications
```

## Rules of the pipeline

1. **User first.** Every finding is written as "Persona + goal + what went wrong" (see [P1](phases/P1-user-audit.md)), not "this div is ugly".
2. **One run folder, one backlog.** Findings get an ID `UX-<portal>-<n>`, a severity (S1 blocks a task, S2 slows it, S3 polish) and a screen. Nothing is fixed without an ID.
3. **No invented content.** No fake metrics, no fake payment or AI status. Copy comes from `en`/`vi` catalogs.
4. **No blocking sign-offs (changed 2026-12-13).** The run decides on its own, records each decision and its reason in the run folder (`direction.md`, `theme.md`, `changes.md`), and the owner may override afterwards. Refine rather than re-brand: keep the logo, the brand blue and the fonts unless the owner says otherwise.
4b. **Record every change.** P5 writes `work/<run-id>/changes.md`: one row per finding (ID, what changed, files, how verified, deferred reason if any). A finding that turns out to be a false positive is recorded as such, not silently dropped.
4c. **Fix everything found, not a top 10.** All S1-S3 findings of the batch are fixed or deferred with a reason (for example a needed API change).
5. **Gate before done.** P7 must pass for a batch before it is reported done. If no browser was available, write "not visually verified".
6. **Ask before** commit, push, branch, PR, migration, or Docker (see `CLAUDE.md`).
7. **Local only:** `work/` and `.sources/` are git-ignored via `.git/info/exclude`.

## Layout

```
pipelines/ui-refactor/
  README.md  skills-map.md
  phases/    P0..P8 step files
  templates/ journey-audit, design-brief, theme-spec, motion-report, review-gate, handoff
  skills/    layout-design.md (adapted skill)
  scripts/   fetch-sources.mjs, inventory.mjs, gate.mjs, layout-scan.mjs
  work/      one folder per run (local only)
  .sources/  scratch copies of upstream SKILL.md (local only)
```
