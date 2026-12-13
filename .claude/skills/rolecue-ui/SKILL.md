---
name: rolecue-ui
description: MANDATORY pipeline for any RoleCue frontend UI/UX work (pages, components, dialogs, tables, filters, forms, layout, colour, typography, motion, accessibility, responsive). Merges ui-ux-pro-max (searchable UX/style/palette/typography/chart data, pre-delivery checklist) with impeccable (design direction, craft floor, critique/audit/polish playbooks, anti-pattern detector). Use it BEFORE writing or editing any .tsx/.css under frontend/src that changes how something looks, feels, moves or is interacted with.
---

# RoleCue UI pipeline (ui-ux-pro-max + impeccable)

One skill, two engines, one fixed order. Paths below are relative to this folder.

| Engine | Folder | Role in the pipeline |
|---|---|---|
| ui-ux-pro-max (MIT) | `engines/ui-ux-pro-max/` | **Evidence**: searchable styles, palettes, font pairings, 141 UX rules, chart types, stack notes, pre-delivery checklist |
| impeccable (Apache-2.0) | `engines/impeccable/` | **Direction + quality gate**: design POV, craft floor, `shape` / `critique` / `audit` / `polish` playbooks, deterministic anti-pattern detector |
| RoleCue rules | `frontend/UI-RULES.md`, `frontend/AGENTS.md`, `.claude/skills/rolecue-frontend/` | **Binding**: library-first, stable layouts, closable overlays, i18n en+vi, shadcn/TanStack patterns. They win on conflict. |

## Pipeline (always, in this order)

1. **Read the rules.** `frontend/UI-RULES.md` (hard rules) and `frontend/AGENTS.md`. RoleCue is an *Operate* surface (people complete tasks): scanability, consistency and stability beat decoration, but it must still look beautiful and polished.
2. **Shape (impeccable).** Read `engines/impeccable/SKILL.md` Setup + Modes, then the playbook that matches the task from `engines/impeccable/reference/` (`shape.md` for a new screen, `layout.md` / `colorize.md` / `typeset.md` / `animate.md` for refinements, `harden.md` for edge cases). Run `engines/impeccable/scripts/impeccable context` once per session (on Windows use `impeccable.cmd`; if it fails, say so and read PRODUCT.md/DESIGN.md directly). Refinement preserves the existing identity; do not redesign what was not asked.
3. **Evidence (ui-ux-pro-max).** Before choosing style, palette, type, spacing or chart: from `engines/ui-ux-pro-max/` run `python scripts/search.py "<query>" --domain <ux|style|color|typography|chart|product>` (use `--design-system` for a new feature area). Read `references/quick-reference.md` / `references/pro-rules.md` only for the categories you touch. Cite the rule you applied in your reply.
4. **Craft floor.** Read `engines/impeccable/reference/craft-floor.md` immediately before the first UI edit.
5. **Build.** Follow `rolecue-frontend` patterns: shadcn/Radix primitives and existing libraries first, no new bespoke widgets, i18n keys in both `en` and `vi`.
6. **Gate.** Before reporting done:
   - `cd frontend && ./node_modules/.bin/tsc.exe --noEmit` is clean.
   - Run the impeccable detector on touched files if available (`engines/impeccable/scripts/impeccable` detect/audit verbs; see `reference/audit.md`) and fix findings.
   - Highlight check (UI-RULES 6b): primary/active/important elements are coloured, close buttons tinted.
   - Walk the pre-delivery checklist in `engines/ui-ux-pro-max/references/pro-rules.md` (contrast 4.5:1, focus rings, 44px targets, pointer cursor on clickable rows, no layout shift on filter/selection changes, reduced motion, dark mode).
   - Look at the rendered result at desktop and mobile widths when a browser is available. If not, say **"not visually verified"**.
7. **Report** in short bullets: what changed, which rules from each engine were applied, what was not verified.

## Highlight rule (owner requirement, applies to every UI change)
Highlight important information and important functions with colour: primary and key action buttons, active or selected state, counts and statuses, and dialog close controls. See `frontend/UI-RULES.md` section 6b. In the gate, check that no important control is left plain grey and that lists append new items at the end instead of re-sorting.

## Record detail rule
A record opened from a list is a centred popup (Jira-style) with clearly separated, titled, colour-coded sections and a distinct Details panel, never a side drawer or one undifferentiated form. See `frontend/UI-RULES.md` 4b. Check that clickable rows and buttons show a pointer cursor.

## Row action rule
List-row actions are icon + label + colour buttons (violet edit, red delete with confirmation); no unlabeled grey actions. Settings that feed other screens (custom fields into question detail and filters) must propagate everywhere and clean up on delete. See `frontend/UI-RULES.md` 4c.

## Conflict order
RoleCue `UI-RULES.md` > `rolecue-frontend` > impeccable (direction) > ui-ux-pro-max (data). If two engines disagree, pick the one that keeps the layout stable and accessible, and note it.

## Never
- Skip steps 2-3 because the change "looks small".
- Add emoji icons, raw hex colours in components (use tokens or the colour helpers), hover-only affordances, or dropdowns where plain text is requested.
- Vendor-update the engines by hand; re-copy from upstream and keep the LICENSE files.
