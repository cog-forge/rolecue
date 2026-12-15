# R8: Build and migrate

**Goal:** ship the redesign in small, reviewable batches without breaking routes, tests, translations or the WF-03 rules.
**Skills:** `rolecue-ui` (mandatory for any UI edit), `rolecue-frontend`, impeccable `polish`, `harden`, `adapt`; wshobson `tailwind-design-system` (v4 CSS-first patterns only).
**Output:** code per batch, `changes.md` (one row per decision or finding), `redirects.md`.

## Before the first edit
- Read `frontend/UI-RULES.md`, `frontend/AGENTS.md`, `frontend/SKILL.md`. Next.js 16 differs from training data: check `node_modules/next/dist/docs/` before using a framework API (run `bun install --frozen-lockfile` first if `node_modules` is missing).
- Work in the main checkout on `main` unless the owner says otherwise (standing preference, 2026-12-13); create a branch **only after** asking, per `CLAUDE.md`.

## Batch order (each batch is its own PR)
| # | Batch | Why this order |
|---|---|---|
| B0 | Tokens: `globals.css` diff from R5, nothing else | Everything else depends on it; easy to review and revert |
| B1 | Shell for one portal (nav, top bar, utility area, command palette, 360 px behaviour) | Every screen inherits it; validate on the portal with the most users first (Recruiter, then Candidate, then Admin) |
| B2 | Shared templates as components (list frame, record popup frame, wizard frame, form page, page header, empty/error/loading blocks) | One implementation per template, not per screen |
| B3..Bn | Screens of one portal, grouped by template | Migrating by template keeps diffs mechanical |
| Last | Public, Auth, landing | Highest brand weight; use hallmark rules from ui-refactor here only |

Do not mix a structural move (route or nav change) with a visual restyle in the same PR unless they cannot be separated.

## Steps per batch
1. **Plan from the register.** Take the screens of the batch from `screen-decisions.md`, with template, decision and impact list (R2 step 9).
2. **Routes.** `move`, `merge`, `remove` decisions change routes: add redirects (Next.js `redirects` or a route handler), update links, breadcrumbs, emails, the command palette registry, sitemap if any. Record each in `redirects.md`. No dead links, no 404 for a bookmarked URL.
3. **Build the shared piece first,** then migrate screens to it. Use existing shadcn and libraries (`UI-RULES` §1). A new dependency needs a documented reason and approval.
4. **States.** Implement the R3 matrix for every screen touched: loading skeleton that matches layout, empty, no results, error with retry, locked, forbidden.
5. **i18n.** Every visible string comes from `en` and `vi` catalogs, both updated in the same commit. Labels from `labels.md` (R2).
6. **Accessibility while building,** not after: semantic elements (button, a, nav, main, dialog), labelled controls, focus management in overlays, `aria-current` on active nav, live regions for async results, `prefers-reduced-motion`.
7. **Tests.** Update only the specs that reference changed routes, labels or structure; add tests for new behaviour (redirects, nav, a template's states). Place them in `tests/unit/` or `tests/e2e/`, never next to source. **Do not run the full suites locally**: run type check, lint and the touched specs, and let CI run the rest.
8. **Mechanical gate.** `node pipelines/ui-refactor/scripts/gate.mjs <touched paths>` and `./node_modules/.bin/tsc.exe --noEmit` from `frontend/`.
9. **Record.** `changes.md` row per decision: ID (`RD-n`, `UX-…`), what changed, files, how verified, deferred reason. Mark false positives as such.
10. **Feature safety.** If a batch cannot ship whole, hide the new shell behind a build-time constant or route group for review only; do not leave two navigations live for users.

## Hard stops
- Never modify `secrets/`, generated sqlc or swagger files, or product rules.
- Never invent API, auth, socket, lip-sync or payment behaviour. If a redesigned screen needs data that does not exist, record an API request and show the screen without it.
- Do not refactor teammates' unrelated code (team repo).

## Done when
The batch builds and type-checks, touched specs pass, `changes.md` is complete, redirects are in place, and R9 has been run on it.
