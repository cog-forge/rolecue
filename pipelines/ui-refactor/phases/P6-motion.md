# P6: Motion

**Goal:** add motion only where it helps a user, and remove motion that hurts.
**Skills:** find-animation-opportunities (report-only), ui-ux-pro-max `--domain ux` animation rules, impeccable `animate` (via `rolecue-ui`).
**Output:** `work/<run-id>/motion-<portal>.md` (template: [motion-report.md](../templates/motion-report.md)), then small code edits in P5 style.

## Steps

1. **Sweep the batch** for seams: pressable elements without active feedback, content that teleports (conditional render, route change, accordions that snap), list add/remove with no bridge, overlays with no origin, success and first-use moments, skeleton-to-content swaps.
2. **Gate every candidate** with four questions and record each answer:
   1. **Frequency.** 100+ times/day (shortcuts, command palette, core navigation) → reject. Tens/day (hover, list nav) → reject or near-imperceptible. Occasional (dialogs, sheets, toasts) → eligible. Rare/first-time (onboarding, empty state, success) → eligible, delight allowed here only.
   2. **Purpose** named as one of: feedback, spatial consistency, state indication, preventing a jarring change, explanation, delight (rare tier only). "Looks cool" is rejected.
   3. **Speed** inside budget: press 100-160 ms, tooltip/popover 125-200 ms, dropdown 150-250 ms, dialog/sheet 200-300 ms (RoleCue cap 300 ms for UI), ease-out for entering.
   4. **Function.** Data users must read or act on does not move for style (tables, charts, scores, timers).
3. **Cap** at 5-7 accepted items per batch, ordered by leverage. Expect to reject most candidates.
4. **Write recipes** per accepted item: element, trigger, property (transform/opacity only), duration, easing, reduced-motion behaviour.
5. **Implement** with Tailwind transitions first (`transition-[transform,opacity] duration-150 ease-out`, `active:scale-[0.98]`); use `motion` only for enter/exit or layout transitions that CSS cannot do. Entry from `scale(0.95-0.97)` + opacity, never `scale(0)`. Exits faster than enters.
6. **Reduced motion.** Everything respects `prefers-reduced-motion` (`motion-reduce:` variants or `useReducedMotion`).
7. **Interview room and recording screens:** no decorative motion near the avatar, timer or live-status (accuracy and focus matter more).

## Done when
Motion report lists accepted and rejected items with gate answers; accepted ones are implemented, none block input, none exceed budget, reduced-motion verified.

## Never
Animate to fill empty design, add per-section fade-up entrances, delay a user action for an animation, or loop motion on data views.
