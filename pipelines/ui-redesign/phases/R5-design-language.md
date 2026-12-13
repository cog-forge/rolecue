# R5: Design language

**Goal:** one coherent visual and verbal language across all portals, expressed as tokens that live **once** in `frontend/src/app/globals.css`.
**Skill:** [skills/design-language.md](../skills/design-language.md) (adapted from owl `color-system`, `dark-mode-design`, `design-token`, `theming-system`, `motion-system`, `ux-writing`, `data-visualization`, `localization-design`; wshobson `tailwind-design-system`, `visual-design-foundations`; uxpm; hallmark and frontend-design from ui-refactor).
**Output:** `language.md`, a token diff for `globals.css`, `copy-guide.md` (en + vi), `motion.md`.

## Constraints first
- The design source is `DESIGN.md` in `cog-forge/role-cue-design`. That repo is **not checked out** on this machine. The run reads the tokens that already exist in `globals.css` and treats any change as a **proposal** to that repo (`token-proposal.md`), implemented locally in `globals.css` only after the owner agrees. No local `DESIGN.md`.
- Keep logo, brand blue and the fonts unless the owner says otherwise (same default as ui-refactor). A redesign may change how they are used, not replace them silently.
- Both themes (light, dark) are designed together, not dark as an afterthought.
- RoleCue is an Operate surface: calm, serious, scannable. The metaphor from ui-refactor stands: a calm room where a person is being listened to.

## Steps
1. **Evidence.** From `rolecue-ui/engines/ui-ux-pro-max`: `search.py "<product>" --design-system --tokens css`, plus `--domain color`, `typography`, `style`, with dials such as `--density 7` for recruiter and admin tables and a lower density for the candidate interview flow. Treat output as options, list what you rejected.
2. **Colour system in layers.** Brand, neutral, semantic (success, warning, danger, info), extended (chart series, avatar fallbacks, tag colours). Express as OKLCH or existing `--brand-*` tokens. Document every foreground and background pair with its contrast ratio in light and dark. Body text 4.5:1, large text and UI 3:1.
3. **Dark mode.** Surfaces separated by lightness steps, not by shadows; accents desaturated; borders by alpha; re-check every semantic colour in dark; charts and images checked.
4. **Typography.** One scale (page title, section title, body, dense body, caption, mono), line height, `tabular-nums` for numbers, max line length. Fonts unchanged.
5. **Space, radius, elevation.** 4 px base with a named scale, one radius family (cards `rounded-xl`, controls `rounded-md`, pills `rounded-full`), 3 elevation steps. Replace arbitrary `[NNpx]` values by scale steps (R0 counted them).
6. **Motion tokens.** 4 to 6 durations and 3 named easings (instant 50, fast 100, normal 200, moderate 300 ms; standard, decelerate for entering, accelerate for leaving), choreography rules, reduced motion section. Run the four-question gate from ui-refactor (frequency, purpose, speed, function); cap at 5 to 7 motion moments across the product; no GSAP.
7. **Icons and illustration.** `lucide-react` only; stroke width and size scale; icon beside every primary label; one illustration style for empty states (or none).
8. **Data visualisation.** Chart type by question, colour-blind safe series, direct labels, same tokens in light and dark, `recharts` only.
9. **Voice and copy.** Sentence case, verb-first CTAs, one term per concept (use `Glossary.md` terms), error format from R3, empty-state pattern. Write the glossary of UI words in **en and vi** side by side.
10. **Vietnamese length.** Measure rather than assume: compare string lengths of matching keys in the `en` and `vi` catalogs, report the median and 95th percentile ratio, and use that ratio as the layout stress test in R6 (no fixed widths on buttons, tabs or table headers).
11. **Token diff.** Produce the exact `@theme` and `:root` / `.dark` changes. Run `token-audit.mjs` to make sure no component depends on a token you remove. Provide a short migration table old → new.

## Done when
`language.md` documents every token with its use, both themes pass contrast, the token diff applies cleanly in a dry read of `globals.css`, the copy guide exists in en and vi, and the motion list is within budget.
