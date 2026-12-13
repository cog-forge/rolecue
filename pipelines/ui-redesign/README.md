# RoleCue UI Redesign Pipeline

A pipeline to **redesign the whole RoleCue UI/UX from the ground up**: who the users are, how the product is organised, how it moves, what it looks like, how it is built and how we prove it is better.

It is the big sibling of [`../ui-refactor`](../ui-refactor/README.md):

| | `ui-refactor` | `ui-redesign` (this) |
|---|---|---|
| Question | What hurts users **on the screens we have**? | Are these the **right screens, in the right structure**, and what should the whole product feel like? |
| Starting point | Existing screens, fix findings | Users and tasks, then structure, then screens |
| Changes | Spacing, states, copy, tokens, motion | Navigation, page set, page templates, flows, design language, then screens |
| Evidence | Audit findings `UX-<portal>-<n>` | Decisions `RD-<n>`, concept records, before/after metrics |
| Output | Fixes per batch | A new product shell, templates, design language, migrated screens, a measured delta |

Run `ui-refactor` first if you only want fixes. Run this when the structure itself is in question. They share scripts (`inventory.mjs`, `layout-scan.mjs`) and the same run-folder habit.

> **Precedence (highest first):** `frontend/UI-RULES.md` > `frontend/AGENTS.md` > `rolecue-frontend` skill > this pipeline (its `language.md` is the design language) > external skills.
> **Owner decision RD-001 (2026-12-14): the redesign does NOT follow `role-cue-design/DESIGN.md`.** That repo is no longer a source of truth for UI. The run defines its own design language in R5 and keeps it in `frontend/src/app/globals.css`.
> External skills are **sources of rules, not dependencies**. Only rules that fit our stack are adopted; the rest are listed as skipped in [sources-map.md](sources-map.md). Nothing from `.sources/` is copied into `frontend/` or `.claude/skills/`.
> If a redesign decision needs a `UI-RULES.md` rule to change, write a **rule-change request** (`RC-<n>`) in `decisions.md` and keep following the rule until the owner changes it. Never break a hard rule silently.

## The 11 phases

| # | Phase | Question | Main sources | Output (in `work/<run-id>/`) |
|---|---|---|---|---|
| [R0](phases/R0-baseline-debt.md) | Baseline and debt | What do we have, and how bad is it, in numbers? | `inventory.mjs`, `token-audit.mjs`, `a11y-scan.mjs`, `layout-scan.mjs`, design-debt-audit, impeccable `audit` | `screens.md`, `metrics-before.md`, `debt-register.md` |
| [R1](phases/R1-people-jobs-journeys.md) | People, jobs, journeys | Who is it for, what are they trying to get done, where does it hurt? | journey-map, jobs-to-be-done, user-persona (method), domain brain `Core-Flows.md` | `personas.md`, `jobs.md`, `journeys.md` |
| [R2](phases/R2-information-architecture.md) | Information architecture | Which pages should exist, how are they grouped and named? | card-sort-analysis (method), navigation-patterns, search-ux, impeccable `shape` | `ia-map.md`, `screen-decisions.md`, `nav-model.md` |
| [R3](phases/R3-flows-and-states.md) | Flows and states | What are the paths, and what does every state look like? | user-flow-diagram, state-machine, loading-states, error-handling-ux, feedback-patterns, onboarding-design | `flows.md`, `state-matrix.md` |
| [R4](phases/R4-concepts-decision.md) | Concepts and decision | Which of several genuinely different structures wins, and why? | parallel-concepts, concept-selection, design-critique, heuristic-evaluation | `concepts/`, `decisions.md` |
| [R5](phases/R5-design-language.md) | Design language | Colour, type, space, radius, elevation, motion, icons, charts, copy, in light and dark | uxpm `--design-system`, color-system, dark-mode-design, design-token, theming-system, motion-system, ux-writing, data-visualization, localization-design | `language.md`, token diff for `globals.css` |
| [R6](phases/R6-wireframes-templates.md) | Wireframes and page templates | What is the skeleton of each page type at 360 / 768 / 1280? | wireframe-spec, layout-design (in-repo), responsive-design, impeccable `layout` | `templates.md`, `wireframes/` |
| [R7](phases/R7-hifi-components.md) | Hi-fi and components | What does each key screen look like, and which components does it need? | pattern-library, component-spec, form-design, Penpot (optional) | `hifi-notes.md`, `component-map.md` |
| [R8](phases/R8-build-migrate.md) | Build and migrate | How do we ship it without breaking the product? | rolecue-ui, rolecue-frontend, tailwind-design-system (patterns) | code per batch, `changes.md` |
| [R9](phases/R9-verification-gate.md) | Verification gate | Is it better, provably, and is it accessible? | axe-core, layout-scan, heuristic-evaluation, a11y-test-plan, screen-reader-testing, design-qa-checklist, impeccable `critique`/detector | `gate-report.md`, `a11y-after/`, `scan-after/` |
| [R10](phases/R10-handoff-measure.md) | Hand-off and measure | What changed, what did it buy, what is next? | usability-test-plan, design-debt-audit | `metrics-after.md`, `handoff.md`, `defense-notes.md` |

