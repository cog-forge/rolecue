# Frontend UI/UX hard rules (function AND beauty)

Binding for every frontend change, next to `AGENTS.md` and `SKILL.md`. They exist because past screens shipped with
avoidable bugs (text overlapping, popups that resize, rows that look unclickable). The product must be **beautiful, modern and polished**, not just correct: working but ugly is a failed task.
If a rule cannot be followed, say so in the hand-off. Do not skip it silently.

## 1. Library first

- Before writing any widget, look for a maintained library. Do not reinvent the wheel.
- Already in the project: shadcn/Radix (`components/ui`), `cmdk` (command lists, comboboxes), TanStack Query,
  React Hook Form + Zod, `lucide-react`, `goey-toast`, `recharts`, `motion`.
- Preferred when a need appears: `react-colorful` (colour picker), `@tanstack/react-table` (tables),
  `@tanstack/react-virtual` (long lists), `@dnd-kit` (drag and drop), `react-day-picker` (dates), `date-fns`.
- Write custom UI only for a documented reason, and say which libraries were considered.

## 1b. Visual design: it must look beautiful and fancy

- Owner decision 2026-12-14 (RD-001): do **not** follow `role-cue-design/DESIGN.md`. The design language is defined by
  the redesign run (`pipelines/ui-redesign`, `language.md`) and lives in `globals.css`. Aim for the polish of Linear,
  Notion, Jira and Vercel dashboards. Do not create a local DESIGN.md. (Since 2026-12-25 that repository describes this
  same pastel system and shows every screen; the values in `globals.css` still decide.)
- **Pastel blue workspace (2026-12-25)**: the page is white (`bg-background`) with white cards that float on `shadow-card`. The
  sidebar beside it is a pale mist: page names in ink, group names small and muted, and one pastel pill on the current page.
  Pastel fields are for the page you are on and for the one card that matters (`bg-hero`), nothing else. The public
  pages (`data-rolecue-theme="light"`) and the interview room (`data-rolecue-theme="room"`) keep the original palette: do not
  restyle them through shared tokens.
- **Landing (2026-12-25)**: it marks itself with `data-landing`, and the "Landing" block of `globals.css` holds its colours: sky,
  sea and night. Sections live in `features/marketing/components/landing`, and what moves with the scroll is worked out in
  `features/marketing/lib`, without React, so it can be tested. The layout changes once, at 860px. Every picture of the app
  comes in both languages (`public/landing/en`, `public/landing/vi`): take both again when a screen in them changes. The film in
  `public/landing/film` is the room's own opening scene, `wide` for screens and `tall` for phones. With reduced motion no film
  is loaded. The ticket's price is `STARTER_PACK` in `lib/ticket.ts`; keep it equal to the smallest coin pack.
- **A record and its source side by side (2026-12-27)**: where the AI read something out of a document, the document stands beside
  the result with the words it used marked in it (`role-source-pane`). Pointing at one side lights up the other.
- **Say a thing once**: a state shown by a figure or a tick gets no badge saying the same, and a list with one page has no pagination.
- **Interview room (2026-12-27)**: the scene fills the window and one bar floats on it, with one main button. What is rarely
  needed goes into `?` (help with the question) or `...` (More). Words sit in one card over the bar. Never label what is
  already visible. See `spec/SPEC-interview-room-refresh.md`.
- **Text sizes**: the main text of a row or a table cell is 14px (`text-sm`). `text-xs` is 13px in the workspace and is for
  secondary facts only. Nothing goes below it.
- **Rows open from anywhere**: in `PanelTable`, mark the row's link with `data-row-link`. In a hand-made table, add
  `onClick={openRow}` to the row as well. The link stays the one keyboard stop.
- **Dates and money**: `useFormatters()` only. A date reads the same way everywhere in one language. A salary is
  in the currency of its posting, US dollars or VND (`salaryRange` in `lib/salary/salary-range`); coin packs are VND (`fmt.vnd`).
- **One filter bar**: every list uses `FilterBar` (`components/data-table/filter-bar`) with `FilterSelect` or `FilterMenu`, and
  `FilterChips` in `segments` when the list has one main split of up to about six parts. Search follows the typing through
  `useTypedFilter`. A filter in force is its own chip, so never add a second row of chips. The question bank keeps its own
  builder.
- **One period picker**: a period is chosen with `DateRangePicker` (`components/ui/date-range-picker`) and sent as the instants of
  `rangeInstants` (`lib/date-range`). Never two loose date fields or a list of "last N".
- **One step bar**: every flow with steps uses `StepBar` (`components/ui/step-bar`): one line that fills, with the names under it and
  no card around it. Give a finished step an `href` when it has a
  page to go back to; leave it out when going back would lose work.
- **Motion**: `duration-(--duration-quick|fast|slow)` with `ease-(--ease-smooth-out)` in classes, `MOTION_FAST`, `MOTION_NORMAL` or
  `MOTION_SECONDS` in code. No other length or curve in the workspace, except springs and looping loaders.
