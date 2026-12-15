# Skills map: what we adopt, what we skip

Sources were read on 2026-12-13. They are **reference material**, fetched into `.sources/` by `scripts/fetch-sources.mjs` and never copied into `frontend/` or `.claude/skills/`.
Per team rule: take only what fits our stack (Next.js 16 App Router, React 19, Tailwind v4, shadcn/Radix, TanStack Query, `motion`, `lucide-react`, next-intl en+vi) and our design repo (`role-cue-design`).

## Adopted

| Skill (source) | Licence | Used in | What we take |
|---|---|---|---|
| **ui-ux-pro-max** (`nextlevelbuilder/ui-ux-pro-max-skill`, `.claude/skills/ui-ux-pro-max`) | MIT | P1, P3, P6, P7 | Rule priority order (accessibility → touch → performance → style → layout → type/colour → animation → forms → navigation → charts); `search.py --domain ux/color/typography/chart` as **evidence**; `--design-system --tokens css` output as a *proposal* for P3; dials `--variance --motion --density` (use `--density 7+` for recruiter/admin tables); the pre-delivery checklist. Already wired through `.claude/skills/rolecue-ui`. |
| **layout-design** (adapted from the in-repo impeccable `layout.md`, Apache-2.0) | Apache-2.0 | P1, P4b, P7 | Spatial thesis, squint test, proximity before boxes, 4 px spacing scale, responsive structure, extremes checklist, plus our own browser scan (`scripts/layout-scan.mjs`). Rewritten for Operate screens in [skills/layout-design.md](skills/layout-design.md). |
| **ui-styling** (`.../cli/assets/skills/ui-styling`) | MIT | P5 | shadcn + Tailwind composition patterns, theme variables, dark mode, responsive-first utility use. Only as a style guide for *how to compose existing primitives*. |
| **penpot-uiux-design** (`github/awesome-copilot`) | per repo | P4 | Check-for-design-system-first, board naming and 100/200 px spacing between boards, 8 px grid, component and form checklists, validation by `export_shape`, CSS export. Penpot MCP is optional (see P4 fallback). |
| **hallmark** (`nexu-io/open-design`, `plugins/community/hallmark`) | MIT | P1, P2, P3, P7 | Verbs `audit` (read-only ranked punch list), `study` (extract DNA from a reference, never copy pixels), the four disciplines (pre-emit self-critique 6 axes, honest copy, locked tokens, no re-drawn chrome), mobile floor at 320/375/414/768, slop test as the final gate. |
| **frontend-design** (agenticskills.io) | per source | P2, P7 | "Ground the design in the subject": RoleCue is an interview-practice and recruiting tool, so the metaphor is *a calm, serious room where a person is being listened to*. Type carries personality, line length under 80, structure must encode information, motion only where it answers an action. List of AI-generated tells to avoid. |
| **web-design-guidelines** (Vercel Labs, pinned `command.md`) | per source | P1, P7 | Review output format `file:line` terse findings; used as a second-pair-of-eyes lint over touched files. Rules are read from the pinned upstream file, not paraphrased from memory. |
| **brand-guidelines** (Anthropic, via agenticskills.io) | per source | P2 (method only) | **Method only:** one dark, one light, one mid-grey and up to three accents; heading font vs body font with fallback; accent colours cycle on non-text shapes. We do **not** use Anthropic's palette or fonts. RoleCue brand comes from `role-cue-design/DESIGN.md` and `--brand-*` tokens. |
| **theme-factory** (Anthropic, via agenticskills.io) | per source | P3 (method only) | Flow: show options → owner picks → apply consistently → check contrast; "create your own theme, name it for what the colours mean, show for review". Output is a **RoleCue theme spec**, not a slide-deck theme. |
| **find-animation-opportunities** (via agenticskills.io, Emil Kowalski philosophy) | per source | P6 | The four-question gate (frequency, purpose, speed, function), duration budgets, cap of 5-7 suggestions, report-only (never edits code). |

## Skipped (and why)

| Source rule | Skill | Why skipped |
|---|---|---|
| Install via `npx shadcn@latest add` / CLI blocks, `shadcn init` | ui-styling | Project already initialised (`components.json`); new primitives are added only with a documented reason (`UI-RULES` §1). |
| Canvas "museum poster" visual design layer | ui-styling | Not a product need. |
| Vite / Tailwind-only setup | ui-styling | We are on Next.js 16. |
| Pick any Google font pairing, 80 style catalogue, landing-page pattern library | ui-ux-pro-max | Typography and style are fixed by `role-cue-design`; searched only to inform proposals. |
| GSAP presets, `--motion 8+` choreography | ui-ux-pro-max | We use `motion` + Tailwind transitions only. No GSAP dependency. |
| Native/mobile app rules (safe areas, bottom nav, SwiftUI, Flutter) | ui-ux-pro-max, penpot | Web app only. |
| Penpot 375×812 mobile board as default, iOS/Android/Material specs | penpot | Responsive web at 360 / 768 / 1280 (`UI-RULES` §5). |
| Penpot "default design tokens" (Success #22C55E etc.) | penpot | We have our own tokens in `globals.css`; defaults only when the team has none. |
| Marketing structure variety (macrostructures, hero enrichment, footer archetypes), 22-theme catalogue rotation | hallmark | Applies to the **public landing page only** (P2 note). Product screens are an *Operate* surface. |
| `.hallmark/log.json`, auto-emitted `tokens.css`, `design.md` export | hallmark | Rule: no local `DESIGN.md`; tokens live once in `globals.css`. |
| Hero rules, eyebrow bans, "single bold word" bans as absolute | frontend-design | Kept as taste guidance for the landing page only; app screens follow `UI-RULES` typography. |
| Anthropic palette (#d97757 etc.), Poppins + Lora, python-pptx | brand-guidelines | Not our brand. |
| 10 slide-deck themes, `theme-showcase.pdf` | theme-factory | Slide-deck oriented; only the selection flow is reused. |
| "Initial response: say only 'I'm ready…'" | find-animation-opportunities | Chat behaviour of the upstream skill; irrelevant for a pipeline. |

## Conflicts we already resolved

| Topic | Source says | We do |
|---|---|---|
| Hover transitions on every card | frontend-design: generic AI tell | Keep subtle hover on **clickable** rows and cards (`UI-RULES` §2); no decorative entrance animation per section. |
| No motion on frequent actions | find-animation-opportunities | Command palette, keyboard shortcuts, table row hover: no or near-imperceptible motion. |
| Uppercase labels banned | frontend-design | Allowed for tiny table headers only if they pass contrast and are not decoration. |
| Fonts | brand-guidelines / ui-ux-pro-max | Fonts come from `role-cue-design`; no new font without owner approval. |
| Min body size 16 px | ui-ux-pro-max | Dense tables may use 14 px (`text-sm`); never below 12 px. |

## Licence note
ui-ux-pro-max, ui-styling and hallmark are MIT. Keep upstream LICENSE files if any text is ever vendored (currently none is).
