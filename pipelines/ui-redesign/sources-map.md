# Sources map: what we adopt, what we skip

Read on 2026-12-14. Upstream files are **reference material**, fetched into `.sources/` by `scripts/fetch-sources.mjs` (43 files, all fetched, scanned for instruction-injection strings: none found). They are never copied into `frontend/` or `.claude/skills/`. Per team rule we take only what fits our stack (Next.js 16 App Router, React 19, Tailwind v4, shadcn/Radix, TanStack Query, `motion`, `lucide-react`, next-intl en+vi) and our design repo, and rewrite it for RoleCue (see `skills/`).

## 0. The skill you asked to add: ui-ux-pro-max

| Item | Status |
|---|---|
| Upstream file | `nextlevelbuilder/ui-ux-pro-max-skill`, `.claude/skills/ui-ux-pro-max/SKILL.md`, MIT, 18 653 bytes |
| Already in the repo? | **Yes.** `.claude/skills/rolecue-ui/engines/ui-ux-pro-max/` holds it with its `data/`, `references/`, `scripts/` and `LICENSE`. Checked on 2026-12-14: our `SKILL.md` is **byte-identical** to the upstream file, so nothing needed updating. |
| Where this pipeline uses it | R0 (UX rules as audit checklist), R2 (`--domain ux` navigation rules), R5 (`--design-system`, `--domain color/typography/style`, dials `--variance --motion --density`), R6 (layout and responsive rules), R9 (pre-delivery checklist). |
| How to call it | `python .claude/skills/rolecue-ui/engines/ui-ux-pro-max/scripts/search.py "<query>" --domain ux` (also `style`, `color`, `typography`, `chart`, `product`; `--design-system "<product>"` for a full proposal). Output is **evidence and proposals**, never the decision. |
| Skipped rules | GSAP presets and `--motion 8+` choreography (we use `motion` and CSS transitions), native mobile and bottom-nav rules (web only, but bottom tab bar is still considered for the 360 px candidate shell in R4), the 80-style catalogue and landing-page patterns (style is fixed by `role-cue-design`; used only to inform proposals). |

## 1. Already vendored or adopted, reused here

| Source | Licence | Phases | What we use |
|---|---|---|---|
| **impeccable** (`pbakaus/impeccable`, vendored in `rolecue-ui/engines/impeccable`) | Apache-2.0 | R0, R2, R6, R9 | Playbooks `shape` (R2), `layout` (R6), `audit` and `critique` (R0, R9), `harden` and `adapt` (R8), `polish` (R8), `typeset`, `colorize`, `animate` (R5). Deterministic anti-pattern detector in the R9 gate. RoleCue is an **Operate** surface (`mode-operate.md`): scanability, consistency and stability beat decoration. |
| ui-refactor adopted set: hallmark, frontend-design, web-design-guidelines, brand-guidelines (method), theme-factory (method), find-animation-opportunities, penpot-uiux-design, ui-styling | mixed | R2, R5, R7, R9 | See [`../ui-refactor/skills-map.md`](../ui-refactor/skills-map.md). Reused as is: hallmark slop test and pre-emit self-critique (R9), motion four-question gate (R5), Penpot board conventions (R7). |

## 2. New in this pipeline

All from `owl-listener/designer-skills` (MIT, 3.7k stars, pushed 2026-11-30) unless noted. These are short method files (1 to 5 kB), so we adopt the **method steps**, not the prose.

