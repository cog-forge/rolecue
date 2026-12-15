# P3: Theme and tokens

**Goal:** one coherent, accessible token set (light and dark) defined **once** in `frontend/src/app/globals.css`.
**Skills:** theme-factory (selection method), ui-ux-pro-max `--design-system` and `--domain color|typography`, hallmark "locked tokens" discipline, impeccable `colorize`/`typeset` (via `rolecue-ui`).
**Output:** `work/<run-id>/theme.md` (template: [theme-spec.md](../templates/theme-spec.md)) and, after approval, an edit to `globals.css`.

## Steps

1. **Start from what exists.** Take the token baseline from P0. Brand is `--brand-primary`, `--brand-secondary` and their foreground/ink pairs (`UI-RULES` §8). Do not replace the brand blue without the owner.
2. **Generate evidence, not decisions.**
   ```bash
   python scripts/search.py "interview practice recruiting SaaS dashboard" --design-system --density 7 --motion 3 --variance 3 --tokens css
   python scripts/search.py "status badges dashboard" --domain color
   ```
   (run from `.claude/skills/rolecue-ui/engines/ui-ux-pro-max/`; if Python is missing use `py -3`, otherwise say the evidence step was skipped.)
3. **Propose 2-3 theme options** (theme-factory flow). Each option has a name describing what it means (for example "Calm Studio", "Signal Desk"), a palette with hex, semantic roles, font pairing from `DESIGN.md`, radius family, shadow scale. Show them side by side in `theme.md` with mini contrast tables.
4. **Check every pair.** Text on background >= 4.5:1, large text and UI borders >= 3:1, in light **and** dark. Status colours (green ready, amber warning, red destructive, brand active) must be distinguishable for colour-blind users, so always pair with icon or label.
5. **Define the scales** (4/8 px spacing, type scale with named roles, radius `xl` cards / `md` controls / `full` pills, shadow `sm` and one overlay shadow, motion durations 100/150/200/300 ms and one ease-out).
6. **Pick one option yourself** and record the choice with its contrast numbers. Brand colours come in a pair (background + the text colour used on it); if a shared pair is missing, define it once in `globals.css` and map `--primary`/`--primary-foreground` to it.
7. **Apply.** Edit only `globals.css` (`--brand-*` and semantic tokens) and, if needed, the Tailwind `@theme` block. No raw hex or Tailwind palette colour in components for brand or accent use. User-chosen colours (question bank labels) stay hex by design.
8. **Verify tokens:** typecheck, then P0 shots of three representative screens in both themes. Compare against "before".

## Done when
`theme.md` records options, the chosen one, contrast tables, the token diff, and the owner decision; `globals.css` matches it.
