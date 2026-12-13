# R6: Wireframes and page templates

**Goal:** a small set of **page templates** that every screen is built from, each specified at 360, 768 and 1280 px with all its states. This is the layout redesign of "all the things in the UI".
**Skills:** in-repo [layout-design](../../ui-refactor/skills/layout-design.md) (spatial thesis, squint test, proximity before boxes, 4 px scale), owl `wireframe-spec`, wshobson `responsive-design`, impeccable `layout`, uxpm layout and responsive rules.
**Output:** `templates.md`, `wireframes/<template>-<width>.md` (or images), `layout.md` (spatial thesis per screen).

## Template set (start from this, adjust by R2 and R4)
| Template | Used by | Core regions |
|---|---|---|
| Shell | all workspace pages | nav, top bar, content, utility area, toasts, command palette |
| List page | postings, applications, users, interviews, question bank | title and primary action, filters and saved filters, bulk actions, table or cards, pagination or virtual scroll, empty and no-results |
| Record popup / page | any record opened from a list | header with status and actions, titled and colour-coded sections, details panel, history (rule 4b) |
| Wizard | new interview, posting preparation, funding, apply | step list (URL driven), main form, summary, back and next, commit point |
| Form page | settings, profile, create forms | single column, grouped sections, sticky save bar, validation |
| Dashboard | each portal home | one next action first, key numbers, recent items, no decoration |
| Detail with tabs | posting detail, application detail | header, tab strip, tab content, side summary |
| Interview room | candidate interview | avatar stage, transcript, controls, timer, connection state |
| Report | interview and evaluation report | score summary, criterion breakdown, evidence, privacy notice per role |
| Public and auth | landing, login, register, 2FA | focused column, brand, trust cues |

## Steps
1. **Spatial thesis per template and per core screen** (task path, lead element, groups, density, adaptation). Write it in `layout.md` before drawing.
2. **Wireframe in grey only** (no colour decisions yet). Content priority numbers on blocks, real labels, behaviour annotations (click, hover, keyboard), accessibility notes (landmarks, heading order, focus order), content length notes.
3. **Three widths.** 360, 768, 1280. State what **moves** (sidebar to drawer, table to cards, filters to a sheet), what **collapses** and what **never changes**. No horizontal scroll outside data tables.
4. **All states** from the R3 matrix, drawn small: loading skeleton shape, empty, no results, error, locked, 200 rows, long text, Vietnamese-length labels (stress by the ratio measured in R5).
5. **Density modes.** Recruiter and admin lists may offer comfortable and compact; candidate screens stay comfortable. Hit area at least 44 px on touch widths, 8 px between neighbours.
6. **Stability rules** from `UI-RULES` §3: popups keep their size when content changes, filters and selection do not shift layout, overlays are closable by button, Escape and backdrop.
7. **Squint test** on each template: the primary action is the first thing seen, groups read without borders, alignment edges line up.
8. **Template-to-screen map.** Every screen in `screen-decisions.md` is assigned exactly one template. Screens that fit none are either `new template` (justify) or `restructure` back into an existing one.
9. **Mechanical check on current code.** Run `layout-scan.mjs` to see which of today's screens already fit a template; this sizes R8.

## Done when
Each template has wireframes at three widths with all states, every screen maps to a template, `layout.md` has a thesis for each core screen, and the stability rules are annotated.
