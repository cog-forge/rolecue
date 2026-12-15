# R1: People, jobs, journeys

**Goal:** a short, honest model of who uses RoleCue, what they are trying to get done, and where the current product hurts. Every later structural decision cites it.
**Sources:** owl `journey-map`, `jobs-to-be-done`, `user-persona` (methods only), domain brain `00_Project/Core-Flows.md`, `01_Domains/*/README.md`, `03_Decisions/Product-Decisions.md`.
**Output:** `personas.md`, `jobs.md`, `journeys.md`.

## Honest scope
We have **no access to real customers**. Everything here is a hypothesis derived from the brain and the code. Mark each statement `[spec]` (from the brain), `[code]` (seen in the product) or `[guess]` (needs a test in R10). Do not invent quotes, statistics or demographics.

## Steps
1. **Personas as task profiles.** Candidate (practice mode), Candidate (applying to a Job Posting), Recruiter, Admin, Visitor. For each: goal, context (device, place, time pressure), expertise with the domain, frequency of use, what they fear. One half page each.
2. **Jobs.** Per persona 4 to 8 jobs: "When I … I want to … so I can …". Tag each job with the screens that serve it today (from `screens.md`). A job with no screen is a gap, a screen with no job is a candidate for removal (R2).
3. **Journeys.** One map per high-value journey (at least):
   - Candidate: practise from a Target JD to a report; apply with a CV to an interview within 24 h; buy coins and use them.
   - Recruiter: prepare and submit a Job Posting; fund slots; screen CVs; read an interview result and decide (WF-03).
   - Admin: moderate a posting; review an avatar listing; find a user and act on an account.
   Stages follow `Core-Flows.md`, each with goal, action, touchpoint (screen), thought, emotion (-2..+2), pain, opportunity. Draw the emotion curve as a table row or a Mermaid chart.
4. **Moments of truth.** For each journey the 1 to 3 moments that make or break it (for example: the first second after the candidate presses Start, the screen where a recruiter sees the 24 h lock, a failed payment).
5. **Pain to opportunity.** Rank the top 5 opportunities across all journeys by impact × feasibility. Link each to R0 debt rows and R0 findings.
6. **Constraints from the brain.** List UI-relevant rules that must survive any redesign (examples: evidence privacy per role, 24 h deadline gate `FINAL_REVIEW_LOCKED`, coin wallet not membership, Admin has no wallet, vendor-agnostic follow-up). Redesign changes presentation and reach, not these.

## Done when
Every persona has at least 4 jobs, every core journey has a moments-of-truth list, and the top-5 opportunity list points to evidence. Unknowns are listed as test questions for R10.
