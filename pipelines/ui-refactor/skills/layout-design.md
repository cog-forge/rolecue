# Skill: layout design (RoleCue adaptation)

Source: the in-repo impeccable `reference/layout.md` (Apache-2.0) plus ui-ux-pro-max `ux` rules, cut down to what a RoleCue **Operate** screen needs. Binding order stays `UI-RULES.md` > this skill. It decides *structure*; colour and type stay with P3.

## 1. Spatial thesis (write it first, one paragraph per screen)
- **Task path:** what the persona does first, second, third on this screen.
- **Leads / supports:** one lead element (the primary action or the key number); everything else supports it.
- **Groups:** what must sit together, what must be separated.
- **Density:** Operate screens are medium density: scannable rows, no decoration that does not carry state.
- **Adaptation:** what reorders, collapses, wraps or scrolls at 360 / 768 / 1280.

## 2. Rules
1. **Squint test.** Blur the screenshot: the primary action and the major groups must still be identifiable in order.
2. **Proximity before boxes.** Group with spacing; add a card or border only when a group needs its own title or actions.
3. **Spacing scale.** 4 px base (4, 8, 12, 16, 24, 32, 48). Siblings in one group use one gap; between groups use the next step up. No arbitrary `[13px]` values.
4. **One primary action per region**, placed where the eye ends the task path (top right of the page header for page-level, bottom/right of a card for card-level, sticky only when the content is long).
5. **Page skeleton:** breadcrumb/back link, title + one-line description + page actions, status/step strip, tabs, body. Do not reorder this between screens of the same portal.
6. **Master-detail** (lists with a reading pane) collapses to list then full page below `lg`; the back target is explicit.
7. **Tables:** fixed column widths, `min-w` on the table so it scrolls inside its frame on mobile instead of squeezing headers; truncate with `title`; actions in the last column; sticky header when taller than the viewport.
8. **Tabs and chip rows:** one row, horizontal scroll with a fade cue, never wrap out of their container.
9. **Banners with an action:** stack text over a full-width button below `sm`.
10. **Stable space:** skeleton, empty and error states occupy the footprint of the data they replace; nothing shifts when data arrives.
11. **Order:** DOM and focus order equal visual order; the main action is not last in the DOM when it is first on screen.
12. **Touch:** 44 px target (visible mark may be smaller via padding); at least 8 px between adjacent targets.
13. **Extremes:** check the longest realistic title, 200 rows, an empty list, a failed request, zoom 200 %, Vietnamese copy (longer).

## 3. Mechanical scan
`node pipelines/ui-refactor/scripts/layout-scan.mjs --routes work/<run>/routes-<portal>.json --out work/<run>/scan` loads every route at 360 / 768 / 1280, light and dark, plus an error pass and a loading pass, and reports: page horizontal scroll, clipped text, overlapping text, small or unnamed controls, wrong cursor, missing alt, low contrast, large fixed covers. A clean scan does not prove hierarchy; the squint test and the written thesis still apply.