- **While the account loads** the page shows `ShellSkeleton`, and a page on its way shows `PageSkeleton`. Never a lone spinner on a
  blank screen.
- **Cue, the mascot** (`components/cue`): one per screen, always beside a line that says the same thing without it. It greets,
  waits, celebrates a complete score that beats the earlier ones, and stands in for the icon when a whole page is empty. Never
  in the interview room, beside bad news, or in tables and forms. Rules and moods: `role-cue-design/design-system/mascot.md`.
- **Toasts**: import `gooeyToast` from `components/ui/goey-toaster`, never from the library. A short title and one line under
  it; the toaster fills in the line, and moves a long error into the body, when the caller gives one string.
- **One pastel per subject**: icons sit in an `IconTile` whose tone comes from `lib/tone.ts` (role = lilac, application =
  peach, score = mint, money = sun, people = sky, avatar = teal, attention = rose). No coloured bars on cards, no colour
  picked at random. At most one `bg-hero` surface per screen. When the page header already has the primary button, the
  button inside the hero is the white `outline` one.
- **Page anatomy**: every workspace page starts with `PageHeader`. A section page gets its sidebar icon in a tile
  automatically (`ActiveSectionProvider`); a page outside the sidebar passes `icon` and `tone`; a detail page passes `back`.
  No small label above a title and no rule under it. The header does not repeat the title of a section page: its name shows there
  only after the title has scrolled away. Pages fill the shell's column (`w-full`, never a page-level `max-w-*`),
  and a detail page is a main column plus a 20-21rem side rail for facts, status and the decision.
- **Inside a card**: figures use `StatTile` (or a `rounded-xl bg-muted` tile), never a second outlined box. A selected row
  is `bg-accent`, a table header row `bg-muted`. A card nested in a card loses its shadow on its own (`globals.css`).
- **Rhythm**: spacing on a 4/8 px scale, generous whitespace, one consistent corner radius family (cards `rounded-2xl`,
  dashboard cards `rounded-3xl`, inputs `rounded-lg`, every button, badge and tab a pill), consistent paddings between
  sibling components. Do not override `rounded-*` on a button.
- **Typography**: headings and large figures in Baloo 2 (`font-heading`, line height 1.25 or more so Vietnamese marks fit),
  everything else in Albert Sans. Clear hierarchy (page title, section title, body, caption). Max two weights per block. Numbers use
  `tabular-nums`. Never more than ~70 characters per line of prose.
- **Colour**: a restrained neutral base plus one accent. Tinted backgrounds for chips and statuses come
  from the tone tokens (for example `bg-tone-mint-soft text-tone-mint`), not from Tailwind's palette; the tokens already
  carry the dark theme. Soft borders, subtle elevation (`shadow-card`), at most one gradient per screen
  and only on the primary action or a hero. Dark and light themes are both polished.
- **Depth and detail**: cards with soft borders, hover lift or background change, sticky table headers, zebra or hover
  rows, avatars or icons next to names, icons beside every primary label, tabular data aligned.
- **Motion**: short transitions on hover, focus, open and close (the three lengths above); skeleton shimmer while loading; gentle enter
  animations with `motion` where it helps. Always respect `prefers-reduced-motion`. No motion that delays the user.
- **Empty and first-use screens** get a friendly illustration or icon, one line of copy and a highlighted action.
- **Consistency beats novelty**: reuse the same patterns, components and icon set (lucide) across portals.
- Beauty check before hand-off: squint test (is the main action the first thing you see?), alignment check (do edges
  line up?), and compare side by side with the best similar screen already in the app.

## 2. Things that can be clicked must look and act clickable

- Clickable rows, cards and chips: `cursor-pointer`, a hover background, a `focus-visible` ring, keyboard
  support (Enter/Space), and a real link or button element (so middle-click and screen readers work).
- Disabled controls: `cursor-not-allowed` plus a visible reason (tooltip or helper text).
- Icon-only buttons always have an `aria-label` and a tooltip.

## 3. Layout stays put

- A dialog or panel never changes size because its content changed (empty, loading, filtered). Give it a fixed or
  `min-h` height per size class (for example `h-[min(46rem,88dvh)]`) and let the body scroll.
- Loading skeletons and empty states occupy the same space as the real content.
- Tables: `table-fixed` with explicit column widths, `truncate` plus `title` for long text. Text must never
  overlap another cell. Check with the longest realistic value.
- Nothing may cause layout shift on hover, selection or data arrival.

## 4. Overlays and busy states

- The user can always leave: Escape, the X button and Cancel work while data is loading or calculating.
  Only a write that is in flight may block closing, and then the button shows a spinner and says why.
- Opening an overlay again must not repeat work. Cache with TanStack Query (`staleTime`), keep the result,
  and invalidate on real changes.
- Slow work (AI, big queries) never blocks the first paint: show the fast result first, enrich it afterwards.

### 4b. Record details open as a centred popup (owner rule, 2026-12-13)

- Opening one record (a question, a posting item) from a list shows a centred popup like a Jira issue: fixed header
  (key, status, actions), scrolling body, tinted close button. Not a side drawer. A full page also exists for deep links.