| Source (`.sources/…`) | Phase | Adopted | Skipped and why |
|---|---|---|---|
| `owl-journey-map` | R1 | Stages with goal, action, touchpoint, thought, emotion, pain, opportunity; emotional curve; top 3 to 5 opportunities ranked by impact and feasibility; moments of truth | "Awareness to advocacy" stages: RoleCue has no marketing funnel inside the app. Our stages come from `Core-Flows.md`. |
| `owl-jobs-to-be-done` | R1 | Job statement "When I… I want to… so I can…" per persona | Switching-forces interviews: no access to real customers in this project. We write **hypotheses** and mark them as such. |
| `owl-user-persona` | R1 | Persona as a task profile (goal, context, expertise, devices, frequency) | Invented demographics and stock quotes. Personas here are the real roles: Candidate, Recruiter, Admin, Visitor. |
| `owl-card-sort-analysis` | R2 | Similarity matrix idea, "flag ambiguous items", next step tree test | Needs real participants. We run a **mini card sort with 5 teammates and 2 outsiders** (R2) and label the sample size honestly. |
| `owl-navigation-patterns` | R2, R4 | Global, local, utility, contextual nav; pattern choice table; 7 top-level destinations maximum; active state must not rely on colour alone; first-click test for labels; design nav before screens | Tab bar rules for native apps. Hamburger only as secondary at 360 px. |
| `owl-search-ux` | R2 | Search as navigation (command palette scope), zero-results state, filter and refinement rules | Autocomplete ranking and analytics: no search backend of our own beyond the existing list filters. |
| `owl-onboarding-design` | R3 | Empty states as onboarding, progressive onboarding, reduce setup friction, measure success | Product tours and demo-mode data (rule 5: no invented content). |
| `owl-user-flow-diagram` | R3 | Task flow vs user flow, happy path first, then branches and error paths, label every arrow with its trigger, one flow per goal | Wire-flow thumbnails: we link wireframes instead. |
| `owl-state-machine` | R3 | Model wizards, forms and fetching as explicit states (idle, loading, success, error, plus ours: locked, expired, forbidden) | XState dependency. Our interview machine stays pure and the rest uses TanStack Query states. |
| `owl-loading-states` | R3 | Skeleton vs spinner vs progress by duration, optimistic UI, stable placeholders, duration thresholds | Fake progress. We only show real progress (rule 5). |
| `owl-error-handling-ux` | R3 | Prevention, detection, communication, recovery hierarchy; message format (what happened, why, what to do); retry paths. Maps directly to **N-6 failure recovery** | Generic copy. Messages come from API error codes in `en` and `vi`. |
| `owl-feedback-patterns` | R3 | Feedback hierarchy: inline/contextual first, then component, page (banner or toast), system; confirmation vs status vs notification; dismissal rules | Push and email channels. |
| `owl-form-design` | R7 | Single column, top-aligned persistent labels, mark optional not required, validate on blur (not per keystroke), error directly below the field and says how to fix it, multi-step form rules | Input-type tables we already have in shadcn and RHF + Zod. |
| `owl-parallel-concepts` | R4 | Differ on **behaviour** (sequence, unit of interaction, division of labour, entry point, commitment point), not on looks; comparable fidelity; hold the visual language constant; no strawmen | Stanford study citation is not needed in our docs. |
| `owl-concept-selection` | R4 | Criteria written **before** comparison; threshold vs trade-off criteria; name what the winner costs; never graft features from losers; record why each loser lost and what would bring it back | `a-b-test-design` handoff: no production traffic yet. |
| `owl-heuristic-evaluation` | R4, R9 | Nielsen 10 heuristics, severity 0 to 4, 3 to 5 independent evaluators, evaluate before comparing | Single-evaluator shortcuts. We use at least 3 (teammates) and report inter-evaluator overlap. |
| `owl-design-critique` | R4 | Critique format: intent, observation, impact, suggestion; separate critique from decision | Meeting facilitation steps. |
| `owl-wireframe-spec` | R6 | Content priority numbers, behaviour annotations, all states per wireframe, responsive versions, grey-only (no colour decisions yet) | CMS and content-source annotations. |
| `wsh-responsive-design` | R6 | Mobile-first, container-aware layout, fluid type, test at real widths | Framework-neutral snippets; we use Tailwind v4 utilities and the layout skill. |
| `owl-color-system` | R5 | Layers: brand, neutral, semantic, extended; contrast pairs documented | Hex palettes. Colours are OKLCH or existing `--brand-*` tokens (see `globals.css`). |
| `owl-dark-mode-design` | R5 | Surface hierarchy by lightness, desaturate accents, check contrast again in dark, images and charts in dark | "Pure black" backgrounds. |
| `owl-design-token` | R5 | Three tiers: global, semantic, component; naming convention | Style Dictionary pipeline. Tokens live once in `globals.css` (`@theme`). |
| `owl-theming-system` | R5 | Theme as a swap of semantic tokens only; dark mode as one theme among others | Multi-brand themes. |
| `wsh-tailwind-design-system` | R5, R8 | Tailwind v4 CSS-first `@theme`, `@custom-variant dark`, semantic token names, `@starting-style` for enter animations | `tailwind.config.ts` and v3 migration steps. cva variants only where shadcn already uses them. |
| `wsh-design-system-patterns` | R5 | Token tiers and theming infrastructure checklist | Token build pipeline. |
| `wsh-visual-design-foundations` | R5 | Type scale, spacing system, contrast requirements, font loading | Font pairing lists (fonts are fixed by `role-cue-design`). |
| `owl-motion-system` | R5 | Duration and easing **tokens**, choreography rules, reduced motion section | Spring libraries; we use `motion` and CSS. |
| `owl-ux-writing` | R5 | Microcopy, CTA verbs, error and empty state copy, voice and tone sheet, consistent terms | Marketing copy. Locked product terms come from `Glossary.md` (Target JD vs Job Posting, Blueprint, coins). |
| `owl-localization-design` | R5, R6 | **Text expansion**: the source gives German +20-35 % and Finnish +30-40 % as worst-case proxies and says never size containers to English copy. It has no Vietnamese figure, so R5 measures our own `en` vs `vi` catalog lengths and uses the measured ratio. Also date, time and number formats, icon neutrality | RTL: not a RoleCue locale. |
| `owl-data-visualization` | R5 | Chart selection by question, colour-blind safe series, direct labels, responsive charts | Chart library choice (`recharts` is already in the project). |
| `owl-pattern-library` | R7 | Pattern entry: name, when to use, anatomy, states, do and do not | Documentation site. The pattern list is a markdown table in `component-map.md`. |
| `owl-component-spec` | R7 | Anatomy, variants, states, tokens used, accessibility notes per component | Figma specs. |
| `wsh-wcag-audit-patterns` | R9 | POUR checklist, impact classes, "commonly missed widget and live region" list, automation covers only 30 to 50 % | VPAT and legal sections. |
| `wsh-screen-reader-testing` | R9 | Test priority (NVDA with Firefox or Chrome on Windows, VoiceOver on macOS if available), modal, live region and tab interface scenarios | JAWS-specific steps (no licence). |
| `owl-accessibility-test-plan` | R9 | Four layers: automated, manual, assistive tech, users with disabilities; test matrix | User testing with disabilities (no access; recorded as a known gap). |
| `arz-a11y-audit` (`alirezarezvani/claude-skills`, MIT) | R9 | Severity SLA (critical before release, major this sprint, minor within two), before and after baseline comparison idea | Its Python scanner and `--fix` auto-edit mode: **not run**. Static regex scanning duplicates axe and `gate.mjs`, and auto-fixing across a team repo breaks the "keep scope tight" rule. |
| `axe-playwright-readme` (`dequelabs/axe-core-npm`, MPL-2.0) | R0, R9 | `AxeBuilder` with WCAG tag sets, per-page analysis in the same Playwright we already have; wrapped by `scripts/a11y-scan.mjs` | Installing it into `frontend/` (package change needs approval). It is installed under `pipelines/ui-redesign/` only. |
| `owl-design-qa-checklist` | R9 | QA categories: visual accuracy, layout, interaction, content, accessibility | Cross-platform native rows. |
| `owl-design-debt-audit` | R0, R10 | Debt categories (visual, structural, accessibility, documentation, implementation), score = severity × frequency ÷ effort, register as a living document, **audit before redesign defines the real scope** | Quarterly cadence (we do it per run). |
| `owl-design-token-audit` | R0, R9 | Coverage, consistency, gaps; hard-coded inventory; adoption % as a tracked number | Design-file audit (Penpot only, optional). Implemented as `scripts/token-audit.mjs`. |
| `owl-usability-test-plan` | R10 | Tasks, success criteria, think-aloud, small sample, report | Recruiting panel and incentives. |

