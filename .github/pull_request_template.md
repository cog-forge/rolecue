## What and why

<!-- One or two sentences. Link the Jira ticket (KAN-...) or the Discord report this closes. -->

## Screenshots

<!--
Required for every change that is visible in the UI (layout, text, colour, states, new screens, mobile).
Write "No UI change" if there is none.

- Same screen, same viewport, same data in both pictures, so the difference is the change itself.
- Drag the images into this box: GitHub hosts them and the PR shows a link for each one.
- Add a 390 px wide capture when the change affects mobile, and a dark-mode capture when it affects colour.
- If a behaviour cannot be shown in a picture (a 500, a validation rule), say so and paste the request and response instead.
-->

| Before | After |
| --- | --- |
|  |  |

## How it was checked

<!-- Tick what you ran and paste the result. Do not tick what you did not run. -->

- [ ] API: `make fmt-check vet test lint build`, and `make test-integration` for database changes
- [ ] Frontend: `bun run lint`, `bun run format:check`, `bun run typecheck`, `bun run test`, `bun run build`
- [ ] Ran the change in the real app, not only in tests (what you did and what you saw)
- [ ] Swagger and sqlc output regenerated, not hand-edited (if handlers or queries changed)
- [ ] Migration added and tested up and down (if the schema changed)

## Not checked

<!-- Be explicit: what you did not run or could not verify (Playwright, mobile, a real microphone, load). -->