- Inside, every part is its own titled section with a coloured icon chip (question, answer, probes, red flags,
  notes), and the metadata sits in a separate Details panel with the label above each control. A reader must be
  able to tell the parts apart at a glance.
- Anything clickable in a row (the whole row, its text button) shows a pointer cursor; buttons do not inherit it by
  default in this stack, so set `cursor-pointer` on them.

### 4c. Row actions must be recognisable (owner rule, 2026-12-13)

- Actions on a list row (Edit, Delete, and so on) are buttons with an icon, a text label and a colour that says what
  they do: the brand primary for edit, red for delete. Never a bare grey word or an unlabeled icon.
- Destructive actions ask for confirmation in a dialog that says what will be lost.
- Do not offer Archive where the product does not need it; offer Edit and Delete only.
- When a setting changes data that other screens use (custom fields appear on every question and in filters), the
  change must reach all of them: refresh every related query, remove values and filters that point at deleted
  items, and never leave a ghost option or a broken bookmarked filter.

## 5. Responsive

- Design and check at 360 px, 768 px and 1280 px wide. Use `min(…, 92vw)` / `dvh` for overlays.
- Side panels and peeks have a sensible default width (at least 480 px on desktop), can be widened, and become a
  full-screen sheet on mobile.
- Toolbars wrap or collapse. No horizontal scroll except inside data tables.

## 6. Make the next action obvious (hierarchy, not paragraphs)

- Each screen has one primary action, highlighted. Secondary actions are quieter, destructive ones are red and
  confirmed.
- Colour carries meaning: primary = main action, green = success or free capacity, amber = warning or nearly full,
  red = destructive or error. Important numbers (counts, free slots) are highlighted, not buried in sentences.
- Prefer short labels, icons and tooltips over explanatory text. Help text is one line. Show actions where the
  data is (row hover actions, inline buttons) instead of describing them.
- **Every sentence earns its place (owner rule, 2026-12-25).** Cut a line that repeats the title, describes what is already
  on screen, or teaches the interface. Keep cost, deadlines, limits on a file or a field, what cannot be undone, who can see
  something, and what to do after an error. A page follows its own background work instead of asking for a refresh.
- Empty states say what to do and offer the button.

### 6b. Highlight what matters (owner rule, 2026-12-13)

- Every important piece of information and every important function is visibly highlighted with colour, not
  left grey. This covers: the primary and any key action buttons (Apply, Save, Add), active or selected state
  (selected row, active tab, applied filter with its count), counts and status, and the close / dismiss control of
  dialogs (tinted, not a bare grey X).
- Use one accent (`brand-primary`) for "active / primary", semantic colours for state (green ready, amber draft or warning,
  red destructive or hard), and tint selected rows (`bg-brand-primary/10`). Never ship an all-grey panel.
- A grey control is for low-importance actions only. If a user must hunt for it, it is not highlighted enough.
- Adding an item appends it at the end of a list; never re-sort a list under the pointer.

## 7. Every data view has five states

Loading, empty, error (with retry), partial/slow, and normal. Forms also have invalid, saving and saved.
Use the shared `EmptyState`, `ErrorState` and `Skeleton` components.

## 8. Colour and theme

- Colour inputs accept hex (`#fff`, `#ffffff`) through a library colour picker, are validated, and stored as
  normalised 6-digit hex. Never limit users to a fixed palette unless the product requires it.
- Text contrast is at least 4.5:1 (WCAG AA) in both light and dark themes. Pick text colour from the background.
- Use design tokens (`bg-primary`, `text-muted-foreground`). Brand colours are `brand-primary` and `brand-secondary`, each paired with its text colour (`text-brand-primary-foreground`, `text-brand-secondary-foreground`); `text-brand-primary-ink` is the primary as readable text. They are defined once in `globals.css` (`--brand-*`). Never hard-code a hex or a Tailwind palette colour for brand or accent use; hard-coded colours only for user-chosen colours.

## 9. Text and i18n

- No hard-coded user-visible strings. Add keys to both `en` and `vi` catalogs.
- Pluralisation and dates go through `next-intl`.

## 10. Verification before saying "done"

1. `tsc --noEmit` and the touched tests pass.
2. Look at it in a browser at the three widths, in dark and light, with: empty, loading, error, a very long
   text, 200 rows. Check hover, focus ring, keyboard, Escape, and **does it look beautiful** (rule 1b).
3. If no browser was available, say "not visually verified" in the hand-off. Never imply it was.
4. List what was checked in the hand-off, in one short line each.

### 4d. Values the account can configure (owner rule, 2026-12-13)

- Status, difficulty, question type, seniority and archive reason are lists the account owns (Question Bank settings).
  Never hard-code them in a screen: read them from `useBankOptions()` and show the name and colour the account chose.
- A picker offers only values that are not hidden, plus the one the record already holds. A value that no list knows
  (deleted elsewhere) is shown readably, never as a crash or a blank.
- Every list screen, filter, chip, dialog and history line that shows such a value must use the configured name, so a rename
  is visible everywhere at once.
