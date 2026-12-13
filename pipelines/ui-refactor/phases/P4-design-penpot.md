# P4: Design in Penpot

**Goal:** design the committed screens (top findings of the batch) before coding, using the approved theme.
**Skill:** penpot-uiux-design (adapted). **Output:** Penpot boards + `work/<run-id>/design-notes-<portal>.md`.

## Tool check first
Try the Penpot MCP tool `penpot_api_info`. If it is not connected, ask the owner whether the server is installed (do not run setup unasked). **Fallback if Penpot is unavailable:** write low-fidelity structure in `design-notes-<portal>.md` (ASCII layout per screen and breakpoint) and go on; say "no Penpot boards" in the hand-off.

## Steps

1. **Design system first.** Discover existing colours, text styles and components in the Penpot file; map them to the P3 tokens. If the file has none, create colour and text styles from `theme.md`, **not** Penpot's default tokens.
2. **Frames.** Per screen create three boards at **360, 768 and 1280** wide (dark variant for key screens). Place boards with a 100 px gap inside a flow and 200 px+ between flows; check existing boards first to avoid overlap. Name `portal/screen/state/width`.
3. **Use real content.** Realistic Vietnamese and English strings, a long name, a long title, 200 rows, zero rows. No lorem ipsum, no invented metrics.
4. **Cover every state** per data view: loading skeleton (same size as content), empty (icon, one line, highlighted action), error (retry), normal, plus form invalid/saving/saved. A dialog has one fixed size per size class.
5. **Map to components.** For each element write the shadcn/Radix primitive or library it will be built with (`Dialog`, `Sheet`, `Tabs`, `cmdk`, `@tanstack/react-table`). If none fits, record the documented reason and libraries considered (`UI-RULES` §1).
6. **Apply the checklists** from penpot-uiux-design: buttons (label 2-3 words, states default/hover/active/disabled/loading), forms (labels above inputs, errors adjacent), navigation (current location marked, consistent position), hierarchy (one primary action).
7. **Validate.** Export boards (`export_shape`) and look at them at 100%: alignment, contrast, truncation, text under 12 px, anything outside bounds. Fix, then export the final PNGs to `work/<run-id>/design/`.
8. **Record.** Note the key boards and any change in `design-notes`; do not wait for approval.

## Done when
Each committed screen has boards at three widths (or ASCII fallback), all states, a component mapping, and owner approval.

## Skipped from the source skill
Mobile-first 375x812 default boards, iOS/Android guidelines, Penpot default tokens (see [skills-map](../skills-map.md)).
