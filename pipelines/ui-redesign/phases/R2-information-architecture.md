# R2: Information architecture

**Goal:** decide which pages should exist, how they are grouped, how they are named and how a person gets to them. This is where "all the things in the UI" is redesigned, before any pixels.
**Skill:** [skills/ia-navigation.md](../skills/ia-navigation.md) (adapted from owl `navigation-patterns`, `search-ux`, `card-sort-analysis`, impeccable `shape`). uxpm `--domain ux` for navigation rules.
**Output:** `ia-map.md`, `screen-decisions.md`, `nav-model.md`, `labels.md` (en + vi).

## Steps
1. **Screen decision register.** Take every row of `screens.md` and give it one decision ([template](../templates/screen-decision.md)):

   | Decision | Meaning |
   |---|---|
   | keep | Right place, right job, only restyled |
   | restructure | Right job, wrong layout or grouping (changes template in R6) |
   | merge | Same job as another page; one survives (say which) |
   | split | One page serves several jobs (list them) |
   | move | Right page, wrong portal area or nav group |
   | new | A job from R1 has no page |
   | remove | No job in R1, or duplicated elsewhere (say where it went) |

   Every decision cites a job (`J-<persona>-<n>`) and, when it comes from a problem, a debt row.
2. **Group by task, not by database table.** Draw the IA tree per portal with at most **7 top-level destinations** (more than 7 means revisit the grouping, not add a menu). Name groups by the user's words from R1, never by feature IDs or internal terms (keep the locked terms: Job Posting, Target JD, Blueprint, coins).
3. **Mini card sort** (owl card-sort-analysis method). Print or list the pages of one portal as cards. 5 teammates plus 2 people outside the team sort them (open sort). Compute a similarity matrix (how often two cards share a group). **Report n=7 and say it is a small sample**. Where the sort disagrees with your tree, either change the tree or record why you kept it.
4. **Label test** (first-click). For 8 tasks per portal ask "where would you click first?" on a plain sketch of the navigation. Success is the share of correct first clicks. Rename labels that fail. Write final labels in `en` and `vi` at the same time.
5. **Navigation model.** For each portal define: global nav (sidebar), local nav (tabs, segmented controls), utility nav (account, notifications, wallet, language, theme), contextual links, breadcrumbs for deep records, and the **command palette** scope (`cmdk` is already in the project): which pages and actions it reaches. Define the 360 px behaviour (drawer or bottom bar) and decide in R4.
6. **Deep links.** Every record has a stable URL and every filter state that matters is in the URL (the wizard steps rule in `AGENTS.md`). List the URL pattern for each entity. Redirects from old URLs are mandatory for anything bookmarked or linked from email.
7. **Search and filters.** Which lists get search, which get saved filters (Question Bank 2.0 sets the pattern), and the zero-results state for each.
8. **Cross-portal consistency.** Shared pages (`profile`, `settings`, `marketplace`, `avatar-studio`) get one structure used by all roles, with role-specific sections. Write what is shared and what differs.
9. **Impact list.** For every `move`, `merge`, `remove`: files, E2E specs that reference the route, i18n keys, links in emails or docs. R8 uses this list to keep tests and redirects honest.

## Rules
- Do not add a top-level item without removing or merging one (or write why the limit is exceeded).
- An orphan page (reachable only by a typed URL) is a defect unless it is a deep record.
- Never hide a primary task inside a hamburger or overflow menu on desktop.
- Admin tools may be dense, but still grouped by task (Moderation, People, Money, Content, System).

## Done when
Every screen has a decision, each portal has a tree with ≤ 7 top-level groups, labels exist in en and vi, the card-sort and first-click results are recorded with n, and the impact list exists.
