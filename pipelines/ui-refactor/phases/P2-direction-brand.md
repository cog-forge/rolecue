# P2: Direction and brand

**Goal:** one written design point of view for the whole product, recorded so P3-P5 do not drift. The owner may override it later; it does not wait for approval.
**Skills:** frontend-design (grounding, taste), brand-guidelines (method), hallmark `study` (optional), impeccable `shape` (via `rolecue-ui`).
**Output:** `work/<run-id>/direction.md` (template: [design-brief.md](../templates/design-brief.md)). Run **once per run**.

## Steps

1. **Read the sources of truth:** `role-cue-design/DESIGN.md` (`..\role-cue-design`), `frontend/UI-RULES.md` §1b, `globals.css` tokens, and the P1 systemic list.
2. **Ground in the subject** (frontend-design): write the subject, audience and primary job in three lines per portal.
   - Candidate: anxious, wants to practise and feel progress. Needs calm, clarity, encouragement.
   - Recruiter: busy, scans many items, makes hiring decisions. Needs density, status, speed, trust.
   - Admin: operational, risk-aware. Needs tables, filters, audit, clear destructive actions.
   - Visitor: deciding whether to sign up. Needs proof and a clear first step (landing is the only marketing surface).
3. **Name the point of view** in one sentence and three adjectives, plus three "not this" statements (for example "not a generic SaaS dashboard with gradient hero numbers").
4. **Brand frame** (brand-guidelines method, our values): one dark, one light, one neutral, **one accent** (`brand-primary`), semantic colours for state; one display/heading face and one body face from `DESIGN.md`; how accent colours are allowed on non-text shapes. List what is fixed (logo, brand blue, fonts) and what the run may change.
5. **Reference study (optional).** If the owner names an admired product, use hallmark `study` on a screenshot or public URL: record macrostructure, type roles and colour anchor only. Never copy pixels. Refuse template-marketplace sources.
6. **Surface split.**
   - *Operate surfaces* (workspace, tables, forms, interview room): scanability, stability and consistency win. Motion minimal.
   - *Brand surfaces* (landing, pricing, onboarding, empty states, success moments): may carry personality, one orchestrated moment, richer type.
7. **Anti-slop list for this product** (from frontend-design and hallmark): no cream-plus-terracotta default, no purple-blue gradient hero, no emoji icons, no invented stats or logos, no fake browser or phone chrome, no numbered 01/02/03 unless the content is a sequence, no all-caps decorative labels.
8. **Record, do not wait.** Write the decision and its reason into `direction.md` and continue. Ask only when the direction would change the logo, the brand colour family or the fonts.

## Done when
`direction.md` has: per-portal subject/audience/job, POV sentence, brand frame (fixed vs changeable), surface split, anti-slop list, and an owner "approved" line.