R0 to R5 run **once per redesign run**. R6 to R10 repeat **per batch**: shell first, then the shared templates, then one portal at a time (Candidate, Recruiter, Admin, Public and Auth). Never the whole app in one PR.

## Quick start

```powershell
cd "c:\Users\Admin\Desktop\Graduation Thesis\ai-interview-practice"

# 0. Pull upstream SKILL.md files into the local, git-ignored scratch folder (read-only reference)
node pipelines/ui-redesign/scripts/fetch-sources.mjs

# 1. R0: inventory, token baseline, accessibility baseline, layout baseline
node pipelines/ui-refactor/scripts/inventory.mjs --run 2026-12-14-r1
node pipelines/ui-redesign/scripts/token-audit.mjs --label before --run 2026-12-14-r1
npm install --prefix pipelines/ui-redesign @axe-core/playwright          # once, local and git-ignored
$env:ROLECUE_EMAIL='<throwaway test user>'; $env:ROLECUE_PASSWORD='<its password>'
node pipelines/ui-redesign/scripts/a11y-scan.mjs --routes pipelines/ui-redesign/work/2026-12-14-r1/routes-recruiter.json --out pipelines/ui-redesign/work/2026-12-14-r1/a11y-before
cd frontend; node ../pipelines/ui-refactor/scripts/layout-scan.mjs --routes ../pipelines/ui-redesign/work/2026-12-14-r1/routes-recruiter.json --out ../pipelines/ui-redesign/work/2026-12-14-r1/scan-before; cd ..

# 2. Follow phases R1 ... R10, filling templates/ into work/<run-id>/
```

`work/2026-12-14-r1/token-audit-before.md` already exists: **colour token adoption 69.5 %** (2957 token classes against 1012 palette classes, 212 raw-hex classes and 71 hex literals) on 2026-12-14. R9 must beat it.

## Rules of the pipeline

1. **Users and tasks before screens.** Every structural decision cites a persona, a job and a journey pain (R1). "It looks better" is not a reason.
2. **Decide with several options.** Structure and shell decisions need at least three genuinely different concepts compared against criteria written **before** looking at them (R4). One idea refined three times is not a comparison.
3. **One decision log.** Every choice is `RD-<n>` in `decisions.md`: the decision, the options, the criteria, the evidence, what it costs, what would reverse it. Rejected concepts are kept, not deleted.
4. **No blocking sign-offs.** The run decides, records the reason, and the owner may override afterwards (same rule as `ui-refactor`). Exception: a `UI-RULES.md` change or a change to `role-cue-design/DESIGN.md` is only a request until the owner accepts it.
5. **No invented content.** No fake metrics, payments or AI status. Copy comes from the `en` and `vi` catalogs (both are updated together).
6. **Domain rules are not UI.** Redesign changes how things are shown and reached, never the WF-03 and product rules in the brain (24 h deadline gate, evidence privacy, no ATS). When a better flow needs a rule change, write it as an open question, do not decide it here.
7. **Measure before and after.** R0 and R10 use the same metrics so the thesis can show a delta (see [templates/metrics.md](templates/metrics.md)). A number without a method line is not a result.
8. **Gate before done.** R9 must pass for a batch before it is reported done. If no browser was available, write "not visually verified".
9. **Ask before** commit, push, branch, PR, migration or Docker (see `CLAUDE.md`). CI runs the full suites; locally run only checks on touched files.
10. **Local only:** `work/`, `.sources/` and `node_modules/` are git-ignored through `.git/info/exclude`. Since RD-001 there is no upstream design repo to propose to: token and brand decisions are made in R5, recorded in `decisions.md` and implemented in `globals.css`. The owner can still override any of them.

## Layout

```
pipelines/ui-redesign/
  README.md  sources-map.md
  phases/     R0..R10 step files
  templates/  decision-record, ia-map, screen-decision, concept-brief, wireframe-spec, heuristic-eval, usability-test, metrics, handoff
  skills/     ia-navigation.md, flows-and-states.md, concept-decision.md, a11y-gate.md, design-language.md (adapted, in-repo)
  scripts/    fetch-sources.mjs, token-audit.mjs, a11y-scan.mjs   (also uses ../ui-refactor/scripts/inventory.mjs, layout-scan.mjs, gate.mjs)
  work/       one folder per run (local only)
  .sources/   scratch copies of upstream SKILL.md (local only)
```
