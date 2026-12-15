# R7: Hi-fi and components

**Goal:** apply the language (R5) to the templates (R6) for the **key screens**, and decide which components are needed before writing code.
**Sources:** owl `pattern-library`, `component-spec`, `form-design`; penpot-uiux-design (from ui-refactor, optional); impeccable `shape` and `polish`; `UI-RULES.md` §1 library first.
**Output:** `hifi-notes.md`, Penpot boards **or** annotated browser prototypes, `component-map.md`, `pattern-library.md`.

## Steps
1. **Pick key screens, not all 78.** One per template per portal (about 12 to 16). The rest inherit. Always include: shell (3 portals), recruiter posting detail, application detail with final decision, candidate dashboard, interview room, report, an admin moderation page, login.
2. **Design in the cheapest faithful medium.**
   - Penpot MCP available: boards at 360 / 768 / 1280, light and dark, 100 to 200 px between boards, 8 px grid, reuse existing component library first.
   - Otherwise: a throwaway HTML or Next.js preview route under `src/app/dev` (the repo already has `dev` and `state-preview`), never merged. Say which medium was used.
3. **Real content.** Use the real en and vi strings, long names, long Vietnamese labels, 0 / 1 / 200 rows. No lorem ipsum, no invented metrics.
4. **Component map.** Walk each hi-fi screen and list every UI element, then map it:

   | Element | Existing primitive | Action |
   |---|---|---|
   | Status chip | `components/ui/badge` | keep, new variants in tokens |
   | Table | existing table + `@tanstack/react-table` | extend |
   | New element | none | new (needs a documented reason and the libraries considered) |

   The aim is **fewer** components and fewer one-offs. Merge duplicates found in R0.
5. **Component specs** (only for new or changed components): anatomy, variants, states (default, hover, focus-visible, active, disabled with reason, loading, error), tokens used, keyboard behaviour, ARIA pattern, i18n notes, responsive notes.
6. **Pattern library entries** for the repeating patterns: when to use, anatomy, do and do not. This is a table in `pattern-library.md`, not a docs site.
7. **Forms.** Single column, top labels, optional marked (not required), validate on blur, error under the field with a fix, grouped sections, sticky save bar on long forms.
8. **Highlight rule** (`UI-RULES` §6b): primary and key actions, active state, counts, statuses and dialog close controls are coloured; row actions are icon + label + colour (violet edit, red delete with confirmation, §4c).
9. **Design critique round.** At least 2 reviewers, intent first, then observations. Record `RD-<n>` for any change that follows.
10. **Handoff notes** per screen: what to build, what to reuse, what is deferred and why.

## Done when
Key screens exist in both themes at the needed widths with real content, `component-map.md` shows every element mapped (new components justified), and critique findings are resolved or recorded.
