---
title: QA checks for settings, limits and money that a happy-path review misses
date: 2027-01-01
category: workflow-issues
module: committee QA review
problem_type: workflow_issue
component: development_workflow
severity: high
applies_when:
  - "Reviewing any admin setting, quota, price or moderation control"
  - "Re-checking a bug that was marked DONE"
tags: [qa, regression, limits, pricing, concurrency, validation]
---

# QA checks for settings, limits and money

## Context
Opening a settings page and saving a valid value passes almost every time. The defects found on 2027-01-01 only
showed after the value was changed *while something else depended on it*. Run these on every review. Each line is a
check, not a claim that the app fails it today.

## Guidance

| Control | Checks that must be run |
|---|---|
| Limit or quota | Lower it **below current use**. Then try every way back over it: create, **restore or unarchive**, duplicate, import, bulk action, editing an item that is already over |
| Price | Open the payment screen, change the price as admin, then confirm. The charge must equal the amount confirmed |
| One rule in two places | Find every screen and table that stores the setting, save in each, and read the **effective** value from the other role |
| Concurrent edit | Two admins: after the version conflict, press Save **again** and check nothing of the other admin's is reverted |
| Related fields | Save contradictory pairs (a count larger than its source, a per-item cap above the total cap) |
| Reason or note | `.`, `...`, spaces: every reason the other person reads, not only the one fixed last time |
| Numbers | `-1`, `0`, `1.5`, `abc`: the message at the field must be readable, never a raw validator string, and no confirm dialog for a bad value |
| Choice lists | A select field or list with no options |
| Audit logs | Do the action once and count the new rows |

## Why This Matters
A fix usually lands on the path that was reported (create) and leaves its siblings (restore, the second save, the
other tab). The same bug is then reported again under a new name.

## When to Apply
Before a review, and again on every item marked DONE that touches one of these controls.

## Examples
Limit of 10 with 12 items: "create" being refused is not enough. Archive one, create one, restore the archived
one, and count the active items.

## While fixing one of these

Learned while fixing the defects these checks found, and caught by tests or review before merge:

- **A "confirm" signal inferred from a resent field is wrong** when a form always resends every field. Ask what
  else changed in the same request.
- **A confirm or quick-action button beside a form** must be disabled while the form has unsaved edits.
- **Hiding instead of deleting** needs the filter on every read that offers an action, and a rule for work still
  in progress on the hidden object.
- **A stricter rule breaks old test data and old rows.** Run every touched package's tests and save an existing,
  unchanged record once.
- **A new refusal for a changed price or version** must also drop the server's read cache, or the screen reloads
  the stale value.
