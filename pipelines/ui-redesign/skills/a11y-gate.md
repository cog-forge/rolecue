# Skill: accessibility gate (adapted for RoleCue)

Adapted from wshobson `wcag-audit-patterns` and `screen-reader-testing`, owl `accessibility-test-plan`, `accessibility-audit`, `design-qa-checklist`, alirezarezvani `a11y-audit` (severity SLA only) and the `@axe-core/playwright` README. Target: **WCAG 2.2 level AA**. Used in R5 (contrast), R7 (specs) and R9 (gate).

## Four layers (all required, automation alone finds roughly 30 to 50 % of issues)
1. **Automated:** `scripts/a11y-scan.mjs` (axe-core through our Playwright), tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice`; light and dark; 360 and 1280.
2. **Manual:** keyboard-only run, visible focus, zoom 200 % and 400 %, 320 px reflow, reduced motion, colour not the only signal.
3. **Assistive technology:** NVDA with Firefox or Chrome on Windows for the core journeys; VoiceOver if a Mac is available. Record what was heard.
4. **Users who rely on assistive technology:** not available to this project. State it as a known gap.

## POUR checklist
Perceivable (text alternatives, contrast 4.5:1 text and 3:1 large text and UI, captions or transcripts for audio), Operable (keyboard, no traps, target size, focus order and visible focus, no time limit surprises: the 24 h deadline is shown in text and not only by colour), Understandable (labels, errors with a fix, consistent navigation), Robust (valid semantics, names and roles for custom widgets).

## Severity and bars
| Impact | Meaning | Bar |
|---|---|---|
| critical | blocks a user group (no keyboard access, missing form label, no name on a control) | 0 before a batch passes |
| serious | major barrier (contrast, missing skip link, inaccessible custom widget) | 0 before a batch passes |
| moderate | friction (heading order, missing landmark, unclear link text) | fixed or deferred with a reason |
| minor | polish | backlog |

## Commonly missed in our stack
`aria-current` on active nav items; popup triggers announcing state (`aria-expanded`, `aria-haspopup`); tabs and combobox (`cmdk`) patterns; toasts and async results as live regions (`goey-toast` output must be announced); focus returning to the trigger after a Radix dialog closes; hidden but focusable elements in collapsed sidebars; icon-only buttons without `aria-label`; clickable rows that are not links; charts with no text alternative; dark-mode contrast of muted text and borders; focus ring clipped by `overflow-hidden`.

## Do not
Rely on ARIA when a native element exists; hide the focus outline; disable zoom; use colour alone; accept "axe passes" as "accessible".

## Skipped
The Python scanner and `--fix` mode from `a11y-audit` (duplicates axe and `gate.mjs`; auto-edits conflict with team-repo scope), VPAT and legal sections, JAWS steps.
