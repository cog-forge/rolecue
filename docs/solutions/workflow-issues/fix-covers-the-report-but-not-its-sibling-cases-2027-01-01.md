---
title: A fix passes the reported case and misses the cases beside it
date: 2027-01-01
category: workflow-issues
module: bug-fixing pipeline
problem_type: workflow_issue
component: development_workflow
severity: high
applies_when:
  - "Adding a server refusal or confirmation to an existing request"
  - "Reading meaning out of free text with patterns"
  - "Showing a candidate a number that another code path also computes"
  - "Starting a batch of fixes from a shared bug channel"
tags: [regression, code-review, multipart, unicode, legacy-data, coordination]
---

# What happened
A batch of QA fixes passed its own tests and the report's steps. Review of the diff then found that several fixes
worked only for the exact case reported.

# Checks to run on every fix

| The fix adds | Also check |
|---|---|
| A "send anyway" or confirm step | Every request form of the endpoint (JSON and multipart), and a retry after a network failure keeps the confirmation |
| A text pattern | Vietnamese input: `\b` in Go matches ASCII only, so a word ending in a diacritic never matches. Headings without colons, mixed sentences |
| A number or summary on screen | Compute it with the same function as the path that acts on it, not a shortcut in SQL |
| A stricter rule | Rows saved before the rule, including after the item is renamed |
| A new filter value | The form that creates records offers the same values |

# Before starting
Claim the report and look for an open pull request first. A teammate had already opened one for part of this batch;
it was only noticed after those bugs had been fixed a second time. `claim.mjs` exiting with code 3 means skip it.