## 3. Resources that are not skills

| Resource | Use |
|---|---|
| Nielsen Norman Group, *10 Usability Heuristics for User Interface Design* (nngroup.com/articles/ten-usability-heuristics) | The reference list for heuristic evaluation in R4 and R9. Quoted by name and number only. |
| W3C WCAG 2.2 (levels A and AA) | The pass bar for R9. We target AA. Axe tags used: `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`. |
| Argos, *Playwright MCP and Visual Testing: Give Your Agent Eyes* (argos-ci.com/blog) | Reason we keep our own **before/after screenshot scans** and never treat an agent's visual impression as a regression test. We do not adopt Argos as a service. |
| System Usability Scale (SUS), 10 questions | The one standard questionnaire used in R10 for the thesis (needs at least 5 participants; report n). |

## 4. Considered and rejected

| Candidate | Why not |
|---|---|
| `womendefiningai/ui-ux-audit`, `bencium/design-audit`, `ADWilkinson/design-audit`, `ArnavPuri/design-critique` | Overlap with impeccable `audit` and `critique` plus owl `design-critique`. Not read in full; found only through listings. |
| Figma-linked design-system audit plugin | Needs the Figma plugin and edit access; we design in Penpot or in code. |
| Argos / Chromatic / other hosted visual regression | A paid or hosted service and an extra CI job. Revisit after R10. |
| Multiple `tailwind-v4-shadcn` skills (jezweb, secondsky and others) | Troubleshooting for setup problems we do not have (project is already initialised, `UI-RULES` §1). |
| `frontend-design-audit` bundle (SEO, parallax) | SEO and parallax are marketing-site concerns. |
| Aggregator star and install counts | They disagree between sites. Not used as a quality signal. Repository activity (last push) and licence were checked on GitHub instead. |

## 5. Conflicts and how we resolve them

| Topic | Source says | We do |
|---|---|---|
| Hamburger menu | owl navigation-patterns: avoid for primary nav on desktop | Agreed on desktop. At 360 px the sidebar collapses into a drawer or a bottom bar, decided in R4 with a first-click test. |
| Minimum body size | uxpm: 16 px | Dense tables may use 14 px, never below 12 px (same as `ui-refactor`). |
| Automated accessibility coverage | wcag-audit-patterns | R9 requires the manual layer (keyboard path, screen reader pass, zoom 200 %) in addition to axe. |
| Tokens in a design file | many sources | Since RD-001 `role-cue-design` is not followed. Tokens live in `globals.css`, the language in `language.md`; no local `DESIGN.md`. |
| Wireframes grey only | owl-wireframe-spec | Kept for R6. Colour arrives in R7. |
| Emoji and decorative gradients | various | `UI-RULES` §1b allows one gradient per screen on the primary action or a hero; no emoji icons. |

## Licence note
ui-ux-pro-max, owl-listener, wshobson and alirezarezvani are MIT; impeccable is Apache-2.0; axe-core npm is MPL-2.0. No upstream text is vendored by this pipeline. If any is ever copied, keep the upstream LICENSE.
