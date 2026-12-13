# Skill: IA and navigation (adapted for RoleCue)

Adapted from owl `navigation-patterns`, `search-ux`, `card-sort-analysis` and impeccable `shape`. Rewritten for a three-role workspace app (Candidate, Recruiter, Admin) built on Next.js route groups, shadcn and `cmdk`. Used in R2 and R4.

## Principles
1. **Design navigation before screens.** Errors in IA compound across every page.
2. **Orientation, wayfinding, reachability, consistency, scent.** The user always knows where they are (active state, page title, breadcrumb for deep records), can predict where a link goes, and finds the same structure on every page. A label must describe its destination.
3. **Four layers, never mixed in one component:** global (sidebar), local (tabs, segmented control for 2 to 4 views), utility (account, wallet, notifications, language, theme, help), contextual (links inside content).
4. **At most 7 top-level destinations per portal.** More means the grouping is wrong, not that the menu needs a "More".
5. **Group by task, name in the user's words.** "Hiring", not "F-11 Job Posting management". Keep locked product terms (Job Posting, Target JD, Blueprint, coins).
6. **Active state is more than colour:** weight, indicator bar or icon fill, and `aria-current="page"`.
7. **Hamburger is for secondary navigation or narrow screens only.** On desktop a primary task is never hidden behind it.
8. **Search is navigation too.** The command palette (`cmdk`) reaches pages and common actions, shows recent items, and has a zero-results state that offers something.
9. **Deep links and URL state.** Every record has a stable URL; wizard steps and meaningful filters live in the URL; renamed routes get redirects.

## Pattern choice
| Situation | Pattern |
|---|---|
| Desktop, many destinations, nested | Sidebar (collapsible to a rail) |
| 360 px, 3 to 5 primary destinations | Bottom bar or drawer (decide in R4 by first-click test) |
| Parallel views of one record | Tabs (same level) or segmented control |
| Deep hierarchy (posting → application → interview) | Breadcrumbs plus local tabs |
| Occasional actions | Overflow menu, never for the primary action |

## Method for R2
1. List jobs (R1) and pages (R0). Map each page to one job; mark orphans and duplicates.
2. Draw the tree; apply the 7-item limit.
3. Mini card sort (open, n recorded) and first-click test (8 tasks, success rate recorded).
4. Fix labels, write en and vi together, then freeze the nav model.

## Common mistakes to reject
Mixing global and local navigation in one control; different active styles per section; internal names as labels; adding a nav item after every feature; role-specific pages with different structure for the same task (profile, settings); letting the wallet or language switch compete with primary navigation.

## Skipped from sources
Native tab-bar details, Material specifics, platform conventions for iOS and Android, search ranking analytics.
