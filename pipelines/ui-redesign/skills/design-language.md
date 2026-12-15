# Skill: design language (adapted for RoleCue)

Adapted from owl `color-system`, `dark-mode-design`, `design-token`, `theming-system`, `motion-system`, `ux-writing`, `data-visualization`, `localization-design`; wshobson `tailwind-design-system` and `visual-design-foundations`; uxpm. Used in R5. Everything lands in **one place**: `frontend/src/app/globals.css`.

## Token tiers
1. **Global** (raw scale: neutral steps, brand steps, space, radius, durations).
2. **Semantic** (`background, foreground, primary, muted, accent, destructive, success, warning, info, border, ring, card, popover, sidebar, chart-1..n`). Components use only these.
3. **Component** (only when a component truly needs its own, for example `--table-row-hover`).
Tailwind v4: CSS-first `@theme`, `@custom-variant dark`, `@starting-style` for entry animations. No `tailwind.config.ts`.

## Colour
Layers: brand, neutral, semantic, extended. Document each foreground and background pair with its ratio in light **and** dark. Status uses colour plus text or icon. Dark mode: surfaces by lightness steps, desaturated accents, borders by alpha, re-measure everything.

## Type, space, radius, elevation
One type scale with `tabular-nums` for numbers; 4 px space scale; one radius family; three elevation steps. Replace arbitrary `[NNpx]` with scale steps.

## Motion
Duration tokens: instant 50, fast 100, normal 200, moderate 300 ms (slow 400 only for page-level). Easing: standard, decelerate (enter), accelerate (leave), linear for loops. Rules: motion answers an action; nothing delays the user; frequent actions have none or imperceptible motion; animate `transform` and `opacity` only; reduced motion removes movement and keeps state changes. Budget: 5 to 7 motion moments in the product.

## Copy
Sentence case, verb-first buttons, one name per concept, errors as what/why/what-to-do, empty states with one action. Maintain a UI glossary with en and vi side by side. Measure `vi` vs `en` string length ratio from the catalogs and design for the 95th percentile.

## Charts
Chart by question (comparison, trend, part of whole, distribution, relationship), colour-blind safe series, direct labels, same tokens in both themes, text alternative, `recharts` only.

## Process
Evidence from uxpm, decisions in `decisions.md`, a token diff for `globals.css`, a migration table old to new, `token-audit.mjs` before and after. `role-cue-design` is not followed (RD-001); every change is a recorded decision the owner can override. Logo asset stays.

## Skipped
Multi-brand theming, Style Dictionary pipelines, spring libraries, pure-black dark backgrounds, RTL.
